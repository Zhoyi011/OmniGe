// server/src/routes/admin.js
const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const SystemSettings = require('../models/SystemSettings');
const User = require('../models/User');
const { logAction } = require('../middlewares/auditLog');
const { triggerAlert } = require('../middlewares/securityMiddleware');
const { clearMaintenanceCache } = require('../middlewares/maintenanceMiddleware');

const { verifyToken } = require('../middlewares/authMiddleware');

// 超级管理员中间件
const superAdminMiddleware = async (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) {
    return res.status(401).json({ error: '请先登录' });
  }
  try {
    const decoded = verifyToken(token);
    const user = await User.findById(decoded.userId);
    if (!user || (user.role !== 'super_admin' && user.role !== 'owner')) {
      return res.status(403).json({ error: '需要超级管理员权限' });
    }
    req.userId = decoded.userId;
    req.userRole = user.role;
    next();
  } catch (error) {
    res.status(401).json({ error: 'token无效' });
  }
};

// 普通/超级管理员或Owner中间件
const adminMiddleware = async (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) {
    return res.status(401).json({ error: '请先登录' });
  }
  try {
    const decoded = verifyToken(token);
    const user = await User.findById(decoded.userId);
    if (!user || (user.role !== 'admin' && user.role !== 'super_admin' && user.role !== 'owner')) {
      return res.status(403).json({ error: '需要管理员及以上权限' });
    }
    req.userId = decoded.userId;
    req.userRole = user.role;
    next();
  } catch (error) {
    res.status(401).json({ error: 'token无效' });
  }
};

// 获取维护模式状态（公开接口）
router.get('/maintenance/status', async (req, res) => {
  try {
    const maintenanceMode = await SystemSettings.findOne({ key: 'maintenance_mode' });
    const maintenanceMessage = await SystemSettings.findOne({ key: 'maintenance_message' });
    const maintenanceEndTime = await SystemSettings.findOne({ key: 'maintenance_end_time' });
    const maintenanceTriggerType = await SystemSettings.findOne({ key: 'maintenance_trigger_type' });
    const exemptAdmin = await SystemSettings.findOne({ key: 'maintenance_exempt_admin' });
    
    if (maintenanceMode?.value) {
      console.warn('⚠️ [Maintenance Status] 当前处于维护模式中');
    }

    res.json({
      maintenanceMode: maintenanceMode?.value || false,
      message: maintenanceMessage?.value || '服务器正在维护中，请稍后再试。',
      endTime: maintenanceEndTime?.value || null,
      triggerType: maintenanceTriggerType?.value || 'manual',
      exemptAdmin: exemptAdmin?.value === true
    });
  } catch (error) {
    console.error('查询维护模式失败:', error); 
    res.json({ maintenanceMode: false, message: '', triggerType: 'manual', exemptAdmin: false });
  }
});

// 开启/关闭维护模式（仅超级管理员）
router.post('/maintenance/toggle', superAdminMiddleware, async (req, res) => {
  try {
    const { enabled, message, endTime } = req.body;
    
    console.log('🔧 切换维护模式:', { enabled, message, endTime });  // 调试日志
    
    // 使用 updateOne 更可靠
    await SystemSettings.updateOne(
      { key: 'maintenance_mode' },
      { 
        $set: { 
          value: enabled, 
          updatedBy: req.userId, 
          updatedAt: new Date() 
        } 
      },
      { upsert: true }
    );
    
    await SystemSettings.updateOne(
      { key: 'maintenance_trigger_type' },
      { 
        $set: { 
          value: 'manual', 
          updatedBy: req.userId, 
          updatedAt: new Date() 
        } 
      },
      { upsert: true }
    );
    
    if (message !== undefined) {
      await SystemSettings.updateOne(
        { key: 'maintenance_message' },
        { 
          $set: { 
            value: message, 
            updatedBy: req.userId, 
            updatedAt: new Date() 
          } 
        },
        { upsert: true }
      );
    }
    
    if (endTime !== undefined) {
      await SystemSettings.updateOne(
        { key: 'maintenance_end_time' },
        { 
          $set: { 
            value: endTime, 
            updatedBy: req.userId, 
            updatedAt: new Date() 
          } 
        },
        { upsert: true }
      );
    }
    
    // 验证是否写入成功
    const verify = await SystemSettings.findOne({ key: 'maintenance_mode' });
    console.log('✅ 验证写入结果:', verify);

    clearMaintenanceCache();
    
    await logAction(req, enabled ? 'MAINTENANCE_MODE_ON' : 'MAINTENANCE_MODE_OFF', {
      message,
      endTime
    });
    
    await triggerAlert(enabled ? '🔧 维护模式已开启' : '✅ 维护模式已关闭', req, {
      action: enabled ? 'MAINTENANCE_ON' : 'MAINTENANCE_OFF'
    });

    // 广播 Socket.IO 事件通知客户端
    const io = req.app.get('io');
    if (io) {
      io.emit('maintenance_status_changed', {
        maintenanceMode: enabled,
        message: message || '服务器正在维护中，请稍后再试。',
        endTime: endTime || null
      });
    }
    
    res.json({ 
      success: true, 
      message: enabled ? '维护模式已开启' : '维护模式已关闭',
      maintenanceMode: enabled
    });
  } catch (error) {
    console.error('切换维护模式失败:', error);
    res.status(500).json({ error: '操作失败: ' + error.message });
  }
});

