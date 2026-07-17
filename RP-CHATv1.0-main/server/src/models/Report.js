const mongoose = require('mongoose');

const reportSchema = new mongoose.Schema({
  reporterUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  reporterPersonaId: { type: mongoose.Schema.Types.ObjectId, ref: 'Persona', required: true },
  targetType: { type: String, enum: ['room', 'persona', 'post', 'comment'], required: true },
  targetId: { type: mongoose.Schema.Types.ObjectId, required: true },
  targetName: { type: String, default: '' }, // Cache name for easy viewing
  reason: { type: String, required: true },
  description: { type: String, default: '' },
  status: { type: String, enum: ['pending', 'resolved', 'rejected'], default: 'pending' },
  adminNotes: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('Report', reportSchema);
