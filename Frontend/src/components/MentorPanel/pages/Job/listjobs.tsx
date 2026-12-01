
import React from "react";
import { RefreshCcw, Edit, Eye, Trash2, Building2, Download, Upload } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../../../context/AuthProvider";
import { getImageUrl, downloadFile } from "../../../../utils/imageUtils";

interface JobCardProps {
    id?: string | number;
    title: string;
    location?: string;
    client?: {
        companyName?: string;
        logo?: string;
    };
    tags?: string[];
    totalResponses?: number;
    newResponses?: number;
    shortlisted?: number;
    interviewed?: number;
    selected?: number;
    joined?: number;
    postedBy?: string;
    postedDate?: string;
    // action handlers (optional)
    onView?: (id?: string | number) => void;
    onEdit?: (id?: string | number) => void;
    onDelete?: (id?: string | number) => void;
    readOnly?: boolean;
    onCandidates?: (status?: string) => void;
    onUploadCandidate?: () => void;
    onRefresh?: (id?: string | number) => void;
    onStatusChange?: (id: string, status: string) => void;
    positions?: number;
    status?: string;
    jdFile?: string;
    jdFileName?: string;
}


const JobCard: React.FC<JobCardProps> = ({
    id,
    title,
    location,
    client,
    tags = [],
    totalResponses = 0,
    newResponses = 0,
    shortlisted = 0,
    interviewed = 0,
    selected = 0,
    joined = 0,
    postedBy = "You",
    postedDate = "N/A",
    onView,
    onEdit,
    onDelete,
    readOnly = false,
    onCandidates,
    onUploadCandidate,
    onRefresh,
    onStatusChange,
    positions,
    status,
    jdFile,
    jdFileName,
}) => {
    const { user } = useAuth(); // Assuming useAuth is available or imported
    const navigate = useNavigate();
    const handleTitleClick = (status?: string) => {
        if (onCandidates) { onCandidates(status); return; }
        if (id) {
            const basePath =
                user?.designation === "Admin"
                    ? "/Admin"
                    : user?.designation === "Manager"
                        ? "/Manager"
                        : "/Mentor";

            navigate(`${basePath}/jobs/${id}/candidates`, { state: { status } });
        }
    };
    return (
        <div className="requirement-detail-card flex flex-col md:grid md:grid-cols-12 gap-4 items-start md:items-center border rounded-xl p-4 shadow-sm bg-white mb-4 transition-all hover:shadow-md">
            {/* LEFT SECTION - Job Title & Client info */}
            <div className="requirement-card-heading w-full flex items-start gap-3">


                {/* Client Logo */}
                <div className="flex-shrink-0 mt-1">
                    {client?.logo ? (
                        <img
                            src={getImageUrl(client.logo)}
                            alt={client.companyName || 'Client'}
                            className="w-10 h-10 md:w-12 md:h-12 object-cover rounded-lg border-2 border-gray-100"
                        />
                    ) : (
                        <div className="w-10 h-10 md:w-12 md:h-12 bg-gradient-to-br from-blue-50 to-blue-100 rounded-lg flex items-center justify-center border border-blue-50">
                            <Building2 className="w-5 h-5 md:w-6 md:h-6 text-blue-500" />
                        </div>
                    )}
                </div>

                <div className="min-w-0 flex-1">
                    <div className="requirement-header-reference"><span className={`requirement-status ${status === "Open" ? "is-open" : ""}`}>{status || "Unknown"}</span>{id && <small title={String(id)}>Ref: {String(id).slice(-8).toUpperCase()}</small>}</div>
                    {/* Title */}
                    <h2
                        className="text-base md:text-lg font-bold text-gray-900 cursor-pointer hover:text-blue-600 transition truncate"
                        onClick={() => handleTitleClick()}
                        title={title}
                    >
                        {title}
                    </h2>

                    {/* Location & Company */}
                    <div className="flex flex-col mt-0.5">
                        {client?.companyName && (
                            <p className="text-sm font-medium text-gray-700">{client.companyName}</p>
                        )}
                        <p className="text-xs text-gray-500">{location}</p>
                    </div>

                </div>
                <div className="requirement-action-bar" role="group" aria-label="Requirement actions">
                    <button type="button" onClick={() => onRefresh?.(id)} disabled={!onRefresh}>
                        <RefreshCcw size={15} aria-hidden="true" /> Sync
                    </button>
                    <button type="button" onClick={() => onView?.(id)} disabled={!onView}>
                        <Eye size={15} aria-hidden="true" /> View
                    </button>
                    {onEdit && <button type="button" onClick={() => onEdit?.(id)} disabled={!onEdit}>
                        <Edit size={15} aria-hidden="true" /> Edit
                    </button>}
                    {onDelete && <button type="button" onClick={() => onDelete?.(id)} disabled={!onDelete}>
                        <Trash2 size={15} className="text-red-600" aria-hidden="true" /> Delete
                    </button>}
                    {onUploadCandidate && <button type="button" className="requirement-upload-candidate" onClick={onUploadCandidate}>
                        <Upload size={15} aria-hidden="true" /> Upload Candidate
                    </button>}
                    <button
                        type="button"
                        disabled={!jdFile}
                        title={jdFile ? "Download Job Description" : "No job description attached"}
                        onClick={() => downloadFile(jdFile, jdFileName || `${title || "Job"}_JD.pdf`)}
                    >
                        <Download size={15} aria-hidden="true" /> Download
                    </button>
                </div>
            </div>

            <div className="requirement-card-meta">
                <div>{tags.map((tag, index) => <span key={index}>{tag}</span>)}</div>
                <p>Posted: {postedDate}{!readOnly && (" · Recruiter: " + (postedBy === "You" ? "me" : postedBy))}</p>
            </div>
            <div className="requirement-metric-grid">
                {[
                    { label: "Total", count: totalResponses, status: "all", caption: "Profiles Ingested", color: "blue" },
                    { label: "Shortlisted", count: shortlisted, status: "Shortlisted", caption: "Passed Screening", color: "purple" },
                    { label: "Interview", count: interviewed, status: "Interviewed", caption: "Rounds Active", color: "amber" },
                    { label: "Selected", count: selected, status: "Selected", caption: "Offer Extended", color: "green" },
                    { label: "Joined", count: joined, status: "Joined", caption: "Onboarded", color: "purple" },
                ].map(metric => (
                    <button key={metric.status} type="button" data-color={metric.color} onClick={() => handleTitleClick(metric.status)}>
                        <span>{metric.label}</span><strong>{metric.count}</strong><small>{metric.caption}</small>
                        {metric.status === "all" && newResponses > 0 && <small>{newResponses} New</small>}
                    </button>
                ))}
                <div className="requirement-metric-state" data-color="green">
                    <span>State</span>
                    {readOnly ? <strong className="text-xs">{status || "Unknown"}</strong> : <select aria-label="Requirement state" value={status} onChange={event => onStatusChange?.(id as string, event.target.value)}>
                        <option value="Open">Open</option>
                        <option value="Closed">Closed</option>
                        <option value="On Hold">Hold</option>
                    </select>}
                    <small>{status === "Open" ? "Pipeline Active" : status === "Closed" ? "Pipeline Closed" : "Pipeline On Hold"}{positions !== undefined && ` · ${positions} Pos.`}</small>
                </div>
            </div>
        </div>
    );
};

export default JobCard;