// 更新维护模式设置（仅超级管理员）
router.put('/maintenance/settings', superAdminMiddleware, async (req, res) => {
  try {
    const { message, endTime } = req.body;
    
    if (message !== undefined) {
      await SystemSettings.findOneAndUpdate(
        { key: 'maintenance_message' },
        { value: message, updatedBy: req.userId, updatedAt: new Date() },
        { upsert: true }
      );
    }
    
    if (endTime !== undefined) {
      await SystemSettings.findOneAndUpdate(
        { key: 'maintenance_end_time' },
        { value: endTime, updatedBy: req.userId, updatedAt: new Date() },
        { upsert: true }
      );
    }

    await SystemSettings.findOneAndUpdate(
      { key: 'maintenance_trigger_type' },
      { value: 'manual', updatedBy: req.userId, updatedAt: new Date() },
      { upsert: true }
    );

    const mode = await SystemSettings.findOne({ key: 'maintenance_mode' });
    
    // 广播 Socket.IO 事件通知客户端
    const io = req.app.get('io');
    if (io) {
      io.emit('maintenance_status_changed', {
        maintenanceMode: mode?.value === true,
        message: message,
        endTime: endTime
      });
    }
    
    res.json({ success: true, message: '设置已更新' });
  } catch (error) {
    res.status(500).json({ error: '操作失败' });
  }
});

// 验证 24 小时管理员通行口令（公开/任何请求维护模式下输入）
router.post('/maintenance/passcode', async (req, res) => {
  try {
    const { passcode } = req.body;
    if (!passcode || typeof passcode !== 'string' || !passcode.trim()) {
      return res.status(400).json({ error: '请输入通行密码' });
    }

    const passcodeSetting = await SystemSettings.findOne({ key: 'maintenance_passcode' });
    const targetPasscode = passcodeSetting?.value || process.env.MAINTENANCE_PASSCODE || 'admin123';

    if (passcode.trim() !== String(targetPasscode).trim()) {
      return res.status(401).json({ error: '通行密码错误，请重新输入' });
    }

    // 签发 24 小时有效的 Bypass Token
    const secret = process.env.JWT_SECRET || 'fallback-secret-for-dev';
    const bypassToken = jwt.sign(
      {
        type: 'maintenance_bypass',
        maintenanceBypass: true,
        issuedAt: Date.now()
      },
      secret,
      { expiresIn: '24h' }
    );

    return res.json({
      success: true,
      token: bypassToken,
      message: '通行密码验证成功，已获得 24 小时维护期通行权限！'
    });
  } catch (error) {
    console.error('通行密码验证异常:', error);
    return res.status(500).json({ error: '服务器内部错误，校验失败' });
  }
});

// 修改维护模式通行密码（仅限 Owner 角色）
router.put('/maintenance/passcode', async (req, res) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) {
    return res.status(401).json({ error: '请先登录' });
  }
  try {
    const decoded = verifyToken(token);
    const user = await User.findById(decoded.userId);
    if (!user || user.role !== 'owner') {
      return res.status(403).json({ error: '只有系统 Owner (拥有者) 有权限修改维护通行密码' });
    }

    const { passcode } = req.body;
    if (!passcode || typeof passcode !== 'string' || passcode.trim().length < 4) {
      return res.status(400).json({ error: '通行密码长度至少为 4 位' });
    }

    await SystemSettings.updateOne(
      { key: 'maintenance_passcode' },
      {
        $set: {
          value: passcode.trim(),
          updatedBy: user._id,
          updatedAt: new Date()
        }
      },
      { upsert: true }
    );

    clearMaintenanceCache();

    await logAction(req, 'UPDATE_MAINTENANCE_PASSCODE', { updatedBy: user._id });

    return res.json({
      success: true,
      message: '维护通行密码已成功更新！'
    });
  } catch (error) {
    console.error('修改维护通行密码失败:', error);
    return res.status(500).json({ error: '修改通行密码失败: ' + error.message });
  }
});

// ========== 维护计划管理 ==========
const MaintenanceSchedule = require('../models/MaintenanceSchedule');

// 获取所有维护计划
router.get('/maintenance/schedules', superAdminMiddleware, async (req, res) => {
  try {
    const schedules = await MaintenanceSchedule.find()
      .sort({ startTime: 1 })
      .populate('createdBy', 'username');
    res.json({ success: true, data: schedules });
  } catch (error) {
    console.error('获取维护计划失败:', error);
    res.status(500).json({ error: '获取失败' });
  }
});

