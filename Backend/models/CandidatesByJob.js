const mongoose = require("mongoose");

const candidateSchema = new mongoose.Schema(
  {
    jobId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Job",
      required: true,
    },
    UpdatedStatusBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    nextContactAt: Date,
    interviewConfirmedAt: Date,
    pipelineTags: [String],
    pipelineArchivedAt: Date,
    pipelineStageAt: Date,
    pipelineReopenedAt: Date,
    screening: [{ question: String, answer: String }],
    pipelineEvents: [{ action: String, actor: String, timestamp: { type: Date, default: Date.now } }],
    sourceCreatedAt: { type: Date },
    lineupApproval: {
      status: { type: String, enum: ['Pending', 'Approved', 'Rejected'], default: 'Pending' },
      reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      reviewedAt: Date,
    },
    contactSource: { type: String, enum: ['Shine', 'Naukri', 'LinkedIn', 'Other'], default: null },
    resumeUrl: String,
    linkedinUrl: String,
    portfolioUrl: String,
    notes: String,
    status: {
      type: String,
      enum: [
        "New",
        "Shortlisted",
        "Interviewed",
        "Selected",
        "Joined",
        "Rejected",
        "Dropped",
        "Hold",
        "Not responding",
      ],
      default: "New",
    },
    joiningDate: {
      type: Date,
    },
    rejectedBy: {
      type: String,
      enum: ["Client", "Mentor", "Manager", "Admin"],
      default: null,
    },
    rejectionReason: {
      type: String,
      default: null,
    },
    droppedBy: {
      type: String,
      enum: ["Client", "Mentor", "Manager", "Admin"],
      default: null,
    },
    dynamicFields: {
      type: Object,
      default: {},
    },
    offerLetter: {
      type: String, // Path to the uploaded offer letter
    },
    selectionDate: {
      type: Date,
    },
    expectedJoiningDate: {
      type: Date,
    },
    interviewStage: {
      type: String,
      default: null,
    },
    interviewStageHistory: [
      {
        stageName: {
          type: String,
          required: true,
        },
        status: {
          type: String,
          enum: ["Selected", "Rejected"],
          required: true,
        },
        notes: {
          type: String,
          default: "",
        },
        updatedBy: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
          required: true,
        },
        timestamp: {
          type: Date,
          default: Date.now,
        },
      },
    ],
    statusHistory: [
      {
        pipelineLabel: String,
        status: {
          type: String,
          required: true,
        },
        comment: {
          type: String,
          default: "",
        },
        joiningDate: {
          type: Date,
        },
        rejectionReason: {
          type: String,
        },
        updatedBy: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
          required: true,
        },
        timestamp: {
          type: Date,
          default: Date.now,
        },
      },
    ],
    comments: [
      {
        text: String,
        author: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
        },
        timestamp: {
          type: Date,
          default: Date.now,
        },
      },
    ],
  },
  { timestamps: true }
);

candidateSchema.index({jobId:1, createdBy:1, status:1});
module.exports = mongoose.model("CandidateByJob", candidateSchema);
