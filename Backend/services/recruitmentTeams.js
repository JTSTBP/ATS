const mongoose = require("mongoose");
const User = require("../models/Users");
const ref = {
  type: mongoose.Schema.Types.ObjectId,
  ref: "User",
  required: true,
};
const Team = mongoose.model(
  "RecruitmentTeam",
  new mongoose.Schema(
    {
      name: {
        type: String,
        trim: true,
        required: true,
        maxlength: 80,
        unique: true,
      },
      manager: ref,
      mentor: { ...ref, unique: true },
      coordinator: { ...ref, unique: true },
      updatedBy: ref,
    },
    { timestamps: true, optimisticConcurrency: true },
  ),
);
function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status });
}
const valid = (id) => typeof id === "string" && /^[a-f0-9]{24}$/.test(id);
async function saveTeam(body, id, actor) {
  const { manager, mentor, coordinator, members, name } = body;
  check(
    typeof name === "string" && name.trim() && name.trim().length <= 80,
    "Enter a team name up to 80 characters.",
  );
  check(
    Array.isArray(members) && members.length,
    "Select at least one recruiter.",
  );
  const ids = [manager, mentor, coordinator, ...members];
  check(
    ids.every(valid) && new Set(ids).size === ids.length && (!id || valid(id)),
    "Choose distinct team members and leads.",
  );
  return User.db.transaction(async (session) => {
    const team = id ? await Team.findById(id).session(session) : new Team();
    check(
      team && (!id || team.__v === body.__v),
      "Team changed. Refresh and try again.",
      409,
    );
    const staff = await User.find({
      _id: { $in: ids },
      isDisabled: { $ne: true },
    }).session(session);
    const byId = new Map(staff.map((u) => [String(u._id), u]));
    for (const key of ids) {
      const person = byId.get(key);
      const role =
        key === manager
          ? "Manager"
          : members.includes(key)
            ? "Recruiter"
            : "Mentor";
      check(
        person?.designation === role,
        "Choose active staff with matching roles.",
      );
      if (role === "Mentor")
        check(
          !person.teamId || String(person.teamId) === id,
          "This lead already belongs to another team.",
        );
      if (
        role === "Recruiter" &&
        person.teamId &&
        String(person.teamId) !== id
      ) {
        check(
          body.transfers?.[key] === String(person.teamId),
          "Confirm the recruiter transfer after refreshing the team.",
          409,
        );
        await Team.updateOne(
          { _id: person.teamId },
          { $inc: { __v: 1 } },
          { session },
        );
      }
    }
    const outside = await User.exists({
      teamId: { $ne: team._id },
      _id: { $nin: ids },
      $or: [
        { reporter: { $in: [mentor, coordinator] } },
        { secondary_managers: { $in: [mentor, coordinator] } },
      ],
    }).session(session);
    check(
      !outside,
      "One lead has additional direct reports. Include those recruiters or reassign their reporting links first.",
    );
    team.set({ name, manager, mentor, coordinator, updatedBy: actor });
    if (id) team.increment();
    await team.save({ session });
    await User.updateMany(
      { teamId: team._id, _id: { $nin: ids } },
      {
        $unset: { teamId: 1, teamRole: 1 },
        $set: { reporter: null, secondary_managers: [] },
      },
      { session },
    );
    for (const [uid, teamRole] of [
      [mentor, "Mentor"],
      [coordinator, "Coordinator"],
    ]) {
      await User.updateOne(
        { _id: uid },
        {
          $set: {
            teamId: team._id,
            teamRole,
            reporter: manager,
            secondary_managers: [],
          },
        },
        { session },
      );
    }
    await User.updateMany(
      { _id: { $in: members } },
      {
        $set: {
          teamId: team._id,
          teamRole: "Recruiter",
          reporter: mentor,
          secondary_managers: [coordinator],
        },
      },
      { session },
    );
    return team;
  });
}
async function saveAccount(user, body) {
  const old = user.teamId;
  if (old)
    check(
      !user.isModified("designation"),
      "Remove this account from its team before changing roles.",
    );
  const target =
    user.designation === "Recruiter" && body.teamId !== undefined
      ? body.teamId
      : old;
  if (!old && !target) {
    if (!user.isNew) user.$where = { teamId: null };
    if (user.reporter || user.secondary_managers?.length)
      check(
        !(await Team.exists({
          $or: [
            {
              mentor: {
                $in: [user.reporter, ...user.secondary_managers].filter(
                  Boolean,
                ),
              },
            },
            {
              coordinator: {
                $in: [user.reporter, ...user.secondary_managers].filter(
                  Boolean,
                ),
              },
            },
          ],
        })),
        "Choose the recruitment team for this lead.",
      );
    return user.save();
  }
  return User.db.transaction(async (session) => {
    if (old && String(target) !== String(old))
      await Team.updateOne({ _id: old }, { $inc: { __v: 1 } }, { session });
    if (!target)
      user.set({
        teamId: undefined,
        teamRole: undefined,
        reporter: null,
        secondary_managers: [],
      });
    else {
      check(valid(String(target)), "Invalid team.");
      const team = await Team.findOneAndUpdate(
        { _id: target },
        { $inc: { __v: 1 } },
        { session, new: true },
      );
      check(team, "Team no longer available.");
      const recruiter = user.designation === "Recruiter";
      user.set({
        teamId: team._id,
        teamRole: recruiter
          ? "Recruiter"
          : String(team.mentor) === String(user._id)
            ? "Mentor"
            : "Coordinator",
        reporter: recruiter ? team.mentor : team.manager,
        secondary_managers: recruiter ? [team.coordinator] : [],
      });
    }
    if (!user.isNew) user.$where = { teamId: old || null };
    return user.save({ session });
  });
}
function mount(router, protect) {
  const admin = (req, res, next) =>
    req.user.designation === "Admin" ? next() : res.sendStatus(403);
  const wrap = (fn) => async (req, res) => {
    try {
      res.json(await fn(req));
    } catch (e) {
      res
        .status(e.status || 409)
        .json({
          message: e.status
            ? e.message
            : e.code === 11000
              ? "Name or lead already in use."
              : "Unable to save or load teams. Refresh and try again.",
        });
    }
  };
  router.get(
    "/teams",
    protect,
    admin,
    wrap(() => Team.find().sort({ name: 1 }).lean()),
  );
  const save = wrap((req) => saveTeam(req.body, req.params.id, req.user._id));
  router.post("/teams", protect, admin, save);
  router.put("/teams/:id", protect, admin, save);
}
module.exports = { Team, saveTeam, saveAccount, mount };
