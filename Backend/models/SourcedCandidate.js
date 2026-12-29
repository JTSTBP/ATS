const mongoose = require("mongoose");

const sourcedCandidateSchema = new mongoose.Schema(
  {
    recruiterId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    requirementId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Job",
      required: true,
    },
    status: { type: String, enum: ["Sourced", "Not interested", "Wrong number", "No answer", "Busy", "Lineup"], default: "Sourced" },
    resumeFileUrl: {
      type: String,
      default: null,
    },
    name: {
      type: String,
      default: null,
    },
    email: {
      type: String,
      default: null,
    },
    phoneNumber: {
      type: String,
      default: null,
    },
    education: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    skills: {
      type: [String],
      default: [],
    },
    experience: {
      type: String,
      default: null,
    },
    workHistory: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    location: {
      type: String,
      default: null,
    },
    designation: {
      type: String,
      default: null,
    },
    currentCompany: {
      type: String,
      default: null,
    },
    previousCompanies: {
      type: [String],
      default: [],
    },
    certifications: {
      type: [String],
      default: [],
    },
    consent: {type:String,enum:['Unknown','Agreed','Do not contact'],default:'Unknown'},
    consentAt:Date,
    consentBy:mongoose.Schema.Types.ObjectId,
    recruiterNotes: { type: String, maxlength: 2000 },
    screening: [{question:String,answer:String}],
    pipelineTags:[String],
    linkedinSentAt: Date,
    linkedinAcceptedAt: Date,
    linkedinSnoozedUntil: Date,
    linkedinStage: { type: String, enum: ['saved', 'waiting', 'accepted', 'messaged', 'completed'], default: 'waiting' },
    linkedinDueAt: Date,
    linkedinMessagedAt: Date,
    linkedinFollowedUpAt: Date,
    linkedinFinalFollowUpAt: Date,
    linkedinOutcome: { type: String, enum: ['replied', 'not_interested', 'completed'] },
    linkedinUpdatedAt: Date,
    linkedinUpdatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    linkedinProfile: {
      type: String,
      default: null,
    },
    currentSalary: String,
    preferredLocation: String,
    noticePeriod: {
      type: String,
      default: null,
    },
    expectedSalary: {
      type: String,
      default: null,
    },
    sourceType: {
      type: String,
      default: "Resume Upload",
    },
    contactSource: { type: String, enum: ['Shine', 'Naukri', 'LinkedIn', 'Other'], default: null },
    sourceIdentifier: {
      type: String,
      default: () => new mongoose.Types.ObjectId().toHexString()
    },
    additionalInfo: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    isDuplicate: {
      type: Boolean,
      default: false,
    },
    originalCandidateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SourcedCandidate",
      default: null,
    }
  },
  { timestamps: true }
);

sourcedCandidateSchema.index({ contactSource: 1, recruiterId: 1, linkedinStage: 1 });
module.exports = require('../config/sourcingModel')("SourcedCandidate", sourcedCandidateSchema);
