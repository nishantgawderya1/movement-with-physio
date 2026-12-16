'use strict';

const mongoose = require('mongoose');
const { Schema } = mongoose;

const exercise = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  sets: { type: Number, min: 1, max: 20 },
  reps: { type: Number, min: 1, max: 100 },
  instructions: { type: String, maxlength: 1000 },
}, { _id: false });

// Preserve what a therapist actually prescribed even if the library changes.
const assignment = new Schema({
  therapistId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  patientId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  exercises: { type: [exercise], required: true },
  schedule: {
    startDate: { type: Date, required: true },
    duration: { type: String, required: true },
    frequency: { type: String, required: true },
    timeOfDay: { type: String, required: true },
  },
  completedAt: { type: Date, default: null },
}, { timestamps: true, versionKey: false });

assignment.index({ patientId: 1, _id: -1 });
assignment.index({ therapistId: 1, _id: -1 });

module.exports = mongoose.model('Assignment', assignment);
