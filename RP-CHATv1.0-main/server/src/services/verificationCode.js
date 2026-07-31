// server/src/services/verificationCode.js
const crypto = require('crypto');

const emailService = require('./emailService');

// 存储验证码（生产环境建议用 Redis）
const codeStore = new Map();

// 生成6位验证码
function generateCode() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

// 发送验证码
async function sendVerificationCode(email, code) {
  return await emailService.sendVerificationCodeEmail(email, code);
}

// 存储验证码
function storeCode(email, code, action) {
  codeStore.set(`${email}:${action}`, {
    code,
    expiresAt: Date.now() + 5 * 60 * 1000, // 5分钟
    attempts: 0
  });
}

// 验证验证码
function verifyCode(email, code, action) {
  const key = `${email}:${action}`;
  const record = codeStore.get(key);
  
  if (!record) {
    return { valid: false, reason: '验证码不存在或已过期' };
  }
  
  if (record.expiresAt < Date.now()) {
    codeStore.delete(key);
    return { valid: false, reason: '验证码已过期' };
  }
  
  record.attempts++;
  if (record.attempts > 3) {
    codeStore.delete(key);
    return { valid: false, reason: '验证码错误次数过多' };
  }
  
  if (record.code !== code) {
    codeStore.set(key, record);
    return { valid: false, reason: '验证码错误' };
  }
  
  codeStore.delete(key);
  return { valid: true, reason: '验证成功' };
}

module.exports = { generateCode, sendVerificationCode, storeCode, verifyCode };