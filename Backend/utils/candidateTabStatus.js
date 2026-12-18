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



const rejectedStatus = /^rejected$/i;
const clientRejection = /^\s*client\s*$/i;

const candidateListTabStatus = {
  $cond: [
    { $regexMatch: { input: { $ifNull: ["$status", ""] }, regex: rejectedStatus } },
    {
      $cond: [
        { $regexMatch: { input: { $ifNull: ["$rejectedBy", ""] }, regex: clientRejection } },
        "Client Rejected",
        "Internal Rejected",
      ],
    },
    candidateTabStatus,
  ],
};

function buildCandidateTabMatch(status) {

  if (!status || status === "all") return [];

  if (status === "Client Rejected" || status === "Internal Rejected") {
    return [{
      $match: {
        status: rejectedStatus,
        rejectedBy: status === "Client Rejected" ? clientRejection : { $not: clientRejection },
      },
    }];
  }

  if (status === "Profile Shared") {

    return [{ $match: { status: interviewedStatus, interviewStage: profileSharedStage } }];

  }

  if (status === "Interviewed") {

    return [{ $match: { status: interviewedStatus, interviewStage: { $not: profileSharedStage } } }];

  }

  return [{ $match: { status: new RegExp(`^${status}$`, "i") } }];

}

module.exports = { candidateTabStatus, candidateListTabStatus, buildCandidateTabMatch };
