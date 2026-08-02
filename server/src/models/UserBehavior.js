const mongoose = require('mongoose');

const userBehaviorSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  page: { type: String, required: true }, // e.g., "/chat", "/feed", "/shop"
  duration: { type: Number, default: 0 }, // cumulative seconds spent
  lastActiveAt: { type: Date, default: Date.now }
});

userBehaviorSchema.index({ userId: 1, page: 1 }, { unique: true });

module.exports = mongoose.model('UserBehavior', userBehaviorSchema);
