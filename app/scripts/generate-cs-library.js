import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(__dirname, '..');
const iconsDir = path.join(appDir, 'node_modules/lucide-react/dist/esm/icons');
const outFile = path.join(appDir, 'src/renderer/features/whiteboards/csLibrary.generated.js');

const ICON_NAMES = [
  'cpu', 'circuit-board', 'hard-drive', 'memory-stick', 'server', 'server-cog',
  'monitor', 'laptop', 'smartphone', 'tablet', 'usb', 'bluetooth', 'wifi', 'router',
  'cloud', 'cloud-upload', 'cloud-download', 'cloud-cog', 'globe', 'network',
  'share-2', 'radio', 'satellite', 'antenna', 'cable', 'rss', 'webhook', 'waypoints',
  'database', 'database-zap', 'table', 'layers', 'archive', 'folder-tree',
  'file-json', 'file-code', 'file-terminal', 'files', 'hard-drive-download',
  'terminal', 'code', 'code-xml', 'braces', 'brackets', 'binary', 'bug',
  'git-branch', 'git-commit-horizontal', 'git-merge', 'git-pull-request',
  'git-fork', 'blocks', 'component', 'package', 'container', 'workflow', 'cog', 'wrench',
  'lock', 'lock-open', 'shield', 'shield-check', 'shield-alert', 'key',
  'key-round', 'fingerprint', 'scan-face', 'eye-off', 'user-check', 'users',
  'brain', 'brain-circuit', 'bot', 'sparkles', 'activity', 'chart-bar',
  'chart-pie', 'chart-line', 'gauge', 'flame', 'zap', 'timer', 'bell', 'mail'
];

const SCALE = 2.2; // 24x24 viewBox -> ~53x53 Excalidraw icon

function makeBaseElement(overrides) {
  return {
    angle: 0,
    strokeColor: '#1e293b',
    backgroundColor: 'transparent',
    fillStyle: 'solid',
    strokeWidth: 2,
    strokeStyle: 'solid',
    roughness: 0,
    opacity: 100,
    groupIds: [],
    frameId: null,
    roundness: null,
    seed: Math.floor(Math.random() * 1000000),
    version: 1,
    versionNonce: Math.floor(Math.random() * 1000000),
    isDeleted: false,
    boundElements: null,
    updated: Date.now(),
    link: null,
    locked: false,
    ...overrides
  };
}

function makeLabeledBox(idPrefix, label, bgColor, strokeColor = '#1e293b', shape = 'rectangle', w = 160, h = 68) {
  const groupId = `${idPrefix}-grp`;
  const boxId = `${idPrefix}-box`;
  const textId = `${idPrefix}-txt`;
  return {
    id: `lib-${idPrefix}`,
    status: 'published',
    name: label,
    created: Date.now(),
    elements: [
      makeBaseElement({
        id: boxId,
        type: shape,
        x: 0,
        y: 0,
        width: w,
        height: h,
        roughness: 1,
        roundness: { type: 3 },
        backgroundColor: bgColor,
        strokeColor,
        groupIds: [groupId],
        boundElements: [{ type: 'text', id: textId }]
      }),
      makeBaseElement({
        id: textId,
        type: 'text',
        x: 10,
        y: h / 2 - 10,
        width: w - 20,
        height: 20,
        text: label,
        fontSize: 16,
        fontFamily: 1,
        textAlign: 'center',
        verticalAlign: 'middle',
        containerId: boxId,
        originalText: label,
        lineHeight: 1.25,
        groupIds: [groupId],
        strokeColor
      })
    ]
  };
}

