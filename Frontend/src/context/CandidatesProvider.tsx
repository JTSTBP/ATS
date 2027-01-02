import axios from "axios";
import React, { createContext, useContext, useState, useCallback, useRef } from "react";
import { toast } from "react-toastify";

console.log("CandidatesProvider module initiating...");

const API_BASE_URL =
  import.meta.env.VITE_BACKEND_URL;
const API_URL = `${API_BASE_URL}/api/CandidatesJob`;

export type Candidate = {
  contactSource?: string | null;
  _id?: string;
  jobId: string | any;
  createdBy: string | any;
  resumeUrl?: string;
  linkedinUrl?: string;
  portfolioUrl?: string;
  notes?: string;
  status?: string;
  dynamicFields?: Record<string, any>;
  createdAt?: string;
  updatedAt?: string;
  interviewStage?: string;
  joiningDate?: string;
  selectionDate?: string;
  expectedJoiningDate?: string;
  interviewStageHistory?: Array<{
    stageName: string;
    status: "Selected" | "Rejected";
    notes?: string;
    updatedBy: string | any;
    timestamp: string;
  }>;
  statusHistory?: Array<{
    status: string;
    comment?: string;
    joiningDate?: string;
    rejectionReason?: string;
    updatedBy: string | any;
    timestamp: string;
  }>;
};


type CandidateContextType = {
  candidates: Candidate[];
  loading: boolean;
  error: string | null;
  fetchCandidatesByJob: (jobId: string) => Promise<void>;
  fetchallCandidates: () => Promise<void>;
  fetchCandidatesByUser: (userId: string) => Promise<void>;
  fetchPaginatedCandidatesByUser: (
    userId: string,
    page: number,
    limit: number,
    filters?: {
      search?: string;
      status?: string;
      startDate?: string;
      endDate?: string;
      joinStartDate?: string;
      joinEndDate?: string;
      selectStartDate?: string;
      selectEndDate?: string;
      reporterId?: string;
      recruiterId?: string;
      jobStatus?: string;
    }
  ) => Promise<void>;
  fetchRoleBasedCandidates: (
    userId: string,
    designation: string,
    page: number,
    limit: number,
    filters?: {
      search?: string;
      status?: string;
      client?: string;
      jobTitle?: string;
      requirementId?: string;
      stage?: string;
      startDate?: string;
      endDate?: string;
      joinStartDate?: string;
      joinEndDate?: string;
      selectStartDate?: string;
      selectEndDate?: string;
      reporterId?: string;
      recruiterId?: string;
      jobStatus?: string;
    }
  ) => Promise<void>;


  createCandidate: (data: Candidate, file?: File) => Promise<Candidate | null>;
  createSourceCandidate: (data: any, file?: File) => Promise<any | null>;
  updateCandidate: (
    id: string,
    data: Candidate,
    file?: File
  ) => Promise<Candidate | null>;
  deleteCandidate: (id: string, role: string) => Promise<boolean>;
  updateStatus: (
    id: string,
    status: string,
    role: string,
    interviewStage?: string,
    stageStatus?: "Selected" | "Rejected",
    stageNotes?: string,
    comment?: string,
    joiningDate?: string,
    offerLetter?: File,
    selectionDate?: string,
    expectedJoiningDate?: string,
    rejectedBy?: string,
    offeredCTC?: string,
    droppedBy?: string,
    rejectionReason?: string,
    stageNameForHistory?: string,
    atsScore?: string
  ) => Promise<Candidate | null>;
  addComment: (candidateId: string, authorId: string, text: string) => Promise<boolean>;
  deleteComment: (candidateId: string, commentId: string) => Promise<boolean>;
  clearNotes: (candidateId: string, role: string) => Promise<boolean>;

  // 🔹 Pagination
  paginatedCandidates: Candidate[];
  statusCounts: Record<string, number> | null;
  pagination: {
    currentPage: number;
    totalPages: number;
    totalCandidates: number;
  };
  fetchPaginatedCandidates: (
    page: number,
    limit: number,
    filters?: {
      search?: string;
      status?: string;
      client?: string;
      jobTitle?: string;
      stage?: string;
      startDate?: string;
      endDate?: string;
      joinStartDate?: string;
      joinEndDate?: string;
      selectStartDate?: string;
      selectEndDate?: string;
      reporterId?: string;
      recruiterId?: string;
      jobStatus?: string;
    }

  ) => Promise<void>;
};

