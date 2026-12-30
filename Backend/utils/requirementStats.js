// Count vacancies per requirement. Excess joinings cannot fill another job.
async function requirementStats(Job, Candidate, query) {
  const jobs = await Job.find({ $and: [query, { status: 'Open' }] })
    .select('_id clientId noOfPositions').lean();
  const joined = jobs.length ? await Candidate.aggregate([
    { $match: { status: 'Joined', jobId: { $in: jobs.map(job => job._id) } } },
    { $group: { _id: '$jobId', count: { $sum: 1 } } },
  ]) : [];
  const hires = new Map(joined.map(row => [String(row._id), row.count]));
  return {
    activeClients: new Set(jobs.filter(j => j.clientId).map(j => String(j.clientId))).size,
    activeJobs: jobs.length,
    positionsLeft: jobs.reduce((sum, j) =>
      sum + Math.max(0, (Number(j.noOfPositions) || 0) - (hires.get(String(j._id)) || 0)), 0),
  };
}
module.exports = requirementStats;