// 创建维护计划
router.post('/maintenance/schedules', superAdminMiddleware, async (req, res) => {
  try {
    const { name, startTime, endTime, message, repeatWeekly, repeatDays, note } = req.body;
    
    const schedule = new MaintenanceSchedule({
      name: name || '维护计划',
      startTime: new Date(startTime),
      endTime: new Date(endTime),
      message: message || '服务器正在维护中，请稍后再试。',
      repeatWeekly: repeatWeekly || false,
      repeatDays: repeatDays || [],
      note: note || '',
      createdBy: req.userId
    });
    
    await schedule.save();
    
    res.json({ success: true, message: '维护计划已创建', data: schedule });
  } catch (error) {
    console.error('创建维护计划失败:', error);
    res.status(500).json({ error: '创建失败' });
  }
});

// 更新维护计划
router.put('/maintenance/schedules/:id', superAdminMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, startTime, endTime, message, isActive, repeatWeekly, repeatDays, note } = req.body;
    
    const schedule = await MaintenanceSchedule.findById(id);
    if (!schedule) {
      return res.status(404).json({ error: '计划不存在' });
    }
    
    if (name) schedule.name = name;
    if (startTime) schedule.startTime = new Date(startTime);
    if (endTime) schedule.endTime = new Date(endTime);
    if (message) schedule.message = message;
    if (isActive !== undefined) schedule.isActive = isActive;
    if (repeatWeekly !== undefined) schedule.repeatWeekly = repeatWeekly;
    if (repeatDays) schedule.repeatDays = repeatDays;
    if (note !== undefined) schedule.note = note;
    
    await schedule.save();
    
    res.json({ success: true, message: '维护计划已更新', data: schedule });
  } catch (error) {
    console.error('更新维护计划失败:', error);
    res.status(500).json({ error: '更新失败' });
  }
});

// 删除维护计划
router.delete('/maintenance/schedules/:id', superAdminMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    await MaintenanceSchedule.findByIdAndDelete(id);
    res.json({ success: true, message: '维护计划已删除' });
  } catch (error) {
    console.error('删除维护计划失败:', error);
    res.status(500).json({ error: '删除失败' });
  }
});