// Parse SVG path `d` into arrays of [x, y] polylines
function parseSvgPathToPolylines(d) {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?/g) || [];
  const polylines = [];
  let current = [];
  let i = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;

  const isCmd = (t) => /^[a-zA-Z]$/.test(t);
  const nextNum = () => parseFloat(tokens[i++]);

  const flush = () => {
    if (current.length >= 2) polylines.push(current);
    current = [];
  };

  while (i < tokens.length) {
    if (isCmd(tokens[i])) {
      cmd = tokens[i++];
    }
    if (cmd === 'Z' || cmd === 'z') {
      if (current.length > 0) current.push([sx, sy]);
      flush();
      cx = sx;
      cy = sy;
      continue;
    }

    switch (cmd) {
      case 'M':
      case 'm': {
        flush();
        const x = nextNum() + (cmd === 'm' ? cx : 0);
        const y = nextNum() + (cmd === 'm' ? cy : 0);
        cx = x; cy = y; sx = x; sy = y;
        current.push([cx, cy]);
        cmd = cmd === 'm' ? 'l' : 'L';
        break;
      }
      case 'L':
      case 'l': {
        cx = nextNum() + (cmd === 'l' ? cx : 0);
        cy = nextNum() + (cmd === 'l' ? cy : 0);
        current.push([cx, cy]);
        break;
      }
      case 'H':
      case 'h': {
        cx = nextNum() + (cmd === 'h' ? cx : 0);
        current.push([cx, cy]);
        break;
      }
      case 'V':
      case 'v': {
        cy = nextNum() + (cmd === 'v' ? cy : 0);
        current.push([cx, cy]);
        break;
      }
      case 'C':
      case 'c': {
        const rel = cmd === 'c';
        const x1 = nextNum() + (rel ? cx : 0);
        const y1 = nextNum() + (rel ? cy : 0);
        const x2 = nextNum() + (rel ? cx : 0);
        const y2 = nextNum() + (rel ? cy : 0);
        const x = nextNum() + (rel ? cx : 0);
        const y = nextNum() + (rel ? cy : 0);
        for (let step = 1; step <= 6; step++) {
          const t = step / 6;
          const u = 1 - t;
          const px = u * u * u * cx + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x;
          const py = u * u * u * cy + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y;
          current.push([px, py]);
        }
        cx = x; cy = y;
        break;
      }
      case 'S':
      case 's': {
        const rel = cmd === 's';
        const x2 = nextNum() + (rel ? cx : 0);
        const y2 = nextNum() + (rel ? cy : 0);
        const x = nextNum() + (rel ? cx : 0);
        const y = nextNum() + (rel ? cy : 0);
        for (let step = 1; step <= 5; step++) {
          const t = step / 5;
          const u = 1 - t;
          current.push([u * u * cx + 2 * u * t * x2 + t * t * x, u * u * cy + 2 * u * t * y2 + t * t * y]);
        }
        cx = x; cy = y;
        break;
      }
      case 'Q':
      case 'q':
      case 'T':
      case 't': {
        const rel = cmd === 'q' || cmd === 't';
        let qx = cx; let qy = cy;
        if (cmd === 'Q' || cmd === 'q') {
          qx = nextNum() + (rel ? cx : 0);
          qy = nextNum() + (rel ? cy : 0);
        }
        const x = nextNum() + (rel ? cx : 0);
        const y = nextNum() + (rel ? cy : 0);
        for (let step = 1; step <= 5; step++) {
          const t = step / 5;
          const u = 1 - t;
          current.push([u * u * cx + 2 * u * t * qx + t * t * x, u * u * cy + 2 * u * t * qy + t * t * y]);
        }
        cx = x; cy = y;
        break;
      }
      case 'A':
      case 'a': {
        nextNum(); nextNum(); nextNum(); nextNum(); nextNum();
        const rel = cmd === 'a';
        const x = nextNum() + (rel ? cx : 0);
        const y = nextNum() + (rel ? cy : 0);
        const mx = (cx + x) / 2;
        const my = (cy + y) / 2;
        current.push([mx, my], [x, y]);
        cx = x; cy = y;
        break;
      }
      default:
        i++;
        break;
    }
  }
  flush();
  return polylines;
}

function makeLineElement(id, pts, groupId) {
  const scaled = pts.map(([x, y]) => [x * SCALE, y * SCALE]);
  const [x0, y0] = scaled[0];
  const relPts = scaled.map(([x, y]) => [x - x0, y - y0]);
  const xs = relPts.map((p) => p[0]);
  const ys = relPts.map((p) => p[1]);
  return makeBaseElement({
    id,
    type: 'line',
    x: x0,
    y: y0,
    width: Math.max(1, Math.max(...xs) - Math.min(...xs)),
    height: Math.max(1, Math.max(...ys) - Math.min(...ys)),
    points: relPts,
    groupIds: [groupId]
  });
}

function lucideNodeToExcalidrawElements(name, nodes) {
  const groupId = `grp-${name}`;
  const elements = [];
  let idx = 0;

  for (const [tag, attrs] of nodes) {
    const id = `el-${name}-${idx++}`;
    if (tag === 'rect') {
      const x = parseFloat(attrs.x || 0) * SCALE;
      const y = parseFloat(attrs.y || 0) * SCALE;
      const w = parseFloat(attrs.width || 0) * SCALE;
      const h = parseFloat(attrs.height || 0) * SCALE;
      elements.push(
        makeBaseElement({
          id,
          type: 'rectangle',
          x,
          y,
          width: w,
          height: h,
          roundness: attrs.rx ? { type: 3 } : null,
          groupIds: [groupId]
        })
      );
    } else if (tag === 'circle') {
      const cx = parseFloat(attrs.cx || 0) * SCALE;
      const cy = parseFloat(attrs.cy || 0) * SCALE;
      const r = parseFloat(attrs.r || 0) * SCALE;
      elements.push(
        makeBaseElement({
          id,
          type: 'ellipse',
          x: cx - r,
          y: cy - r,
          width: r * 2,
          height: r * 2,
          groupIds: [groupId]
        })
      );
    } else if (tag === 'line') {
      const x1 = parseFloat(attrs.x1 || 0);
      const y1 = parseFloat(attrs.y1 || 0);
      const x2 = parseFloat(attrs.x2 || 0);
      const y2 = parseFloat(attrs.y2 || 0);
      elements.push(makeLineElement(id, [[x1, y1], [x2, y2]], groupId));
    } else if (tag === 'polyline' || tag === 'polygon') {
      const nums = (attrs.points || '').trim().split(/[\s,]+/).map(Number);
      const pts = [];
      for (let k = 0; k + 1 < nums.length; k += 2) {
        pts.push([nums[k], nums[k + 1]]);
      }
      if (tag === 'polygon' && pts.length > 0) pts.push(pts[0]);
      if (pts.length >= 2) elements.push(makeLineElement(id, pts, groupId));
    } else if (tag === 'path' && attrs.d) {
      const polylines = parseSvgPathToPolylines(attrs.d);
      for (const poly of polylines) {
        elements.push(makeLineElement(`${id}-${idx++}`, poly, groupId));
      }
    }
  }
  return elements;
}

