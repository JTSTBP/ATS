import axios from "axios";
import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from "react";
import { toast } from "react-toastify";
import { useAuth } from "./AuthProvider";

const API_BASE_URL =
  import.meta.env.VITE_BACKEND_URL;
const API_URL = `${API_BASE_URL}/api/jobs`;

async function loadJobs(url: string, signal?: AbortSignal) {
  const token = localStorage.getItem("token");
  if (!token) throw new Error("Sign in again to load requirements.");
  const response = await fetch(url, { signal, headers: { Authorization: `Bearer ${token}` } });
  if (response.status === 401) throw new Error("Sign in again to load requirements.");
  if (response.status === 403) throw new Error("Your account cannot access requirements. Contact Admin.");
  if (!response.ok) throw new Error("Unable to load requirements. Please retry.");
  return response.json();
}

export type Job = {
  _id?: string;
  title: string;
  description: string;
  department: string;
  location: any[];
  employmentType: string;
  noOfPositions?: number;
  status: string;
  keySkills?: string[];
  salary?: { min: string; max: string; currency: string };
  experience?: { min: string; max: string; unit: string };
  industry?: string;
  functionalArea?: string;
  education?: string[];
  requirements?: string;
  recruiterDetails?: { name: string; email: string; phone: string };
  brandingOptions?: { isFeatured: boolean; isHighlighted: boolean };
  screeningQuestions?: string[];
  teamMembers?: string[];
  assignedRecruiters?: string[];
  leadRecruiter?: string;
  createdAt?: string;
  clientId?: any;
  CreatedBy?: any;
  candidateFields?: any[];
  stages?: any[];
  candidateCount?: number;
  newResponses?: number;
  shortlisted?: number;
  profileShared?: number;
  interviewed?: number;
  selected?: number;
  joined?: number;
  jdFile?: string;
  jdFileName?: string;
};

type JobContextType = {
  jobs: Job[];
  loading: boolean;
  pageLoading: boolean;
  error: string | null;
  fetchJobs: () => Promise<void>;
  fetchJobById: (id: string, signal?: AbortSignal) => Promise<Job | null>;
  createJob: (job: any) => Promise<void>;
  updateJob: (id: string, job: Partial<Job>) => Promise<void>;
  updateJobStatus: (id: string, status: string, userId: string) => Promise<void>;
  deleteJob: (id: string, role: string) => Promise<void>;
  jobsByUser: Job[];
  fetchJobsByCreator: (userId: string) => Promise<void>;
  assignedJobs: Job[];
  fetchAssignedJobs: (recruiterId: string) => Promise<void>;
  fetchPaginatedAssignedJobs: (
    recruiterId: string,
    page: number,
    limit: number,
    filters?: any
  ) => Promise<void>;

  // 🔹 Pagination
  paginatedJobs: Job[];
  pagination: {
    currentPage: number;
    totalPages: number;
    totalJobs: number;
    stats?: { activeClients: number; positionsLeft: number; activeJobs: number };
  };
  fetchPaginatedJobs: (
    page: number,
    limit: number,
    filters?: {
      search?: string;
      clientSearch?: string;
      status?: string;
      userId?: string;
      role?: string;
    }
  ) => Promise<void>;
};

const JobContext = createContext<JobContextType | undefined>(undefined);

