// server/src/models/NovelAnticipation.js
const mongoose = require('mongoose');

const novelAnticipationSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  personaId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Persona',
    required: true
  },
  title: {
    type: String,
    required: true,
    maxlength: 100
  },
  description: {
    type: String,
    required: true,
    maxlength: 1000
  },
  tags: {
    type: [String],
    default: []
  },
  votes: {
    type: Number,
    default: 1
  },
  votedBy: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }]
}, {
  timestamps: true
});

novelAnticipationSchema.index({ createdAt: -1 });
novelAnticipationSchema.index({ votes: -1 });

module.exports = mongoose.model('NovelAnticipation', novelAnticipationSchema);
