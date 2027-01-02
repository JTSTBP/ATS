import ProfileSource from "./ProfileSource";
import {SourceScreen} from "../Common/Screening";
import { Autocomplete, TextField } from "@mui/material";
import CompanionDownload from "./CompanionDownload";
import EmailConnection from "./EmailConnection";
import CandidateEmailReplies from './CandidateEmailReplies';
import TeamEmailSequences from './TeamEmailSequences';
import FollowUpReport from "./FollowUpReport";
import "./FollowUps.css";
import { useAuth } from "../../context/AuthProvider";
import { useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  Briefcase, MapPin, Plus, Clock3, ChevronRight,
  ChevronDown,
  Linkedin,
  Check,
  CheckCircle,
  Copy,
  ExternalLink,
  Eye,
  Pencil,
  Mail,
  MessageCircle,
  Phone,
  RefreshCw,
  Search,
  Send,
  Upload,
  Trash2,
  Users,
  X,
} from "lucide-react";

const API_BASE_URL = import.meta.env.VITE_BACKEND_URL;
const API_URL = `${API_BASE_URL}/api/recruiter/follow-ups`;

const CANDIDATE_STATUSES = ["Not interested", "Wrong number", "No answer", "Busy", "Lineup"];

const CALL_STATUSES = ["Connected", "No Answer", "Busy", "Switched Off", "Not Reachable", "Call Back Later"];
const CALL_OUTCOMES = [
  "Interested",
  "Not Interested",
  "Call Back",
  "Need More Information",
  "Interview Interested",
  "Salary Issue",
  "Location Issue",
  "Notice Period Issue",
  "Wrong Number",
  "Other",
];
const FOLLOW_UP_TYPES = ["Call", "Email", "WhatsApp", "Interview Reminder", "JD Sharing", "General Follow-up", "Joining Reminder", "Custom"];
const EMAIL_CATEGORIES = ["No Answer", "Call Back", "Job Opportunity", "JD Sharing", "Interested Candidate", "Interview Reminder", "Interview Follow-up", "Offer Follow-up", "Joining Reminder", "Custom"];

const requirementTabs = ["Overview", "Candidates", "Call Tracking", "Emails", "WhatsApp", "Follow-ups", "Activity"];
const todayDate = () => new Date().toISOString().slice(0, 10);
const nowTime = () => new Date().toTimeString().slice(0, 5);
const formatDate = (value?: string) => value ? new Date(value).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "-";
const formatDateTime = (value?: string) => value ? new Date(value).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "-";
const getRequirementId = (candidate: any) => {
  const requirement = candidate?.requirementId ?? candidate?.jobId;
  if (typeof requirement === "string") return requirement;
  return requirement?._id || "";
};

function statusBadge(status: string) {
  const styles: Record<string, string> = {
    Pending: "bg-amber-50 text-amber-700 border-amber-100",
    Completed: "bg-emerald-50 text-emerald-700 border-emerald-100",
    Cancelled: "bg-slate-50 text-slate-600 border-slate-200",
    Overdue: "bg-red-50 text-red-700 border-red-100",
    Open: "bg-green-50 text-green-700 border-green-100",
    Draft: "bg-blue-50 text-blue-700 border-blue-100",
    Ready: "bg-emerald-50 text-emerald-700 border-emerald-100",
    Active: "bg-indigo-50 text-indigo-700 border-indigo-100",
    Empty: "bg-slate-50 text-slate-600 border-slate-200",
    Stopped: "bg-red-50 text-red-700 border-red-100",
    generated: "bg-blue-50 text-blue-700 border-blue-100",
    reviewed: "bg-emerald-50 text-emerald-700 border-emerald-100",
    scheduled: "bg-indigo-50 text-indigo-700 border-indigo-100",
    sent: "bg-green-50 text-green-700 border-green-100",
    failed: "bg-red-50 text-red-700 border-red-100",
    stopped: "bg-red-50 text-red-700 border-red-100",
  };
  return `inline-flex rounded-full border px-2.5 py-1 text-xs font-bold ${styles[status] || "bg-blue-50 text-blue-700 border-blue-100"}`;
}



function ModalShell({ title, children, onClose }: any) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-2 sm:p-4">
      <div className="followups-modal max-h-[94dvh] w-full max-w-3xl overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 p-4 sm:px-6">
          <h3 className="min-w-0 break-words font-bold text-slate-900">{title}</h3>
          <button onClick={onClose} aria-label="Close dialog" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl hover:bg-slate-100"><X size={18} /></button>
        </div>
        <div className="max-h-[calc(94dvh-80px)] overflow-auto overscroll-contain p-4 sm:p-6">{children}</div>
      </div>
    </div>
  );
}

