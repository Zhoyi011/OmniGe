// server/src/models/ActivityClaim.js
const mongoose = require('mongoose');

const activityClaimSchema = new mongoose.Schema({
  activityId: { type: mongoose.Schema.Types.ObjectId, ref: 'Activity', required: true, index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  personaId: { type: mongoose.Schema.Types.ObjectId, ref: 'Persona', default: null },
  claimedAt: { type: Date, default: Date.now },
  score: { type: Number, default: 0 }
});

activityClaimSchema.index({ activityId: 1, userId: 1 });

module.exports = mongoose.model('ActivityClaim', activityClaimSchema);
