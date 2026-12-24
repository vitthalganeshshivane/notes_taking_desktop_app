use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use rand::RngCore;
use scrypt::{scrypt, Params};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize)]
struct Envelope {
    v: u8,
    iv: String,
    tag: String,
    ct: String,
}

pub fn derive_key(password: &str, salt_hex: &str) -> Result<[u8; 32], String> {
    let salt = hex::decode(salt_hex).map_err(|e| format!("Invalid salt hex: {e}"))?;
    let params = Params::new(14, 8, 1, 32).map_err(|e| format!("Scrypt params error: {e}"))?;
    let mut output = [0u8; 32];
    scrypt(password.as_bytes(), &salt, &params, &mut output)
        .map_err(|e| format!("Scrypt derivation failed: {e}"))?;
    Ok(output)
}

pub fn aes_gcm_encrypt(key_bytes: &[u8; 32], plaintext: &str) -> Result<String, String> {
    let cipher = Aes256Gcm::new_from_slice(key_bytes).map_err(|e| e.to_string())?;
    let mut iv = [0u8; 12];
    rand::thread_rng().fill_bytes(&mut iv);
    let nonce = Nonce::from_slice(&iv);
    let encrypted = cipher
        .encrypt(nonce, plaintext.as_bytes())
        .map_err(|e| format!("Encryption failed: {e}"))?;

    if encrypted.len() < 16 {
        return Err("Ciphertext too short".into());
    }
    let split = encrypted.len() - 16;
    let (ct, tag) = encrypted.split_at(split);
    let env = Envelope {
        v: 1,
        iv: hex::encode(iv),
        tag: hex::encode(tag),
        ct: hex::encode(ct),
    };
    serde_json::to_string(&env).map_err(|e| e.to_string())
}

pub fn aes_gcm_decrypt(key_bytes: &[u8; 32], envelope_str: &str) -> Result<String, String> {
    let env: Envelope = serde_json::from_str(envelope_str).map_err(|e| e.to_string())?;
    if env.v != 1 {
        return Err("Unsupported encryption envelope version".into());
    }
    let iv = hex::decode(&env.iv).map_err(|e| e.to_string())?;
    let tag = hex::decode(&env.tag).map_err(|e| e.to_string())?;
    let ct = hex::decode(&env.ct).map_err(|e| e.to_string())?;
    let mut combined = Vec::with_capacity(ct.len() + tag.len());
    combined.extend_from_slice(&ct);
    combined.extend_from_slice(&tag);

    let cipher = Aes256Gcm::new_from_slice(key_bytes).map_err(|e| e.to_string())?;
    let nonce = Nonce::from_slice(&iv);
    let plain = cipher
        .decrypt(nonce, combined.as_ref())
        .map_err(|_| "Incorrect encryption password or corrupt ciphertext".to_string())?;
    String::from_utf8(plain).map_err(|e| e.to_string())
}
