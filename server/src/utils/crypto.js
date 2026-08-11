// server/src/utils/crypto.js
const crypto = require('crypto');

const ALGORITHM = 'aes-256-cbc';
const SECRET = process.env.ENCRYPTION_SECRET || process.env.JWT_SECRET || 'omnige_aes_secret_key_2026_safe';
const KEY = crypto.createHash('sha256').update(SECRET).digest();

/**
 * AES-256 加密 API Key
 */
function encrypt(text) {
  if (!text || typeof text !== 'string' || text.trim() === '') return '';
  // 如果已经是 encrypted (iv:hex) 结构则直接返回
  if (text.includes(':') && text.split(':')[0].length === 32) {
    return text;
  }
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv(ALGORITHM, KEY, iv);
  let encrypted = cipher.update(text.trim(), 'utf8', 'hex');
  encrypted += cipher.final('hex');
  return iv.toString('hex') + ':' + encrypted;
}

/**
 * AES-256 解密 API Key
 */
function decrypt(text) {
  if (!text || typeof text !== 'string' || text.trim() === '') return '';
  if (!text.includes(':')) return text; // 兼容旧版明文
  try {
    const [ivHex, encryptedHex] = text.split(':');
    if (!ivHex || !encryptedHex || ivHex.length !== 32) return text;
    const iv = Buffer.from(ivHex, 'hex');
    const encryptedText = Buffer.from(encryptedHex, 'hex');
    const decipher = crypto.createDecipheriv(ALGORITHM, KEY, iv);
    let decrypted = decipher.update(encryptedText, 'utf8', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch (e) {
    console.error('AES Decryption failure:', e.message);
    return text;
  }
}

/**
 * 掩码格式化 API Key (如 sk-1****abcd)
 */
function maskKey(keyStr) {
  if (!keyStr) return '';
  const raw = decrypt(keyStr);
  if (!raw || raw.length < 8) return '****';
  return raw.substring(0, 4) + '****' + raw.substring(raw.length - 4);
}

module.exports = {
  encrypt,
  decrypt,
  maskKey
};
