// server/src/models/SystemSettings.js
const mongoose = require('mongoose');

const systemSettingsSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  value: { type: mongoose.Schema.Types.Mixed, required: true },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  updatedAt: { type: Date, default: Date.now },
  description: { type: String }
});

// 默认设置
const defaultSettings = [
  { key: 'maintenance_mode', value: false, description: '维护模式开关' },
  { key: 'maintenance_message', value: '服务器正在维护中，请稍后再试。', description: '维护模式提示信息' },
  { key: 'maintenance_end_time', value: null, description: '预计维护结束时间' },
  { key: 'maintenance_exempt_admin', value: false, description: '管理员是否豁免维护模式（true=管理员不受影响，false=管理员受影响）' },
  { key: 'maintenance_trigger_type', value: 'manual', description: '触发类型（manual=手动，schedule=定时计划）' },
  { key: 'maintenance_passcode', value: process.env.MAINTENANCE_PASSCODE || 'admin123', description: '维护模式24小时管理员通行密码' }
];

systemSettingsSchema.statics.initDefaultSettings = async function() {
  for (const setting of defaultSettings) {
    await this.findOneAndUpdate(
      { key: setting.key },
      { $setOnInsert: setting },
      { upsert: true, new: true }
    );
  }
  // 紧急兜底：服务器启动时强制将维护模式关闭，保证接口通行
  await this.findOneAndUpdate(
    { key: 'maintenance_mode' },
    { value: false, updatedAt: new Date() },
    { upsert: true }
  );
  console.log('✅ 系统设置初始化完成 (维护模式已强制重置为 false)');
};

module.exports = mongoose.model('SystemSettings', systemSettingsSchema);