const mongoose = require("mongoose");

const candidateFieldSchema = new mongoose.Schema({
  id: { type: String, required: true },
  name: { type: String, required: true },
  type: { type: String, required: true },
  required: { type: Boolean, default: false },
  fixed: { type: Boolean, default: false },
  options: { type: [String], default: [] },
});

const stageSchema = new mongoose.Schema({
  mode: {type:String,enum:["Phone","Video","In person"]},
  duration:{type:Number,min:5,max:240},
  sla:{type:Number,min:1,max:720},
  panel:String, prep:String, criteria:String, guide:{type:String,maxlength:4000},
  name: { type: String, },
  responsible: { type: String, default: "Recruiter" },
  mandatory: { type: Boolean, default: true },
});

const jobSchema = new mongoose.Schema(
  {
    CreatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    UpdatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    clientId: { type: mongoose.Schema.Types.ObjectId, ref: "Client" },
    title: { type: String, required: true },
    description: { type: String, required: true },
    department: { type: String },
    location: [{ name: String, tier: String }],
    employmentType: { type: String, default: "Full-time" },
    noOfPositions: { type: Number, default: 0 },
    status: { type: String, default: "Open" },

    keySkills: { type: [String], required: true },

    salary: {
      min: { type: String },
      max: { type: String },
      currency: { type: String, default: "USD" },
    },

    experience: {
      min: { type: String },
      max: { type: String },
      unit: { type: String, default: "years" },
    },

    industry: { type: String },
    functionalArea: { type: String },
    education: [String],
    requirements: { type: String, required: true },
    replacementFor:{type:mongoose.Schema.Types.ObjectId,select:false,unique:true,sparse:true},
    candidateCount: { type: Number, default: 0 },

    stages: { type: [stageSchema], required: true },
    screeningQuestions: [String],
    screeningRules: [mongoose.Schema.Types.Mixed],
    reviewGuide: { type: [String], select:false },
    priority: {type:String,enum:['Low','Medium','High','Critical'],default:'Medium'},
    closureDate: Date,
    escalationHours: Object,
    screeningGuidelines: String,
    teamMembers: [String],

    assignedRecruiters: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }], required: true },
    assignedMentors: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }], default: [] },
    leadRecruiter: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    mentorAssignments: { type: Map, of: new mongoose.Schema({
      mentorId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
      assignedRecruiters: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
      leadRecruiter: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    }, { _id: false }), default: {} },

    candidateFields: [candidateFieldSchema],
    communicationTemplates: { type: [new mongoose.Schema({
      channel: { type: String, enum: ["EMAIL", "WHATSAPP"], required: true },
      sequenceName: { type: String, default: 'Default', trim: true, maxlength: 100 },
      label: { type: String, required: true, trim: true },
      subject: { type: String, default: "" },
      body: { type: String, required: true, trim: true },
    })], default: [], validate: { validator: templates => templates.filter(template => template.channel === "WHATSAPP").length <= 5 && templates.filter(template => template.channel === 'EMAIL').every(template => templates.filter(other => other.channel === 'EMAIL' && String(other.sequenceName || 'Default').trim().toLowerCase() === String(template.sequenceName || 'Default').trim().toLowerCase()).length <= 5), message: "Up to five emails per named sequence and five WhatsApp templates per requirement are allowed" } },
    jdFile: { type: String }, // Path or URL to the uploaded Job Description document
    jdFileName: { type: String }, // Original file name of the Job Description document
  },
  { timestamps: true }
);


module.exports = mongoose.model("Job", jobSchema);
