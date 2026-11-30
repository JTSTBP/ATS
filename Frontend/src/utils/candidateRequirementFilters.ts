type Requirement = {
  title: string;
  clientId?: string | { _id?: string } | null;
};

export function getRequirementFilterOptions<T extends Requirement>(
  jobs: T[],
  clientId?: string,
  title?: string
) {
  const clientIds = new Set<string>();
  const titles = new Set<string>();
  const matchingJobs: T[] = [];

  for (const job of jobs) {
    const id = typeof job.clientId === "string" ? job.clientId : job.clientId?._id;
    const matchesTitle = !title || job.title === title;
    const matchesClient = !clientId || id === clientId;

    if (matchesTitle && id) clientIds.add(id);
    if (matchesClient && job.title) titles.add(job.title);
    if (matchesTitle && matchesClient) matchingJobs.push(job);
  }

  return { clientIds, titles: [...titles].sort((a, b) => a.localeCompare(b)), matchingJobs };
}