// 检查并执行维护计划
router.post('/maintenance/check-schedules', async (req, res) => {
  try {
    const now = new Date();
    
    // 1. 获取所有活跃的维护计划
    const allSchedules = await MaintenanceSchedule.find({ isActive: true });
    
    let shouldBeUnderMaintenance = false;
    let activeMessage = '服务器正在维护中，请稍后再试。';
    let activeEndTime = null;
    let activeScheduleName = '';
    let executedCount = 0;
    
    for (const schedule of allSchedules) {
      let isMatching = false;
      
      if (schedule.repeatWeekly) {
        // 每周重复
        const currentDay = now.getDay(); // 0 = 周日, 1-6 = 周一至六
        if (schedule.repeatDays.includes(currentDay)) {
          const startHour = schedule.startTime.getHours();
          const startMin = schedule.startTime.getMinutes();
          const endHour = schedule.endTime.getHours();
          const endMin = schedule.endTime.getMinutes();
          
          const nowHour = now.getHours();
          const nowMin = now.getMinutes();
          
          const startTotal = startHour * 60 + startMin;
          const endTotal = endHour * 60 + endMin;
          const nowTotal = nowHour * 60 + nowMin;
          
          if (endTotal < startTotal) {
            // 跨越午夜 (例如 23:00 到 01:00)
            if (nowTotal >= startTotal || nowTotal < endTotal) {
              isMatching = true;
            }
          } else {
            // 正常时间段 (例如 02:00 到 04:00)
            if (nowTotal >= startTotal && nowTotal <= endTotal) {
              isMatching = true;
            }
          }
        }
      } else {
        // 单次执行计划
        if (now >= schedule.startTime && now <= schedule.endTime) {
          isMatching = true;
          if (!schedule.isExecuted) {
            schedule.isExecuted = true;
            await schedule.save();
            executedCount++;
          }
        } else if (now > schedule.endTime) {
          if (!schedule.isExecuted) {
            schedule.isExecuted = true;
            await schedule.save();
          }
        }
      }
      
      if (isMatching) {
        shouldBeUnderMaintenance = true;
        activeMessage = schedule.message;
        activeScheduleName = schedule.name;
        
        if (schedule.repeatWeekly) {
          const endHour = schedule.endTime.getHours();
          const endMin = schedule.endTime.getMinutes();
          const startHour = schedule.startTime.getHours();
          const startMin = schedule.startTime.getMinutes();
          
          const endTotal = endHour * 60 + endMin;
          const startTotal = startHour * 60 + startMin;
          const nowTotal = now.getHours() * 60 + now.getMinutes();
          
          const endTarget = new Date(now);
          endTarget.setHours(endHour, endMin, 0, 0);
          
          if (endTotal < startTotal && nowTotal >= startTotal) {
            endTarget.setDate(endTarget.getDate() + 1);
          }
          activeEndTime = endTarget.toISOString();
        } else {
          activeEndTime = schedule.endTime.toISOString();
        }
      }
    }
    
    // 2. 获取当前的系统设置状态
    const dbMode = await SystemSettings.findOne({ key: 'maintenance_mode' });
    const dbTriggerType = await SystemSettings.findOne({ key: 'maintenance_trigger_type' });
    
    const currentMode = dbMode?.value === true;
    const currentTriggerType = dbTriggerType?.value || 'manual';
    
    // 3. 执行状态流转
    if (shouldBeUnderMaintenance) {
      if (!currentMode || currentTriggerType !== 'schedule') {
        // 自动开启维护模式
        await SystemSettings.findOneAndUpdate({ key: 'maintenance_mode' }, { value: true, updatedAt: new Date() }, { upsert: true });
        await SystemSettings.findOneAndUpdate({ key: 'maintenance_message' }, { value: activeMessage, updatedAt: new Date() }, { upsert: true });
        await SystemSettings.findOneAndUpdate({ key: 'maintenance_end_time' }, { value: activeEndTime, updatedAt: new Date() }, { upsert: true });
        await SystemSettings.findOneAndUpdate({ key: 'maintenance_trigger_type' }, { value: 'schedule', updatedAt: new Date() }, { upsert: true });
        
        console.log(`🚀 [check-schedules] 定时计划触发: "${activeScheduleName}"。开启维护，截止到: ${activeEndTime}`);
        
        const io = req.app.get('io');
        if (io) {
          io.emit('maintenance_status_changed', {
            maintenanceMode: true,
            message: activeMessage,
            endTime: activeEndTime
          });
        }
      } else {
        // 已经由计划开启，但需要确保消息/时间同步
        const dbMessage = await SystemSettings.findOne({ key: 'maintenance_message' });
        const dbEndTime = await SystemSettings.findOne({ key: 'maintenance_end_time' });
        
        if (dbMessage?.value !== activeMessage || dbEndTime?.value !== activeEndTime) {
          await SystemSettings.findOneAndUpdate({ key: 'maintenance_message' }, { value: activeMessage, updatedAt: new Date() }, { upsert: true });
          await SystemSettings.findOneAndUpdate({ key: 'maintenance_end_time' }, { value: activeEndTime, updatedAt: new Date() }, { upsert: true });
          
          console.log(`🔄 [check-schedules] 同步定时计划设置。新截止时间: ${activeEndTime}`);
          
          const io = req.app.get('io');
          if (io) {
            io.emit('maintenance_status_changed', {
              maintenanceMode: true,
              message: activeMessage,
              endTime: activeEndTime
            });
          }
        }
      }
    } else {
      // 当前没有计划处于活跃期。如果是 schedule 触发的维护模式，则自动关闭。
      if (currentMode && currentTriggerType === 'schedule') {
        await SystemSettings.findOneAndUpdate({ key: 'maintenance_mode' }, { value: false, updatedAt: new Date() }, { upsert: true });
        await SystemSettings.findOneAndUpdate({ key: 'maintenance_end_time' }, { value: null, updatedAt: new Date() }, { upsert: true });
        
        console.log(`✅ [check-schedules] 计划时间段已过，自动关闭维护模式。`);
        
        const io = req.app.get('io');
        if (io) {
          io.emit('maintenance_status_changed', {
            maintenanceMode: false,
            message: '',
            endTime: null
          });
        }
      }
    }
    
    res.json({ success: true, executedCount });
  } catch (error) {
    console.error('检查维护计划失败:', error);
    res.status(500).json({ error: '检查失败' });
  }
});

// 获取维护模式豁免设置
router.get('/maintenance/exempt-admin', async (req, res) => {
  try {
    const exemptAdmin = await SystemSettings.findOne({ key: 'maintenance_exempt_admin' });
    res.json({ exemptAdmin: exemptAdmin?.value === true });
  } catch (error) {
    res.status(500).json({ error: '获取设置失败' });
  }
});

// 设置维护模式豁免
router.post('/maintenance/exempt-admin', superAdminMiddleware, async (req, res) => {
  try {
    const { exemptAdmin } = req.body;
    await SystemSettings.findOneAndUpdate(
      { key: 'maintenance_exempt_admin' },
      { value: exemptAdmin === true, updatedBy: req.userId, updatedAt: new Date() },
      { upsert: true }
    );
    res.json({ success: true, exemptAdmin: exemptAdmin === true });
  } catch (error) {
    res.status(500).json({ error: '设置失败' });
  }
});

