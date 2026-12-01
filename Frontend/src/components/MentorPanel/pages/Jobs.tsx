import { Link, useNavigate } from "react-router-dom";
import "./requirements-design.css";
import { useEffect, useState, useMemo } from "react";
import {
  Plus,
  Briefcase,
  Search,
  Users,
  CalendarCheck,
} from "lucide-react";
import { JobForm } from "./JobForm";
import { useJobContext } from "../../../context/DataProvider";
import { useCandidateContext } from "../../../context/CandidatesProvider"; // Added
import { JobDetailsModal } from "./JobDetailedView";
import { useAuth } from "../../../context/AuthProvider";
import JobCard from "./Job/listjobs";
import { useClientsContext } from "../../../context/ClientsProvider"; // Added

import { useUserContext } from "../../../context/UserProvider";
import { formatDate } from "../../../utils/dateUtils";

interface JobType {
  _id: string;
  title: string;
  description?: string;
  department?: string;
  location?: string | { name: string }[];
  employmentType?: string;
  noOfPositions?: number;
  status?: string;
  candidateCount?: number;
  newResponses?: number;
  shortlisted?: number;
  interviewed?: number;
  selected?: number;
  joined?: number;
  createdAt?: string;
  CreatedBy?: { _id: string; name: string } | string;
  clientId?: { _id: string; companyName: string; logo?: string };
}


interface JobsManagerProps {
  recruiterView?: boolean;
  initialFormOpen?: boolean;
  onFormClose?: () => void;
  initialSearchTerm?: string;
}

