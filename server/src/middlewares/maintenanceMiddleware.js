// server/src/middlewares/maintenanceMiddleware.js
const SystemSettings = require('../models/SystemSettings');
const jwt = require('jsonwebtoken');

let cachedMaintenanceStatus = null;
let lastCacheTime = 0;
const CACHE_TTL_MS = 3000; // 3秒轻量缓存，提高高并发性能

async function getMaintenanceConfig() {
  const now = Date.now();
  if (cachedMaintenanceStatus && (now - lastCacheTime < CACHE_TTL_MS)) {
    return cachedMaintenanceStatus;
  }

  try {
    const modeSetting = await SystemSettings.findOne({ key: 'maintenance_mode' });
    const msgSetting = await SystemSettings.findOne({ key: 'maintenance_message' });
    const endTimeSetting = await SystemSettings.findOne({ key: 'maintenance_end_time' });

    cachedMaintenanceStatus = {
      isMaintenance: !!modeSetting?.value,
      message: msgSetting?.value || '系统维护中，请稍后再试。',
      endTime: endTimeSetting?.value || null
    };
    lastCacheTime = now;
    return cachedMaintenanceStatus;
  } catch (err) {
    console.error('❌ [maintenanceMiddleware] 读取维护模式失败:', err);
    return { isMaintenance: false, message: '', endTime: null };
  }
}

// 强制清空本地缓存（当管理员修改维护模式时手动或触发时调用）
function clearMaintenanceCache() {
  cachedMaintenanceStatus = null;
  lastCacheTime = 0;
}

const maintenanceMiddleware = async (req, res, next) => {
  // 1. 白名单放行路径
  const whitelist = [
    '/api/health',
    '/api/test',
    '/api/auth/login',
    '/api/auth/register',
    '/api/auth/me',
    '/api/auth/logout',
    '/api/admin/maintenance/status',
    '/api/admin/maintenance/toggle'
  ];

  const reqPath = req.path || req.originalUrl;
  if (whitelist.some(p => reqPath.startsWith(p))) {
    return next();
  }

  // 2. 查询维护状态
  const config = await getMaintenanceConfig();
  if (!config.isMaintenance) {
    return next();
  }

  // 3. 校验管理员/特权用户豁免
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.substring(7);
    try {
      const secret = process.env.JWT_SECRET || 'fallback-secret-for-dev';
      const decoded = jwt.verify(token, secret);
      const role = decoded.role;
      // 管理员及 Owner 豁免
      if (['admin', 'super_admin', 'owner'].includes(role)) {
        return next();
      }
    } catch (e) {
      // token 校验失败或过期，后续抛给 503
    }
  }

  // 4. 普通用户或未登录用户触发 503 维护模式拦截
  return res.status(503).json({
    error: config.message,
    code: 'MAINTENANCE_MODE',
    isMaintenance: true,
    message: config.message,
    endTime: config.endTime
  });
};

module.exports = {
  maintenanceMiddleware,
  clearMaintenanceCache
};