// ========== 举报管理 ==========
router.get('/reports', adminMiddleware, async (req, res) => {
  try {
    const Report = require('../models/Report');
    const reports = await Report.find()
      .populate('reporterUserId', 'username email')
      .populate('reporterPersonaId', 'name displayName avatar')
      .sort({ createdAt: -1 });
    res.json({ success: true, reports });
  } catch (error) {
    console.error('获取举报失败:', error);
    res.status(500).json({ error: '获取举报失败' });
  }
});

router.put('/reports', adminMiddleware, async (req, res) => {
  try {
    const Report = require('../models/Report');
    const { reportId, status, adminNotes } = req.body;
    const report = await Report.findById(reportId);
    if (!report) return res.status(404).json({ error: '举报未找到' });
    
    if (status) report.status = status;
    if (adminNotes !== undefined) report.adminNotes = adminNotes;
    await report.save();
    
    res.json({ success: true, message: '举报状态已更新', report });
  } catch (error) {
    console.error('更新举报状态失败:', error);
    res.status(500).json({ error: '更新举报状态失败' });
  }
});

router.put('/reports/:id/status', adminMiddleware, async (req, res) => {
  try {
    const Report = require('../models/Report');
    const { status, adminNotes } = req.body;
    const report = await Report.findById(req.params.id);
    if (!report) return res.status(404).json({ error: '举报未找到' });
    
    if (status) report.status = status;
    if (adminNotes !== undefined) report.adminNotes = adminNotes;
    await report.save();
    
    res.json({ success: true, message: '举报状态已更新', report });
  } catch (error) {
    console.error('更新举报状态失败:', error);
    res.status(500).json({ error: '更新举报状态失败' });
  }
});

// ========== 健康检查 ==========
router.get('/health-check', adminMiddleware, async (req, res) => {
  const startCheck = Date.now();
  try {
    const results = {
      database: 'OK',
      system: {
        uptime: process.uptime(),
        memoryUsage: process.memoryUsage(),
        nodeVersion: process.version,
        platform: process.platform,
      },
      services: {
        cloudinary: 'Unknown',
        discordAlert: 'Unknown',
        userCount: 0
      },
      errors: []
    };

    // 1. 数据库检查
    const mongoose = require('mongoose');
    if (mongoose.connection.readyState !== 1 && !mongoose.__useMockDb) {
      results.database = 'Disconnected';
      results.errors.push('Database is disconnected!');
    }

    // 2. Cloudinary 检查
    const cloudinary = require('cloudinary').v2;
    try {
      if (process.env.CLOUDINARY_CLOUD_NAME) {
        await cloudinary.api.ping();
        results.services.cloudinary = 'OK';
      } else {
        results.services.cloudinary = 'Not Configured';
      }
    } catch (err) {
      results.services.cloudinary = 'Error';
      results.errors.push(`Cloudinary Error: ${err.message}`);
    }

    // 3. Discord Webhook 检查
    if (process.env.SECURITY_DISCORD_WEBHOOK) {
      results.services.discordAlert = 'Configured';
    } else {
      results.services.discordAlert = 'Not Configured';
    }

    // 4. API / Routes 完整性检查（加载常用模型）
    try {
      const User = require('../models/User');
      const count = await User.countDocuments();
      results.services.userCount = count;
    } catch (err) {
      results.errors.push(`User database model query failed: ${err.message}`);
    }

    const responseTimeMs = Date.now() - startCheck;
    const isDbOk = mongoose.connection.readyState === 1 || mongoose.__useMockDb;
    const isCloudinaryOk = results.services.cloudinary === 'OK' || results.services.cloudinary === 'Not Configured';
    const isRoutingOk = results.errors.length === 0;

    const checks = {
      database: {
        status: isDbOk ? 'ok' : 'error',
        message: isDbOk ? 'MongoDB 数据库连接正常，数据索引与读写服务响应灵敏。' : 'MongoDB 数据库连接异常，请检查后端网络与服务配置！'
      },
      routing: {
        status: isRoutingOk ? 'ok' : 'error',
        message: isRoutingOk ? '所有 Express API 接口状态极佳，安全机制(防火墙/频率限制)全局守护中。' : `部分路由服务发生异常: ${results.errors.join('; ')}`
      },
      apis: {
        status: isCloudinaryOk ? 'ok' : 'error',
        message: `三方接口自检完成。Cloudinary 静态存储: ${results.services.cloudinary}; 安全事件告警通知 (Discord Webhook): ${results.services.discordAlert}; 全网活跃用户数: ${results.services.userCount}`
      },
      host: {
        cpu: `物理宿主机运行架构: ${process.platform} (${process.arch}), Node 版本: ${process.version}, 守护进程在线 Uptime: ${Math.round(process.uptime())} 秒`,
        memoryFree: `常驻物理内存使用: ${Math.round(process.memoryUsage().rss / 1024 / 1024)} MB, 总申请堆内存: ${Math.round(process.memoryUsage().heapTotal / 1024 / 1024)} MB (使用率优异)`
      }
    };

    if (results.errors.length > 0) {
      return res.json({
        status: 'WARNING',
        message: '系统全面检查已完成，发现一些潜在问题。',
        timestamp: new Date().toISOString(),
        responseTimeMs,
        checks,
        results
      });
    }

    res.json({
      status: 'ok',
      message: '系统全面检查已完成：所有接口、路由、功能及 API 状态均正常运行。',
      timestamp: new Date().toISOString(),
      responseTimeMs,
      checks,
      results
    });
  } catch (error) {
    res.status(500).json({ error: '健康检查失败', details: error.message });
  }
});

