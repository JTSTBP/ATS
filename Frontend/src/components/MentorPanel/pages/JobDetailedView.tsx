import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Briefcase, Building2, CalendarDays, ClipboardList, Compass, Download,
  Eye, FileText, MapPin, PencilLine, Tag, User, Users, Wallet, X,
} from "lucide-react";
import { useJobContext } from "../../../context/DataProvider";
import { downloadFile, getFilePreviewUrl } from "../../../utils/imageUtils";
import "./job-details-design.css";

type Person = { _id?: string; name?: string; email?: string };
type MentorAssignment = {
  mentorId?: Person;
  leadRecruiter?: Person;
  assignedRecruiters?: Person[];
};

function MatrixPanel({ icon, title, label, children }: {
  icon: ReactNode; title: string; label: string; children: ReactNode;
}) {
  return (
    <section className="job-matrix-panel">
      <header><span className="job-matrix-panel-icon">{icon}</span><h3>{title}</h3><span className="job-matrix-quad">{label}</span></header>
      {children}
    </section>
  );
}

function Metric({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="job-matrix-metric">
      <span className="job-matrix-ring" aria-hidden="true">{icon}</span>
      <div><span>{label}</span><strong>{value}</strong></div>
    </div>
  );
}

function PersonCard({ person, lead = false }: { person: Person; lead?: boolean }) {
  return (
    <div className="job-matrix-contact">
      <div><strong>{person.name || "Unknown user"}</strong>{person.email && <small>{person.email}</small>}</div>
      {lead && <span className="job-matrix-quad">Lead</span>}
    </div>
  );
}

