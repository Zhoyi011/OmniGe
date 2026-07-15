// server/src/routes/admin.js
const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const SystemSettings = require('../models/SystemSettings');
const User = require('../models/User');
const { logAction } = require('../middlewares/auditLog');
const { triggerAlert } = require('../middlewares/securityMiddleware');

// 超级管理员中间件
const superAdminMiddleware = async (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) {
    return res.status(401).json({ error: '请先登录' });
  }
  try {
    const secret = process.env.JWT_SECRET || 'fallback-secret-for-dev';
    const decoded = jwt.verify(token, secret);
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

// 获取维护模式状态（公开接口）
router.get('/maintenance/status', async (req, res) => {
  try {
    const maintenanceMode = await SystemSettings.findOne({ key: 'maintenance_mode' });
    const maintenanceMessage = await SystemSettings.findOne({ key: 'maintenance_message' });
    const maintenanceEndTime = await SystemSettings.findOne({ key: 'maintenance_end_time' });
    const maintenanceTriggerType = await SystemSettings.findOne({ key: 'maintenance_trigger_type' });
    const exemptAdmin = await SystemSettings.findOne({ key: 'maintenance_exempt_admin' });
    
    console.log('📊 查询维护模式:', maintenanceMode);
    console.log('📊 查询维护消息:', maintenanceMessage);
    console.log('📊 查询维护结束时间:', maintenanceEndTime);
    console.log('📊 查询维护触发源:', maintenanceTriggerType);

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

module.exports = router;