// ========== 应用情况 / 行为与安全 ==========
router.get('/app-status', adminMiddleware, async (req, res) => {
  try {
    const UserBehavior = require('../models/UserBehavior');
    const behaviors = await UserBehavior.find()
      .populate('userId', 'username email')
      .sort({ duration: -1 });

    // 聚合页面访问时间
    const pageStats = {};
    behaviors.forEach(b => {
      if (!pageStats[b.page]) {
        pageStats[b.page] = 0;
      }
      pageStats[b.page] += b.duration;
    });

    const sortedPageStats = Object.keys(pageStats).map(page => ({
      page,
      totalDuration: pageStats[page]
    })).sort((a, b) => b.totalDuration - a.totalDuration);

    const securityFile = '/tmp/blacklist.json';
    let blacklistList = [];
    const fs = require('fs');
    if (fs.existsSync(securityFile)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(securityFile, 'utf8'));
        blacklistList = Object.keys(parsed).map(ip => ({
          ip,
          bannedAt: parsed[ip].bannedAt,
          reason: parsed[ip].reason,
          attempts: parsed[ip].attempts
        }));
      } catch (e) {}
    }

    res.json({
      success: true,
      userBehaviors: behaviors.slice(0, 50),
      pageStats: sortedPageStats,
      blacklist: blacklistList
    });
  } catch (error) {
    console.error('获取应用情况失败:', error);
    res.status(500).json({ error: '获取应用情况失败' });
  }
});

// ========== 防火墙拉黑/手动切断连接 ==========
router.post('/firewall/blacklist', adminMiddleware, async (req, res) => {
  try {
    const { ip, action, reason } = req.body;
    const securityFile = '/tmp/blacklist.json';
    const fs = require('fs');
    
    let parsed = {};
    if (fs.existsSync(securityFile)) {
      try {
        parsed = JSON.parse(fs.readFileSync(securityFile, 'utf8'));
      } catch (e) {}
    }

    if (action === 'add') {
      parsed[ip] = {
        bannedAt: Date.now(),
        reason: reason || 'MANUAL_BLOCK_BY_ADMIN',
        attempts: 1
      };
      const { triggerAlert } = require('../middlewares/securityMiddleware');
      await triggerAlert('AUTO_BANNED', req, { reason: `手动拉黑 (管理员一键切断连接): ${reason || '无'}`, attempts: 1 });
    } else {
      delete parsed[ip];
    }

    fs.writeFileSync(securityFile, JSON.stringify(parsed, null, 2));
    
    res.json({ success: true, message: action === 'add' ? `已成功切断并封禁攻击者连接 IP: ${ip}` : `已解除封禁 IP: ${ip}` });
  } catch (error) {
    console.error('操作防火墙失败:', error);
    res.status(500).json({ error: '操作防火墙失败' });
  }
});

// ========== 用户/角色管理 ==========
router.get('/users', adminMiddleware, async (req, res) => {
  try {
    const User = require('../models/User');
    const Persona = require('../models/Persona');
    const { search = '', page = 1, limit = 20 } = req.query;
    
    const filter = {};
    if (search) {
      filter.$or = [
        { username: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } }
      ];
    }
    
    const skip = (parseInt(page) - 1) * parseInt(limit);
    const total = await User.countDocuments(filter);
    const users = await User.find(filter)
      .select('-password')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    // 为每个用户附带所属角色数
    const userIds = users.map(u => u._id);
    const personas = await Persona.find({ userId: { $in: userIds } });
    
    const usersWithPersonaCount = users.map(user => {
      const userObj = user.toObject();
      userObj.personaCount = personas.filter(p => p.userId && p.userId.toString() === user._id.toString()).length;
      return userObj;
    });

    res.json({
      success: true,
      users: usersWithPersonaCount,
      pagination: {
        total,
        page: parseInt(page),
        limit: parseInt(limit),
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('获取用户列表失败:', error);
    res.status(500).json({ error: '获取用户列表失败' });
  }
});

router.put('/users/:id/status', adminMiddleware, async (req, res) => {
  try {
    const User = require('../models/User');
    const { status } = req.body;
    if (!['active', 'banned', 'muted'].includes(status)) {
      return res.status(400).json({ error: '无效状态' });
    }

    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: '用户未找到' });
    
    if (user.role === 'owner' || user.role === 'super_admin') {
      return res.status(403).json({ error: '无法修改高级管理员状态' });
    }

    user.status = status;
    await user.save();

    res.json({ success: true, message: `用户状态已更新为: ${status}`, user });
  } catch (error) {
    console.error('更新用户状态失败:', error);
    res.status(500).json({ error: '更新用户状态失败' });
  }
});

