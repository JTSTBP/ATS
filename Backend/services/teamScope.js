module.exports = async function teamScope(req) {
  const u = req.user,
    User = require("../models/Users");
  req.lead = u.designation !== "Recruiter";
  req.scope = {};
  req.jobs = {};
  if (u.designation !== "Admin") {
    const people = [u._id];
    const reports = (ids) =>
      User.distinct("_id", {
        $or: [{ reporter: { $in: ids } }, { secondary_managers: { $in: ids } }],
      });
    if (u.teamId && u.designation === "Mentor") {
      people.splice(0,1,...await User.distinct("_id",{teamId:u.teamId}));
    } else if (req.lead) people.push(...(await reports(people)));
    if (u.designation === "Manager") people.push(...(await reports(people)));
    req.scope.createdBy = { $in: people };
    req.jobs = {
      $or: [
        { assignedRecruiters: { $in: people } },
        { assignedMentors: { $in: people } },
        { CreatedBy: u.teamId && u.designation === "Mentor" ? { $in: people } : u._id },
      ],
    };
  }
  return req;
};