const libraryItems = [];

const nativeBlocks = [
  ['client-browser', 'Client / Browser', '#dbeafe', '#1d4ed8', 'rectangle', 160, 68],
  ['mobile-app', 'Mobile Client', '#e0e7ff', '#4338ca', 'rectangle', 140, 68],
  ['cdn-edge', 'CDN Edge', '#cffafe', '#0e7490', 'ellipse', 150, 72],
  ['load-balancer', 'Load Balancer', '#fef3c7', '#b45309', 'diamond', 150, 96],
  ['api-gateway', 'API Gateway', '#ffedd5', '#c2410c', 'rectangle', 160, 68],
  ['microservice', 'Microservice', '#dcfce7', '#15803d', 'rectangle', 160, 68],
  ['auth-service', 'Auth / IAM', '#fce7f3', '#be185d', 'rectangle', 150, 68],
  ['sql-db', 'SQL Database', '#e0f2fe', '#0369a1', 'rectangle', 150, 74],
  ['nosql-db', 'NoSQL / MongoDB', '#d1fae5', '#047857', 'rectangle', 160, 74],
  ['redis-cache', 'Redis Cache', '#fee2e2', '#b91c1c', 'rectangle', 150, 64],
  ['message-queue', 'Message Queue', '#f3e8ff', '#7e22ce', 'rectangle', 170, 64],
  ['object-storage', 'Object Storage', '#fef9c3', '#a16207', 'rectangle', 160, 68],
  ['serverless-fn', 'Serverless Fn', '#ede9fe', '#6d28d9', 'diamond', 148, 92],
  ['firewall-waf', 'Firewall / WAF', '#fecaca', '#991b1b', 'rectangle', 155, 64],
  ['docker-container', 'Docker Container', '#dbeafe', '#2563eb', 'rectangle', 168, 70],
  ['k8s-pod', 'K8s Pod', '#e0e7ff', '#3730a3', 'ellipse', 136, 76],
  ['tree-node', 'Tree Node', '#f1f5f9', '#334155', 'ellipse', 72, 72],
  ['linked-list-node', 'Node | Next', '#f8fafc', '#334155', 'rectangle', 130, 52],
  ['hash-bucket', 'Hash Bucket', '#ecfeff', '#0f766e', 'rectangle', 140, 54],
  ['state-node', 'State', '#fef3c7', '#92400e', 'ellipse', 110, 64],
  ['flow-start', 'Start / End', '#dcfce7', '#166534', 'ellipse', 140, 60],
  ['flow-process', 'Process', '#e2e8f0', '#1e293b', 'rectangle', 150, 64],
  ['flow-decision', 'Condition?', '#fef9c3', '#854d0e', 'diamond', 148, 96]
];

for (const args of nativeBlocks) {
  libraryItems.push(makeLabeledBox(...args));
}

let iconCount = 0;
for (const name of ICON_NAMES) {
  const modPath = path.join(iconsDir, `${name}.mjs`);
  if (!fs.existsSync(modPath)) continue;
  const mod = await import(pathToFileURL(modPath).href);
  const iconData = mod.__iconData;
  if (!iconData?.node) continue;

  const elements = lucideNodeToExcalidrawElements(name, iconData.node);
  if (elements.length === 0) continue;

  libraryItems.push({
    id: `lib-icon-${name}`,
    status: 'published',
    name,
    created: Date.now(),
    elements
  });
  iconCount++;
}

const output = `// Auto-generated native Excalidraw vector elements from lucide-react (ISC) & CS blocks
export const CS_LIBRARY_ITEMS = ${JSON.stringify(libraryItems, null, 2)};
`;

fs.writeFileSync(outFile, output, 'utf8');
console.log(`Generated ${libraryItems.length} native vector library items (${iconCount} CS icons + ${nativeBlocks.length} architecture/CS blocks).`);
