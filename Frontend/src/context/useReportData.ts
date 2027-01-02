import axios from "axios";
import { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { useAuth } from "./AuthProvider";
import type { Candidate } from "./CandidatesProvider";
import type { Job } from "./DataProvider";

// Keep partial records local to reports. They must never replace editable profiles.
export function useReportData() {
  const { user } = useAuth();
  const [data, setData] = useState<{
    jobs: Job[];
    candidates: Candidate[];
    loading: boolean;
  }>({
    jobs: [],
    candidates: [],
    loading: true,
  });
  useEffect(() => {
    if (!user?._id) return;
    const controller = new AbortController();
    const options = {
      signal: controller.signal,
      params: { view: "report" },
      headers: { Authorization: "Bearer " + localStorage.getItem("token") },
    };
    const base = import.meta.env.VITE_BACKEND_URL + "/api/";
    const timer = setTimeout(async () => {
      try {
        const [jobs, candidates] = await Promise.all([
          axios.get(base + "jobs", options),
          axios.get(base + "CandidatesJob", options),
        ]);
        if (!controller.signal.aborted)
          setData({
            jobs: jobs.data.jobs,
            candidates: candidates.data.candidates,
            loading: false,
          });
      } catch {
        if (controller.signal.aborted) return;
        setData({ jobs: [], candidates: [], loading: false });
        toast.error("Unable to load report data. Please refresh.");
      }
    }, 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [user?._id]);
  return data;
}
