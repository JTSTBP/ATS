const profileSharedStage = /^\s*(?:profiles? shared|shared profiles|profile sharing)\s*$/i;

const interviewedStatus = /^interviewed$/i;

const candidateTabStatus = {

  $cond: [

    {

      $and: [

        { $regexMatch: { input: { $ifNull: ["$status", ""] }, regex: interviewedStatus } },

        { $regexMatch: { input: { $ifNull: ["$interviewStage", ""] }, regex: profileSharedStage } },

      ],

    },

    "Profile Shared",

    "$status",

  ],

};



function buildCandidateTabMatch(status) {

  if (!status || status === "all") return [];

  if (status === "Profile Shared") {

    return [{ $match: { status: interviewedStatus, interviewStage: profileSharedStage } }];

  }

  if (status === "Interviewed") {

    return [{ $match: { status: interviewedStatus, interviewStage: { $not: profileSharedStage } } }];

  }

  return [{ $match: { status: new RegExp(`^${status}$`, "i") } }];

}

module.exports = { candidateTabStatus, buildCandidateTabMatch };
