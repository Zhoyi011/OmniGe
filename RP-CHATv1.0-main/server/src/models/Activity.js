// server/src/models/Activity.js
const mongoose = require('mongoose');

const activitySchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  coverUrl: { type: String, default: '' },
  embedUrl: { type: String, required: true, trim: true },
  githubUrl: { type: String, default: '' },
  rewardDiamonds: { type: Number, default: 0, min: 0 },
  rewardFrameId: { type: mongoose.Schema.Types.ObjectId, ref: 'ShopItem', default: null },
  startTime: { type: Date, default: Date.now },
  endTime: { type: Date, required: true },
  isActive: { type: Boolean, default: true },
  maxClaimsPerUser: { type: Number, default: 1, min: 1 },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

activitySchema.pre('save', function(next) {
  this.updatedAt = Date.now();
  if (typeof next === 'function') next();
});

module.exports = mongoose.model('Activity', activitySchema);