export default function FollowUps() {
  const { user } = useAuth();
  const isAdmin = user?.designation === "Admin";
  const [selectedCandidateIds, setSelectedCandidateIds] = useState<string[]>([]);
  const showDuplicateDetails = ["Admin", "Manager"].includes(user?.designation || "");
  const [requirements, setRequirements] = useState<any[]>([]);
  const [requirementsPage, setRequirementsPage] = useState(1);
  const [requirementsTotalPages, setRequirementsTotalPages] = useState(1);
  const [requirementsTotal, setRequirementsTotal] = useState(0);
  const [selectedRequirement, setSelectedRequirement] = useState<any | null>(null);
  const [requirementDetails, setRequirementDetails] = useState<any | null>(null);
  const [candidates, setCandidates] = useState<any[]>([]);
  const [followUps, setFollowUps] = useState<any[]>([]);
  const [calls, setCalls] = useState<any[]>([]);
  const [activity, setActivity] = useState<any[]>([]);
  const [selectedCandidate, setSelectedCandidate] = useState<any | null>(null);
  const [activeTab, setActiveTab] = useState("Overview");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState("");
  const detailRequestId = useRef(0);
  const [search, setSearch] = useState("");
  const requirementRequestId = useRef(0);
  const [status, setStatus] = useState("all");
  const [dateBy, setDateBy] = useState("candidate");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const invalidRange = Boolean(from && to && from > to);
  const [location, setLocation] = useState("");
  const [tools, setTools] = useState<"report" | "email" | null>(null);
  const [linkedStage, setLinkedStage] = useState<keyof typeof nextAction>();
  const [showLinkedIn, setShowLinkedIn] = useState(false);
  const [summary, setSummary] = useState<any>({});
  const [modal, setModal] = useState<"" | "candidate" | "call" | "followup" | "email" | "whatsapp">("");
  const [templates, setTemplates] = useState<any[]>([]);
  const [selectedTemplate, setSelectedTemplate] = useState<any | null>(null);

  const [editingCandidate, setEditingCandidate] = useState<any>(null);
  const canAssign = ['Admin', 'Manager', 'Mentor'].includes(user?.designation || '');
  const [assigned, setAssigned] = useState<Recruiter | null>(null);
  const [options, setOptions] = useState<Recruiter[]>([]);
  const [pickerStatus, setPickerStatus] = useState('');
  useEffect(() => {
    if (!canAssign || editingCandidate || modal !== 'candidate' || !selectedRequirement) return;
    const controller = new AbortController();
    setOptions([]);
    setAssigned(null);
    setPickerStatus('Loading recruiters...');
    axios.get(API_URL + '/requirements/' + selectedRequirement._id + '/recruiters', { signal: controller.signal })
      .then(({data}) => {
        setOptions(data);
        setPickerStatus(data.length ? '' : 'No eligible recruiters allocated to this requirement.');
      }).catch(() => {
        if (!controller.signal.aborted) setPickerStatus('Could not load recruiters. Reopen this form to retry.');
      });
    return () => controller.abort();
  }, [modal, selectedRequirement, editingCandidate, canAssign]);

  const [candidateForm, setCandidateForm] = useState<any>({
    candidateName: "",
    linkedinProfile: '',
    contactSource: '',
    email: "",
    phone: "",
    resume: null,
  });
  const candidateJobBoard = ['Shine', 'Naukri'].includes(candidateForm.contactSource);
  const candidateSocial = candidateForm.contactSource === 'LinkedIn';
  const candidateLegacy = Boolean(editingCandidate) && !candidateForm.contactSource;
  const candidateNameRequired = candidateSocial || candidateForm.contactSource === 'Other' || candidateLegacy;
  const candidateContactsRequired = candidateJobBoard || candidateLegacy;
  const candidateResumeRequired = candidateJobBoard && !editingCandidate?.resumeUrl;
  const [callForm, setCallForm] = useState<any>({
    callDate: todayDate(),
    callTime: nowTime(),
    status: "Connected",
    outcome: "Interested",
    notes: "",
    scheduleFollowUp: false,
    nextFollowUpDate: "",
    nextFollowUpTime: "10:00",
    followUpType: "Call",
    followUpRemarks: "",
  });
  const [followUpForm, setFollowUpForm] = useState<any>({
    type: "Call",
    dueDate: todayDate(),
    dueTime: "10:00",
    notes: "",
  });
  const [composer, setComposer] = useState<any>({
    category: "No Answer",
    recipient: "",
    subject: "",
    body: "",
    htmlBody: "",
  });
  const [draftStudio, setDraftStudio] = useState<any>({
    id: "",
    status: "Empty",
    sent: 0,
    drafts: [],
  });
  const [draftSaving, setDraftSaving] = useState("");
  const [selectedEmailSequence, setSelectedEmailSequence] = useState('');
  const [suppressionReason, setSuppressionReason] = useState('declined');
  const [whatsappTemplateLoading, setWhatsappTemplateLoading] = useState(false);
  const [whatsappTemplateError, setWhatsappTemplateError] = useState("");
  const [hasWhatsappTemplate, setHasWhatsappTemplate] = useState(false);
  const [whatsappTemplates, setWhatsappTemplates] = useState<{ label: string; body: string }[]>([]);
  const [selectedWhatsappTemplate, setSelectedWhatsappTemplate] = useState(0);

  const [duplicateWarning, setDuplicateWarning] = useState<any | null>(null);
  const [duplicateCheckLoading, setDuplicateCheckLoading] = useState(false);
  const [duplicateModalCandidate, setDuplicateModalCandidate] = useState<any | null>(null);
  const [candidateFilter, setCandidateFilter] = useState<"all" | "duplicates" | "mine">("all");
  const [candidateSearch, setCandidateSearch] = useState("");
  const [candidateStatusFilter, setCandidateStatusFilter] = useState("all");
  const [candidateDateFrom, setCandidateDateFrom] = useState("");
  const [candidateDateTo, setCandidateDateTo] = useState("");

  const [lineupCandidate, setLineupCandidate] = useState<any>(null);
  const [lineupFields, setLineupFields] = useState<any[]>([]);
  const [lineupSource, setLineupSource] = useState("");
  const [lineupValues, setLineupValues] = useState<Record<string, any>>({});
  const [lineupErrors, setLineupErrors] = useState<string[]>([]);

  const selectedCandidateId = selectedCandidate?._id;

  useEffect(() => {
    if (modal !== "candidate" || !selectedRequirement) {
      setDuplicateCheckLoading(false);
      setDuplicateWarning(null);
      return;
    }
    const email = candidateForm.email?.trim();
    const phone = candidateForm.phone?.trim();
    if (!email && !phone) {
      setDuplicateCheckLoading(false);
      setDuplicateWarning(null);
      return;
    }

    const controller = new AbortController();
    setDuplicateWarning(null);
    const timer = setTimeout(async () => {
      try {
        setDuplicateCheckLoading(true);
        const { data } = await axios.get(
          `${API_URL}/requirements/${selectedRequirement._id}/candidates/check-duplicate`,
          { params: { email, phone, ...(editingCandidate ? { candidateId: editingCandidate._id } : {}) }, signal: controller.signal }
        );
        if (controller.signal.aborted) return;
        if (data.hasDuplicate || data.canAdd === false) {
          setDuplicateWarning(data);
        } else {
          setDuplicateWarning(null);
        }
      } catch {
        // ignore check error
      } finally {
        if (!controller.signal.aborted) setDuplicateCheckLoading(false);
      }
    }, 350);

    return () => { clearTimeout(timer); controller.abort(); };
  }, [candidateForm.email, candidateForm.phone, modal, selectedRequirement, editingCandidate]);

  const loadRequirements = async (signal?: AbortSignal) => {
    const requestId = ++requirementRequestId.current;
    if (invalidRange) {
      setLoading(false);
      setRequirements([]);
      setRequirementsTotal(0);
      setRequirementsTotalPages(1);
      return;
    }
    setLoading(true);
    try {
      const { data } = await axios.get(`${API_URL}/requirements`, { params: { search: search.trim(), status, location: location.trim(), from, to, dateBy, page: requirementsPage, limit: 10 }, signal });
      if (!signal?.aborted && requestId === requirementRequestId.current) {
        setRequirements(data.requirements || []);
        setRequirementsTotalPages(Math.max(1, data.totalPages || 1));
        setRequirementsTotal(data.totalJobs || 0);
      }
    } catch (error: any) {
      if (!axios.isCancel(error) && !signal?.aborted && requestId === requirementRequestId.current) toast.error(error.response?.data?.message || "Failed to load follow-up requirements");
    } finally {
      if (!signal?.aborted && requestId === requirementRequestId.current) setLoading(false);
    }
  };

  const summaryVersion = useRef(0);
  const [report, setReport] = useState<Acceptance[] | null>();
  const loadSummary = async () => {
    const version = ++summaryVersion.current;
    await Promise.all([
      axios.get(API_URL + '/summary').then(({ data }) => {
        if (version === summaryVersion.current) setSummary(data.summary || {});
      }).catch(() => { if (version === summaryVersion.current) setSummary({}); }),
      axios.get<Acceptance[]>(API_URL + '/linkedin/acceptance').then(({ data }) => {
        if (version === summaryVersion.current) {
          setReport(data.every(row => Number.isFinite(row.firstFollowUps) && Number.isFinite(row.finalFollowUps)) ? data : null);
        }
      }).catch(() => { if (version === summaryVersion.current) setReport(null); })
    ]);
  };
  const totals = useMemo(() => report && requestTotals(report), [report]);

  useEffect(() => {
    if (!selectedRequirement) void loadSummary();
  }, [selectedRequirement]);

  useEffect(() => {
    setRequirementsPage(1);
  }, [search, status, location, from, to, dateBy]);

  useEffect(() => {
    const controller = new AbortController();
    // Invalidate earlier results as soon as the filters change.
    requirementRequestId.current += 1;
    setLoading(true);
    const timer = setTimeout(() => loadRequirements(controller.signal), search || location ? 250 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [search, status, location, from, to, dateBy, requirementsPage]);

  const openRequirement = async (requirement: any, preserveContext = false, initialTab = "Overview") => {
    const requestId = ++detailRequestId.current;
    if (!preserveContext) {
      setSelectedRequirement(requirement);
      setRequirementDetails(null);
      setSelectedCandidateIds([]);
      setCandidateStatusFilter("all");
      setCandidateDateFrom(dateBy === "candidate" ? from : "");
      setCandidateDateTo(dateBy === "candidate" ? to : "");
      setActiveTab(initialTab);
      setCandidateSearch("");
      setCandidateFilter("all");
      setSelectedCandidate(null);
      setDuplicateModalCandidate(null);
      setCandidates([]);
      setFollowUps([]);
      setCalls([]);
      setActivity([]);
    }
    setLoading(true);
    try {
      const [detailsResult, candidatesResult, followUpsResult] = await Promise.allSettled([
        axios.get(`${API_URL}/requirements/${requirement._id}`),
        axios.get(`${API_URL}/requirements/${requirement._id}/candidates`),
        axios.get(`${API_URL}/follow-ups`, { params: { requirementId: requirement._id } }),
      ]);
      if (requestId !== detailRequestId.current) return;
      const errors: string[] = [];

      if (detailsResult.status === "fulfilled") {
        setRequirementDetails(detailsResult.value.data.requirement);
        if(!requirement.title)setSelectedRequirement({...requirement,...detailsResult.value.data.requirement});
      } else {
        errors.push("requirement details");
      }

      if (candidatesResult.status === "fulfilled") {
        const refreshedCandidates = (candidatesResult.value.data.candidates || []).map((candidate: any) => ({
          ...candidate,
          requirementId: getRequirementId(candidate) || requirement._id,
        }));
        setCandidates(refreshedCandidates);
        const focus=new URLSearchParams(window.location.search).get('focus');
        if(focus&&!preserveContext)setCandidateSearch(refreshedCandidates.find((r:any)=>r._id===focus)?.name||'');
        if (preserveContext) {
          setSelectedCandidate((current: any) => current ? refreshedCandidates.find((item: any) => item._id === current._id) || null : null);
          setDuplicateModalCandidate((current: any) => current ? refreshedCandidates.find((item: any) => item._id === current._id) || null : null);
          setSelectedCandidateIds((current: string[]) => current.filter(id => refreshedCandidates.some((item: any) => item._id === id)));
        }
      } else {
        errors.push("candidates");
      }

      if (followUpsResult.status === "fulfilled") {
        setFollowUps(followUpsResult.value.data.followUps || []);
      } else {
        errors.push("scheduled follow-ups");
      }

      if (errors.length) toast.error(`Could not load ${errors.join(", ")}. Please refresh and try again.`);
    } catch (error: any) {
      if (requestId === detailRequestId.current) toast.error(error.response?.data?.message || "Failed to open requirement");
    } finally {
      if (requestId === detailRequestId.current) setLoading(false);
    }
  };

  useEffect(()=>{
    const params=new URLSearchParams(window.location.search);
    const id=params.get('requirement');
    if(id&&/^[a-f0-9]{24}$/i.test(id))void openRequirement({_id:id},false,'Candidates');
  },[]);
  const refreshCurrent = async () => {
    if (selectedRequirement) await openRequirement(selectedRequirement, true);
    else await loadRequirements();
    await loadSummary();
  };

  const openCandidateContext = async (candidate: any, nextModal: typeof modal = "") => {
    if(candidate.consent==='Do not contact'&&nextModal){toast.error('Do not contact this candidate');return}
    setSelectedCandidate(candidate);
    setComposer((prev: any) => ({ ...prev, recipient: candidate.email || candidate.phone || "" }));
    try {
      const [callsRes, activityRes] = await Promise.all([
        axios.get(`${API_URL}/candidates/${candidate._id}/calls`),
        axios.get(`${API_URL}/candidates/${candidate._id}/activity`),
      ]);
      setCalls(callsRes.data.calls || []);
      setActivity(activityRes.data.activities || []);
    } catch {
      setCalls([]);
      setActivity([]);
    }
    if (nextModal) setModal(nextModal);
  };

  const visibleFollowUps = useMemo(() => {
    if (!selectedRequirement) return followUps;
    return followUps.filter((item) => (typeof item.requirementId === "object" ? item.requirementId?._id : item.requirementId) === selectedRequirement._id);
  }, [followUps, selectedRequirement]);

  const filteredCandidates = useMemo(() => {
    return candidates.filter((candidate) => {
      if (candidateStatusFilter !== "all" && (candidate.status || "Sourced") !== candidateStatusFilter) return false;
      if (candidateFilter === "duplicates" && !candidate.isDuplicate) return false;
      if (candidateFilter === "mine" && !candidate.isOwner) return false;
      if (candidateDateFrom || candidateDateTo) {
        const addedAt = new Date(candidate.createdAt);
        if (Number.isNaN(addedAt.getTime())) return false;
        const addedDate = new Date(addedAt.getTime() + 330 * 60000).toISOString().slice(0, 10); // IST
        if (candidateDateFrom && addedDate < candidateDateFrom) return false;
        if (candidateDateTo && addedDate > candidateDateTo) return false;
      }
      if (candidateSearch.trim()) {
        const query = candidateSearch.toLowerCase();
        const matchName = String(candidate.name || "").toLowerCase().includes(query);
        const matchEmail = String(candidate.email || "").toLowerCase().includes(query);
        const matchPhone = String(candidate.phone || "").toLowerCase().includes(query);
        const matchRecruiter = String(candidate.addedBy?.name || "").toLowerCase().includes(query);
        const matchCompany = String(candidate.currentCompany || "").toLowerCase().includes(query);
        if (!matchName && !matchEmail && !matchPhone && !matchRecruiter && !matchCompany) {
          return false;
        }
      }
      return true;
    });
  }, [candidates, candidateFilter, candidateSearch, candidateDateFrom, candidateDateTo, candidateStatusFilter]);

  const resetCandidateForm = () => {
    setEditingCandidate(null);
    setCandidateForm({
      candidateName: "",
      linkedinProfile: '',
      contactSource: '',
      email: "",
      phone: "",
      resume: null,
    });
    setDuplicateWarning(null);
  };

  const addCandidate = async () => {
    if (!selectedRequirement) return;
    setSaving("candidate");
    try {
      const formData = new FormData();
      if (canAssign && !editingCandidate) {
        if (!assigned) return void toast.error('Select an allocated recruiter');
        formData.append('recruiterId', assigned._id);
      }
      Object.entries(candidateForm).forEach(([key, value]: any) => {
        if (key === "resume" && value) formData.append("resume", value);
        else if (key !== "resume") formData.append(key, value || "");
      });
      const { data } = editingCandidate
        ? await axios.patch(`${API_URL}/candidates/${editingCandidate._id}`, formData)
        : await axios.post(`${API_URL}/requirements/${selectedRequirement._id}/candidates`, formData);
      if (editingCandidate) {
        toast.success("Candidate updated successfully");
      } else if (data.isDuplicate) {
        toast.info(showDuplicateDetails ? data.message || "Candidate profile added" : "Candidate added — Duplicate");
      } else {
        toast.success(data.message || "Candidate added successfully");
      }
      if (!editingCandidate) setActiveTab("Candidates");
      setModal("");
      resetCandidateForm();
      await refreshCurrent();
    } catch (error: any) {
      toast.error(error.response?.data?.message || (editingCandidate ? "Failed to update candidate" : "Failed to add candidate"));
    } finally {
      setSaving("");
    }
  };

  const logCall = async () => {
    if (!selectedCandidateId) return;
    setSaving("call");
    try {
      await axios.post(`${API_URL}/candidates/${selectedCandidateId}/calls`, callForm);
      toast.success("Call logged");
      setModal("");
      await refreshCurrent();
      await openCandidateContext(selectedCandidate);
    } catch (error: any) {
      toast.error(error.response?.data?.message || "Failed to log call");
    } finally {
      setSaving("");
    }
  };

  const createFollowUp = async () => {
    if (!selectedCandidateId) return;
    setSaving("followup");
    try {
      await axios.post(`${API_URL}/candidates/${selectedCandidateId}/follow-ups`, followUpForm);
      toast.success("Follow-up created");
      setModal("");
      await refreshCurrent();
    } catch (error: any) {
      toast.error(error.response?.data?.message || "Failed to create follow-up");
    } finally {
      setSaving("");
    }
  };

  const updateFollowUp = async (id: string, payload: any) => {
    setSaving(id);
    try {
      await axios.patch(`${API_URL}/${id}`, payload);
      toast.success("Follow-up updated");
      await refreshCurrent();
    } catch (error: any) {
      toast.error(error.response?.data?.message || "Failed to update follow-up");
    } finally {
      setSaving("");
    }
  };

  const generateTemplates = async (channel: "email" | "whatsapp") => {
    if (!selectedCandidateId) return;
    setSaving(`${channel}-generate`);
    try {
      const { data } = await axios.post(`${API_URL}/candidates/${selectedCandidateId}/${channel}/generate`, { category: composer.category });
      setTemplates(data.templates || []);
      setSelectedTemplate(null);
    } catch (error: any) {
      toast.error(error.response?.data?.message || `Failed to generate ${channel} templates`);
    } finally {
      setSaving("");
    }
  };

  const useTemplate = (template: any) => {
    setSelectedTemplate(template);
    setComposer((prev: any) => ({
      ...prev,
      subject: template.subject || prev.subject,
      body: template.body || "",
      htmlBody: template.htmlBody || "",
      recipient: prev.recipient || (modal === "email" ? selectedCandidate?.email : selectedCandidate?.phone) || "",
    }));
  };

  const sendMessage = async (channel: "email" | "whatsapp") => {
    if (!selectedCandidateId) return;
    setSaving(`${channel}-send`);
    try {
      const idempotencyKey = `${channel}-${selectedCandidateId}-${Date.now()}`;
      await axios.post(`${API_URL}/candidates/${selectedCandidateId}/${channel}/send`, {
        ...composer,
        idempotencyKey,
      });
      toast.success(channel === "email" ? "Email sent" : "WhatsApp message sent");
      setModal("");
      setTemplates([]);
      await refreshCurrent();
    } catch (error: any) {
      const data = error.response?.data || {};
      if (channel === "whatsapp" && data.whatsappUrl) {
        window.open(data.whatsappUrl, "_blank", "noopener,noreferrer");
        toast.info("WhatsApp is not connected for direct sending. Opened WhatsApp with the message pre-filled.");
      } else {
        toast.error(data.message || data.code || `Failed to send ${channel}`);
      }
    } finally {
      setSaving("");
    }
  };

  const loadDraftStudio = async (candidateId = selectedCandidateId, sequenceName = selectedEmailSequence) => {
    if (!candidateId) return;
    setDraftSaving("load");
    try {
      const { data } = await axios.get(`${API_URL}/candidates/${candidateId}/draft-studio`, { params: { channel: 'email', sequenceName } });
      setDraftStudio(data.sequence || { id: "", status: "Empty", sent: 0, drafts: [] });
      setSelectedEmailSequence(data.sequence?.selectedName || '');
    } catch (error: any) {
      toast.error(error.response?.data?.message || "Failed to load draft studio");
      setDraftStudio({ id: "", status: "Empty", sent: 0, drafts: [] });
    } finally {
      setDraftSaving("");
    }
  };

  const openEmailStudio = async (candidate: any) => {
    await openCandidateContext(candidate);
    setActiveTab("Emails");
  };

  const updateCandidateStatus = async (candidate: any, status: string) => {
    setSaving(`status-${candidate._id}`);
    try {
      await axios.patch(`${API_URL}/candidates/${candidate._id}/status`, { status });
      setCandidates(prev => prev.map(item => item._id === candidate._id ? { ...item, status } : item));
      setSelectedCandidate((current: any) => current?._id === candidate._id ? { ...current, status } : current);
      toast.success("Candidate status updated");
    } catch (error: any) { toast.error(error.response?.data?.message || "Failed to update status"); }
    finally { setSaving(""); }
  };

  const openLineup = async (candidate: any) => {
    setSaving(`lineup-${candidate._id}`);
    try {
      const { data } = await axios.get(`${API_URL}/candidates/${candidate._id}/lineup`);
      setLineupFields(data.fields || []);
      setLineupValues(data.values || {});
      setLineupErrors([]);
      setLineupSource(data.contactSource || "");
      setLineupCandidate({...candidate,contactSource:data.contactSource || null});
    } catch (error: any) { toast.error(error.response?.data?.message || "Failed to load required fields"); }
    finally { setSaving(""); }
  };

  const convertToLineup = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!lineupCandidate) return;
    setSaving("convert-lineup");
    setLineupErrors([]);
    try {
      await axios.post(`${API_URL}/candidates/${lineupCandidate._id}/lineup`, { dynamicFields: lineupValues, contactSource: lineupSource });
      const id = lineupCandidate._id;
      setLineupCandidate(null);
      setCandidates(prev => prev.filter(candidate => candidate._id !== id));
      setSelectedCandidate((current: any) => current?._id === id ? null : current);
      setSelectedCandidateIds(prev => prev.filter(candidateId => candidateId !== id));
      toast.success("Converted to lineup and moved to the normal candidates list");
      await refreshCurrent();
    } catch (error: any) {
      setLineupErrors(error.response?.data?.errors || [error.response?.data?.message || "Failed to convert candidate"]);
    } finally { setSaving(""); }
  };

  const deleteCandidates = async (ids: string[]) => {
    if (!isAdmin || !selectedRequirement || !ids.length) return;
    if (!window.confirm(`Move ${ids.length === 1 ? "this candidate" : `${ids.length} candidates`} to recovery? History stays available for recovery. Scheduled outreach will stop.`)) return;
    setSaving("delete-candidates");
    try {
      await axios.delete(`${API_URL}/requirements/${selectedRequirement._id}/candidates`, { data: { candidateIds: ids } });
      setSelectedCandidateIds(prev => prev.filter(id => !ids.includes(id)));
      setSelectedCandidate((current: any) => current && ids.includes(current._id) ? null : current);
      setDuplicateModalCandidate(null);
      toast.success("Candidates deleted");
      await refreshCurrent();
    } catch (error: any) {
      toast.error(error.response?.data?.message || "Failed to delete candidates");
    } finally { setSaving(""); }
  };

  const filtered = Boolean(from || to || search || location || status !== "all");
  const resetFilters = () => {
    setSearch("");
    setStatus("all");
    setLocation("");
    setFrom("");
    setTo("");
    setDateBy("candidate");
    setRequirementsPage(1);
  };
  const RequirementList = () => (
    <div className="source-home">
      <header className="source-head">
        <div>
          <h1>Candidate Sourcing</h1>
          <p>Track outreach and manage candidates by requirement.</p>
        </div>
        <div className="source-tools">
          <CompanionDownload />
          {canAssign && <button aria-expanded={tools === 'report'} onClick={() => setTools(tools === 'report' ? null : 'report')}><CalendarClock size={16}/>Report</button>}
          {['Mentor','Manager'].includes(user?.designation || '') && <button aria-expanded={tools === 'email'} onClick={() => setTools(tools === 'email' ? null : 'email')}><Mail size={16}/>Team email sequences</button>}
          <button disabled={loading} onClick={refreshCurrent}><RefreshCw size={15} className={loading ? "motion-safe:animate-spin" : ""}/>Refresh</button>
        </div>
      </header>
      {['Mentor','Manager'].includes(user?.designation || '') && <div hidden={tools !== 'email'}><TeamEmailSequences /></div>}
      {tools === 'report' && canAssign && <FollowUpReport isAdmin={isAdmin} />}
      <section className="source-pulse" aria-label="Follow-up summary">
        <div className="source-today">
          {[
            {label: 'Due today', value: summary.todays, icon: CalendarClock},
            {label: 'Overdue', value: summary.overdue, icon: Clock3},
            {label: 'Done today', value: summary.completedToday, icon: CheckCircle},
          ].map(({label,value,icon:Icon}) => <div key={label}>
            <Icon size={17}/><strong>{value ?? '—'}</strong><span>{label}</span>
          </div>)}
        </div>
        <div className="source-channels">
          <h2>Outreach overview</h2>
          <div>
            {[
              {label:'Calls', value:summary.pendingCalls, icon:Phone},
              {label:'Emails', value:summary.pendingEmails, icon:Mail},
              {label:'WhatsApp', value:summary.pendingWhatsApp, icon:MessageCircle},
            ].map(({label,value,icon:Icon}) => <div key={label} className="source-channel">
              <Icon size={16}/><strong>{value ?? '—'}</strong><span>{label}</span>
            </div>)}
            <button className="source-channel" aria-label={'LinkedIn requests sent: ' + (totals?.sent ?? 'unavailable')}
              aria-expanded={showLinkedIn} aria-controls="linkedin-counts" onClick={() => setShowLinkedIn(v => !v)}>
              <Linkedin size={16}/><strong>{totals?.sent ?? '—'}</strong>
              <span>LinkedIn requests sent <ChevronDown size={14} className={showLinkedIn ? "rotate-180" : ""}/></span>
            </button>
          </div>
        </div>
      </section>
      <section id="linkedin-counts" hidden={!showLinkedIn} aria-label="LinkedIn activity" className="rounded-xl border border-blue-100 bg-blue-50 p-4">
        {showLinkedIn && (report === null ? <p role="alert">Could not load LinkedIn requests. <button className="underline" onClick={loadSummary}>Retry</button></p>
          : report && totals ? <AcceptanceReport rows={[totals, ...report]} /> : <p>Loading LinkedIn requests…</p>)}
        {summary.linkedin ? <>
          <h3 className="mt-4 px-2 text-sm font-semibold">Pending tasks · separate from request totals</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            {(['waiting', 'accepted', 'messaged'] as const).map(stage =>
              <button type="button" key={stage} aria-expanded={linkedStage === stage}
                onClick={() => setLinkedStage(current => current === stage ? undefined : stage)}
                className="flex items-center gap-3 rounded-lg p-2 text-left text-sm font-semibold text-slate-700 hover:bg-blue-100 focus-visible:ring-2 focus-visible:ring-blue-700 aria-expanded:bg-blue-100">
                <span className="min-w-9 rounded-lg bg-white px-2 py-1 text-center text-lg font-bold text-blue-800">{summary.linkedin[stage]}</span>
                {stageLabels[stage]}<ChevronDown size={15} className={linkedStage === stage ? 'ml-auto rotate-180' : 'ml-auto'} />
              </button>)}
          </div>
          <p className="mt-2 px-2 text-xs text-slate-600">Connection checks can include older profiles with no confirmed request sent.</p>
          {linkedStage && showLinkedIn && <div className="mt-3">
            <LinkedInQueue key={linkedStage} stageFilter={linkedStage} revision="" onSaved={loadSummary} />
          </div>}
        </> : <p className="text-sm">Counts unavailable. Refresh to try again.</p>}
      </section>

      <section className="source-list" aria-label="Requirements">
        <div className="source-filters">
          <h2>Requirements <span>{requirementsTotal}</span></h2>
          <label><Search size={17}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by job title" aria-label="Search requirement title" type="search"/></label>
          <label><MapPin size={16}/><input value={location} onChange={e => setLocation(e.target.value)} placeholder="Location" aria-label="Filter by location" type="search"/></label>
          <select aria-label="Requirement status" value={status} onChange={e => setStatus(e.target.value)}>
            <option value="all">All statuses</option>
            <option>Open</option><option>Closed</option><option>Inactive</option>
          </select>
          {filtered && <button className="source-clear" onClick={resetFilters}>Clear filters</button>}
        </div>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-3 text-sm text-slate-600">
          <select aria-label="Filter dates by" className="rounded-lg border border-slate-200 bg-white px-3 py-2 font-semibold" value={dateBy} onChange={e => setDateBy(e.target.value)}>
            <option value="candidate">Candidate added</option>
            <option value="requirement">Requirement created</option>
          </select>
          <label>From <input className="rounded-lg border border-slate-200 px-2 py-2" type="date" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} /></label>
          <label>To <input className="rounded-lg border border-slate-200 px-2 py-2" type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} /></label>
          {(from || to) && <button type="button" className="source-clear" onClick={() => { setFrom(""); setTo(""); }}>Clear dates</button>}
          <span className="text-xs">IST · {dateBy === "candidate" ? "Filters requirements and candidate counts. Follow-ups stay unchanged." : "Filters requirements by creation date."}</span>
        </div>
        <div aria-busy={loading}>
          {loading ? <div className="source-empty" role="status"><RefreshCw size={20} className="motion-safe:animate-spin"/>Loading requirements…</div>
            : !requirements.length ? <div className="source-empty"><Briefcase size={24}/>
              {invalidRange ? 'Choose an end date on or after the start date' : filtered ? 'No matching requirements' : 'No requirements available'}
              {filtered && <button className="source-clear" onClick={resetFilters}>Clear filters</button>}
            </div> : requirements.map(r => {
              const company = String(r.company || '').trim();
              const initials = company.split(/\s+/).slice(0,2).map(word => word[0]).join('').toUpperCase();
              const skills = (r.keySkills || []).filter(Boolean);
              return <article key={r._id} className="source-job">
                <div className="source-monogram" aria-hidden="true">{initials || <Briefcase size={19}/>}</div>
                <div className="source-description">
                  <div className="source-title">
                    <h3><button onClick={() => openRequirement(r)}>{r.title}</button></h3>
                    <span className={statusBadge(r.status)}>{r.status}</span>
                  </div>
                  <div className="source-meta">
                    {company && <b>{company}</b>}
                    {r.location && <span><MapPin size={13}/>{r.location}</span>}
                    {[r.experience,r.salary,r.employmentType].filter(Boolean).map((item,i) => <span key={i}>{item}</span>)}
                  </div>
                  {!!skills.length && <div className="source-skills">
                    {skills.slice(0,3).map((skill:string,i:number) => <span key={i}>{skill}</span>)}
                    {skills.length > 3 && <button aria-label={'View all skills for ' + r.title} onClick={() => openRequirement(r)}>+{skills.length - 3} more</button>}
                  </div>}
                </div>
                <div className="source-counts">
                  {[
                    ['Openings',r.noOfPositions,'Overview'],
                    ['Candidates',r.candidateCount,'Candidates'],
                    ['Follow-ups',r.pendingFollowUpsCount,'Follow-ups']
                  ].map(([label,n,tab]) => <button key={tab} aria-label={'View ' + label.toLowerCase() + ' for ' + r.title}
                    onClick={() => openRequirement(r,false,tab)}>
                    <strong>{n ?? 0}</strong><span>{label}</span>
                  </button>)}
                </div>
                <button className="source-arrow" aria-label={'View details for ' + r.title} onClick={() => openRequirement(r)}><ChevronRight size={19}/></button>
              </article>;
            })}
        </div>
      </section>
      {!loading && requirementsTotal > 0 && <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600 sm:flex-row sm:items-center sm:justify-between">
        <span>Showing {(requirementsPage - 1) * 10 + 1}–{Math.min(requirementsPage * 10, requirementsTotal)} of {requirementsTotal} requirements</span>
        <div className="flex items-center gap-2">
          <button type="button" disabled={requirementsPage <= 1} onClick={() => setRequirementsPage(page => Math.max(1, page - 1))} className="rounded-lg border border-slate-200 px-3 py-2 font-semibold disabled:cursor-not-allowed disabled:opacity-40">Previous</button>
          <span className="min-w-20 text-center">Page {requirementsPage} of {requirementsTotalPages}</span>
          <button type="button" disabled={requirementsPage >= requirementsTotalPages} onClick={() => setRequirementsPage(page => Math.min(requirementsTotalPages, page + 1))} className="rounded-lg border border-slate-200 px-3 py-2 font-semibold disabled:cursor-not-allowed disabled:opacity-40">Next</button>
        </div>
      </div>}
    </div>
  );

  const Overview = () => {
    const detail = requirementDetails || {};
    const summary = detail.summary || selectedRequirement || {};
    const facts = [
      ["Company", summary.company], ["Location", summary.location],
      ["Employment type", detail.employmentType || summary.employmentType],
      ["Open positions", detail.noOfPositions > 0 ? detail.noOfPositions : ""],
      ["Experience", detail.experience?.min || detail.experience?.max ? summary.experience : ""], ["Salary range", detail.salary?.min || detail.salary?.max ? summary.salary : ""],
      ["Department", detail.department], ["Industry", detail.industry],
      ["Functional area", detail.functionalArea],
      ["Education", (detail.education || []).join(", ")],
    ];
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div><h2 className="text-xl font-bold text-slate-900">Requirement details</h2><p className="mt-1 text-sm text-slate-500">{summary.title || selectedRequirement?.title}</p></div>
          <span className={statusBadge(summary.status)}>{summary.status || "Open"}</span>
        </div>
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {facts.filter(([, value]) => value !== undefined && value !== null && String(value).trim() !== "" && !["N/A", "Not specified"].includes(String(value))).map(([label, value]) => <div key={String(label)} className="rounded-xl bg-slate-50 p-4"><dt className="text-xs font-semibold text-slate-500">{label}</dt><dd className="mt-1 text-sm font-semibold text-slate-900">{String(value)}</dd></div>)}
        </dl>
        {(detail.keySkills || summary.keySkills || []).length > 0 && <section><h3 className="font-bold text-slate-900">Key skills</h3><div className="mt-3 flex flex-wrap gap-2">{(detail.keySkills || summary.keySkills || []).map((skill: string) => <span key={skill} className="rounded-full bg-blue-50 px-3 py-1 text-sm text-blue-700">{skill}</span>)}{!(detail.keySkills || summary.keySkills || []).length && <p className="text-sm text-slate-500">Not specified</p>}</div></section>}
        {[["Job description", detail.description], ["Requirements", detail.requirements]].filter(([, text]) => text?.trim()).map(([label, text]) => <section key={label}><h3 className="font-bold text-slate-900">{label}</h3><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-600">{text || "Not specified"}</p></section>)}
        {detail.stages?.length > 0 && <section><h3 className="font-bold text-slate-900">Hiring stages</h3><ol className="mt-3 flex flex-wrap gap-2">{detail.stages.map((stage: any, index: number) => <li key={index} className="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700">{index + 1}. {stage.name || "Interview"}</li>)}</ol></section>}
        {detail.screeningQuestions?.length > 0 && <section><h3 className="font-bold text-slate-900">Screening questions</h3><ul className="mt-2 list-inside list-disc space-y-1 text-sm text-slate-600">{detail.screeningQuestions.map((question: string, index: number) => <li key={index}>{question}</li>)}</ul></section>}
      </div>
    );
  };

  const CandidatesTable = () => (
    <div className="space-y-4">
      {isAdmin && activeTab === "Candidates" && <div className="flex items-center justify-between gap-3"><label className="flex items-center gap-2 text-sm"><input type="checkbox" aria-label="Select all visible candidates" checked={filteredCandidates.length > 0 && filteredCandidates.every(candidate => selectedCandidateIds.includes(candidate._id))} onChange={event => setSelectedCandidateIds(prev => event.target.checked ? Array.from(new Set([...prev, ...filteredCandidates.map(candidate => candidate._id)])) : prev.filter(id => !filteredCandidates.some(candidate => candidate._id === id)))} />Select visible candidates ({selectedCandidateIds.length} selected)</label><button disabled={!selectedCandidateIds.length || saving === "delete-candidates"} onClick={() => deleteCandidates(selectedCandidateIds)} className="rounded-lg border border-red-200 px-3 py-2 text-sm font-semibold text-red-700 disabled:opacity-50">Delete selected</button></div>}
      {/* Filters and search toolbar */}
      <div className="followups-candidate-filters flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between border-b border-slate-100 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setCandidateFilter("all")}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
              candidateFilter === "all"
                ? "bg-slate-900 text-white shadow-sm"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            All Candidates ({candidates.length})
          </button>
          {showDuplicateDetails && <button
            onClick={() => setCandidateFilter("duplicates")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
              candidateFilter === "duplicates"
                ? "bg-amber-600 text-white shadow-sm"
                : "bg-amber-50 text-amber-700 hover:bg-amber-100 border border-amber-200"
            }`}
          >
            <AlertTriangle size={13} />
            Duplicates ({candidates.filter((c) => c.isDuplicate).length})
          </button>}
          <button
            onClick={() => setCandidateFilter("mine")}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
              candidateFilter === "mine"
                ? "bg-blue-600 text-white shadow-sm"
                : "bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200"
            }`}
          >
            My Added ({candidates.filter((c) => c.isOwner).length})
          </button>
        </div>
        <div className="relative">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={candidateSearch}
            onChange={(e) => setCandidateSearch(e.target.value)}
            placeholder="Search candidate, phone, or added by..."
            className="w-full xl:w-72 rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-8 pr-3 text-sm outline-none focus:border-blue-500"
          />
        </div>
      </div>

      <div className="followups-date-toolbar flex flex-wrap items-end justify-between gap-3">
        <div className="followups-date-fields flex flex-wrap items-end gap-3">
          <label className="text-xs font-semibold text-slate-500">Status<select aria-label="Filter candidate status" value={candidateStatusFilter} onChange={event => setCandidateStatusFilter(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700"><option value="all">All statuses</option><option value="Sourced">Sourced</option>{CANDIDATE_STATUSES.map(status => <option key={status} value={status}>{status}</option>)}</select></label>
          <label className="text-xs font-semibold text-slate-500">Added from<input type="date" value={candidateDateFrom} max={candidateDateTo || undefined} onChange={event => setCandidateDateFrom(event.target.value)} className="mt-1 block rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-700" /></label>
          <label className="text-xs font-semibold text-slate-500">Added to<input type="date" value={candidateDateTo} min={candidateDateFrom || undefined} onChange={event => setCandidateDateTo(event.target.value)} className="mt-1 block rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-700" /></label>
          {(candidateDateFrom || candidateDateTo) && <button type="button" onClick={() => { setCandidateDateFrom(""); setCandidateDateTo(""); }} className="py-2 text-xs text-slate-500 hover:underline">Clear dates</button>}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table role="table" className="followups-candidate-table w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Candidate</th>
              <th className="px-4 py-3">Contact</th>
              <th className="px-4 py-3">Added By</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Last Call</th>
              <th className="px-4 py-3">Follow-up status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredCandidates.map((candidate) => (
              <tr
                key={candidate._id}
                className={`transition-colors ${
                  candidate.isDuplicate ? "bg-amber-50/25 hover:bg-amber-50/50" : "hover:bg-slate-50"
                }`}
              >
                <td data-label="Candidate" className="px-4 py-3">
                  <div className="font-bold text-slate-900 flex items-center gap-2">
                    {isAdmin && activeTab === "Candidates" && <input type="checkbox" aria-label={`Select ${candidate.name}`} checked={selectedCandidateIds.includes(candidate._id)} onChange={event => setSelectedCandidateIds(prev => event.target.checked ? [...prev, candidate._id] : prev.filter(id => id !== candidate._id))} />}
                    <span>{candidate.name}</span><SourceScreen candidate={candidate} refresh={refreshCurrent}/>
                    {candidate.emailRespondedAt && <span className="rounded-full bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-700" title={`Responded: ${new Date(candidate.emailRespondedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`}>Email responded</span>}
                    {candidate.resumeUrl && (
                      <a
                        href={candidate.resumeUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs text-blue-600 hover:underline inline-flex items-center gap-0.5 font-semibold"
                      >
                        Resume <ExternalLink size={10} />
                      </a>
                    )}
                  </div>
                  <div className="mt-1 whitespace-normal text-xs text-slate-600">
                    {[candidate.designation, candidate.currentCompany, candidate.location].filter(Boolean).join(' · ')}
                    {candidate.linkedinStage === 'saved' && <p>Saved · No request sent</p>}
                    {candidate.linkedinSnoozedUntil && Date.parse(candidate.linkedinSnoozedUntil) > Date.now() &&
                      <p>Snoozed until {new Date(candidate.linkedinSnoozedUntil).toLocaleString()}</p>}
                    {candidate.contactSource === 'Shine' && <details className="mt-1 max-w-xs">
                      <summary className="cursor-pointer text-blue-700">Shine profile</summary>
                      {Object.entries({
                        Experience: candidate.experience, 'Preferred location': candidate.preferredLocation,
                        'Current CTC': candidate.currentSalary, 'Expected CTC': candidate.expectedSalary,
                        Notice: candidate.noticePeriod, Education: candidate.education,
                        Skills: candidate.skills?.join(', ')
                      }).map(([label, value]) => value ? <p key={label} className="break-words"><strong>{label}</strong> {String(value)}</p> : null)}
                    </details>}
                    {candidate.recruiterNotes && <details className="mt-1 max-w-xs">
                      <summary className="cursor-pointer text-blue-700">Recruiter notes</summary>
                      <p className="whitespace-pre-wrap break-words">{candidate.recruiterNotes}</p>
                    </details>}
                  </div>
                  {candidate.isDuplicate && showDuplicateDetails && (
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {candidate.isOriginal ? (
                        <span className="inline-flex items-center gap-1 rounded bg-amber-100/80 px-2 py-0.5 text-[10px] font-bold text-amber-800 border border-amber-200">
                          <AlertTriangle size={10} /> Original (1st Added)
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded bg-purple-100/80 px-2 py-0.5 text-[10px] font-bold text-purple-800 border border-purple-200">
                          <Copy size={10} /> Duplicate Profile
                        </span>
                      )}
                      <button
                        onClick={() => setDuplicateModalCandidate(candidate)}
                        className="inline-flex items-center gap-1 rounded bg-white hover:bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 border border-slate-200 shadow-2xs"
                        title="Compare all matching duplicate profiles"
                      >
                        <Users size={10} /> {candidate.duplicateCount} Profiles
                      </button>
                    </div>
                  )}
                </td>
                <td data-label="Contact" className="px-4 py-3 text-slate-600">
                  <div className="font-medium text-slate-800">{candidate.email || "-"}</div>
                  <div className="text-xs text-slate-500">{candidate.phone || "-"}</div>
                </td>
                <td data-label="Added by" className="px-4 py-3">
                  <div className="font-semibold text-slate-800 flex items-center gap-1">
                    <span>{candidate.addedBy?.name || "Unknown"}</span>
                    {candidate.isOwner && (
                      <span className="rounded bg-blue-100 px-1.5 py-0.2 text-[10px] font-bold text-blue-700">
                        You
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-400">
                    {candidate.addedBy?.designation || "Recruiter"} • {formatDate(candidate.createdAt)}
                  </div>
                  {showDuplicateDetails && candidate.isDuplicate && !candidate.isOriginal && candidate.originalAddedBy && (
                    <div className="text-[11px] text-amber-700 font-medium mt-0.5">
                      Orig: {candidate.originalAddedBy.name} ({formatDate(candidate.originalAddedBy.createdAt)})
                    </div>
                  )}
                </td>
                <td data-label="Profile status" className="px-4 py-3">
                  <select className="mb-1 block max-w-full rounded-lg border p-1 text-xs" aria-label={"Contact permission for "+candidate.name} value={candidate.consent||"Unknown"} onChange={async e=>{
                    const consent=e.target.value
                    if(!confirm(consent==="Do not contact"?"Stop outreach on this record and suppress this email for all recruiters?":"Record candidate consent? Existing email suppressions remain in place."))return
                    try{await axios.patch(API_URL+"/candidates/"+candidate._id+"/consent",{consent});setCandidates(prev=>prev.map(x=>x._id===candidate._id?{...x,consent}:x));if(selectedCandidateId===candidate._id)setSelectedCandidate(null)}
                    catch(err:any){toast.error(err.response?.data?.message||"Unable to update consent")}
                  }}><option disabled value="Unknown">Consent unknown</option><option value="Agreed">Consent recorded</option><option>Do not contact</option></select>
                  <select aria-label={`Status for ${candidate.name}`} value={candidate.status || "Sourced"} disabled={Boolean(saving)} onChange={event => updateCandidateStatus(candidate, event.target.value)} className="max-w-full rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs font-semibold text-slate-700"><option value="Sourced" disabled>Sourced</option>{CANDIDATE_STATUSES.map(status => <option key={status} value={status}>{status}</option>)}</select>
                </td>
                <td data-label="Last call" className="px-4 py-3 text-xs">
                  {candidate.lastCall ? (
                    <div>
                      <span className="font-bold text-slate-700">{candidate.lastCall.status}</span>
                      <span className="text-slate-400 block">{formatDate(candidate.lastCall.callDate)}</span>
                    </div>
                  ) : (
                    "-"
                  )}
                </td>
                <td data-label="Follow-up status" className="px-4 py-3 text-xs">
                  {candidate.nextFollowUp || candidate.latestFollowUp ? (() => {
                    const followUp = candidate.nextFollowUp || candidate.latestFollowUp;
                    return <span className={statusBadge(followUp.status)}>{followUp.status}</span>;
                  })() : <span className="text-slate-400">No follow-ups</span>}
                </td>
                <td data-label="Actions" className="px-4 py-3">
                  <div className="flex flex-wrap justify-end gap-1.5">
                    <button type="button" title="Edit" aria-label={`Edit ${candidate.name}`} disabled={Boolean(saving)} onClick={() => { setEditingCandidate(candidate); setCandidateForm({ candidateName: candidate.name || "", email: candidate.email || "", phone: candidate.phone || "", linkedinProfile: candidate.linkedinProfile || "", contactSource: candidate.contactSource || "", resume: null }); setDuplicateWarning(null); setModal("candidate"); }} className="rounded-lg p-2 text-blue-600 hover:bg-blue-50 disabled:opacity-50"><Pencil size={16} /></button>
                    <button disabled={Boolean(saving)} onClick={() => openLineup(candidate)} className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 disabled:opacity-50">{saving === `lineup-${candidate._id}` ? "Loading..." : "Convert to lineup"}</button>
                    {isAdmin && activeTab === "Candidates" && <button title="Delete candidate" aria-label={`Delete ${candidate.name}`} disabled={saving === "delete-candidates"} onClick={() => deleteCandidates([candidate._id])} className="rounded-lg p-2 text-red-600 hover:bg-red-50 disabled:opacity-50"><Trash2 size={16} /></button>}
                    {showDuplicateDetails && candidate.isDuplicate && (
                      <button
                        onClick={() => setDuplicateModalCandidate(candidate)}
                        className="rounded-lg p-2 text-amber-700 hover:bg-amber-100"
                        title="View duplicate profiles comparison"
                      >
                        <Copy size={16} />
                      </button>
                    )}
                    <button
                      onClick={() => openCandidateContext(candidate, "call")}
                      className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"
                      title="Call"
                    >
                      <Phone size={16} />
                    </button>
                    <button
                      onClick={() => openEmailStudio(candidate)}
                      className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"
                      title="Email"
                    >
                      <Mail size={16} />
                    </button>
                    <button
                      onClick={() => {
                        openCandidateContext(candidate, "whatsapp");
                        setComposer((p: any) => ({ ...p, recipient: candidate.phone || "" }));
                      }}
                      className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"
                      title="WhatsApp"
                    >
                      <MessageCircle size={16} />
                    </button>
                    <button
                      onClick={() => openCandidateContext(candidate, "followup")}
                      className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"
                      title="Follow-up"
                    >
                      <CalendarClock size={16} />
                    </button>
                    <button
                      onClick={() => {
                        openCandidateContext(candidate);
                        setActiveTab("Activity");
                      }}
                      className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"
                      title="View Activity"
                    >
                      <Eye size={16} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {filteredCandidates.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  {candidateFilter === "duplicates"
                    ? "No duplicate profiles found for this requirement."
                    : candidateSearch || candidateStatusFilter !== "all" || candidateDateFrom || candidateDateTo
                    ? "No candidates match the selected filters."
                    : "No candidates added yet."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );

  const FollowUpsTable = () => (
    <div className="overflow-x-auto">
      <table role="table" className="followups-action-table w-full text-left text-sm">
        <thead className="bg-slate-50 text-xs uppercase text-slate-500">
          <tr>
            <th className="px-4 py-3">Candidate</th>
            <th className="px-4 py-3">Type</th>
            <th className="px-4 py-3">Due</th>
            <th className="px-4 py-3">Status</th>
            <th className="px-4 py-3">Remarks</th>
            <th className="px-4 py-3 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {visibleFollowUps.map((item) => (
            <tr key={item._id} className="hover:bg-slate-50">
              <td data-label="Candidate" className="px-4 py-3 font-bold">{item.candidateId?.name || item.candidateId?.dynamicFields?.candidateName || item.candidateId?.dynamicFields?.CandidateName || "Candidate"}</td>
              <td data-label="Type" className="px-4 py-3">{item.type}</td>
              <td data-label="Due" className="px-4 py-3">{formatDate(item.dueDate)} {item.dueTime}</td>
              <td data-label="Status" className="px-4 py-3"><span className={statusBadge(item.status)}>{item.status}</span></td>
              <td data-label="Remarks" className="px-4 py-3 max-w-xs whitespace-pre-wrap break-words">{item.notes || "-"}</td>
              <td data-label="Actions" className="px-4 py-3">
                <div className="flex flex-wrap justify-end gap-2">
                  <button type="button" title="Call" aria-label={`Call ${item.candidateId?.name || "candidate"}`} disabled={!item.candidateId} onClick={() => {
                    const id = typeof item.candidateId === "string" ? item.candidateId : item.candidateId?._id;
                    const candidate = candidates.find(profile => profile._id === id) || (typeof item.candidateId === "object" ? { ...item.candidateId, phone: item.candidateId.phoneNumber || "" } : null);
                    if (candidate) openCandidateContext(candidate, "call");
                    else toast.error("Candidate profile is no longer available");
                  }} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-blue-600 hover:bg-blue-50 disabled:opacity-50"><Phone size={16} /><span className="hidden md:inline">Call</span></button>
                  <button disabled={saving === item._id || ["Completed", "Cancelled"].includes(item.status)} onClick={() => updateFollowUp(item._id, { status: "Completed" })} className="rounded-lg p-2 text-emerald-600 hover:bg-emerald-50" title="Complete"><CheckCircle size={16} /></button>
                  <button disabled={saving === item._id || ["Completed", "Cancelled"].includes(item.status)} onClick={() => updateFollowUp(item._id, { status: "Cancelled" })} className="rounded-lg p-2 text-red-600 hover:bg-red-50" title="Cancel"><X size={16} /></button>
                </div>
              </td>
            </tr>
          ))}
          {visibleFollowUps.length === 0 && <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">No follow-ups found.</td></tr>}
        </tbody>
      </table>
    </div>
  );

  const ActivityList = () => (
    <div className="space-y-4">
      {!selectedCandidate && <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">Select a candidate and click View to see activity.</p>}
      {selectedCandidate && activity.map((item) => (
        <div key={item._id} className="relative rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-black text-slate-900">{item.description || item.module || item.action}</p>
              <p className="mt-1 text-xs text-slate-500">{item.userId?.name || "Unknown"} - {item.userId?.designation || ""}</p>
              {item.metadata && <p className="mt-2 text-xs text-slate-500">{item.metadata.notes || item.metadata.comment || item.metadata.subject || ""}</p>}
            </div>
            <span className="text-xs font-bold text-slate-400">{formatDateTime(item.createdAt)}</span>
          </div>
        </div>
      ))}
      {selectedCandidate && activity.length === 0 && <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">No activity yet.</p>}
    </div>
  );

  useEffect(() => {
    if (selectedCandidateId && activeTab === "Emails") loadDraftStudio(selectedCandidateId);
  }, [activeTab, selectedCandidateId]);

  useEffect(() => {
    if (!selectedCandidateId || (activeTab !== "WhatsApp" && modal !== "whatsapp")) return;
    const controller = new AbortController();
    setWhatsappTemplateLoading(true); setWhatsappTemplateError(""); setHasWhatsappTemplate(false); setWhatsappTemplates([]); setSelectedWhatsappTemplate(0);
    setComposer((prev: any) => ({ ...prev, body: "", htmlBody: "", recipient: selectedCandidate?.phone || "" }));
    axios.post(`${API_URL}/candidates/${selectedCandidateId}/whatsapp/generate`, {}, { signal: controller.signal }).then(({ data }) => {
      if (controller.signal.aborted) return;
      setWhatsappTemplates(data.templates || []);
      const template = data.templates?.[0];
      setHasWhatsappTemplate(Boolean(template));
      setComposer((prev: any) => ({ ...prev, body: template?.body || "" }));
      if (!template) setWhatsappTemplateError("Add a WhatsApp template to this requirement before sending.");
    }).catch(error => { if (!controller.signal.aborted) setWhatsappTemplateError(error.response?.data?.message || "Unable to load WhatsApp template."); })
      .finally(() => { if (!controller.signal.aborted) setWhatsappTemplateLoading(false); });
    return () => controller.abort();
  }, [selectedCandidateId, activeTab, modal]);

  const WhatsAppMessageForm = () => <div className="space-y-4">
    <p className="text-sm text-slate-500">Choose a WhatsApp template, edit the message if needed, then send it.</p>
    {whatsappTemplates.length > 0 && <label className="block text-sm font-semibold text-slate-600">WhatsApp template<select value={selectedWhatsappTemplate} disabled={whatsappTemplateLoading || Boolean(saving)} onChange={event => {
      const index = Number(event.target.value);
      setSelectedWhatsappTemplate(index);
      setComposer((prev: any) => ({ ...prev, body: whatsappTemplates[index].body }));
    }} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2">{whatsappTemplates.map((template, index) => <option key={index} value={index}>{template.label || `WhatsApp ${index + 1}`}</option>)}</select></label>}
    {whatsappTemplateError && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{whatsappTemplateError}</p>}
    <label className="block text-sm font-semibold text-slate-600">Recipient<input readOnly value={composer.recipient || ""} className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2" /></label>
    <label className="block text-sm font-semibold text-slate-600">Message<textarea value={composer.body || ""} onChange={event => setComposer((prev: any) => ({ ...prev, body: event.target.value }))} disabled={whatsappTemplateLoading || !hasWhatsappTemplate} rows={7} placeholder={whatsappTemplateLoading ? "Loading template..." : "WhatsApp message"} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-normal" /></label>
    <button type="button" disabled={Boolean(saving) || whatsappTemplateLoading || !hasWhatsappTemplate || !composer.body?.trim() || !composer.recipient} onClick={() => sendMessage("whatsapp")} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"><Send size={16} />{saving === "whatsapp-send" ? "Sending..." : "Send message"}</button>
  </div>;

  const WhatsAppStudio = () => <div className="space-y-5">
    <div className="followups-studio-heading flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-bold text-slate-900">WhatsApp message</h2><label className="text-sm font-semibold text-slate-600">Candidate<select value={selectedCandidateId || ""} onChange={event => { const candidate = candidates.find(item => item._id === event.target.value); if (candidate) openCandidateContext(candidate); else setSelectedCandidate(null); }} className="ml-2 rounded-lg border border-slate-200 px-3 py-2"><option value="">Select candidate</option>{candidates.map(candidate => <option key={candidate._id} value={candidate._id}>{candidate.name} — {candidate.phone || "No phone"}</option>)}</select></label></div>
    {selectedCandidate ? WhatsAppMessageForm() : <p className="rounded-xl bg-slate-50 p-5 text-sm text-slate-500">Select a candidate to send a WhatsApp message.</p>}
  </div>;

  const EmailStudio = () => {
    return (
      <div className="space-y-5">
        <p role="status" className="rounded-lg bg-blue-50 p-3 text-sm text-blue-800">Email sequences are started by your mentor or manager from Team email sequences. Recruiters can add contacts, connect their own mailbox, and record opt-outs here.</p>
        <EmailConnection />
        {selectedRequirement && <CandidateEmailReplies requirementId={selectedRequirement._id} />}
        {selectedCandidate && <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="font-semibold text-slate-900">{selectedCandidate.name} — {selectedCandidate.email || 'No email'}</h3>
          {draftStudio.suppressionReason ? <p role="status" className="text-sm font-semibold text-red-700">Email suppressed: {draftStudio.suppressionReason}. Only Admin can remove this suppression.</p> : <div className="flex flex-wrap items-center gap-2"><label className="text-sm">Stop all emails to this address: <select aria-label="Suppression reason" value={suppressionReason} onChange={event => setSuppressionReason(event.target.value)} className="rounded-lg border px-2 py-2"><option value="declined">Candidate declined</option><option value="unsubscribed">Requested unsubscribe</option><option value="bounced">Invalid / bounced email</option><option value="manual">Manual suppression</option></select></label><button type="button" disabled={Boolean(draftSaving)} className="rounded-lg border border-red-200 px-3 py-2 text-sm font-semibold text-red-700" onClick={async () => { setDraftSaving('suppress'); try { await axios.post(`${API_URL}/candidates/${selectedCandidateId}/suppress-email`, { reason: suppressionReason }); await loadDraftStudio(); toast.success('Email suppressed across all recruiters'); } catch (error: any) { toast.error(error.response?.data?.message || 'Unable to suppress email'); } finally { setDraftSaving(''); } }}>Suppress email</button></div>}
          {(draftStudio.drafts || []).some((draft: any) => draft.replyCheckError) && <p role="alert" className="text-sm text-amber-700">{draftStudio.drafts.find((draft: any) => draft.replyCheckError)?.replyCheckError}</p>}
          {(draftStudio.drafts || []).some((draft: any) => draft.replyDetectedAt) && <p role="status" className="text-sm font-semibold text-emerald-700">Responded on {new Date(draftStudio.drafts.find((draft: any) => draft.replyDetectedAt).replyDetectedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST — remaining follow-ups stopped.</p>}
        </div>}

      </div>
    );
  };

  const DetailView = () => (
    <div className="source-detail space-y-4">
      <header className="source-head">
        <div className="flex min-w-0 items-start gap-3">
          <button aria-label="Back to requirements" onClick={() => { setSelectedRequirement(null); setRequirementDetails(null); }} className="rounded-lg p-2 hover:bg-slate-100"><ArrowLeft size={20} /></button>
          <div>
            <h1 className="break-words text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">{selectedRequirement?.title}</h1>
            <p className="text-sm text-slate-500">{[selectedRequirement?.company,selectedRequirement?.location].filter(Boolean).join(' · ')}</p>
          </div>
        </div>
        <div className="source-tools">
          <CompanionDownload />
          <button aria-label="Refresh requirement" onClick={refreshCurrent} disabled={loading}><RefreshCw size={16}/></button>
          {(canAssign || selectedRequirement.status === 'Open') && <button className="source-primary" onClick={() => { resetCandidateForm(); setModal("candidate"); }}><Plus size={17}/>Add candidate</button>}
        </div>
      </header>

      <LinkedInQueue key={selectedRequirement._id} requirementId={selectedRequirement._id} revision={saving} />

      <div className="followups-tab-bar rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm">
        <label className="source-mobile-section">Section
          <select value={activeTab} onChange={e => setActiveTab(e.target.value)}>
            {requirementTabs.map(tab => <option key={tab} value={tab}>{tab}{tab === 'Candidates' && !loading ? ' (' + candidates.length + ')' : ''}</option>)}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-1 sm:flex sm:flex-wrap sm:gap-1.5">
          {requirementTabs.map((tab) => (
            <button key={tab} onClick={() => setActiveTab(tab)} aria-current={activeTab === tab ? "page" : undefined} className={`min-h-11 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition-colors sm:text-center ${activeTab === tab ? "bg-blue-600 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"}`}>
              {tab}{tab === "Candidates" && !loading && <span className="ml-2 text-xs">{candidates.length}</span>}
            </button>
          ))}
        </div>
      </div>

      <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-6">
        {activeTab === "Overview" && Overview()}
        {activeTab === "Candidates" && CandidatesTable()}
        {activeTab === "Call Tracking" && (
          <div className="space-y-4">
            {CandidatesTable()}
            {selectedCandidate && calls.map((call) => (
              <div key={call._id} className="rounded-lg border border-slate-100 bg-slate-50 p-4 text-sm">
                <b>{call.status}</b> - {call.outcome} on {formatDate(call.callDate)} {call.callTime}
                <p className="text-slate-500">{call.notes}</p>
              </div>
            ))}
          </div>
        )}
        {activeTab === "Follow-ups" && FollowUpsTable()}
        {activeTab === "Emails" && EmailStudio()}
        {activeTab === "WhatsApp" && WhatsAppStudio()}
        {activeTab === "Activity" && ActivityList()}
      </div>
    </div>
  );

  return (
    <div className="followups-page min-w-0">

      {selectedRequirement ? DetailView() : RequirementList()}

      {lineupCandidate && <ModalShell title={`Convert to lineup — ${lineupCandidate.name}`} onClose={() => { if (saving !== "convert-lineup") setLineupCandidate(null); }}>
        <form onSubmit={convertToLineup} className="space-y-4">
          <p className="text-sm leading-6 text-slate-600">Complete the required fields marked * and review the profile. Converting moves this profile into the requirement's normal candidate list and removes it from the sourced list.</p>
          {lineupCandidate.contactSource
            ? <p className="text-sm font-semibold text-slate-700">Profile source · {lineupCandidate.contactSource}</p>
            : <ProfileSource value={lineupSource} onChange={setLineupSource}/>}
          {lineupErrors.length > 0 && <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{lineupErrors.map((error, index) => <p key={index}>{error}</p>)}</div>}
          <div className="grid gap-4 sm:grid-cols-2">{lineupFields.map(field => <label key={field.name} className={`block text-sm font-semibold text-slate-600 ${field.type === "textarea" ? "sm:col-span-2" : ""}`}>
            {field.name === "ATS Score" ? "Recruiter ATS score (0–100)" : field.name.replace(/([a-z])([A-Z])/g, "$1 $2")}{field.required ? " *" : ""}
            {field.type === "select" ? <select required={field.required} value={lineupValues[field.name] || ""} onChange={event => setLineupValues(prev => ({ ...prev, [field.name]: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"><option value="">Select {field.name}</option>{(field.options || []).map((option: string) => <option key={option}>{option}</option>)}</select>
              : field.type === "textarea" ? <textarea required={field.required} rows={3} value={lineupValues[field.name] || ""} onChange={event => setLineupValues(prev => ({ ...prev, [field.name]: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
              : <input min={field.name==="ATS Score"?0:undefined} max={field.name==="ATS Score"?100:undefined} type={["email", "tel", "number", "date"].includes(field.type) ? field.type : "text"} step={field.type === "number" ? "any" : undefined} required={field.required} placeholder={field.type === "tags" ? "Separate values with commas" : undefined} value={lineupValues[field.name] ?? ""} onChange={event => setLineupValues(prev => ({ ...prev, [field.name]: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />}
          </label>)}</div>
          <div className="flex justify-end gap-3 border-t border-slate-100 pt-4"><button type="button" disabled={saving === "convert-lineup"} onClick={() => setLineupCandidate(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm">Cancel</button><button type="submit" disabled={saving === "convert-lineup"} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving === "convert-lineup" ? "Converting..." : "Convert to lineup"}</button></div>
        </form>
      </ModalShell>}

      {modal === "candidate" && (
        <ModalShell
          title={editingCandidate ? "Edit Candidate" : "Add Candidate"}
          onClose={() => {
            setModal("");
            setTemplates([]);
            setDuplicateWarning(null);
          }}
        >
          <form onSubmit={event => { event.preventDefault(); void addCandidate(); }} className="grid gap-4 md:grid-cols-2">
            {canAssign && !editingCandidate && <Autocomplete className="md:col-span-2" size="small"
              options={options} value={assigned} onChange={(_, value) => setAssigned(value)}
              getOptionLabel={r => r.name + ' (' + r.email + ')'}
              noOptionsText={pickerStatus || 'No matching recruiter'}
              renderInput={params => <TextField {...params} required label="Allocated recruiter"
                placeholder="Search name or email" helperText={pickerStatus} />} />}
            <label className="block md:col-span-2"><span className="text-xs font-bold text-slate-600">Source{!editingCandidate || editingCandidate.contactSource ? ' *' : ' (optional)'}</span><select required={!editingCandidate || Boolean(editingCandidate.contactSource)} value={candidateForm.contactSource || ''} onChange={event => setCandidateForm({ ...candidateForm, contactSource: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-500"><option value="">Select source</option>{(editingCandidate?.contactSource === 'Shine' ? ['Shine'] : ['LinkedIn', 'Naukri', 'Other']).map(source => <option key={source} value={source}>{source}</option>)}</select></label>
            <p className="md:col-span-2 text-xs text-slate-500">{candidateJobBoard ? 'Email, phone number and CV/resume are required for this source.' : candidateSocial ? 'Candidate name and LinkedIn profile are required. Email, phone number and CV/resume are optional.' : candidateForm.contactSource === 'Other' ? 'Enter a name and at least one contact method (email, phone or LinkedIn).' : 'Select the source to see which fields are required.'}</p>
            {[
              ["candidateName", `Candidate Name${candidateNameRequired ? " *" : " (optional)"}`],
              ["email", `Email${candidateContactsRequired ? " *" : " (optional)"}`],
              ["phone", `Phone Number${candidateContactsRequired ? " *" : " (optional)"}`],
              ['linkedinProfile', `LinkedIn Profile${candidateSocial ? ' *' : ' (optional)'}`],
            ].map(([key, label]) => (
              <label key={key} className="block">
                <span className="text-xs font-bold text-slate-600">{label}</span>
                <input
                  type={key === 'linkedinProfile' ? 'url' : key === 'email' ? 'email' : key === 'phone' ? 'tel' : 'text'}
                  required={key === 'candidateName' ? candidateNameRequired : key === 'linkedinProfile' ? candidateSocial : candidateContactsRequired}
                  placeholder={key === 'linkedinProfile' ? 'https://www.linkedin.com/in/profile' : undefined}
                  maxLength={key === 'linkedinProfile' ? 2048 : undefined}
                  value={candidateForm[key] || ""}
                  onChange={(e) => setCandidateForm({ ...candidateForm, [key]: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-500"
                />
              </label>
            ))}
            <label className="block md:col-span-2">
              <span className="text-xs font-bold text-slate-600">{candidateResumeRequired ? "CV/Resume *" : editingCandidate?.resumeUrl ? "Replace CV/Resume (optional)" : "CV/Resume (optional)"}</span>
              {editingCandidate?.resumeUrl && <p className="mt-1 text-xs text-slate-500">Leave empty to keep the current resume.</p>}
              <input
                type="file"
                required={candidateResumeRequired}
                accept=".pdf,.doc,.docx"
                onChange={(e) => setCandidateForm({ ...candidateForm, resume: e.target.files?.[0] || null })}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </label>

            {/* Duplicate checking status & warning */}
            {duplicateCheckLoading && (
              <div className="md:col-span-2 flex items-center gap-2 text-xs text-slate-500 bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                <RefreshCw className="animate-spin text-blue-600" size={13} />
                <span>Checking if this candidate email or phone already exists in the system...</span>
              </div>
            )}

            {duplicateWarning?.canAdd === false && <p role="alert" className="md:col-span-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">{duplicateWarning.message}</p>}
            {showDuplicateDetails && duplicateWarning?.hasDuplicate && duplicateWarning?.duplicateSource !== "normal" && (
              <div className="md:col-span-2 rounded-xl border border-amber-200 bg-amber-50/90 p-4 text-xs text-amber-900 shadow-xs">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div className="flex-1 space-y-2">
                    <div>
                      <p className="font-black text-amber-900 text-sm">
                        Existing Candidate Profile Detected!
                      </p>
                      <p className="text-amber-800 mt-0.5">
                        This candidate profile already exists in the system. You can still add it to your follow-up list — both profiles will be preserved and linked.
                      </p>
                    </div>

                    <div className="space-y-1.5 rounded-lg bg-white/90 p-2.5 border border-amber-200/60 divide-y divide-slate-100">
                      {duplicateWarning.duplicates.map((dup: any) => (
                        <div key={dup._id} className="pt-1.5 first:pt-0">
                          <div className="flex items-center justify-between font-semibold text-slate-800">
                            <span>
                              Added by: <strong className="text-blue-700">{dup.addedBy?.name || "Unknown"}</strong> ({dup.addedBy?.designation || "Recruiter"})
                            </span>
                            <span className="text-slate-400 font-normal">{formatDate(dup.createdAt)}</span>
                          </div>
                          <div className="text-slate-600 mt-0.5 flex flex-wrap items-center gap-2">
                            <span>Job: <strong>{dup.requirementTitle}</strong></span>
                            {dup.isSameRequirement && (
                              <span className="rounded bg-blue-100 px-1.5 py-0.2 text-[10px] font-bold text-blue-800">
                                This Requirement
                              </span>
                            )}
                            {dup.isSameRecruiter && dup.isSameRequirement && (
                              <span className="rounded bg-red-100 px-1.5 py-0.2 text-[10px] font-bold text-red-800">
                                You already added this profile
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>


                  </div>
                </div>
              </div>
            )}

            <button
              disabled={saving === "candidate" || duplicateWarning?.canAdd === false}
              type="submit"
              className="md:col-span-2 inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60 disabled:cursor-not-allowed shadow-sm transition-all"
            >
              <Upload size={16} />{" "}
              {saving === "candidate"
                ? "Saving..."
                : editingCandidate ? "Save changes"
                : duplicateWarning?.hasDuplicate
                ? "Add Candidate (Duplicate Profile)"
                : "Add Candidate"}
            </button>
          </form>
        </ModalShell>
      )}

      {showDuplicateDetails && duplicateModalCandidate && (
        <ModalShell
          title={`Duplicate Profiles Comparison - ${duplicateModalCandidate.name}`}
          onClose={() => setDuplicateModalCandidate(null)}
        >
          <div className="space-y-4">
            <div className="rounded-lg bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-900">
              <p className="font-bold flex items-center gap-1.5 text-amber-800 text-sm">
                <AlertTriangle size={16} /> Matching Profile Group ({[duplicateModalCandidate, ...(duplicateModalCandidate.duplicateProfiles || [])].length} Total Profiles)
              </p>
              <p className="mt-1 text-amber-700">
                These profiles share the same email (<strong>{duplicateModalCandidate.email || "-"}</strong>) or phone (<strong>{duplicateModalCandidate.phone || "-"}</strong>). Both original and duplicate creators are detailed below.
              </p>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {[duplicateModalCandidate, ...(duplicateModalCandidate.duplicateProfiles || [])]
                .sort((a: any, b: any) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
                .map((profile: any, idx: number) => {
                  const isFirst = idx === 0;
                  const isCurrentCard = profile._id === duplicateModalCandidate._id;
                  return (
                    <div
                      key={profile._id}
                      className={`rounded-xl border p-4 shadow-xs transition-all ${
                        isCurrentCard
                          ? "border-blue-400 bg-blue-50/30 ring-2 ring-blue-500/20"
                          : "border-slate-200 bg-white"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="font-black text-slate-900 text-base">{profile.name}</h4>
                            {isFirst ? (
                              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 border border-emerald-200">
                                Original (1st Added)
                              </span>
                            ) : (
                              <span className="rounded-full bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-purple-800 border border-purple-200">
                                Duplicate #{idx}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">
                            Added: <strong>{formatDateTime(profile.createdAt)}</strong>
                          </p>
                        </div>
                        {isCurrentCard && (
                          <span className="rounded bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white">
                            Current
                          </span>
                        )}
                      </div>

                      <div className="mt-3 space-y-2 text-xs">
                        <div className="rounded-lg bg-slate-50 p-2.5">
                          <p className="font-bold text-slate-400 uppercase text-[10px]">Created By</p>
                          <p className="font-black text-slate-900 text-sm mt-0.5">
                            {profile.addedBy?.name || "Unknown"}
                            {profile.isOwner && <span className="ml-1.5 text-blue-600 font-bold">(You)</span>}
                          </p>
                          <p className="text-slate-500">{profile.addedBy?.email || "-"} • {profile.addedBy?.designation || "Recruiter"}</p>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div className="rounded-lg bg-slate-50 p-2">
                            <p className="text-[10px] font-bold text-slate-400 uppercase">Requirement</p>
                            <p className="font-semibold text-slate-800 truncate" title={profile.requirementTitle || selectedRequirement?.title}>
                              {profile.requirementTitle || selectedRequirement?.title || "-"}
                            </p>
                          </div>
                          <div className="rounded-lg bg-slate-50 p-2">
                            <p className="text-[10px] font-bold text-slate-400 uppercase">Status</p>
                            <p className="font-semibold text-slate-800">{profile.status || "Sourced"}</p>
                          </div>
                        </div>

                        {(profile.nextFollowUp || profile.latestFollowUp) && <div className="rounded-lg border border-slate-200 p-3"><p className="mb-2 font-bold text-slate-500">Follow-up status</p><span className={statusBadge((profile.nextFollowUp || profile.latestFollowUp).status)}>{(profile.nextFollowUp || profile.latestFollowUp).status}</span><p className="mt-2 font-semibold">{(profile.nextFollowUp || profile.latestFollowUp).type}</p><p className="text-slate-500">Due {formatDate((profile.nextFollowUp || profile.latestFollowUp).dueDate)} {(profile.nextFollowUp || profile.latestFollowUp).dueTime}</p>{(profile.nextFollowUp || profile.latestFollowUp).completedAt && <p className="mt-1 text-emerald-700">Completed {formatDateTime((profile.nextFollowUp || profile.latestFollowUp).completedAt)}</p>}</div>}
                        <div className="space-y-1">
                          <div className="flex justify-between text-slate-600">
                            <span className="font-medium text-slate-400">Email:</span>
                            <span className="font-semibold text-slate-800">{profile.email || "-"}</span>
                          </div>
                          <div className="flex justify-between text-slate-600">
                            <span className="font-medium text-slate-400">Phone:</span>
                            <span className="font-semibold text-slate-800">{profile.phone || "-"}</span>
                          </div>
                          {profile.resumeUrl && (
                            <div className="flex justify-between items-center pt-1">
                              <span className="font-medium text-slate-400">CV/Resume:</span>
                              <a
                                href={profile.resumeUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 font-bold text-blue-600 hover:underline"
                              >
                                View Resume <ExternalLink size={12} />
                              </a>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                        <span className="text-[11px] text-slate-400">
                          ID: {profile._id?.slice(-6)}
                        </span>
                        <div className="flex gap-1.5">
                          <button
                            onClick={() => {
                              openCandidateContext(profile, "call");
                              setDuplicateModalCandidate(null);
                            }}
                            className="rounded-lg bg-slate-100 hover:bg-slate-200 px-2.5 py-1 text-xs font-bold text-slate-700"
                          >
                            Log Call
                          </button>
                          <button
                            onClick={() => {
                              openCandidateContext(profile, "followup");
                              setDuplicateModalCandidate(null);
                            }}
                            className="rounded-lg bg-blue-600 hover:bg-blue-700 px-2.5 py-1 text-xs font-bold text-white"
                          >
                            Follow-up
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        </ModalShell>
      )}

      {modal === "call" && selectedCandidate && (
        <ModalShell title={`Log Call - ${selectedCandidate.name}`} onClose={() => { setModal(""); setTemplates([]); }}>
          {selectedCandidate.phone ? <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-blue-50 p-3"><span className="text-sm font-semibold text-slate-700">{selectedCandidate.phone}</span><a href={`tel:${String(selectedCandidate.phone).replace(/[^+0-9]/g, "")}`} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white"><Phone size={16} />Call now</a></div> : <p className="mb-4 text-sm text-slate-500">No phone number available for this candidate.</p>}
          <SourceScreen key={selectedCandidate._id} candidate={selectedCandidate} refresh={refreshCurrent}/>
          <div className="grid gap-4 md:grid-cols-2">
            <input type="date" value={callForm.callDate} onChange={(e) => setCallForm({ ...callForm, callDate: e.target.value })} className="rounded-lg border border-slate-200 px-3 py-2 text-sm" />
            <input type="time" value={callForm.callTime} onChange={(e) => setCallForm({ ...callForm, callTime: e.target.value })} className="rounded-lg border border-slate-200 px-3 py-2 text-sm" />
            <select value={callForm.status} onChange={(e) => setCallForm({ ...callForm, status: e.target.value })} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">{CALL_STATUSES.map((item) => <option key={item}>{item}</option>)}</select>
            <select value={callForm.outcome} onChange={(e) => setCallForm({ ...callForm, outcome: e.target.value })} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">{CALL_OUTCOMES.map((item) => <option key={item}>{item}</option>)}</select>
            <textarea value={callForm.notes} onChange={(e) => setCallForm({ ...callForm, notes: e.target.value })} placeholder="Notes" rows={3} className="md:col-span-2 rounded-lg border border-slate-200 px-3 py-2 text-sm" />
            <label className="md:col-span-2 flex items-center gap-2 text-sm font-bold text-slate-700">
              <input type="checkbox" checked={callForm.scheduleFollowUp} onChange={(e) => setCallForm({ ...callForm, scheduleFollowUp: e.target.checked })} /> Schedule Follow-up
            </label>
            {callForm.scheduleFollowUp && (
              <>
                <label className="md:col-span-2 block"><span className="text-sm font-semibold text-slate-700">Follow-up remarks (optional)</span><textarea value={callForm.followUpRemarks} onChange={(e) => setCallForm({ ...callForm, followUpRemarks: e.target.value })} rows={3} placeholder="Add context or instructions for this follow-up" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></label>
                <select value={callForm.followUpType} onChange={(e) => setCallForm({ ...callForm, followUpType: e.target.value })} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">{FOLLOW_UP_TYPES.map((item) => <option key={item}>{item}</option>)}</select>
                <div className="grid grid-cols-2 gap-2">
                  <input type="date" value={callForm.nextFollowUpDate} onChange={(e) => setCallForm({ ...callForm, nextFollowUpDate: e.target.value })} className="rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                  <input type="time" value={callForm.nextFollowUpTime} onChange={(e) => setCallForm({ ...callForm, nextFollowUpTime: e.target.value })} className="rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                </div>
              </>
            )}
            <button disabled={saving === "call"} onClick={logCall} className="md:col-span-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60">{saving === "call" ? "Saving..." : "Save Call"}</button>
          </div>
        </ModalShell>
      )}

      {modal === "followup" && selectedCandidate && (
        <ModalShell title={`Create Follow-up - ${selectedCandidate.name}`} onClose={() => { setModal(""); setTemplates([]); }}>
          <div className="grid gap-4 md:grid-cols-2">
            <select value={followUpForm.type} onChange={(e) => setFollowUpForm({ ...followUpForm, type: e.target.value })} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">{FOLLOW_UP_TYPES.map((item) => <option key={item}>{item}</option>)}</select>
            <div className="grid grid-cols-2 gap-2">
              <input type="date" value={followUpForm.dueDate} onChange={(e) => setFollowUpForm({ ...followUpForm, dueDate: e.target.value })} className="rounded-lg border border-slate-200 px-3 py-2 text-sm" />
              <input type="time" value={followUpForm.dueTime} onChange={(e) => setFollowUpForm({ ...followUpForm, dueTime: e.target.value })} className="rounded-lg border border-slate-200 px-3 py-2 text-sm" />
            </div>
            <label className="md:col-span-2 block"><span className="text-sm font-semibold text-slate-700">Remarks (optional)</span><textarea value={followUpForm.notes} onChange={(e) => setFollowUpForm({ ...followUpForm, notes: e.target.value })} rows={3} placeholder="Add context or instructions for this follow-up" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></label>
            <button disabled={saving === "followup"} onClick={createFollowUp} className="md:col-span-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60">{saving === "followup" ? "Saving..." : "Create Follow-up"}</button>
          </div>
        </ModalShell>
      )}

      {modal === "whatsapp" && selectedCandidate && <ModalShell title={`WhatsApp — ${selectedCandidate.name}`} onClose={() => setModal("")}>{WhatsAppMessageForm()}</ModalShell>}

      {modal === "email" && selectedCandidate && (
        <ModalShell title={`Email - ${selectedCandidate.name}`} onClose={() => { setModal(""); setTemplates([]); }}>
          <div className="space-y-4">
            <div className="grid gap-3 md:grid-cols-[1fr_auto]">
              <select value={composer.category} onChange={(e) => setComposer({ ...composer, category: e.target.value })} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
                {EMAIL_CATEGORIES.map((item) => <option key={item}>{item}</option>)}
              </select>
              <button onClick={() => generateTemplates(modal as any)} disabled={saving.includes("generate")} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-slate-800">Load job templates</button>
            </div>
            {templates.length > 0 && (
              <div className="grid gap-3 md:grid-cols-3">
                {templates.map((template) => (
                  <div key={template.label} className={`rounded-lg border p-3 ${selectedTemplate?.label === template.label ? "border-blue-400 bg-blue-50" : "border-slate-200"}`}>
                    <p className="font-black text-slate-900">{template.label}</p>
                    <p className="mt-2 line-clamp-4 text-xs text-slate-500">{template.body}</p>
                    <button onClick={() => useTemplate(template)} className="mt-3 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold hover:bg-slate-50">Use Template</button>
                  </div>
                ))}
              </div>
            )}
            <input value={composer.recipient} onChange={(e) => setComposer({ ...composer, recipient: e.target.value })} placeholder="Recipient email" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
            {modal === "email" && <input value={composer.subject} onChange={(e) => setComposer({ ...composer, subject: e.target.value })} placeholder="Subject" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />}
            <textarea value={composer.body} onChange={(e) => setComposer({ ...composer, body: e.target.value })} placeholder="Message body" rows={8} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
            <button disabled={modal === 'email' || saving.includes("send")} onClick={() => sendMessage(modal as any)} className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60">
              <Send size={16} /> {modal === 'email' ? 'Use Team email sequences to send' : saving.includes("send") ? "Sending..." : "Send"}
            </button>
          </div>
        </ModalShell>
      )}
    </div>
  );
}


type Recruiter = { _id: string; name: string; email: string };
type Acceptance = {
  owner: string; _id: { name: string } | null; sent: number; accepted: number; rate: number;
  messaged: number; firstFollowUps: number; finalFollowUps: number;
};
function requestTotals(rows: Acceptance[]): Acceptance {
  const total = { owner: 'all', _id: { name: 'Total' }, sent: 0, accepted: 0, rate: 0, messaged: 0, firstFollowUps: 0, finalFollowUps: 0 };
  for (const row of rows) {
    for (const key of ['sent', 'accepted', 'messaged', 'firstFollowUps', 'finalFollowUps'] as const) total[key] += row[key];
  }
  total.rate = total.sent ? Math.round(total.accepted * 1000 / total.sent) / 10 : 0;
  return total;
}
const requestLabels = {
  sent: 'Requests sent', accepted: 'Accepted', messaged: 'First messages sent', followups: 'Follow-ups sent', pending: 'Pending acceptance', rate: 'Acceptance rate'
};
type RequestMetric = keyof typeof requestLabels;
type RequestRecord = {
  _id: string; name: string; linkedinProfile?: string; requirementId?: { title: string };
  linkedinSentAt: string; linkedinAcceptedAt?: string;
  linkedinStage?: string; linkedinOutcome?: string; linkedinMessagedAt?: string;
  linkedinFollowedUpAt?: string; linkedinFinalFollowUpAt?: string;
};

function MessageHistory({ candidate }: { candidate: RequestRecord }) {
  const final = Boolean(candidate.linkedinFinalFollowUpAt || candidate.linkedinOutcome === 'completed');
  const count = Number(Boolean(candidate.linkedinFollowedUpAt)) + Number(final);
  const sent = candidate.linkedinMessagedAt || candidate.linkedinStage === 'messaged' || count > 0;
  return <div className="col-span-3 flex flex-wrap gap-x-5 text-xs text-slate-600">
    <span>First message · {candidate.linkedinMessagedAt ? formatDate(candidate.linkedinMessagedAt) : sent ? 'Sent' : 'No record'}</span>
    <strong>Follow-ups sent · {count}</strong>
    {candidate.linkedinFollowedUpAt && <span>First · {formatDate(candidate.linkedinFollowedUpAt)}</span>}
    {final && <span>Final · {candidate.linkedinFinalFollowUpAt ? formatDate(candidate.linkedinFinalFollowUpAt) : 'Sent'}</span>}
  </div>;
}

function RequestList({ row, metric, close }: { row: Acceptance; metric: RequestMetric; close: () => void }) {
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<{ rows: RequestRecord[]; hasMore: boolean }>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setData(undefined);
    setFailed(false);
    axios.get(API_URL + '/linkedin/acceptance/candidates', {
      params: { owner: row.owner, metric: metric === 'rate' ? 'sent' : metric, page },
      signal: controller.signal
    }).then(response => {
      if (!controller.signal.aborted) setData(response.data);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [row.owner, metric, page, attempt]);
  return <div className="rounded-lg bg-blue-50 p-3 text-left text-sm" aria-live="polite">
    <div className="flex justify-between gap-2 font-semibold">
      <span>{row._id?.name || 'Former recruiter'} · {requestLabels[metric]}
        {metric === 'rate' && ' · ' + row.accepted + ' of ' + row.sent + ' accepted (' + row.rate + '%)'}</span>
      <button type="button" className="text-blue-700 hover:underline" onClick={close}>Close</button>
    </div>
    {failed ? <p>Could not load candidates. <button type="button" className="underline" onClick={() => setAttempt(n => n + 1)}>Retry</button></p>
      : !data ? <p>Loading candidates…</p> : !data.rows.length ? <p>No matching candidates.</p>
      : <ul className="mt-2 divide-y rounded-lg bg-white">
        {data.rows.map(candidate => <li key={candidate._id} className="grid grid-cols-3 items-center gap-3 p-3">
          <div className="break-words">
            {candidate.linkedinProfile && /^https:\/\/([a-z0-9-]+\.)*linkedin\.com\//i.test(candidate.linkedinProfile)
              ? <a className="font-semibold text-blue-700 underline" href={candidate.linkedinProfile} target="_blank" rel="noopener noreferrer">{candidate.name || 'LinkedIn profile'} ↗</a>
              : candidate.name || 'Unnamed candidate'}
            <div className="text-xs text-slate-600">{candidate.requirementId?.title || 'Requirement unavailable'}</div>
          </div>
          <span>Sent {formatDate(candidate.linkedinSentAt)}</span>
          {candidate.linkedinAcceptedAt ? <span className="text-emerald-700">Accepted {formatDate(candidate.linkedinAcceptedAt)}</span> : <span>Pending acceptance</span>}
          <MessageHistory candidate={candidate} />
        </li>)}
      </ul>}
    {(page > 1 || data?.hasMore) && <div className="mt-2 flex justify-end gap-4">
      <button type="button" className="text-blue-700 disabled:text-slate-400" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
      Page {page}
      <button type="button" className="text-blue-700 disabled:text-slate-400" disabled={!data?.hasMore} onClick={() => setPage(page + 1)}>Next</button>
    </div>}
  </div>;
}

function AcceptanceReport({ rows }: { rows: Acceptance[] }) {
  const [selection, setSelection] = useState<{ owner: string; metric: RequestMetric }>();
  return <div className="rounded-xl border border-blue-100 bg-white p-3 text-sm">
    <h3 className="font-semibold text-blue-800">LinkedIn requests · All time</h3>
    <p className="my-2 text-xs text-slate-600">Only confirmed requests are included. Follow-ups count messages, so one candidate can contribute twice. Older records may have incomplete message history.</p>
    <div className="overflow-auto">
        <table className="w-full min-w-[820px] text-right text-sm"><thead><tr><th className="text-left">Recruiter</th>
          {Object.entries(requestLabels).map(([key, label]) => <th key={key} className="px-2">{label}</th>)}</tr></thead>
          {rows.map(row => {
            const metric = selection?.owner === row.owner ? selection?.metric : undefined;
            const values = { sent: row.sent, accepted: row.accepted, messaged: row.messaged, followups: row.firstFollowUps + row.finalFollowUps, pending: row.sent - row.accepted, rate: row.rate + '%' };
            return <tbody key={row.owner}>
              <tr className={row.owner === 'all' ? "border-t bg-blue-50 font-semibold" : "border-t"}>
                <td className="py-2 text-left">{row._id?.name || 'Former recruiter'}</td>
                {(Object.keys(requestLabels) as RequestMetric[]).map(key => <td key={key}>
                  <button type="button" aria-expanded={metric === key}
                    aria-label={[row._id?.name || 'Former recruiter', requestLabels[key], values[key]].join(' ')}
                    className="min-w-10 rounded-md px-2 py-2 font-semibold text-blue-700 underline underline-offset-4 hover:bg-blue-50 aria-expanded:bg-blue-100"
                    onClick={() => setSelection(metric === key ? undefined : { owner: row.owner, metric: key })}>
                    {values[key]}
                    {key === 'followups' && <span className="block whitespace-nowrap text-xs font-normal text-slate-600">{row.firstFollowUps} first · {row.finalFollowUps} final</span>}
                  </button>
                </td>)}
              </tr>
              {metric && <tr><td colSpan={7}>
                <RequestList key={metric} row={row} metric={metric} close={() => setSelection(undefined)} />
              </td></tr>}
            </tbody>;
          })}
        </table>
    </div>
  </div>;
}

const stageLabels = { waiting: 'Verify connection status', accepted: 'Send first message', messaged: 'Send follow-up' };
const nextAction = {
  waiting: ['Request accepted', 'accepted'],
  accepted: ['Message sent', 'messaged'],
  messaged: ['Final follow-up sent', 'completed'],
} as const;
type Pending = {
  requirementId: string; requirementTitle?: string;
  _id: string; recruiterId: string; name: string; linkedinProfile: string;
  linkedinStage?: keyof typeof nextAction;
  linkedinDueAt?: string; linkedinFollowedUpAt?: string;
};
type Queue = { counts: { _id: Recruiter | null; count: number }[]; rows: Pending[] };

function LinkedInQueue({ revision, requirementId, stageFilter, onSaved }: {
  revision: string; requirementId?: string; stageFilter?: keyof typeof nextAction; onSaved?: () => Promise<void>;
}) {
  const [data, setData] = useState<Queue>();
  const [open, setOpen] = useState(Boolean(stageFilter));
  const [savingId, setSavingId] = useState('');
  const [loading, setLoading] = useState(true);
  const [owner, setOwner] = useState('');
  const [page, setPage] = useState(1);
  const [version, refresh] = useState(0);
  const [failed, setFailed] = useState(false);
  const busy = Boolean(savingId);
  useEffect(() => {
    if (revision || busy) return;
    setLoading(true);
    const controller = new AbortController();
    async function load() {
      try {
        const { data } = await axios.get<Queue>(API_URL + '/linkedin', {
          params: { requirementId, stage: stageFilter, owner, page }, signal: controller.signal
        });
        if (controller.signal.aborted) return;
        setData(data);
        setFailed(false);
        if (!data.rows.length) {
          if (page > 1) setPage(1);
          else if (owner) setOwner('');
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 60000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [revision, requirementId, stageFilter, owner, page, version, busy]);
  async function mark(row: Pending, stage: string, days?: number) {
    setSavingId(row._id);
    try {
      await axios.patch(API_URL + '/candidates/' + row._id + '/linkedin', { stage, days, requirementId: row.requirementId || requirementId });
      await onSaved?.();
      toast.success(days ? 'Reminder snoozed for ' + days + ' day(s).' : stage === 'completed' ? 'Follow-up recorded. Reminder complete.' : 'Step saved for ' + row.name);
    } catch { toast.error('Could not update this reminder. Refreshing the list.'); }
    finally { setLoading(true); setSavingId(''); }
  }
  const total = data?.counts.reduce((n, item) => n + item.count, 0) || 0;
  const count = owner ? data?.counts.find(item => item._id?._id === owner)?.count || 0 : total;
  const locked = busy || loading;
  return <section className="overflow-hidden rounded-xl border border-slate-200 bg-white text-sm text-slate-800 shadow-sm">
    <button type="button" aria-expanded={open} aria-controls="linkedin-queue" onClick={() => setOpen(v => !v)}
      className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600">
      <span className="rounded-lg bg-blue-50 p-2 text-blue-700"><Linkedin size={19} /></span>
      <span className="flex flex-1 flex-wrap items-center gap-2 font-bold">
        {stageFilter ? stageLabels[stageFilter] : 'LinkedIn reminders'}
        <span aria-live="polite" className="rounded-full bg-blue-50 px-2.5 py-1 text-xs text-blue-800">
          {failed ? 'Refresh needed' : !data ? 'Loading…' : total ? total + ' pending' : 'All caught up'}
        </span>
      </span>
      <span className="hidden text-xs font-semibold text-blue-700 sm:inline">{open ? 'Hide' : 'Review'}</span>
      <ChevronDown size={18} className={open ? 'rotate-180' : ''} />
    </button>
    <div id="linkedin-queue" hidden={!open}>
      <div className="flex flex-wrap items-center gap-3 border-y border-slate-100 bg-slate-50 px-4 py-3">
        <p className="min-w-0 flex-auto text-xs leading-5 text-slate-600">Open the profile in LinkedIn, then tick the step you completed. This won’t send a message.</p>
        {(owner || (data?.counts.length || 0) > 1) && <select aria-label="Filter by recruiter" disabled={locked}
          className="max-w-full rounded-lg border border-slate-200 bg-white p-2 text-xs" value={owner}
          onChange={e => { setOwner(e.target.value); setPage(1); }}>
          <option value="">All recruiters ({total})</option>
          {data?.counts.map(item => item._id && <option key={item._id._id} value={item._id._id}>{item._id.name} ({item.count})</option>)}
        </select>}
        <button type="button" disabled={locked} className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:underline"
          onClick={() => refresh(v => v + 1)}><RefreshCw size={14} /> Refresh</button>
      </div>
      {failed ? <p role="alert" className="p-4 text-red-700">Couldn’t load reminders. Try Refresh.</p>
        : !data ? <p className="p-4">Loading reminders…</p>
        : !total ? <p className="flex items-center gap-2 p-4 text-emerald-800"><CheckCircle size={18} />  {stageFilter ? 'No candidates pending for this step.' : 'No pending LinkedIn actions for this requirement.'}</p>
        : <ul className="divide-y divide-slate-100" aria-busy={locked}>
          {data.rows.map(row => {
            const current = row.linkedinStage || 'waiting';
            const [label, stage] = current === 'messaged' && !row.linkedinFollowedUpAt
              ? ['Follow-up sent', 'followup'] : nextAction[current];
            const task = { waiting: 'Verify connection status', accepted: 'Send first message', messaged: row.linkedinFollowedUpAt ? 'Send final follow-up' : 'Send follow-up' }[current];
            const recruiter = data.counts.find(item => item._id?._id === row.recruiterId)?._id?.name;
            const valid = /^https:\/\/([a-z0-9-]+\.)*linkedin\.com\//i.test(row.linkedinProfile);
            return <li key={row._id} className="grid items-center gap-3 px-4 py-4 hover:bg-slate-50 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
              <div className="min-w-0">
                <p className="break-words font-bold text-slate-900">{row.name || 'LinkedIn candidate'}</p>
                {row.requirementTitle && <p className="text-xs text-blue-800">{row.requirementTitle}</p>}
                {recruiter && <p className="mt-0.5 text-xs text-slate-500">Recruiter · {recruiter}</p>}
              </div>
              <div className="flex items-center gap-2">
                <span className="flex gap-1" aria-hidden="true">{['waiting','accepted','messaged'].map((step,index) =>
                  <span key={step} className={'h-1.5 w-3 rounded-full ' + (index <= ['waiting','accepted','messaged'].indexOf(current) ? 'bg-blue-600' : 'bg-slate-200')} />)}</span>
                <span className="text-xs font-semibold text-slate-700"> {task}{row.linkedinDueAt && <small className="block text-xs font-normal">Due {new Date(row.linkedinDueAt).toLocaleDateString()}</small>}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {valid ? <a href={row.linkedinProfile} target="_blank" rel="noopener noreferrer" aria-label={'Open LinkedIn profile for ' + row.name}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 text-xs font-bold text-blue-700 hover:bg-blue-50">
                  Open profile <ExternalLink size={14} /></a> : <span className="text-xs text-amber-800">Profile unavailable</span>}
                <select aria-label={'Snooze reminder for ' + row.name} disabled={locked} value=""
                  className="min-h-10 rounded-lg border border-slate-200 bg-white px-2 text-xs"
                  onChange={event => void mark(row, 'snooze', Number(event.target.value))}>
                  <option value="" disabled>Snooze</option>
                  {[1, 3, 7].map(days => <option key={days} value={days}>{days} {days === 1 ? 'day' : 'days'}</option>)}
                </select>
                <button type="button" disabled={locked} aria-label={'Mark ' + label.toLowerCase() + ' for ' + row.name}
                  className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3 text-xs font-bold text-white hover:bg-blue-800 md:min-w-40"
                  onClick={() => mark(row, stage)}><Check size={15} />{savingId === row._id ? 'Saving…' : label}</button>
              </div>
            </li>;
          })}
        </ul>}
      {count > 10 && <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs">
        <button disabled={locked || page === 1} className="font-bold text-blue-700" onClick={() => setPage(page - 1)}>Previous</button>
        Page {page} of {Math.ceil(count / 10)}
        <button disabled={locked || page * 10 >= count} className="font-bold text-blue-700" onClick={() => setPage(page + 1)}>Next</button>
      </div>}
    </div>
  </section>;
}
