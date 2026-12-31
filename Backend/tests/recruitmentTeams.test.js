// Set TEST_RECRUITMENT_TEAMS=1 with mongodb-memory-server-core available to run.
const assert = require("node:assert/strict"),
  path = require("path"),
  m = require("mongoose"),
  express = require("express"),
  jwt = require("jsonwebtoken");
const back = path.resolve(__dirname, "..") + "/";
delete process.env.SOURCING_MONGO_URI;
process.env.JWT_SECRET = "local-test-only";
let db, server;
async function run() {
  db = await require("mongodb-memory-server-core").MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 60000 }],
    replSet: { count: 1 },
    binary: { version: "7.0.24" },
  });
  await m.connect(db.getUri());
  const User = require(back + "models/Users"),
    { Team } = require(back + "services/recruitmentTeams"),
    scope = require(back + "services/teamScope");
  const app = express();
  app.use(express.json());
  app.use("/api/users", require(back + "routes/Userroutes"));
  app.use(
    "/api/users/dashboard",
    require(back + "routes/RecruiterDashboardroutes"),
  );
  server = app.listen(0, "127.0.0.1");
  await Team.init();
  const ids = [];
  for (const designation of [
    "Admin",
    "Manager",
    "Mentor",
    "Mentor",
    "Recruiter",
    "Recruiter",
    "Mentor",
    "Mentor",
    "Recruiter",
  ]) {
    let n = ids.length;
    ids.push(
      String(
        (
          await User.create({
            name: "Demo " + n,
            email: "demo" + n + "@example.org",
            password: "Example12345",
            designation,
          })
        )._id,
      ),
    );
  }
  const [admin, manager, mentor, coordinator, r1, r2, m2, c2, r3] = ids;
  async function api(actor, method, url, body, code = 200) {
    const res = await fetch(
      "http://127.0.0.1:" + server.address().port + "/api/users/" + url,
      {
        method,
        headers: {
          authorization:
            "Bearer " + jwt.sign({ id: actor }, process.env.JWT_SECRET),
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );
    const raw = await res.text();
    assert.equal(res.status, code, raw.slice(0, 130));
    return raw.startsWith("{") || raw.startsWith("[") ? JSON.parse(raw) : raw;
  }
  const payload = {
    name: "Alpha",
    mentor,
    manager,
    coordinator,
    members: [r1, r2],
  };
  await api(mentor, "POST", "teams", payload, 403);
  await api(admin, "POST", "teams", { ...payload, coordinator: mentor }, 400);
  const t = await api(admin, "POST", "teams", payload);
  const b = await api(admin, "POST", "teams", {
    name: "Bravo",
    manager,
    mentor: m2,
    coordinator: c2,
    members: [r3],
  });
  const Candidate = require(back + "models/CandidatesByJob");
  const pending = await Candidate.collection.insertOne({
    createdBy: new m.Types.ObjectId(r1),
  });
  const action = "dashboard/approvals/" + pending.insertedId;
  await api(c2, "PATCH", action, { status: "Approved" }, 409);
  await api(coordinator, "PATCH", action, { status: "Approved" });
  await api(mentor, "PATCH", action, { status: "Approved" }, 409);
  assert.equal(
    String(
      (await Candidate.collection.findOne({ _id: pending.insertedId }))
        .lineupApproval.reviewedBy,
    ),
    coordinator,
  );
  const check = async (id, expected) =>
    assert.deepEqual(
      (await scope({ user: await User.findById(id) })).scope.createdBy.$in
        .map(String)
        .sort(),
      expected.sort(),
    );
  for (const id of [mentor, coordinator]) {
    await check(id, [mentor, coordinator, r1, r2]);
    await api(id, "GET", r1 + "/team-profile");
    await api(id, "GET", r3 + "/team-profile", undefined, 404);
  }
  await api(admin, "PUT", "teams/" + b._id, { ...b, members: [r1, r3] }, 409);
  await api(admin, "PUT", "teams/" + b._id, {
    ...b,
    members: [r1, r3],
    transfers: { [r1]: t._id },
  });
  await check(coordinator, [mentor, coordinator, r2]);
  await check(c2, [m2, c2, r1, r3]);
  await api(admin, "PUT", "teams/" + t._id, { ...payload, __v: 0 }, 409);
  await api(admin, "PUT", r1, { teamId: t._id });
  await check(mentor, [mentor, coordinator, r1, r2]);
  const added = await api(
    admin,
    "POST",
    "",
    {
      name: "Fresh",
      email: "fresh@example.org",
      password: "Sample12345",
      designation: "Recruiter",
      teamId: t._id,
    },
    201,
  );
  await check(coordinator, [mentor, coordinator, r1, r2, added._id]);
  const replacement = await User.create({
    name: "Replacement",
    email: "replacement@example.org",
    designation: "Mentor",
    password: "Sample12345",
  });
  const latest = (await api(admin, "GET", "teams")).find(
    (a) => a._id === t._id,
  );
  await api(admin, "PUT", "teams/" + t._id, {
    ...latest,
    coordinator: String(replacement._id),
    members: [r1, r2, added._id],
  });
  await check(coordinator, [coordinator]);
  await check(String(replacement._id), [
    mentor,
    String(replacement._id),
    r1,
    r2,
    added._id,
  ]);
  console.log("PASS isolated teams");
}
require("node:test")(
  "shared team assignments, approvals and transfers on an isolated replica set",
  { skip: process.env.TEST_RECRUITMENT_TEAMS !== "1" },
  async () => {
    try {
      await run();
    } finally {
      server?.close();
      await m.disconnect();
      await db?.stop();
    }
  },
);
