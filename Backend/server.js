const dotenv = require("dotenv");
const path = require("path");
dotenv.config({ path: path.join(__dirname, ".env") });

const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const userRoutes = require("./routes/Userroutes");
const authRoutes = require("./routes/Authroutes");
const leaveRoutes = require("./routes/Leavesroutes");
const jobRoutes = require("./routes/Jobroutes");
const CandidatesJob = require("./routes/CandidatesByJobroutes");

const sessionRoutes = require("./routes/Sessionroutes");
const activityRoutes = require("./routes/Activityroutes");
const clientRoutes = require("./routes/Clientroutes");
const invoiceRoutes = require("./routes/Invoiceroutes");
const expenseRoutes = require("./routes/Expenseroutes");
const attendanceRoutes = require("./routes/Attendanceroutes");
const returnInvoiceRoutes = require("./routes/ReturnInvoiceroutes");
const sourceCandidateRoutes = require("./routes/SourceCandidateRoutes");
const statementUploadRoutes = require("./routes/StatementUploadroutes");
const emailDiagnosticsRoutes = require("./routes/EmailDiagnosticsroutes");
const emailSequenceWebhookRoutes = require("./routes/EmailSequenceWebhookroutes");
const recruiterFollowupRoutes = require("./routes/RecruiterFollowuproutes");
const { startMonthlyAttendanceScheduler } = require("./schedulers/monthlyAttendanceScheduler");
const ceoDailyReportRoutes = require("./routes/CeoDailyReportroutes");
const { startCeoDailyReportScheduler } = require("./schedulers/ceoDailyReportScheduler");
const { startEmailSequenceWorker } = require("./services/emailSequenceWorker");

// Initialize Express app
const app = express();

const normalizeOrigin = (value) => {
  try {
    return new URL(value.trim()).origin;
  } catch {
    return "";
  }
};

const allowedOrigins = [
  ...(process.env.FRONTEND_URL || "").split(","),
  "http://localhost:5173",
].map(normalizeOrigin).filter(Boolean);

const corsOptions = {
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    console.error("CORS blocked origin:", origin);
    return callback(null, false);
  },
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "x-auth-token",
  ],
  optionsSuccessStatus: 204,
};

app.use(cors(corsOptions));

app.use(express.json());
app.use('/api/email-unsubscribe', require('./routes/EmailUnsubscriberoutes'));

app.use(
  "/uploads",
  express.static(path.join(__dirname, "uploads"))
);
// Backend Welcome Route
app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Welcome to ATS Backend API",
    status: "Running",
    timestamp: new Date().toISOString(),
  });
});

// ===== Routes =====
require("./services/businessAccess").install(app);
app.use("/api/users", userRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/leaves", leaveRoutes);
app.use("/api/payroll", require("./routes/Payrollroutes"));
app.use("/api/jobs", jobRoutes);
app.use("/api/CandidatesJob", CandidatesJob);
app.use("/api/recovery",require("./routes/Recovery"));
app.use("/api/pipeline", require("./routes/Pipeline"));

app.use("/api/clients", clientRoutes);
app.use("/api/sessions", sessionRoutes);
app.use("/api/activities", activityRoutes);
app.use("/api/invoices", invoiceRoutes);
app.use("/api/expenses", expenseRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/return-invoices", returnInvoiceRoutes);
app.use("/api/source-candidates", sourceCandidateRoutes);
app.use("/api/statements", statementUploadRoutes);
app.use("/api/email", emailDiagnosticsRoutes);
app.use("/api/microsoft-mail", require("./routes/MicrosoftMailroutes"));
app.use("/api/email-sequences", emailSequenceWebhookRoutes);
app.use("/api/recruiter/follow-ups", recruiterFollowupRoutes);
app.use('/api/recruiter/dashboard', require('./routes/RecruiterDashboardroutes'));
app.use('/api/team-dashboard', require('./routes/TeamDashboardroutes'));
app.use('/api/team-email', require('./routes/TeamEmailroutes'));
app.use('/api/email-replies', require('./routes/EmailReplyNotificationroutes'));
app.use("/api/ceo-daily-reports", ceoDailyReportRoutes);


// ===== MongoDB Connection & Server Start =====
mongoose.set('strictQuery', false);

const connectDB = async () => {
  try {
    if (!process.env.MONGO_URI) {
      throw new Error("MONGO_URI is not defined in environment variables. If you are deploying, make sure to add it to your platform's Environment Variables (Config Vars).");
    }

    console.log("⏳ Connecting to MongoDB...");
    const conn = await mongoose.connect(process.env.MONGO_URI, {
      serverSelectionTimeoutMS: 20000,
    });
    console.log(`✅ MongoDB Connected: ${conn.connection.host}`);
    
    const PORT = process.env.PORT || 5000;
    app.listen(PORT, "0.0.0.0", () =>
      console.log(`🚀 Server running on port ${PORT}`)
    );
    startMonthlyAttendanceScheduler();
    startCeoDailyReportScheduler();
    require("./routes/Recovery").start();
    startEmailSequenceWorker();
    require("./services/deliveryDigest").start();
    require("./services/interviewReminders").start();
  } catch (error) {
    console.error("❌ MongoDB Connection Error:", error.message);
    
    if (error.message.includes('buffering timed out')) {
      console.error("TIP: Check your IP whitelisting in MongoDB Atlas and your internet connection.");
    }
    
    if (!process.env.MONGO_URI) {
      console.error("CRITICAL: MONGO_URI is missing. Did you forget to set it in your deployment platform's settings?");
    }
    
    process.exit(1);
  }
};

connectDB();

const db = mongoose.connection;
db.on('error', (err) => console.error('❌ Mongoose connection error:', err));
db.on('disconnected', () => console.log('⚠️ Mongoose disconnected'));
db.on('reconnected', () => console.log('✅ Mongoose reconnected'));