export const JobsManager = ({
  recruiterView = false,
  initialFormOpen = false,
  onFormClose,
  initialSearchTerm = "",
}: JobsManagerProps = {}) => {
  // console.log("JobsManager rendered. onNavigateToCandidates defined:", !!onNavigateToCandidates);
  /* New Pagination Logic */
  const {
    paginatedJobs: staffJobs,
    pagination: staffPagination,
    fetchPaginatedJobs,
    loading: staffLoading,
    deleteJob,
    updateJobStatus,
    jobs
  } = useJobContext();

  const { users, fetchUsers } = useUserContext(); // Added to get reportees for scoping
  const { fetchClients } = useClientsContext(); // Added
  const { candidates, fetchallCandidates } = useCandidateContext(); // Get all candidates

  const { user } = useAuth();
  const navigate = useNavigate();
  const [myRequirements, setMyRequirements] = useState<{
    jobs: typeof staffJobs;
    totalJobs: number;
    totalPages: number;
    stats: { activeClients: number; activeJobs: number; positionsLeft: number };
  } | null>(null);
  const [myLoading, setMyLoading] = useState(true);
  const [myError, setMyError] = useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const paginatedJobs = recruiterView ? myRequirements?.jobs || [] : staffJobs;
  const pagination = recruiterView ? myRequirements : staffPagination;
  const loading = recruiterView ? myLoading : staffLoading;
  const storageKey = recruiterView ? "ats_recruiter_jobs" : "ats_jobs";

  const candidateUrl = (id: string | undefined, status: string) => {
    const params = new URLSearchParams({ requirementId: id || "" });
    if (status !== "all") params.set("status", status);
    return "/Recruiter/candidates?" + params.toString();
  };


  // Fetch candidates and users for stats calculation
  useEffect(() => {
    if (recruiterView) return;
    fetchallCandidates();
    fetchUsers();
    fetchClients();
  }, [recruiterView]);

  // Scoping logic for Stats
  const scopedData = useMemo(() => {
    if (recruiterView) return { scopedJobs: [], scopedCandidates: [] };
    if (!user || !jobs || !candidates || !users) return { scopedJobs: jobs, scopedCandidates: candidates };

    // Admin sees all
    if (user.designation === "Admin") return { scopedJobs: jobs, scopedCandidates: candidates };

    const isReportee = (u: any, parentId: string) => {
      if (!parentId) return false;
      const pidStr = String(parentId);
      const isDirect = String(u?.reporter?._id || u?.reporter) === pidStr;
      const isSecondary = Array.isArray(u?.secondary_managers) && 
        u.secondary_managers.some((sm: any) => String(sm?._id || sm) === pidStr);
      return isDirect || isSecondary;
    };

    const directReportees = users.filter((u: any) => isReportee(u, user._id));

    const directMentors = directReportees.filter((u: any) => u.designation?.toLowerCase() === "mentor");
    const directMentorIds = directMentors.map((u: any) => String(u._id));

    let allReporteeIds = [...directReportees.map((u: any) => String(u._id))];
    if (user.designation?.toLowerCase() === "manager") {
      directReportees.forEach((mentor: any) => {
        const mentorReportees = users.filter((u: any) => isReportee(u, mentor._id));
        allReporteeIds = [...allReporteeIds, ...mentorReportees.map((u: any) => String(u._id))];
      });
    }

    const scopedJobs = jobs.filter((job: any) => {
      const creatorId = job.CreatedBy?._id || job.CreatedBy;

      let isCreatorOrReportee = false;
      let checkIds = allReporteeIds;

      if (user.designation === "Manager") {
        // Manager: see jobs created by self, mentors, and recruiters in their team
        isCreatorOrReportee = creatorId === user._id || allReporteeIds.includes(String(creatorId));
        checkIds = directMentorIds; // For Mentors, check direct Mentors
      } else if (user.designation === "Mentor") {
        // Mentor: specifically see jobs created by themselves,
        // OR where they are assigned as mentors,
        // OR where they or their team are assigned as recruiters
        isCreatorOrReportee = creatorId === user._id;
        checkIds = []; // No extra checkIds for assignedMentors (only themselves)
      } else {
        // Recruiter and others
        isCreatorOrReportee = creatorId === user._id || allReporteeIds.includes(creatorId);
        checkIds = allReporteeIds;
      }

      // Visibility for Assigned Recruiters and Assigned Mentors
      const assignedRecruiters = job.assignedRecruiters || [];
      const assignedMentors = job.assignedMentors || [];

      const isAssignedRecruiter = assignedRecruiters.some((recId: any) => {
        const id = typeof recId === 'object' ? recId._id : recId;
        return id === user._id || allReporteeIds.includes(id);
      });

      const isAssignedMentor = assignedMentors.some((mId: any) => {
        const id = typeof mId === 'object' ? mId._id : mId;
        return id === user._id || checkIds.includes(id);
      });

      return isCreatorOrReportee || isAssignedRecruiter || isAssignedMentor;
    });

    const scopedCandidates = candidates.filter((c: any) => {
      const creatorId = c.createdBy?._id || c.createdBy;
      return creatorId === user._id || allReporteeIds.includes(creatorId);
    });

    return { scopedJobs, scopedCandidates, allReporteeIds };
  }, [recruiterView, user, jobs, candidates, users]);

  // Team users for dropdowns (scoped to the logged-in user's hierarchy)
  const { createdByUsers, assignedToUsers } = useMemo(() => {
    const empty = { createdByUsers: [], assignedToUsers: [] };
    if (recruiterView || !user || !users) return empty;
    const activeUsers = users.filter((u: any) => !u.isDisabled);
    const role = user.designation?.toLowerCase();

    const uniqueById = (items: any[]) => {
      const seen = new Set<string>();
      return items
        .filter(Boolean)
        .filter((item: any) => {
          const id = String(item._id);
          if (seen.has(id)) return false;
          seen.add(id);
          return true;
        })
        .sort((a: any, b: any) => String(a.name || "").localeCompare(String(b.name || "")));
    };

    const onlyCreators = (items: any[]) => uniqueById(items.filter((item: any) => (
      ["manager", "mentor"].includes(String(item.designation || "").toLowerCase())
    )));

    // Admin sees all active managers and mentors in Created By, and all active users in Assigned To.
    if (role === "admin") {
      const all = uniqueById(activeUsers);
      return { createdByUsers: onlyCreators(all), assignedToUsers: all };
    }

    const isReportee = (u: any, parentId: string) => {
      if (!parentId) return false;
      const pidStr = String(parentId);
      const isDirect = String(u?.reporter?._id || u?.reporter) === pidStr;
      const isSecondary = Array.isArray(u?.secondary_managers) && 
        u.secondary_managers.some((sm: any) => String(sm?._id || sm) === pidStr);
      return isDirect || isSecondary;
    };

    const self = activeUsers.find((u: any) => String(u._id) === String(user._id)) || user;

    if (role === "manager") {
      const managerMentors = activeUsers.filter((u: any) => (
        u.designation?.toLowerCase() === "mentor" && isReportee(u, user._id)
      ));
      const managerMentorIds = new Set(managerMentors.map((u: any) => String(u._id)));
      const mentorRecruiters = activeUsers.filter((u: any) => (
        u.designation?.toLowerCase() === "recruiter" &&
        Array.from(managerMentorIds).some((mentorId) => isReportee(u, mentorId))
      ));

      const team = uniqueById([self, ...managerMentors, ...mentorRecruiters]);
      return { createdByUsers: onlyCreators(team), assignedToUsers: team };
    }

    if (role === "mentor") {
      const mentorRecruiters = activeUsers.filter((u: any) => (
        u.designation?.toLowerCase() === "recruiter" && isReportee(u, user._id)
      ));
      const team = uniqueById([self, ...mentorRecruiters]);
      return { createdByUsers: onlyCreators(team), assignedToUsers: team };
    }

    const team = uniqueById([self]);
    return { createdByUsers: onlyCreators(team), assignedToUsers: team };
  }, [recruiterView, user, users]);

  const { scopedJobs, scopedCandidates } = scopedData;






  const [showForm, setShowForm] = useState(initialFormOpen);
  const [editingJob, setEditingJob] = useState<any | null>(null);

  // Persistence logic for filters
  const [searchTerm, setSearchTerm] = useState(() => sessionStorage.getItem(storageKey + '_searchTerm') || initialSearchTerm);
  const [clientSearchTerm, setClientSearchTerm] = useState(() => sessionStorage.getItem(storageKey + '_clientSearchTerm') || "");
  const [filterStatus, setFilterStatus] = useState<string>(() => sessionStorage.getItem(storageKey + '_filterStatus') || "all");
  const [filterCreatedBy, setFilterCreatedBy] = useState<string>(() => sessionStorage.getItem(storageKey + '_filterCreatedBy') || "all");
  const [filterAssignedTo, setFilterAssignedTo] = useState<string>(() => sessionStorage.getItem(storageKey + '_filterAssignedTo') || "all");
  const [currentPage, setCurrentPage] = useState(() => Number(sessionStorage.getItem(storageKey + '_currentPage')) || 1);

  // Update session storage when filters change
  useEffect(() => {
    sessionStorage.setItem(storageKey + '_searchTerm', searchTerm);
    sessionStorage.setItem(storageKey + '_clientSearchTerm', clientSearchTerm);
    sessionStorage.setItem(storageKey + '_filterStatus', filterStatus);
    sessionStorage.setItem(storageKey + '_filterCreatedBy', filterCreatedBy);
    sessionStorage.setItem(storageKey + '_filterAssignedTo', filterAssignedTo);
    sessionStorage.setItem(storageKey + '_currentPage', currentPage.toString());
  }, [searchTerm, clientSearchTerm, filterStatus, filterCreatedBy, filterAssignedTo, currentPage]);

  useEffect(() => {
    if (initialSearchTerm) {
      setSearchTerm(initialSearchTerm);
    }
  }, [initialSearchTerm]);

  const limit = 10;
  const [inspectedJobId, setInspectedJobId] = useState<string | null>(null);
  const [selectedJob, setSelectedJob] = useState<JobType | null>(null);

  useEffect(() => {
    if (filterCreatedBy === "all") return;
    const isValidCreatedBy = createdByUsers.some((u: any) => String(u._id) === String(filterCreatedBy));
    if (!isValidCreatedBy) {
      setFilterCreatedBy("all");
    }
  }, [createdByUsers, filterCreatedBy]);

  // Calculate Stats
  const staffStats = useMemo(() => {
    // Apply filters to scopedJobs for stats calculation
    const filteredJobsForStats = scopedJobs.filter((job: any) => {
      // 1. Status Filter (mirroring server logic)
      if (filterStatus !== "all" && job.status !== filterStatus) return false;

      // 2. Search Filter (Title, Dept, Location, Employment Type)
      if (searchTerm) {
        const searchRegex = new RegExp(searchTerm, "i");
        const locationMatch = Array.isArray(job.location)
          ? job.location.some((loc: any) => searchRegex.test(loc.name))
          : searchRegex.test(job.location || "");

        const basicMatch = searchRegex.test(job.title || "") ||
          searchRegex.test(job.department || "") ||
          searchRegex.test(job.employmentType || "");

        if (!basicMatch && !locationMatch) return false;
      }

      // 3. Client Search Filter
      if (clientSearchTerm) {
        const clientSearchRegex = new RegExp(clientSearchTerm, "i");
        if (!clientSearchRegex.test(job.clientId?.companyName || "")) return false;
      }

      return true;
    });

    const openJobsInFiltered = filteredJobsForStats.filter(j => j.status === 'Open');
    const openJobIdsInFiltered = new Set(openJobsInFiltered.map(j => (j._id || "").toString()));

    const getCandidateJobId = (c: any) => {
      const jid = c.jobId?._id || c.jobId;
      return jid ? String(jid) : null;
    };

    const isOpenJobCandidate = (c: any) => {
      const jid = getCandidateJobId(c);
      return jid && openJobIdsInFiltered.has(jid);
    };

    // 1. Active Jobs (Open jobs in the filtered set)
    const activeJobsCount = openJobsInFiltered.length;

    // 2. Active Clients (Unique clients linked to Open jobs in the filtered set)
    const uniqueClientIds = new Set(
      openJobsInFiltered
        .map(j => {
          const cid = j.clientId;
          if (!cid) return null;
          return typeof cid === "object" && cid._id ? cid._id : String(cid);
        })
        .filter(Boolean)
    );
    const activeClientsCount = uniqueClientIds.size;

    // 3. Positions Left (Calculated for Open jobs in the filtered set: sum(positions) - sum(joined))
    const totalPositions = openJobsInFiltered.reduce((sum, job) => sum + (Number(job.noOfPositions) || 0), 0);
    const joinedCount = scopedCandidates.filter(c =>
      c.status === "Joined" && isOpenJobCandidate(c)
    ).length;
    const positionsLeftCount = Math.max(0, totalPositions - joinedCount);

    return {
      activeJobs: activeJobsCount,
      activeClients: activeClientsCount,
      positionsLeft: positionsLeftCount
    };
  }, [scopedJobs, scopedCandidates, searchTerm, clientSearchTerm, filterStatus]);

  // Simulated user permissions
  const canManageJobs = !recruiterView;
  const stats = recruiterView ? myRequirements?.stats || { activeClients: 0, activeJobs: 0, positionsLeft: 0 } : staffStats;

  useEffect(() => {
    if (!recruiterView || !user?._id) return;
    const controller = new AbortController();
    setMyLoading(true);
    setMyError(false);
    const timer = setTimeout(async () => {
      const params = new URLSearchParams({
        page: String(currentPage), limit: String(limit),
        search: searchTerm, clientSearch: clientSearchTerm, status: filterStatus
      });
      try {
        const response = await fetch(`${import.meta.env.VITE_BACKEND_URL}/api/jobs/my-requirements?${params}`, {
          headers: { Authorization: `Bearer ${localStorage.getItem("token") || ""}` },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Could not load requirements");
        const data = await response.json();
        if (!controller.signal.aborted) {
          setMyRequirements(data);
          if (currentPage > Math.max(1, data.totalPages)) setCurrentPage(Math.max(1, data.totalPages));
        }
      } catch {
        if (!controller.signal.aborted) { setMyError(true); setMyRequirements(null); }
      } finally {
        if (!controller.signal.aborted) setMyLoading(false);
      }
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [recruiterView, user?._id, currentPage, limit, searchTerm, clientSearchTerm, filterStatus, refreshVersion]);

  // Replaces the old useEffect(fetchJobs)
  useEffect(() => {
    if (recruiterView) return;
    const timer = setTimeout(() => {
      fetchPaginatedJobs(currentPage, limit, {
        search: searchTerm,
        clientSearch: clientSearchTerm,
        status: filterStatus,
        createdBy: filterCreatedBy,
        assignedTo: filterAssignedTo,
        userId: user?._id || "",
        role: user?.designation || ""
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [currentPage, searchTerm, clientSearchTerm, filterStatus, filterCreatedBy, filterAssignedTo, user, recruiterView]);

  // Reset to page 1 on filter change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, clientSearchTerm, filterStatus, filterCreatedBy, filterAssignedTo]);

  useEffect(() => {
    if (initialFormOpen) setShowForm(true);
  }, [initialFormOpen]);

  const handleDelete = async (id: string) => {
    if (!confirm("Are you sure you want to delete this job?")) return;
    await deleteJob(id, user?._id || "");
    // Refresh current page
    fetchPaginatedJobs(currentPage, limit, {
      search: searchTerm,
      clientSearch: clientSearchTerm,
      status: filterStatus,
      createdBy: filterCreatedBy,
      assignedTo: filterAssignedTo,
      userId: user?._id || "",
      role: user?.designation || ""
    });
  };

  const handleEdit = (job: any) => {
    setEditingJob(job);
    setShowForm(true);
  };

  const handleCloseForm = () => {
    setShowForm(false);
    setEditingJob(null);
    if (onFormClose) onFormClose();
    // Refresh to reflect changes
    fetchPaginatedJobs(currentPage, limit, {
      search: searchTerm,
      clientSearch: clientSearchTerm,
      status: filterStatus,
      createdBy: filterCreatedBy,
      assignedTo: filterAssignedTo,
      userId: user?._id || "",
      role: user?.designation || ""
    });
  };

  const inspectedJob = paginatedJobs.find(job => job._id === inspectedJobId) || paginatedJobs[0];
  const totalPages = pagination?.totalPages || 1;
  const visiblePages = [...new Set([1, currentPage - 1, currentPage, currentPage + 1, totalPages])]
    .filter(page => page >= 1 && page <= totalPages).sort((a, b) => a - b);

  return (
    <div className="requirements-page space-y-6">
      {/* Header */}
      <div className="requirements-heading flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="requirements-title">
            <span>Flight Deck View</span>
            <h2 className="font-bold">{recruiterView ? "My Requirements" : "Open Requirements"}</h2>
          </div>
          <p className="text-sm sm:text-base text-gray-600 mt-1">{recruiterView ? "Review your assigned requirements and upload candidates" : "Manage requirement postings and openings"}</p>
        </div>
        {canManageJobs && (
          <button
            onClick={() => setShowForm(true)}
            className="flex items-center justify-center space-x-2 px-6 py-3 bg-gradient-to-r from-orange-500 to-orange-600 text-white rounded-xl font-bold hover:from-orange-600 hover:to-orange-700 transition shadow-md hover:shadow-orange-200/50 w-full sm:w-auto"
          >
            <Plus className="w-5 h-5" />
            <span>Post New Requirement</span>
          </button>
        )}
      </div>

      {/* Stats Grid */}
      <div className="requirements-summary grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {/* Active Clients */}
        <div className="bg-white rounded-2xl shadow-sm p-5 sm:p-6 border border-gray-100 flex justify-between items-center group hover:shadow-md transition-all">
          <div>
            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1 group-hover:text-blue-600 transition-colors">Active Clients</p>
            <h3 className="text-2xl sm:text-3xl font-extrabold text-gray-800">{stats.activeClients}</h3>
          </div>
          <div className="bg-blue-50 text-blue-600 p-3 sm:p-4 rounded-2xl group-hover:bg-blue-100 transition-colors">
            <Users size={24} />
          </div>
        </div>

        {/* Positions Left */}
        <div className="bg-white rounded-2xl shadow-sm p-5 sm:p-6 border border-gray-100 flex justify-between items-center group hover:shadow-md transition-all">
          <div>
            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1 group-hover:text-emerald-600 transition-colors">Positions Left</p>
            <h3 className="text-2xl sm:text-3xl font-extrabold text-gray-800">{stats.positionsLeft}</h3>
          </div>
          <div className="bg-emerald-50 text-emerald-600 p-3 sm:p-4 rounded-2xl group-hover:bg-emerald-100 transition-colors">
            <CalendarCheck size={24} />
          </div>
        </div>

        {/* Active Requirements (Jobs) */}
        <div className="bg-white rounded-2xl shadow-sm p-5 sm:p-6 border border-gray-100 flex justify-between items-center group hover:shadow-md transition-all sm:col-span-2 lg:col-span-1">
          <div>
            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1 group-hover:text-amber-600 transition-colors">Active Requirements</p>
            <h3 className="text-2xl sm:text-3xl font-extrabold text-gray-800">{stats.activeJobs}</h3>
          </div>
          <div className="bg-amber-50 text-amber-600 p-3 sm:p-4 rounded-2xl group-hover:bg-amber-100 transition-colors">
            <Briefcase size={24} />
          </div>
        </div>
      </div>


      {/* Search + Filter */}
      <div className="requirements-filters bg-white rounded-2xl p-4 shadow-sm border border-gray-100">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="relative group">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-5 h-5 group-focus-within:text-orange-500 transition-colors" />
            <input
              type="text"
              placeholder="Search by title, dept, loc..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2 text-sm border border-gray-200 rounded-xl focus:ring-4 focus:ring-orange-500/10 focus:border-orange-500 transition-all bg-gray-50/50 font-medium"
            />
          </div>

          <div className="relative group">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-5 h-5 group-focus-within:text-orange-500 transition-colors" />
            <input
              type="text"
              placeholder="Search by client name..."
              value={clientSearchTerm}
              onChange={(e) => setClientSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2 text-sm border border-gray-200 rounded-xl focus:ring-4 focus:ring-orange-500/10 focus:border-orange-500 transition-all bg-gray-50/50 font-medium"
            />
          </div>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="w-full px-4 py-2 text-sm border border-gray-200 rounded-xl focus:ring-4 focus:ring-orange-500/10 focus:border-orange-500 transition-all bg-gray-50/50 font-bold text-gray-700 cursor-pointer outline-none"
          >
            <option value="all">All Statuses</option>
            <option value="Open">Open</option>
            <option value="Closed">Closed</option>
            <option value="On Hold">On Hold</option>
          </select>

          {canManageJobs && <>
          <select
            value={filterCreatedBy}
            onChange={(e) => setFilterCreatedBy(e.target.value)}
            className="w-full px-4 py-2 text-sm border border-gray-200 rounded-xl focus:ring-4 focus:ring-orange-500/10 focus:border-orange-500 transition-all bg-gray-50/50 font-medium text-gray-700 cursor-pointer outline-none"
          >
            <option value="all">Created By (All)</option>
            {createdByUsers.map((u: any) => (
              <option key={`c-${u._id}`} value={u._id}>{u.name}</option>
            ))}
          </select>

          <select
            value={filterAssignedTo}
            onChange={(e) => setFilterAssignedTo(e.target.value)}
            className="w-full px-4 py-2 text-sm border border-gray-200 rounded-xl focus:ring-4 focus:ring-orange-500/10 focus:border-orange-500 transition-all bg-gray-50/50 font-medium text-gray-700 cursor-pointer outline-none"
          >
            <option value="all">Assigned To (All)</option>
            {assignedToUsers.map((u: any) => (
              <option key={`a-${u._id}`} value={u._id}>{u.name}</option>
            ))}
          </select>
          </>}
        </div>
      </div>

      <div className="requirements-workspace">
        <section className="requirements-queue" aria-label="Requirements">
          <div className="requirements-queue-heading">
            <h3><span className="requirement-queue-beacon" /> Triage Queue</h3>
            <span>Showing {paginatedJobs.length} {paginatedJobs.length === 1 ? "Item" : "Items"}</span>
          </div>
          <div className="requirement-queue-items" key={currentPage}>
          {loading ? <div className="requirements-empty" role="status">Loading requirements...</div> : paginatedJobs.map(job => (
            <button type="button" key={job._id} className={`requirement-queue-card ${inspectedJob?._id === job._id ? "is-selected" : ""}`}
              aria-pressed={inspectedJob?._id === job._id} onClick={() => setInspectedJobId(job._id)}>
              <div className="requirement-queue-top">
                <span className="requirement-queue-indicator" aria-hidden="true">{inspectedJob?._id === job._id ? "✓" : ""}</span>
                <span className="requirement-avatar">{job.clientId?.companyName?.slice(0, 2).toUpperCase() || "RQ"}</span>
                <div className="requirement-queue-title"><h4>{job.title} {inspectedJob?._id === job._id && <span className="requirement-active-inspect">Active Inspect</span>}</h4><p>{job.clientId?.companyName || "No client assigned"}</p><span>{Array.isArray(job.location) ? job.location.map((loc: any) => loc.name).join(", ") : job.location || "Location not specified"}</span></div>
                <span className={`requirement-status ${job.status === "Open" ? "is-open" : ""}`}>{job.status || "Open"}</span>
              </div>
              <div className="requirement-queue-meta">
                <span>Total: <b>{job.candidateCount || 0}</b></span><span>Interview: <b>{job.interviewed || 0}</b></span><span>Shortlisted: <b>{job.shortlisted || 0}</b></span>
                <span className="requirement-queue-date">{job.createdAt ? formatDate(job.createdAt) : ""} {typeof job.CreatedBy === "object" && job.CreatedBy?.name ? "by " + job.CreatedBy.name : ""}</span>
              </div>
            </button>
          ))}
          </div>
        </section>
        {inspectedJob && !loading && <section key={inspectedJob._id} className="requirement-inspector" aria-label="Selected requirement">
          {(() => { const job = inspectedJob; return (
            <JobCard
              key={job._id}
              id={job._id}
              title={job.title}
              location={
                Array.isArray(job.location)
                  ? job.location.map((loc: any) => loc.name).join(", ")
                  : job.location || "—"
              }
              client={
                job.clientId
                  ? {
                    companyName: job.clientId.companyName,
                    logo: job.clientId.logo,
                  }
                  : undefined
              }
              tags={[job.department, job.employmentType, job.status].filter(
                Boolean
              )}
              totalResponses={job.candidateCount || 0}
              newResponses={job.newResponses || 0}
              shortlisted={job.shortlisted || 0}
              interviewed={job.interviewed || 0}
              selected={job.selected || 0}
              joined={job.joined || 0}
              postedBy={typeof job.CreatedBy === 'object' && job.CreatedBy ? job.CreatedBy.name : "You"}
              positions={job.noOfPositions}
              status={job.status}
              postedDate={
                job.createdAt
                  ? formatDate(job.createdAt)
                  : "N/A"
              }
              jdFile={(job as any).jdFile}
              jdFileName={(job as any).jdFileName}
              onView={() => setSelectedJob(job as any)}
              onCandidates={recruiterView ? status => navigate(candidateUrl(job._id, status || "all")) : undefined}
              onUploadCandidate={recruiterView && job.status === "Open" ? () => navigate(`/Recruiter/upload-candidate/${job._id}`) : undefined}
              readOnly={recruiterView}
              onEdit={canManageJobs ? () => handleEdit(job) : undefined}
              onDelete={canManageJobs ? () => handleDelete(job._id as string) : undefined}
              onStatusChange={canManageJobs ? (id, status) => updateJobStatus(id, status, user?._id || "") : undefined}
              onRefresh={() => {
                if (recruiterView) { setRefreshVersion(version => version + 1); return; }
                fetchPaginatedJobs(currentPage, limit, {
                  search: searchTerm,
                  clientSearch: clientSearchTerm,
                  status: filterStatus,
                  createdBy: filterCreatedBy,
                  assignedTo: filterAssignedTo,
                  userId: user?._id || "",
                  role: user?.designation || ""
                });
              }}
            />
          ); })()}
          <section className="requirement-info-panel requirement-funnel">
            <div className="requirement-funnel-heading"><h3>Hiring Pipeline Funnel Telemetry</h3><span>{inspectedJob.candidateCount ? Math.round(((inspectedJob.joined || 0) / inspectedJob.candidateCount) * 100) : 0}% Conversion Rate</span></div>
            <div className="requirement-funnel-track" aria-label="Joined candidates as a share of total responses"><span style={{ width: `${inspectedJob.candidateCount ? Math.min(100, ((inspectedJob.joined || 0) / inspectedJob.candidateCount) * 100) : 0}%` }} /></div>
            <div className="requirement-funnel-stages">
              {[
                { label: "Sourced", status: "all", count: inspectedJob.candidateCount },
                { label: "Shortlisted", status: "Shortlisted", count: inspectedJob.shortlisted },
                { label: "Profile Shared", status: "Profile Shared", count: inspectedJob.profileShared },
                { label: "Interviewed", status: "Interviewed", count: inspectedJob.interviewed },
                { label: "Closed", status: "Joined", count: inspectedJob.joined },
              ].map(({ label, status, count }) => (
                <Link key={status} title={status === "all" ? "View all candidates" : "View " + status + " candidates"} to={recruiterView ? candidateUrl(inspectedJob._id, status) : `${inspectedJob._id}/candidates`} state={{ status }}>
                  <strong>{count ?? 0}</strong>
                  <span>{label}</span>
                </Link>
              ))}
            </div>
          </section>
          <div className="requirement-specifications">
            {!recruiterView && <section className="requirement-info-panel"><h3>Recruiter Assignment &amp; Routing</h3>
              <dl><div><dt>Created By</dt><dd>{typeof inspectedJob.CreatedBy === "object" ? inspectedJob.CreatedBy?.name : "You"}</dd></div>
              <div><dt>Primary Recruiter</dt><dd>{(inspectedJob as any).leadRecruiter?.name || "Not assigned"}</dd></div>
              <div><dt>Co-Assigned</dt><dd>{((inspectedJob as any).assignedRecruiters || []).map((rec: any) => rec.name).filter(Boolean).join(", ") || "Not assigned"}</dd></div></dl>
            </section>}
            <section className="requirement-info-panel"><h3>Position Specifications</h3>
              <dl><div><dt>Location Headquarters</dt><dd>{Array.isArray(inspectedJob.location) ? inspectedJob.location.map((loc: any) => loc.name).join(", ") : inspectedJob.location || "Not specified"}</dd></div>
              <div><dt>Target Positions</dt><dd>{Math.max(0, (inspectedJob.noOfPositions || 0) - (inspectedJob.joined || 0))} of {inspectedJob.noOfPositions || 0}</dd></div>
              <div><dt>Posting status</dt><dd>{inspectedJob.status}</dd></div></dl>
            </section>
          </div>
        </section>}
      </div>

      <nav className="requirements-pagination" aria-label="Requirements pagination">
        <p>
          Showing <strong>{pagination?.totalJobs ? (currentPage - 1) * limit + 1 : 0}</strong> to <strong>{Math.min(currentPage * limit, pagination?.totalJobs || 0)}</strong> of <strong>{pagination?.totalJobs || 0}</strong> requirements <span>({currentPage} of {totalPages})</span>
        </p>
        <div>
          <button type="button" onClick={() => setCurrentPage(currentPage - 1)} disabled={currentPage <= 1}>Prev</button>
          {visiblePages.map((page, index) => (
            <span className="requirements-page-choice" key={page}>
              {index > 0 && page - visiblePages[index - 1] > 1 && <span aria-hidden="true">…</span>}
              <button type="button" aria-label={`Page ${page}`} aria-current={page === currentPage ? "page" : undefined} onClick={() => setCurrentPage(page)}>{page}</button>
            </span>
          ))}
          <button type="button" onClick={() => setCurrentPage(currentPage + 1)} disabled={currentPage >= totalPages}>Next</button>
        </div>
      </nav>

      {/* No Results */}
      {!loading && paginatedJobs.length === 0 && (
        <div className="bg-white rounded-xl p-12 text-center shadow-md border border-gray-200">
          <Briefcase className="w-16 h-16 text-gray-300 mx-auto mb-4" />
          <h3 className="text-xl font-semibold text-gray-600 mb-2">
            {myError ? "Could not load your requirements" : "No requirements found"}
          </h3>
          <p className="text-gray-500">
            {searchTerm || filterStatus !== "all"
              ? "Try adjusting your filters"
              : recruiterView ? "Your assigned requirements will appear here" : "Get started by posting a new requirement"}
          </p>
        </div>
      )}
      {selectedJob && (
        <JobDetailsModal
          job={selectedJob}
          refreshDetails={!recruiterView}
          onClose={() => setSelectedJob(null)}
        />
      )}

      {/* Job Form */}
      {showForm && <JobForm job={editingJob} onClose={handleCloseForm} />}
    </div>
  );
};