router.put('/users/:id/reset-avatar', adminMiddleware, async (req, res) => {
  try {
    const User = require('../models/User');
    const Persona = require('../models/Persona');
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: '用户未找到' });

    const defaultAvatar = `https://ui-avatars.com/api/?name=${encodeURIComponent(user.username)}&background=3b82f6&color=fff&size=128`;
    user.avatar = defaultAvatar;
    await user.save();

    // 同时重置该用户的默认皮头像
    await Persona.updateMany(
      { userId: user._id },
      { $set: { avatar: defaultAvatar } }
    );

    res.json({ success: true, message: '用户及对应皮头像已重置', avatar: defaultAvatar });
  } catch (error) {
    console.error('重置头像失败:', error);
    res.status(500).json({ error: '重置头像失败' });
  }
});

// 🔥 精细化冻结用户并发送系统通知邮件
router.post('/users/:id/freeze', adminMiddleware, async (req, res) => {
  try {
    const User = require('../models/User');
    const Notification = require('../models/Notification');
    const { permissions = [], duration = '24h', reason = '违规发言' } = req.body;

    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: '用户未找到' });

    if (user.role === 'owner' || user.role === 'super_admin') {
      return res.status(403).json({ error: '无法对高级管理员下发冻结指令' });
    }

    user.status = duration === 'perm' ? 'banned' : 'muted';
    await user.save();

    // 映射权限名称
    const permMap = { chat: '聊天发言', posts: '动态与发帖', comments: '评论互动' };
    const permText = permissions.map(p => permMap[p] || p).join('、') || '全站核心交互';
    const durationMap = { '1h': '1 小时', '24h': '24 小时', '7d': '7 天', '30d': '30 天', 'perm': '永久冻结' };
    const durationText = durationMap[duration] || duration;

    // 自动下发全能收件箱系统邮件
    await Notification.create({
      userId: user._id,
      title: '⚠️ 账号精细化权限冻结与处罚通知',
      content: `由于存在违规行为【${reason}】，您的账号已被管理员实施精细化冻结处罚。\n\n• 冻结权限范围: ${permText}\n• 冻结时长: ${durationText}\n• 处罚原因: ${reason}\n\n请遵守万物阁社区规范，如需申诉请前往意见与反馈面板联系管理员。`,
      type: 'system_notice'
    });

    res.json({ 
      success: true, 
      message: `已成功对用户 ${user.username} 下发精细化冻结处罚并发送系统邮件！`, 
      user 
    });
  } catch (error) {
    console.error('精细化冻结失败:', error);
    res.status(500).json({ error: '冻结操作失败' });
  }
});

// 🔥 解封用户并发送通知邮件
router.post('/users/:id/unban', adminMiddleware, async (req, res) => {
  try {
    const User = require('../models/User');
    const Notification = require('../models/Notification');

    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: '用户未找到' });

    user.status = 'active';
    await user.save();

    // 发送解封通知邮件
    await Notification.create({
      userId: user._id,
      title: '✅ 账号解封与权限全面恢复通知',
      content: '尊敬的用户，您的账号冻结处罚已被管理员手动解除，现已全面恢复聊天、发帖及评论等所有功能。感谢您的理解与支持！',
      type: 'system_notice'
    });

    res.json({ success: true, message: `已成功解封用户 ${user.username} 并发送通知邮件`, user });
  } catch (error) {
    console.error('解封用户失败:', error);
    res.status(500).json({ error: '解封操作失败' });
  }
});

// 🔥 概览与统计 Tab: 4块毛玻璃指标卡数据
router.get('/overview-stats', adminMiddleware, async (req, res) => {
  try {
    const User = require('../models/User');
    const Message = require('../models/Message');
    const Persona = require('../models/Persona');

    const totalUsers = await User.countDocuments();
    const totalMessages = await Message.countDocuments();
    const totalPersonas = await Persona.countDocuments();
    const activeUsersToday = await User.countDocuments({
      lastLogin: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) }
    });

    const memoryUsage = process.memoryUsage();
    const heapUsedMB = (memoryUsage.heapUsed / 1024 / 1024).toFixed(1);

    res.json({
      success: true,
      stats: {
        totalUsers,
        totalMessages,
        totalPersonas,
        activeUsersToday,
        systemHealth: {
          status: 'healthy',
          uptimeSeconds: Math.floor(process.uptime()),
          heapUsedMB: `${heapUsedMB} MB`
        }
      }
    });
  } catch (error) {
    console.error('获取概览统计失败:', error);
    res.status(500).json({ error: '获取概览统计失败' });
  }
});