const CandidateContext = createContext<CandidateContextType | undefined>(
  undefined
);

export const CandidateProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const allCandidatesRequest = useRef<Promise<void> | null>(null);

  // Pagination State
  const [paginatedCandidates, setPaginatedCandidates] = useState<Candidate[]>([]);
  const [statusCounts, setStatusCounts] = useState<Record<string, number> | null>(null);
  const [pagination, setPagination] = useState({
    currentPage: 1,
    totalPages: 1,
    totalCandidates: 0,
  });

  const pageRequest = useRef<AbortController | null>(null);
  const fetchPaginatedCandidates = useCallback(async (
    page: number,
    limit: number,
    filters: any = {}
  ) => {
    pageRequest.current?.abort();
    const controller = new AbortController();
    pageRequest.current = controller;
    setLoading(true);
    try {
      const params = {
        ...(/\/candidates\/?$/i.test(window.location.pathname)&&{activeList:"1"}),
        page,
        limit,
        ...filters
      };

      const { data } = await axios.get(`${API_URL}`, { params, signal: controller.signal });
      if (controller.signal.aborted) return;

      if (data.success) {
        setPaginatedCandidates(data.candidates);
        setStatusCounts(data.statusCounts || null);
        setPagination({
          currentPage: data.currentPage,
          totalPages: data.totalPages,
          totalCandidates: data.totalCandidates
        });
      } else {
        throw new Error("Failed to load candidates");
      }
    } catch (err: any) {
      if (controller.signal.aborted) return;
      setError(err.message);
      toast.error("Failed to load candidates");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  /* 
   * Fetch Role-Based Candidates with Pagination
   */
  const fetchRoleBasedCandidates = useCallback(async (
    userId: string,
    designation: string,
    page: number,
    limit: number,
    filters: any = {}
  ) => {
    pageRequest.current?.abort();
    const controller = new AbortController();
    pageRequest.current = controller;
    setLoading(true);
    console.log("🚀 Frontend Fetching Role-Based Candidates:", { userId, designation, page, limit, filters });
    try {
      const params = {
        ...(/\/candidates\/?$/i.test(window.location.pathname)&&{activeList:"1"}),
        userId,
        designation,
        page,
        limit,
        ...filters
      };

      const { data } = await axios.get(`${API_URL}/role-based-candidates`, { params, signal: controller.signal });
      if (controller.signal.aborted) return;

      if (data.success) {
        setPaginatedCandidates(data.candidates);
        setStatusCounts(data.statusCounts || null);
        setPagination({
          currentPage: data.currentPage,
          totalPages: data.totalPages,
          totalCandidates: data.totalCandidates
        });
      } else {
        throw new Error(data.message || "Failed to load candidates");
      }
    } catch (err: any) {
      if (controller.signal.aborted) return;
      console.error("❌ Error in fetchRoleBasedCandidates:", err);
      setError(err.message);
      toast.error(`Failed to load candidates: ${err.response?.data?.message || err.message || 'Connection Error'}`);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  const fetchPaginatedCandidatesByUser = useCallback(async (
    userId: string,
    page: number,
    limit: number,
    filters: any = {}
  ) => {
    pageRequest.current?.abort();
    const controller = new AbortController();
    pageRequest.current = controller;
    setLoading(true);
    try {
      const params = {
        ...(/\/candidates\/?$/i.test(window.location.pathname)&&{activeList:"1"}),
        page,
        limit,
        ...filters
      };

      const { data } = await axios.get(`${API_URL}/user/${userId}`, { params, signal: controller.signal });
      if (controller.signal.aborted) return;

      if (data.success) {
        setPaginatedCandidates(data.candidates);
        setPagination({
          currentPage: data.currentPage,
          totalPages: data.totalPages,
          totalCandidates: data.totalCandidates
        });
      } else {
        throw new Error("Failed to load candidates");
      }
    } catch (err: any) {
      if (controller.signal.aborted) return;
      setError(err.message);
      toast.error("Failed to load candidates");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  const fetchallCandidates = useCallback(async () => {
    if (allCandidatesRequest.current) return allCandidatesRequest.current;
    const request = (async () => {
      setLoading(true);
      try {
        const { data } = await axios.get(`${API_URL}`);
        if (data.success) setCandidates(data.candidates);
        else throw new Error("Failed to load candidates");
      } catch (err: any) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    })();
    allCandidatesRequest.current = request;
    try {
      await request;
    } finally {
      allCandidatesRequest.current = null;
    }
  }, []);

  // Fetch candidates by jobId
  const fetchCandidatesByJob = useCallback(async (jobId: string) => {
    setLoading(true);
    try {
      const { data } = await axios.get(`${API_URL}/job/${jobId}`);
      if (data.success) setCandidates(data.candidates);
      else throw new Error("Failed to load candidates");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchCandidatesByUser = useCallback(async (userId: string) => {
    setLoading(true);
    try {
      const { data } = await axios.get(`${API_URL}/user/${userId}`);
      if (data.success) setCandidates(data.candidates);
      else throw new Error("Failed to load user candidates");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const createCandidate = useCallback(async (candidate: any, file?: File) => {
    try {
      const formData = new FormData();

      // 🔹 FIX: Extract ID if they are populated objects
      const jobId = typeof candidate.jobId === 'object' && candidate.jobId !== null ? candidate.jobId._id : candidate.jobId;
      const createdBy = typeof candidate.createdBy === 'object' && candidate.createdBy !== null ? candidate.createdBy._id : candidate.createdBy;

      // Append all normal fields
      if (jobId) formData.append("jobId", jobId);
      if (candidate.contactSource) formData.append("contactSource", candidate.contactSource);
      if (createdBy) formData.append("createdBy", createdBy);
      formData.append("linkedinUrl", candidate.linkedinUrl || "");
      formData.append("portfolioUrl", candidate.portfolioUrl || "");
      formData.append("notes", candidate.notes || "");
      formData.append("dynamicFields", JSON.stringify(candidate.dynamicFields || {}));

      // Append file
      if (file) {
        formData.append("resume", file);
      }

      const { data } = await axios.post(API_URL, formData, {
        // headers: { "Content-Type": "multipart/form-data" }, // Let axios set boundary automatically
      });

      if (data.success) {
        toast.success("Candidate created successfully!");

        // ✅ Update state arrays to reflect the new candidate immediately
        const newCandidate = data.candidate;
        setCandidates((prev) => [newCandidate, ...prev]); // Add to beginning for newest first
        setPaginatedCandidates((prev) => [newCandidate, ...prev]);

        return newCandidate;
      }

      return null;
    } catch (err: any) {
      console.error("Error creating candidate full response:", err.response?.data);
      console.error("Error creating candidate:", err);

      // Extract error message from backend response
      const serverData = err.response?.data;
      const errorMessage = typeof serverData?.message === 'string'
        ? serverData.message
        : (typeof serverData?.message === 'object' ? JSON.stringify(serverData.message) : "Failed to create candidate");

      toast.error(errorMessage);

      // If there's duplicate candidate info, show additional details
      if (serverData?.duplicateCandidate) {
        const duplicate = serverData.duplicateCandidate;
        toast.info(`Existing candidate: ${duplicate.name || 'Unknown'}`);
      }

      return null;
    }
  }, []);

  const createSourceCandidate = useCallback(async (candidate: any, file?: File) => {
    try {
      const formData = new FormData();

      const jobId = typeof candidate.jobId === 'object' && candidate.jobId !== null ? candidate.jobId._id : candidate.jobId;
      const createdBy = typeof candidate.createdBy === 'object' && candidate.createdBy !== null ? candidate.createdBy._id : candidate.createdBy;

      if (jobId) formData.append("jobId", jobId);
      if (createdBy) formData.append("createdBy", createdBy);
      
      formData.append("linkedinUrl", candidate.linkedinUrl || "");
      formData.append("portfolioUrl", candidate.portfolioUrl || "");
      formData.append("notes", candidate.notes || "");
      
      formData.append("locationReferred", candidate.locationReferred || "");
      formData.append("experience", candidate.experience || "");
      formData.append("expectedCtc", candidate.expectedCtc || "");
      formData.append("previousCtc", candidate.previousCtc || "");
      formData.append("requirements", candidate.requirements || "");
      
      formData.append("dynamicFields", JSON.stringify(candidate.dynamicFields || {}));

      if (file) {
        formData.append("resume", file);
      }

      const SOURCE_API_URL = `${API_BASE_URL}/api/source-candidates`;
      const { data } = await axios.post(SOURCE_API_URL, formData);

      if (data.success) {
        toast.success("Source Candidate created successfully!");
        return data.candidate;
      }
      return null;
    } catch (err: any) {
      console.error("Error creating source candidate full response:", err.response?.data);
      console.error("Error creating source candidate:", err);

      const serverData = err.response?.data;
      const errorMessage = typeof serverData?.message === 'string'
        ? serverData.message
        : (typeof serverData?.message === 'object' ? JSON.stringify(serverData.message) : "Failed to create source candidate");

      toast.error(errorMessage);
      return null;
    }
  }, []);

  // Update
  const updateCandidate = useCallback(async (id: string, updated: any, file?: File) => {
    try {
      const formData = new FormData();

      // 🔹 FIX: Extract ID if they are populated objects
      const jobId = typeof updated.jobId === 'object' && updated.jobId !== null ? updated.jobId._id : updated.jobId;
      const createdBy = typeof updated.createdBy === 'object' && updated.createdBy !== null ? updated.createdBy._id : updated.createdBy;

      // Append all normal fields
      if (jobId) formData.append("jobId", jobId);
      if (createdBy) formData.append("createdBy", createdBy);
      formData.append("linkedinUrl", updated.linkedinUrl || "");
      formData.append("portfolioUrl", updated.portfolioUrl || "");
      formData.append("notes", updated.notes || "");
      formData.append("dynamicFields", JSON.stringify(updated.dynamicFields || {}));

      // Append file if provided
      if (file) {
        formData.append("resume", file);
      }

      const { data } = await axios.put(`${API_URL}/${id}`, formData, {
        // headers: { "Content-Type": "multipart/form-data" },
      });

      if (data.success) {
        setCandidates((prev) =>
          prev.map((c) => (c._id === id ? data.candidate : c))
        );
        toast.success("Candidate updated successfully!");
        return data.candidate;
      }

      return null;
    } catch (err: any) {
      console.error("Error updating candidate full response:", err.response?.data);
      console.error("Error updating candidate:", err);

      // Extract error message from backend response
      const serverData = err.response?.data;
      const errorMessage = typeof serverData?.message === 'string'
        ? serverData.message
        : (typeof serverData?.message === 'object' ? JSON.stringify(serverData.message) : "Failed to update candidate");

      toast.error(errorMessage);

      // If there's duplicate candidate info, show additional details
      if (serverData?.duplicateCandidate) {
        const duplicate = serverData.duplicateCandidate;
        toast.info(`Existing candidate: ${duplicate.name || 'Unknown'}`);
      }

      return null;
    }
  }, []);

  // Delete
  const deleteCandidate = useCallback(async (id: string, role: string) => {
    try {
      console.log(role, "ooo");
      const { data } = await axios.delete(`${API_URL}/${id}/${role}`);
      if (data.success) {
        // ✅ Update both state arrays to reflect deletion immediately
        setCandidates((prev) => prev.filter((c) => c._id !== id));
        setPaginatedCandidates((prev) => prev.filter((c) => c._id !== id));
        return true;
      }
      throw new Error("Failed to delete");
    } catch (err: any) {
      setError(err.response?.data?.message || err.message);
      return false;
    }
  }, []);

  // Update Status
  const updateStatus = useCallback(async (
    id: string,
    status: string,
    role: string,
    interviewStage?: string,
    stageStatus?: "Selected" | "Rejected",
    stageNotes?: string,
    comment?: string,
    joiningDate?: string,
    offerLetter?: File,
    selectionDate?: string,
    expectedJoiningDate?: string,
    rejectedBy?: string,
    offeredCTC?: string,
    droppedBy?: string,
    rejectionReason?: string,
    stageNameForHistory?: string,
    atsScore?: string
  ) => {
    try {
      // Use FormData if there's a file to upload
      const formData = new FormData();
      formData.append("status", status);
      formData.append("role", role);

      if (interviewStage) formData.append("interviewStage", interviewStage);
      if (stageStatus) formData.append("stageStatus", stageStatus);
      if (stageNotes) formData.append("stageNotes", stageNotes);
      if (stageNameForHistory) formData.append("stageNameForHistory", stageNameForHistory);
      if (comment) formData.append("comment", comment);
      if (joiningDate) formData.append("joiningDate", joiningDate);
      if (offerLetter) formData.append("offerLetter", offerLetter);
      if (selectionDate) formData.append("selectionDate", selectionDate);
      if (expectedJoiningDate) formData.append("expectedJoiningDate", expectedJoiningDate);
      if (rejectedBy) formData.append("rejectedBy", rejectedBy);
      if (offeredCTC) formData.append("offeredCTC", offeredCTC);
      if (droppedBy) formData.append("droppedBy", droppedBy);
      if (rejectionReason) formData.append("rejectionReason", rejectionReason);
      if (atsScore !== undefined) formData.append("atsScore", atsScore);

      const { data } = await axios.patch(`${API_URL}/${id}/status`, formData, {
        // headers: { "Content-Type": "multipart/form-data" }
      });

      if (data.success) {
        window.dispatchEvent(new Event("pipeline-change"));
        toast.success("Candidate status updated successfully");
        return data.candidate;
      }
      throw new Error("Failed to update status");
    } catch (err: any) {
      if (axios.isAxiosError(err) && err.response?.status === 409) toast.error(err.response.data.message);
      setError(err.message);
      return null;
    }
  }, []);

  const addComment = useCallback(async (candidateId: string, authorId: string, text: string) => {
    try {
      const { data } = await axios.post(`${API_URL}/${candidateId}/comments`, {
        text,
        authorId
      });
      if (data.success) {
        setCandidates((prev) =>
          prev.map((c) => (c._id === candidateId ? data.candidate : c))
        );
        // Also update paginated candidates if present
        setPaginatedCandidates((prev) =>
          prev.map((c) => (c._id === candidateId ? data.candidate : c))
        );
        return true;
      }
      return false;
    } catch (err) {
      console.error("Error adding comment:", err);
      return false;
    }
  }, []);

  const deleteComment = useCallback(async (candidateId: string, commentId: string) => {
    try {
      const { data } = await axios.delete(`${API_URL}/${candidateId}/comments/${commentId}`);
      if (data.success) {
        setCandidates((prev) =>
          prev.map((c) => (c._id === candidateId ? data.candidate : c))
        );
        setPaginatedCandidates((prev) =>
          prev.map((c) => (c._id === candidateId ? data.candidate : c))
        );
        toast.success("Comment deleted successfully");
        return true;
      }
      return false;
    } catch (err) {
      console.error("Error deleting comment:", err);
      toast.error("Failed to delete comment");
      return false;
    }
  }, []);

  const clearNotes = useCallback(async (candidateId: string, role: string) => {
    try {
      const { data } = await axios.patch(`${API_URL}/${candidateId}/clear-notes`, { role });
      if (data.success) {
        setCandidates((prev) =>
          prev.map((c) => (c._id === candidateId ? { ...c, notes: "" } : c))
        );
        setPaginatedCandidates((prev) =>
          prev.map((c) => (c._id === candidateId ? { ...c, notes: "" } : c))
        );
        toast.success("Remarks cleared successfully");
        return true;
      }
      return false;
    } catch (err) {
      console.error("Error clearing notes:", err);
      toast.error("Failed to clear remarks");
      return false;
    }
  }, []);

  const contextValue = React.useMemo(() => ({
    candidates,
    loading,
    error,
    fetchallCandidates,
    fetchCandidatesByJob,
    fetchCandidatesByUser,
    createCandidate,
    createSourceCandidate,
    updateCandidate,
    deleteCandidate,
    updateStatus,
    addComment,
    deleteComment,
    clearNotes,
    paginatedCandidates,
    statusCounts,
    pagination,
    fetchPaginatedCandidates,
    fetchPaginatedCandidatesByUser,
    fetchRoleBasedCandidates,
  }), [
    candidates,
    loading,
    error,
    fetchallCandidates,
    fetchCandidatesByJob,
    fetchCandidatesByUser,
    createCandidate,
    createSourceCandidate,
    updateCandidate,
    deleteCandidate,
    updateStatus,
    addComment,
    deleteComment,
    clearNotes,
    paginatedCandidates,
    statusCounts,
    pagination,
    fetchPaginatedCandidates,
    fetchPaginatedCandidatesByUser,
    fetchRoleBasedCandidates,
  ]);

  return (
    <CandidateContext.Provider value={contextValue}>
      {children}
    </CandidateContext.Provider>
  );
};

export const useCandidateContext = () => {
  const context = useContext(CandidateContext);
  console.log("CandidateContext check:", !!context);
  if (!context)
    throw new Error(
      "useCandidateContext must be used within a CandidateProvider"
    );
  return context;
};
