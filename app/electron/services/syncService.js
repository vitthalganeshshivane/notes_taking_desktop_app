export function createSyncService({ syncRepo, notesRepo, tokenStore }) {
  let isSyncing = false;
  let lastError = null;

  async function request(serverUrl, endpoint, { method = 'GET', body, token } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(`${serverUrl.replace(/\/+$/, '')}${endpoint}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async function withAuthRequest(endpoint, options = {}) {
    const account = syncRepo.getAccountState();
    const tokens = tokenStore.loadTokens();
    if (!account || !tokens?.accessToken) {
      throw new Error('Not signed in to cloud sync');
    }

    try {
      return await request(account.server_url, endpoint, { ...options, token: tokens.accessToken });
    } catch (err) {
      if (err.status === 401 && tokens.refreshToken) {
        const refreshed = await request(account.server_url, '/api/auth/refresh', {
          method: 'POST',
          body: { refreshToken: tokens.refreshToken }
        });
        tokenStore.saveTokens({
          accessToken: refreshed.accessToken,
          refreshToken: refreshed.refreshToken
        });
        return await request(account.server_url, endpoint, { ...options, token: refreshed.accessToken });
      }
      throw err;
    }
  }

  return {
    getStatus() {
      const account = syncRepo.getAccountState();
      const pending = syncRepo.countPendingLocalRecords();
      const conflicts = syncRepo.getConflicts();
      return {
        connected: Boolean(account?.user_id),
        account,
        pending,
        conflictCount: conflicts.length,
        isSyncing,
        lastError,
        secureStorageAvailable: tokenStore.isSecureStorageAvailable()
      };
    },

    async signup({ serverUrl, email, password, displayName }) {
      const pendingBefore = syncRepo.countPendingLocalRecords();
      const data = await request(serverUrl, '/api/auth/signup', {
        method: 'POST',
        body: { email, password, displayName }
      });

      tokenStore.saveTokens({
        accessToken: data.accessToken,
        refreshToken: data.refreshToken
      });
      syncRepo.setAccountState({
        userId: data.user.id,
        email: data.user.email,
        displayName: data.user.displayName,
        serverUrl
      });

      const enqueued = syncRepo.enqueueAllUnsyncedLocalRecords();
      const syncResult = await this.syncNow();
      return {
        user: data.user,
        initialLocalRecords: pendingBefore,
        enqueued,
        syncResult
      };
    },

    async login({ serverUrl, email, password }) {
      const pendingBefore = syncRepo.countPendingLocalRecords();
      const data = await request(serverUrl, '/api/auth/login', {
        method: 'POST',
        body: { email, password }
      });

      tokenStore.saveTokens({
        accessToken: data.accessToken,
        refreshToken: data.refreshToken
      });
      syncRepo.setAccountState({
        userId: data.user.id,
        email: data.user.email,
        displayName: data.user.displayName,
        serverUrl
      });

      const enqueued = syncRepo.enqueueAllUnsyncedLocalRecords();
      const syncResult = await this.syncNow();
      return {
        user: data.user,
        initialLocalRecords: pendingBefore,
        enqueued,
        syncResult
      };
    },

    async logout() {
      const account = syncRepo.getAccountState();
      const tokens = tokenStore.loadTokens();
      if (account?.server_url && tokens?.refreshToken) {
        try {
          await request(account.server_url, '/api/auth/logout', {
            method: 'POST',
            body: { refreshToken: tokens.refreshToken }
          });
        } catch {
          // Always clear local session even if offline
        }
      }
      tokenStore.clearTokens();
      syncRepo.clearAccountState();
      lastError = null;
      return { loggedOut: true };
    },

    async syncNow() {
      const account = syncRepo.getAccountState();
      if (!account?.user_id) return { skipped: true, reason: 'Not signed in' };
      if (isSyncing) return { skipped: true, reason: 'Sync already in progress' };

      isSyncing = true;
      lastError = null;
      let pushed = 0;
      let pulled = 0;
      let conflictsCreated = 0;

      try {
        // 1. Push local queue in batches
        while (true) {
          const batch = syncRepo.getPendingQueue(30);
          if (batch.length === 0) break;

          const items = batch.map((row) => {
            const payload = JSON.parse(row.payload_json);
            const liveRev = syncRepo.getLiveCloudRevision(row.entity_type, row.entity_id);
            if (liveRev !== undefined) {
              payload.cloud_revision = liveRev;
            }
            return {
              queueId: row.id,
              entityType: row.entity_type,
              entityId: row.entity_id,
              operation: row.operation,
              idempotencyKey: row.idempotency_key,
              payload
            };
          });

          const pushRes = await withAuthRequest('/api/sync/push', {
            method: 'POST',
            body: { items }
          });

          for (const resItem of pushRes.results) {
            if (resItem.status === 'accepted') {
              syncRepo.markQueueItemDone(resItem.queueId, resItem.entityType, resItem.entityId, resItem.revision);
              pushed++;
            } else if (resItem.status === 'conflict') {
              const localNote = resItem.entityType === 'note' ? notesRepo.getById(resItem.entityId) : null;
              const isIdentical =
                localNote &&
                resItem.serverDoc &&
                (localNote.title || '') === (resItem.serverDoc.title || '') &&
                (localNote.content_json || '') === (resItem.serverDoc.contentJson || '');

              if (localNote && resItem.serverDoc && !isIdentical) {
                syncRepo.createConflictCopy(localNote, resItem.serverDoc);
                conflictsCreated++;
              }
              syncRepo.markQueueItemDone(resItem.queueId, resItem.entityType, resItem.entityId, resItem.serverDoc?.revision);
            } else {
              syncRepo.markQueueItemFailed(resItem.queueId, resItem.error || 'Unknown push error');
            }
          }

          if (pushRes.results.some((r) => r.status === 'error')) break;
        }

        // 2. Pull incremental remote changes
        let cursor = account.last_sync_cursor || 0;
        let hasMore = true;
        while (hasMore) {
          const pullRes = await withAuthRequest(`/api/sync/pull?cursor=${cursor}&limit=100`);
          for (const change of pullRes.changes) {
            syncRepo.applyRemoteChange(change);
            pulled++;
          }
          cursor = pullRes.nextCursor;
          hasMore = Boolean(pullRes.hasMore);
          syncRepo.updateCursor(cursor);
        }

        return { ok: true, pushed, pulled, conflictsCreated, cursor };
      } catch (err) {
        lastError = err.message;
        throw err;
      } finally {
        isSyncing = false;
      }
    },

    async createCloudBackup() {
      const notes = notesRepo.list({ collection: 'all' });
      return await withAuthRequest('/api/backups', {
        method: 'POST',
        body: {
          noteCount: notes.length,
          snapshotJson: JSON.stringify({ createdAt: new Date().toISOString(), notes })
        }
      });
    },

    async listCloudBackups() {
      return await withAuthRequest('/api/backups');
    },

    async restoreCloudBackup(backupId) {
      return await withAuthRequest(`/api/backups/${encodeURIComponent(backupId)}/restore`, {
        method: 'POST'
      });
    },

    async exportAccount() {
      return await withAuthRequest('/api/account/export');
    },

    async deleteAccount() {
      const res = await withAuthRequest('/api/account', { method: 'DELETE' });
      tokenStore.clearTokens();
      syncRepo.clearAccountState();
      return res;
    },

    async getLibraryCategories() {
      return await withAuthRequest('/api/libraries/categories');
    },

    async getLibraryItems(category) {
      return await withAuthRequest(`/api/libraries?category=${encodeURIComponent(category)}`);
    },

    async uploadLibrary({ category, rawJson }) {
      const list = Array.isArray(rawJson?.libraryItems)
        ? rawJson.libraryItems
        : Array.isArray(rawJson?.library)
          ? rawJson.library
          : [];
      if (list.length === 0) {
        throw new Error('Selected file contains no Excalidraw library items');
      }

      // Upload in chunks of 40 items to respect Vercel serverless 4.5MB payload limit
      let uploadedTotal = 0;
      for (let i = 0; i < list.length; i += 40) {
        const chunk = list.slice(i, i + 40);
        const body = Array.isArray(rawJson?.libraryItems)
          ? { category, libraryItems: chunk, replaceCategory: i === 0 }
          : { category, library: chunk, replaceCategory: i === 0 };
        const res = await withAuthRequest('/api/libraries/upload', {
          method: 'POST',
          body
        });
        uploadedTotal += res.uploadedCount || chunk.length;
      }
      return { category, uploadedCount: uploadedTotal };
    },

    async requestOtp({ serverUrl, email, purpose }) {
      const account = syncRepo.getAccountState();
      const targetUrl = serverUrl || account?.server_url;
      const targetEmail = email || account?.email;
      if (!targetUrl || !targetEmail) {
        throw new Error('Server URL and email are required to send OTP');
      }
      return await request(targetUrl, '/api/auth/otp/request', {
        method: 'POST',
        body: { email: targetEmail, purpose }
      });
    },

    async resetAccountPassword({ serverUrl, email, otp, newPassword }) {
      return await request(serverUrl, '/api/auth/password/reset', {
        method: 'POST',
        body: { email, otp, newPassword }
      });
    },

    async uploadVaultEscrow({ dekHex, passwordSalt, wrappedDekByPassword }) {
      const account = syncRepo.getAccountState();
      if (!account?.user_id) return { skipped: true };
      return await withAuthRequest('/api/vault/escrow', {
        method: 'POST',
        body: { dekHex, passwordSalt, wrappedDekByPassword }
      });
    },

    async recoverVaultWithOtp(otp) {
      return await withAuthRequest('/api/vault/recover', {
        method: 'POST',
        body: { otp }
      });
    },

    async generateMcpToken() {
      return await withAuthRequest('/api/account/mcp-token', { method: 'POST' });
    },

    async revokeMcpToken() {
      return await withAuthRequest('/api/account/mcp-token', { method: 'DELETE' });
    }
  };
}
