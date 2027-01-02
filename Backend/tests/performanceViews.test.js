const test = require("node:test");
const assert = require("node:assert/strict");
test(
  "compact dashboard, scoped lists and sourcing counts",
  { skip: process.env.TEST_RECRUITMENT_TEAMS !== "1" },
  async () => {
    delete process.env.SOURCING_MONGO_URI;
    process.env.JWT_SECRET = "isolated-local-fixture";
    const m = require("mongoose"),
      app = require("express")(),
      jwt = require("jsonwebtoken");
    const db =
      await require("mongodb-memory-server-core").MongoMemoryServer.create({
        binary: { version: "7.0.24" },
        instance: { launchTimeout: 60000 },
      });
    let server;
    try {
      await m.connect(db.getUri());
      const User = require("../models/Users"),
        Job = require("../models/Jobs"),
        Candidate = require("../models/CandidatesByJob"),
        FollowUp = require("../models/FollowUp");
      app.use("/jobs", require("../routes/Jobroutes"));
      app.use("/profiles", require("../routes/CandidatesByJobroutes"));
      app.use("/sourcing", require("../routes/RecruiterFollowuproutes"));
      server = app.listen(0, "127.0.0.1");
      const id = () => new m.Types.ObjectId();
      const [admin, mentor, rec, other, jobId, closed, client] = Array.from(
        { length: 7 },
        id,
      );
      await User.collection.insertMany(
        ["Admin", "Mentor", "Recruiter", "Recruiter"].map((designation, i) => ({
          _id: [admin, mentor, rec, other][i],
          email: "demo" + i + "@example.org",
          name: "User " + i,
          designation,
          ...(i === 2 ? { reporter: mentor } : {}),
        })),
      );
      await Job.collection.insertMany([
        {
          _id: jobId,
          clientId: client,
          status: "Open",
          title: "A",
          assignedRecruiters: [rec],
          description: "Long text",
          noOfPositions: 3,
        },
        {
          _id: closed,
          status: "Closed",
          title: "B",
          assignedRecruiters: [other],
        },
      ]);
      const old = new Date("2024-01-01"),
        recent = new Date("2026-02-02");
      const base = {
        createdBy: rec,
        jobId,
        createdAt: old,
        resumeUrl: "private",
        dynamicFields: { candidateName: "Demo" },
      };
      await Candidate.collection.insertMany([
        {
          ...base,
          status: "Shortlisted",
          statusHistory: [
            { status: "Shortlisted", timestamp: old },
            { status: "Screened", timestamp: recent },
          ],
        },
        { ...base, status: "Selected", selectionDate: recent },
        { ...base, status: "Joined", joiningDate: old },
        {
          ...base,
          jobId: closed,
          createdBy: other,
          status: "Joined",
          joiningDate: recent,
        },
      ]);
      async function get(user, path, code = 200) {
        const response = await fetch(
          "http://127.0.0.1:" + server.address().port + path,
          {
            headers: {
              Authorization:
                "Bearer " + jwt.sign({ id: user }, process.env.JWT_SECRET),
            },
          },
        );
        assert.equal(response.status, code, path);
        if (code === 200) return response.json();
      }
      const endpoint = "/jobs/admin-overview?from=2026-02-01&to=2026-02-28";
      await get(mentor, endpoint, 403);
      const { stats, performance } = await get(admin, endpoint);
      assert.equal(stats.activeJobs, 1);
      assert.equal(stats.shortlistedCandidates, 1);
      assert.equal(stats.selectedCandidates, 1);
      assert.equal(stats.joinedCandidates, 1);
      assert.equal(stats.remainingPositions, 2);
      assert.equal(performance.find((r) => r.id === String(rec)).joined, 1);
      const filters = await get(mentor, "/jobs?view=filters");
      assert.equal(filters.jobs.length, 1);
      assert.equal(filters.jobs[0].description, undefined);
      const report = await get(mentor, "/profiles?view=report");
      assert.equal(report.candidates.length, 3);
      assert.equal(report.candidates[0].resumeUrl, undefined);
      await get(rec, "/profiles?view=report", 403);
      const now = new Date();
      await FollowUp.collection.insertMany([
        { recruiterId: rec, type: "Call", dueDate: old, status: "Pending" },
        { recruiterId: rec, type: "WhatsApp", dueDate: old, status: "Overdue" },
        { recruiterId: rec, type: "Call", dueDate: now, status: "Pending" },
        { recruiterId: other, type: "Call", dueDate: old, status: "Pending" },
        {
          recruiterId: rec,
          type: "Email",
          status: "Completed",
          completedAt: now,
        },
      ]);
      const { summary } = await get(rec, "/sourcing/summary");
      assert.equal(summary.pendingCalls, 2);
      assert.equal(summary.todays, 1);
      assert.equal(summary.pendingWhatsApp, 1);
      assert.deepEqual((await get(rec, "/sourcing/summary")).summary, summary);
      assert.equal(
        await FollowUp.countDocuments({ recruiterId: rec, status: "Pending" }),
        2,
      );
      assert.equal(summary.overdue, 2);
      assert.equal(summary.completedToday, 1);
      assert.equal(summary.pendingEmails, 0);
    } finally {
      server?.close();
      await m.disconnect();
      await db.stop();
    }
  },
);
