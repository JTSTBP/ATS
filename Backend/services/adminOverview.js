const screens = ["Shortlisted", "Screen", "Screened"];
function pipeline(ids, start, end) {
  const period = (field) => ({
    $and: [
      true,
      ...(start ? [{ $gte: [field, start] }] : []),
      ...(end ? [{ $lte: [field, end] }] : []),
    ],
  });
  const status = (name) => ({ $eq: ["$status", name] });
  const count = (...conditions) => ({
    $sum: { $cond: [{ $and: conditions }, 1, 0] },
  });
  const historyTime = {
    $max: {
      $map: {
        input: {
          $filter: {
            input: { $ifNull: ["$statusHistory", []] },
            as: "h",
            cond: {
              $cond: [
                "$screen",
                { $in: ["$$h.status", screens] },
                { $eq: ["$$h.status", "$status"] },
              ],
            },
          },
        },
        as: "h",
        in: "$$h.timestamp",
      },
    },
  };
  return [
    { $match: { $or: [{ jobId: { $in: ids } }, { status: "Joined" }] } },
    {
      $project: {
        createdAt: 1,
        status: 1,
        createdBy: 1,
        joiningDate: 1,
        selectionDate: 1,
        "statusHistory.status": 1,
        "statusHistory.timestamp": 1,
        open: { $in: ["$jobId", ids] },
        screen: { $in: ["$status", screens] },
      },
    },
    {
      $set: {
        eventDate: {
          $ifNull: [
            {
              $switch: {
                branches: [
                  { case: status("Joined"), then: "$joiningDate" },
                  { case: status("Selected"), then: "$selectionDate" },
                ],
                default: null,
              },
            },
            { $ifNull: [historyTime, "$createdAt"] },
          ],
        },
      },
    },
    { $set: { inRange: period("$eventDate") } },
    {
      $group: {
        _id: "$createdBy",
        uploaded: count("$open", period("$createdAt")),
        newCandidates: count("$open", "$inRange", status("New")),
        shortlistedCandidates: count("$open", "$inRange", "$screen"),
        interviewedCandidates: count(
          "$open",
          "$inRange",
          status("Interviewed"),
        ),
        selectedCandidates: count("$open", "$inRange", status("Selected")),
        joinedCandidates: count("$inRange", status("Joined")),
        converted: count("$open", "$inRange", {
          $in: ["$status", ["Selected", "Joined"]],
        }),
      },
    },
  ];
}
async function overview(Job, Candidate, start, end) {
  const jobs = await Job.find({ status: "Open" })
    .select("title location status noOfPositions clientId CreatedBy createdAt")
    .sort({ createdAt: -1 })
    .lean();
  const [groups, recent, hires] = await Promise.all([
    Candidate.aggregate(
      pipeline(
        jobs.map((j) => j._id),
        start,
        end,
      ),
    ),
    Job.populate(
      jobs.slice(0, 5).map((j) => ({ ...j })),
      [
        { path: "clientId", select: "companyName" },
        { path: "CreatedBy", select: "name" },
      ],
    ),
    Candidate.aggregate([
      { $match: { status: "Joined", jobId: { $in: jobs.map((j) => j._id) } } },
      { $group: { _id: "$jobId", count: { $sum: 1 } } },
    ]),
  ]);
  const filled = new Map(hires.map((row) => [String(row._id), row.count]));
  const sum = (k) => groups.reduce((n, row) => n + row[k], 0);
  const totalPositions = jobs.reduce(
    (n, j) => n + (Number(j.noOfPositions) || 0),
    0,
  );
  const stats = {
    activeClients: new Set(
      jobs.filter((j) => j.clientId).map((j) => String(j.clientId)),
    ).size,
    activeJobs: jobs.length,
    totalPositions,
    remainingPositions: jobs.reduce(
      (n, j) =>
        n +
        Math.max(
          0,
          (Number(j.noOfPositions) || 0) - (filled.get(String(j._id)) || 0),
        ),
      0,
    ),
  };
  for (const key of [
    "newCandidates",
    "shortlistedCandidates",
    "interviewedCandidates",
    "selectedCandidates",
    "joinedCandidates",
  ])
    stats[key] = sum(key);
  stats.activeCandidates =
    stats.newCandidates +
    stats.shortlistedCandidates +
    stats.interviewedCandidates;
  return {
    stats,
    jobs: recent,
    performance: groups
      .filter((r) => r._id)
      .map((r) => ({
        id: r._id,
        uploaded: r.uploaded,
        shortlisted: r.shortlistedCandidates,
        joined: r.converted,
      })),
  };
}
module.exports = { overview, pipeline };