export const JobProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user } = useAuth();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [jobsByUser, setJobsByUser] = useState<Job[]>([]);
  const [assignedJobs, setAssignedJobs] = useState<Job[]>([]);

  // Pagination State
  const [paginatedJobs, setPaginatedJobs] = useState<Job[]>([]);
  const [pagination, setPagination] = useState({
    currentPage: 1,
    totalPages: 1,
    totalJobs: 0,
    stats: undefined as { activeClients: number; positionsLeft: number; activeJobs: number } | undefined,
  });

  // 🔹 Fetch paginated jobs
  const [pageLoading, setPageLoading] = useState(false);
  const pageRequest = React.useRef<AbortController | null>(null);
  const jobsRequest = React.useRef(0);
  const fetchPaginatedJobs = useCallback(async (
    page: number,
    limit: number,
    filters: any = {}
  ) => {
    const request = ++jobsRequest.current;
    pageRequest.current?.abort();
    const controller = new AbortController();
    pageRequest.current = controller;
    setPageLoading(true);
    try {
      const params = {
        page,
        limit,
        ...filters
      };

      const queryParams = new URLSearchParams(params as any).toString();
      const data = await loadJobs(`${API_URL}?${queryParams}`, controller.signal);

      if (request !== jobsRequest.current) return;
      if (data.success) {
        setError(null);
        setPaginatedJobs(data.jobs);
        setPagination({
          currentPage: data.currentPage,
          totalPages: data.totalPages,
          totalJobs: data.totalJobs, stats: data.stats
        });
      } else {
        throw new Error(data.message || "Failed to load jobs");
      }
    } catch (err: any) {
      if (request !== jobsRequest.current) return;
      setError(err.message);
      setPagination(prev => ({...prev, stats: undefined}));
      toast.error(err.message || "Failed to load jobs");
    } finally {
      if (request === jobsRequest.current) setPageLoading(false);
    }
  }, []);

  // 🔹 Fetch all jobs
  const allJobsRequest = React.useRef(0);
  const pendingList = React.useRef<ReturnType<typeof loadJobs> | null>(null);
  const fetchJobs = useCallback(async () => {
    const request = ++allJobsRequest.current;
    setLoading(true);
    setError(null);
    try {
      pendingList.current ??= loadJobs(API_URL);
      const data = await pendingList.current;
      if (request !== allJobsRequest.current) return;
      if (data.success) setJobs(data.jobs);
      else throw new Error(data.message || "Failed to fetch jobs");
    } catch (err: any) {
      if (request === allJobsRequest.current) setError(err.message);
    } finally {
      if (request === allJobsRequest.current) { pendingList.current = null; setLoading(false); }
    }
  }, []);

  // 🔹 Fetch single job
  const fetchJobById = useCallback(async (id: string, signal?: AbortSignal) => {
    try {
      const data = await loadJobs(`${API_URL}/${encodeURIComponent(id)}`, signal);
      return data.success && data.job?._id === id ? data.job : null;
    } catch (err) {
      if (!signal?.aborted) console.error("Failed to fetch job:", err);
      return null;
    }
  }, []);

  // 🔹 Create a new job
  const createJob = useCallback(async (jobData: any): Promise<void> => {
    try {
      setLoading(true);
      const isFormData = jobData instanceof FormData;
      const res = await fetch(`${API_URL}`, {
        method: "POST",
        headers: isFormData ? {} : { "Content-Type": "application/json" },
        body: isFormData ? jobData : JSON.stringify(jobData),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to create job");
      setJobs((prev) => [data.job, ...prev]);
      toast.success("Job created successfully!");
    } catch (err: any) {
      setError(err.message);
      toast.error(err.message || "Failed to create job");
    } finally {
      setLoading(false);
    }
  }, []);

  // 🔹 Update a job
  const updateJob = useCallback(async (id: string, jobData: any): Promise<void> => {
    try {
      setLoading(true);
      const isFormData = jobData instanceof FormData;
      const res = await fetch(`${API_URL}/${id}`, {
        method: "PUT",
        headers: { ...(isFormData ? {} : { "Content-Type": "application/json" }), Authorization: `Bearer ${localStorage.getItem("token") || ""}` },
        body: isFormData ? jobData : JSON.stringify(jobData),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to update job");
      setJobs((prev) => prev.map((job) => (job._id === id ? data.job : job)));
      toast.success("Job updated successfully!");
    } catch (err: any) {
      setError(err.message);
      toast.error(err.message || "Failed to update job");
    } finally {
      setLoading(false);
    }
  }, []);

  const updateJobStatus = useCallback(async (id: string, status: string, userId: string): Promise<void> => {
    try {
      setLoading(true);
      const res = await fetch(`${API_URL}/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token") || ""}` },
        body: JSON.stringify({ status, UpdatedBy: userId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to update job status");

      // Update both lists to ensure UI consistency
      setJobs((prev) => prev.map((job) => (job._id === id ? data.job : job)));
      setPaginatedJobs((prev) => prev.map((job) => (job._id === id ? { ...job, status: data.job.status } : job)));

      toast.success(`Job status updated to ${status}`);
    } catch (err: any) {
      setError(err.message);
      toast.error(err.message || "Failed to update job status");
    } finally {
      setLoading(false);
    }
  }, []);

  // 🔹 Delete a job
  const deleteJob = useCallback(async (id: string, role: string): Promise<void> => {
    try {
      setLoading(true);
      const res = await fetch(`${API_URL}/${id}/${role}`, { method: "DELETE", headers:{Authorization:"Bearer "+localStorage.getItem("token")} });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to delete job");
      setJobs((prev) => prev.filter((job) => job._id !== id));
      toast.success(data.message || "Job deleted successfully!");
    } catch (err: any) {
      setError(err.message);
      toast.error(err.message || "Failed to delete job");
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchJobsByCreator = useCallback(async (userId: string) => {
    try {
      setLoading(true);
      const { data } = await axios.get(`${API_URL}/createdby/${userId}`);
      setJobsByUser(data.jobs || []);
    } catch (err: any) {
      if (err.response?.status === 404) {
        setJobsByUser([]);
      } else {
        setError(err.message || "Failed to fetch jobs by user");
        console.error(err);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  // 🔹 Fetch jobs assigned to a recruiter (Legacy/All)
  const fetchAssignedJobs = useCallback(async (recruiterId: string) => {
    try {
      setLoading(true);
      const res = await fetch(`${API_URL}/assigned/${recruiterId}`);
      const data = await res.json();
      if (data.success) {
        setAssignedJobs(data.jobs);
      } else {
        setAssignedJobs([]);
      }
    } catch (err: any) {
      console.error("Failed to fetch assigned jobs:", err);
      setAssignedJobs([]);
    } finally {
      setLoading(false);
    }
  }, []);

  // 🔹 Fetch jobs assigned to a recruiter (Paginated)
  const fetchPaginatedAssignedJobs = useCallback(async (
    recruiterId: string,
    page: number,
    limit: number,
    filters: any = {}
  ) => {
    setLoading(true);
    try {
      const params = {
        page,
        limit,
        ...filters
      };
      const queryParams = new URLSearchParams(params as any).toString();
      const res = await fetch(`${API_URL}/assigned/${recruiterId}?${queryParams}`);
      const data = await res.json();

      if (data.success) {
        setPaginatedJobs(data.jobs);
        setPagination({
          currentPage: data.currentPage,
          totalPages: data.totalPages,
          totalJobs: data.totalJobs, stats: undefined
        });
      } else {
        throw new Error(data.message || "Failed to load assigned jobs");
      }

    } catch (err: any) {
      console.error("Failed to fetch assigned jobs:", err);
      setError(err.message);
      toast.error("Failed to load assigned jobs");
    } finally {
      setLoading(false);
    }
  }, []);

  // Job visibility depends on the signed-in account.
  useEffect(() => {

    return () => {
      pageRequest.current?.abort();
      setPageLoading(false);
      jobsRequest.current++;
      allJobsRequest.current++;
      pendingList.current = null;
      setLoading(false);
      setJobs([]);
      setPaginatedJobs([]);
      setJobsByUser([]);
      setAssignedJobs([]);
      setPagination({ currentPage: 1, totalPages: 1, totalJobs: 0, stats: undefined });
    };
  }, [user?._id]);

  const contextValue = useMemo(() => ({
    jobs,
    pageLoading,
    loading,
    error,
    fetchJobs,
    fetchJobById,
    createJob,
    updateJob,
    updateJobStatus,
    deleteJob,
    jobsByUser,
    fetchJobsByCreator,
    assignedJobs,
    fetchAssignedJobs,
    fetchPaginatedAssignedJobs,
    paginatedJobs,
    pagination,
    fetchPaginatedJobs,
  }), [
    jobs,
    pageLoading,
    loading,
    error,
    fetchJobs,
    fetchJobById,
    createJob,
    updateJob,
    updateJobStatus,
    deleteJob,
    jobsByUser,
    fetchJobsByCreator,
    assignedJobs,
    fetchAssignedJobs,
    fetchPaginatedAssignedJobs,
    paginatedJobs,
    pagination,
    fetchPaginatedJobs,
  ]);

  return (
    <JobContext.Provider value={contextValue}>
      {children}
    </JobContext.Provider>
  );
};

// 🔹 Custom hook for using the context
export const useJobContext = () => {
  const context = useContext(JobContext);
  if (!context)
    throw new Error("useJobContext must be used within a JobProvider");
  return context;
};

// Only screens that consume the full list should request it.
export function useJobList() {
  const context = useJobContext();
  const { fetchJobs } = context;
  useEffect(() => { void fetchJobs(); }, [fetchJobs]);
  return context;
}

// Candidate screens need filter labels, assignments and stage names only.
export function useJobFilters() {
  const { user } = useAuth();
  const [jobs,setJobs] = useState<Job[]>([]);
  useEffect(() => {
    if (!user?._id) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      loadJobs(API_URL + "?view=filters",controller.signal)
        .then(data => { if (!controller.signal.aborted) setJobs(data.jobs || []); })
        .catch(() => { if (!controller.signal.aborted) toast.error("Could not load requirement filters."); });
    },0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [user?._id]);
  return jobs;
}