export function JobDetailsModal({ job, onClose, refreshDetails = true }: { job: any; onClose: () => void; refreshDetails?: boolean }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const { fetchJobById } = useJobContext();
  const [latest, setLatest] = useState<any>(null);
  const jobId = job?._id;
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { dialog.close(); document.body.style.overflow = previousOverflow; };
  }, []);

  useEffect(() => {
    if (!jobId || !refreshDetails) return;
    let active = true;
    void fetchJobById(jobId).then(updated => {
      if (active && updated) setLatest(updated);
    });
    return () => { active = false; };
  }, [jobId, fetchJobById, refreshDetails]);

  if (!job) return null;
  const synced = latest && latest._id === jobId;
  const detail = synced ? { ...job, ...latest } : job;
  const client = typeof detail.clientId === "object" ? detail.clientId : null;
  const creator = typeof detail.CreatedBy === "object" ? detail.CreatedBy : job.CreatedBy;
  const location = (Array.isArray(detail.location) ? detail.location : [detail.location])
    .map(place => typeof place === "string" ? place : [place?.name, place?.state].filter(Boolean).join(", "))
    .filter(Boolean).join(" · ");
  const requirements = (detail.requirements || "").split(/\r?\n/).map((line: string) => line.trim()).filter(Boolean);
  const stages = detail.stages || [];
  const mandatoryStages = stages.filter((stage: { mandatory?: boolean }) => stage.mandatory).length;
  const assignments = Object.entries<MentorAssignment>(detail.mentorAssignments || {});
  const fileName = detail.jdFileName || "Job description";
  const fileFormat = /\.([a-z0-9]+)$/i.exec(fileName)?.[1]?.toUpperCase();
  const salary = detail.salary?.min !== undefined && detail.salary?.min !== "" && detail.salary?.max !== undefined && detail.salary?.max !== ""
    ? [detail.salary.min + "–" + detail.salary.max, detail.salary.currency].filter(Boolean).join(" ") : "Not specified";
  const experience = detail.experience?.min !== undefined && detail.experience?.min !== "" && detail.experience?.max !== undefined && detail.experience?.max !== ""
    ? [detail.experience.min + "–" + detail.experience.max, detail.experience.unit].filter(Boolean).join(" ") : "Not specified";

  return createPortal(
    <dialog ref={dialogRef} className="job-matrix" aria-labelledby={titleId} onCancel={event => { event.preventDefault(); onClose(); }}>
      <div className="job-matrix-toolbar">
        <span className="job-matrix-hq" aria-hidden="true">HQ</span>
        <div className="job-matrix-reference"><span>Command Operations Matrix</span><p>Ref: {detail.reference || detail.referenceNumber || jobId || "Unavailable"}</p></div>
        <span className="job-matrix-synced"><i data-live={Boolean(synced)} />{synced ? "Live Synchronized View" : "Requirement Details"}</span>
        <button type="button" className="job-matrix-close" onClick={onClose} autoFocus aria-label="Close requirement details"><X size={20} /></button>
      </div>
      <header className="job-matrix-hero">
        <div className="job-matrix-identity">
          <div className="job-matrix-badges">
            {location && <span><MapPin />{location}</span>}
            <span><Briefcase />{detail.employmentType || "N/A"}</span>
            <span><CalendarDays />{detail.department || "N/A"}</span>
            <span><Tag />{detail.status || "N/A"}</span>
          </div>
          <h2 id={titleId}>{detail.title}</h2>
        </div>
        <div className="job-matrix-metrics">
          <Metric icon={<Wallet size={22} />} label="Salary Range" value={salary} />
          <Metric icon={<CalendarDays size={22} />} label="Experience" value={experience} />
        </div>
      </header>
      <div className="job-matrix-grid">
        <MatrixPanel icon={<PencilLine />} title="Description" label="Quad 01 • Narrative">
          <p className="job-matrix-description">{detail.description || "No description provided."}</p>
          {detail.keySkills?.length > 0 && <div className="job-matrix-section">
            <h4><Tag /> Key Skills</h4>
            <ul className="job-matrix-skills">{detail.keySkills.map((skill: string) => <li key={skill}>{skill}</li>)}</ul>
          </div>}
          <div className="job-matrix-panel-footer"><span>Target Vertical: {detail.industry || detail.department || "Not specified"}</span><span>Status: {detail.status || "N/A"}</span></div>
        </MatrixPanel>
        <MatrixPanel icon={<FileText />} title="Job Description Document" label="Quad 02 • Terminal">
          {detail.jdFile ? <>
            <div className="job-matrix-file">
              <span className="job-matrix-file-icon"><FileText size={22} /></span>
              <div className="job-matrix-file-name"><strong title={fileName}>{fileName}</strong><small>Job Description attached</small></div>
              <div className="job-matrix-file-actions">
                <a href={getFilePreviewUrl(detail.jdFile)} target="_blank" rel="noopener noreferrer"><Eye size={15} /> Preview</a>
                <button type="button" onClick={() => downloadFile(detail.jdFile, detail.jdFileName || detail.title + "_JD")}><Download size={15} /> Download JD</button>
              </div>
            </div>
            <dl className="job-matrix-meta"><div><dt>Format / Security</dt><dd>{fileFormat || "File"} · Verification unavailable</dd></div><div><dt>Version Index</dt><dd>{detail.jdVersion || "Not recorded"}</dd></div></dl>
            <div className="job-matrix-panel-footer"><span>Job Description attached</span><span className="job-matrix-ready">Ready for review</span></div>
          </> : <p className="job-matrix-description">No job description document attached.</p>}
        </MatrixPanel>
        <MatrixPanel icon={<ClipboardList />} title="Requirements" label="Quad 03 • Criteria">
          {requirements.length > 0 ? <ol className="job-matrix-criteria">
            {requirements.map((line: string, index: number) => {
              const parts = line.replace(/^[-*•]\s+|^\d+[.)]\s+/, "").split(/\s+[–—-]\s+/);
              return <li key={index}><span>{index + 1}</span><div>{parts.length > 1 ? <><strong>{parts[0]}</strong> – {parts.slice(1).join(" – ")}</> : parts[0]}</div></li>;
            })}
          </ol> : <p className="job-matrix-description">No additional requirements provided.</p>}
          {detail.screeningQuestions?.length > 0 && <div className="job-matrix-section">
            <h4>Screening Questions</h4>
            <ul className="job-matrix-screening">{detail.screeningQuestions.map((question: string, index: number) => <li key={index}>{question}</li>)}</ul>
          </div>}
          <div className="job-matrix-panel-footer"><span>{requirements.length} criteria listed</span><span>{mandatoryStages} / {stages.length} mandatory stages</span></div>
        </MatrixPanel>
        <MatrixPanel icon={<Compass />} title="Hiring Stages & Talent Pod" label="Quad 04 • Operations">
          <div className="job-matrix-section">
            <h4><Compass /> Hiring Stages</h4>
            {stages.length > 0 ? <ol className="job-matrix-stages">{stages.map((stage: { name: string; responsible?: string; mandatory?: boolean }, index: number) => (
              <li key={index}><span>{stage.name}{stage.responsible ? " – " + stage.responsible : ""}</span>{stage.mandatory && <small>(Mandatory)</small>}</li>
            ))}</ol> : <p>No hiring stages configured.</p>}
          </div>
          <div className="job-matrix-meta">
            <div><h4><Building2 /> Client</h4><strong>{client?.companyName || "Not assigned"}</strong>{client?.websiteUrl && <a href={client.websiteUrl} target="_blank" rel="noopener noreferrer">{client.websiteUrl}</a>}</div>
            <div><h4><User /> Created By</h4><strong>{creator?.name || "Unknown user"}</strong>{creator?.email && <small>{creator.email}</small>}</div>
          </div>
          {assignments.length > 0 && <div className="job-matrix-assignment">
            <h4><Users /> Mentor team assignments</h4>
            {assignments.map(([mentorId, assignment]) => <div key={mentorId}>
              <strong>{assignment.mentorId?.name || detail.assignedMentors?.find((mentor: Person) => mentor?._id === mentorId)?.name || "Mentor"}</strong>
              <p>Lead recruiter: {assignment.leadRecruiter?.name || "Not assigned"}</p>
              <small>Recruiters: {assignment.assignedRecruiters?.map(person => person?.name).filter(Boolean).join(", ") || "Not assigned"}</small>
            </div>)}
          </div>}
          {detail.leadRecruiter?.name && <div className="job-matrix-section"><h4><User /> Lead Recruiter</h4><PersonCard person={detail.leadRecruiter} lead /></div>}
          {detail.assignedRecruiters?.length > 0 && <div className="job-matrix-section">
            <h4><Users /> Assigned Recruiters</h4>
            <div className="job-matrix-contact-grid">{detail.assignedRecruiters.map((person: Person, index: number) => <PersonCard key={person._id || index} person={person} />)}</div>
          </div>}
        </MatrixPanel>
      </div>
      <footer className="job-matrix-dock">
        <span><i data-live={Boolean(synced)} />{synced ? "Terminal Connected" : "Requirement details"}</span>
        {client?.companyName && <span>{client.companyName}</span>}
        <span>JOB MATRIX</span>
      </footer>
    </dialog>, document.body
  );
}
