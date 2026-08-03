// server/src/middlewares/maintenanceMiddleware.js
const SystemSettings = require('../models/SystemSettings');
const jwt = require('jsonwebtoken');

// 内存维护模式状态 (内存缓存，零请求时 DB 查询)
let maintenanceState = {
  isMaintenance: false,
  message: '服务器正在维护中，请稍后再试。',
  endTime: null,
  exemptAdmin: false
};

// 从数据库同步维护模式状态到内存（仅在启动、管理员切换、Socket 变更或定时同步时调用）
async function syncMaintenanceFromDb() {
  try {
    const modeSetting = await SystemSettings.findOne({ key: 'maintenance_mode' });
    const msgSetting = await SystemSettings.findOne({ key: 'maintenance_message' });
    const endTimeSetting = await SystemSettings.findOne({ key: 'maintenance_end_time' });
    const exemptSetting = await SystemSettings.findOne({ key: 'maintenance_exempt_admin' });

    const newMaintenance = !!modeSetting?.value;
    if (maintenanceState.isMaintenance !== newMaintenance) {
      console.log(`🛡️ [Maintenance] 维护状态变更同步: isMaintenance=${newMaintenance}`);
    }
    maintenanceState = {
      isMaintenance: newMaintenance,
      message: msgSetting?.value || '服务器正在维护中，请稍后再试。',
      endTime: endTimeSetting?.value || null,
      exemptAdmin: !!exemptSetting?.value
    };
    return maintenanceState;
  } catch (err) {
    console.error('❌ [maintenanceMiddleware] 同步维护模式失败:', err.message);
    return maintenanceState;
  }
}

// 启动/连接 DB 时强制关闭维护模式
async function forceDisableMaintenanceInDb() {
  try {
    await SystemSettings.findOneAndUpdate(
      { key: 'maintenance_mode' },
      { value: false, updatedAt: new Date() },
      { upsert: true }
    );
    maintenanceState.isMaintenance = false;
    console.log('✅ 紧急重置：维护模式已从数据库强行关闭 (maintenance_mode: false)');
  } catch (err) {
    console.error('❌ [maintenanceMiddleware] 强制关闭维护模式失败:', err.message);
    maintenanceState.isMaintenance = false;
  }
}

// 手动更新内存状态
function setMaintenanceState(newState) {
  maintenanceState = {
    ...maintenanceState,
    ...newState
  };
}

// 清除缓存并重新同步
function clearMaintenanceCache() {
  syncMaintenanceFromDb().catch(() => {});
}

// 获取当前内存维护状态
function getMaintenanceState() {
  return maintenanceState;
}

const maintenanceMiddleware = (req, res, next) => {
  // 1. 白名单放行路径 (包含放行所有登录/鉴权接口、Google 登录与通行码验证接口，供管理员输入凭据解锁)
  const whitelist = [
    '/health',
    '/test',
    '/auth/login',
    '/auth/register',
    '/auth/google',
    '/auth/me',
    '/auth/logout',
    '/auth/firebase',
    '/auth/send-captcha',
    '/auth/send-verification-code',
    '/auth/verify-invite',
    '/auth/maintenance-passcode',
    '/admin/maintenance/status',
    '/admin/maintenance/toggle',
    '/admin/maintenance/passcode',
    '/admin/maintenance/exempt-admin',
    '/admin/maintenance/check-schedules'
  ];

  const reqPath = req.path || '';
  const originalUrl = req.originalUrl || '';
  const fullPath = (req.baseUrl || '') + reqPath;

  const isWhitelisted = whitelist.some(p => {
    return reqPath.startsWith(p) ||
           originalUrl.startsWith(p) ||
           fullPath.startsWith(p) ||
           reqPath.startsWith(`/api${p}`) ||
           originalUrl.startsWith(`/api${p}`) ||
           fullPath.startsWith(`/api${p}`);
  });

  if (isWhitelisted) {
    return next();
  }

  // 2. 纯内存状态校验（无 DB 异步 IO）
  if (!maintenanceState.isMaintenance) {
    return next();
  }

  // 3. 校验管理员/特权用户/24h通行码豁免
  const bypassToken = req.headers['x-maintenance-bypass-token'] || req.headers['x-bypass-token'] || req.headers['maintenance_bypass_token'];
  const authHeader = req.headers.authorization;
  const secret = process.env.JWT_SECRET || 'fallback-secret-for-dev';

  // 优先校验通行码专用 Bypass Token
  if (bypassToken) {
    try {
      const decoded = jwt.verify(bypassToken, secret);
      if (decoded && (decoded.type === 'maintenance_bypass' || decoded.maintenanceBypass || ['admin', 'super_admin', 'owner'].includes(decoded.role))) {
        return next();
      }
    } catch (e) {
      // bypassToken 无效或已过期
    }
  }

  // 校验登录用户 Bearer Token 角色与 bypass 标记
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.substring(7);
    try {
      const decoded = jwt.verify(token, secret);
      const role = decoded.role;
      if (['admin', 'super_admin', 'owner'].includes(role) || decoded.maintenanceBypass || decoded.type === 'maintenance_bypass') {
        return next();
      }
    } catch (e) {
      // token 校验失败或过期
    }
  }

  // 4. 普通用户或未登录用户触发 503 维护模式拦截
  console.warn(`🚨 [Maintenance 503 拦截] 路径: ${req.path} (Original: ${req.originalUrl}), 原因: 系统处于维护模式`);
  return res.status(503).json({
    error: maintenanceState.message,
    code: 'MAINTENANCE_MODE',
    isMaintenance: true,
    message: maintenanceState.message,
    endTime: maintenanceState.endTime
  });
};

module.exports = {
  maintenanceMiddleware,
  syncMaintenanceFromDb,
  forceDisableMaintenanceInDb,
  setMaintenanceState,
  clearMaintenanceCache,
  getMaintenanceState
};
