const mongoose = require('mongoose');

const feedbackSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  username: { type: String },
  type: { type: String, required: true, enum: ['bug', 'suggestion', 'complaint', 'other'], default: 'suggestion' },
  title: { type: String },
  content: { type: String, required: true },
  severity: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
  contact: { type: String },
  status: { type: String, enum: ['pending', 'processing', 'resolved', 'rejected'], default: 'pending' },
  adminNotes: { type: String },
  ip: { type: String },
  userAgent: { type: String },
  createdAt: { type: Date, default: Date.now }
});

feedbackSchema.index({ userId: 1, createdAt: -1 });
feedbackSchema.index({ type: 1, createdAt: -1 });
feedbackSchema.index({ createdAt: -1 });

module.exports = mongoose.model('Feedback', feedbackSchema);