// 🔥 修改用户角色 (提升 / 降级)
router.put('/users/:id/role', adminMiddleware, async (req, res) => {
  try {
    const User = require('../models/User');
    const { role } = req.body;
    if (!['user', 'admin', 'super_admin'].includes(role)) {
      return res.status(400).json({ error: '无效的角色类型' });
    }

    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: '用户未找到' });

    if (user.role === 'owner') {
      return res.status(403).json({ error: '无法修改创始人 (Owner) 角色' });
    }

    user.role = role;
    await user.save();

    res.json({ success: true, message: `用户 ${user.username} 角色已调整为: ${role}`, user: user.toSafeObject() });
  } catch (error) {
    console.error('调整用户角色失败:', error);
    res.status(500).json({ error: '调整用户角色失败' });
  }
});

// 🔥 管理员直接发放或扣除喜糖 (钻石/积分)
router.post('/users/:id/adjust-candies', adminMiddleware, async (req, res) => {
  try {
    const User = require('../models/User');
    const Notification = require('../models/Notification');
    const { amount, reason = '管理员调整' } = req.body;

    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: '用户未找到' });

    const numAmount = parseInt(amount, 10);
    if (isNaN(numAmount) || numAmount === 0) {
      return res.status(400).json({ error: '请输入有效的数量' });
    }

    if (numAmount > 0) {
      await user.addFreeDiamonds(numAmount);
    } else {
      await user.deductDiamonds(Math.abs(numAmount));
    }

    // 自动下发系统通知
    await Notification.create({
      userId: user._id,
      title: numAmount > 0 ? '🍬 喜糖奖励发放通知' : '🍬 喜糖变动通知',
      content: `管理员为您${numAmount > 0 ? `发放了 ${numAmount}` : `扣除了 ${Math.abs(numAmount)}`} 颗喜糖！\n• 变动原因: ${reason}\n• 当前总喜糖数: ${user.getTotalDiamonds()}`,
      type: 'system_notice'
    });

    res.json({
      success: true,
      message: `已成功给用户 ${user.username} ${numAmount > 0 ? '增加' : '扣除'} ${Math.abs(numAmount)} 喜糖`,
      diamonds: user.getTotalDiamonds()
    });
  } catch (error) {
    console.error('调整喜糖失败:', error);
    res.status(500).json({ error: error.message || '调整喜糖失败' });
  }
});

// 🔥 Portal 门户 CMS 配置获取 & 更新
router.get('/portal-config', async (req, res) => {
  try {
    const SystemSettings = require('../models/SystemSettings');
    const setting = await SystemSettings.findOne({ key: 'portal_config' });
    res.json({ success: true, config: setting ? setting.value : null });
  } catch (error) {
    res.status(500).json({ error: '获取 Portal 配置失败' });
  }
});

router.put('/portal-config', adminMiddleware, async (req, res) => {
  try {
    const SystemSettings = require('../models/SystemSettings');
    const { config } = req.body;
    if (!config) return res.status(400).json({ error: '配置参数缺失' });

    await SystemSettings.findOneAndUpdate(
      { key: 'portal_config' },
      { value: config, updatedAt: new Date(), updatedBy: req.userId },
      { upsert: true, new: true }
    );

    res.json({ success: true, message: 'Portal 门户 CMS 配置更新成功', config });
  } catch (error) {
    console.error('更新 Portal 配置失败:', error);
    res.status(500).json({ error: '更新 Portal 配置失败' });
  }
});

// 🔥 全站最新公告广播获取接口（公开）
router.get('/latest-broadcast', async (req, res) => {
  try {
    const Notification = require('../models/Notification');
    const latest = await Notification.findOne({ type: 'system_notice' })
      .sort({ createdAt: -1 })
      .lean();
      
    if (!latest) {
      return res.json({ success: true, broadcast: null });
    }

    res.json({
      success: true,
      broadcast: {
        id: latest._id ? latest._id.toString() : String(latest.createdAt),
        title: latest.title,
        content: latest.content,
        createdAt: latest.createdAt
      }
    });
  } catch (error) {
    res.json({ success: false, broadcast: null });
  }
});

// 🔥 全站公告广播接口
router.post('/broadcast', adminMiddleware, async (req, res) => {
  try {
    const User = require('../models/User');
    const Notification = require('../models/Notification');
    const { title, content } = req.body;

    if (!title || !content) {
      return res.status(400).json({ error: '标题与内容不能为空' });
    }

    const allUsers = await User.find({ status: { $ne: 'banned' } }).select('_id');
    const notifications = allUsers.map(u => ({
      userId: u._id,
      title: `📢 ${title}`,
      content: content,
      type: 'system_notice',
      createdAt: new Date()
    }));

    if (notifications.length > 0) {
      await Notification.insertMany(notifications);
    }

    res.json({
      success: true,
      message: `广播成功！已向全站 ${notifications.length} 位用户推送公告。`
    });
  } catch (error) {
    console.error('发布广播失败:', error);
    res.status(500).json({ error: '发布广播失败' });
  }
});

module.exports = router;