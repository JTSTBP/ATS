import ProfileSource from "./ProfileSource";
import {AnswerFields,questions} from "../Common/Screening";
import { Autocomplete, TextField, createFilterOptions } from "@mui/material";
import { useState, useEffect, useMemo, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, Upload, FileText, CheckCircle } from "lucide-react";
import { useJobContext, Job } from "../../context/DataProvider";
import { useCandidateContext } from "../../context/CandidatesProvider";
import { useAuth } from "../../context/AuthProvider";
import { allIndianCities } from "../MentorPanel/pages/data/locationData";

import "./upload-candidate-design.css";

const uploadFields = [
    { name: "candidateName", label: "Candidate Name", type: "text", group: "personal", required: true, aliases: ["name", "fullname"] },
    { name: "Email", label: "Email", type: "email", group: "personal", required: true, aliases: ["emailaddress", "candidateemail"] },
    { name: "Phone", label: "Phone", type: "tel", group: "personal", required: true, aliases: ["phonenumber", "mobile", "mobilenumber", "candidatephone"] },
    { name: "currentCompany", label: "Current Company", type: "text", group: "personal", required: true, aliases: ["company", "currentemployer"] },
    { name: "Designation", label: "Designation", type: "text", group: "role", required: true, aliases: ["currentdesignation", "currentjobtitle"] },
    { name: "Experience", label: "Experience", type: "text", group: "role", required: true, aliases: ["totalexperience"] },
    { name: "currentCTC", label: "Current CTC", type: "text", group: "role", required: true, aliases: [] },
    { name: "expectedCTC", label: "Expected CTC", type: "text", group: "role", required: true, aliases: [] },
    { name: "noticePeriod", label: "Notice Period", type: "text", group: "role", required: true, aliases: [] },
    { name: "currentLocation", label: "Current Location", type: "location", group: "location", required: true, aliases: [] },
    { name: "preferredLocation", label: "Preferred Location", type: "location", group: "location", required: true, aliases: [] },
    { name: "Skills", label: "Skills", type: "text", group: "location", required: false, aliases: ["keyskills"] },
    { name: "Remarks", label: "Remarks", type: "textarea", group: "location", required: false, aliases: ["notes", "remark"] },
];

const fieldKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");

function mergeUploadFields(configured: NonNullable<Job["candidateFields"]>) {
    const remaining = configured.filter(field => !["profilesource","candidatesource","source","contactsource"].includes(fieldKey(field.name)));
    const standard = uploadFields.map(field => {
        const index = remaining.findIndex(item => [fieldKey(field.name), ...field.aliases].includes(fieldKey(item.name)));
        const configuredField = index === -1 ? undefined : remaining.splice(index, 1)[0];
        return {
            id: configuredField?.id || field.name,
            name: configuredField?.name || field.name,
            resumeKey: field.name,
            label: field.label,
            type: field.type === "location" ? field.type : configuredField?.type || field.type,
            options: configuredField?.options,
            required: field.required || Boolean(configuredField?.required),
            group: field.group,
        };
    });
    return [
        ...standard,
        ...remaining.map(field => ({ ...field, resumeKey: field.name, label: field.name.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " "), group: fieldKey(field.name) === "atsscore" ? "score" : "custom" })),
    ];
}

export default function UploadCandidatePage() {
    const { jobId } = useParams();
    return <CandidateUpload key={jobId} jobId={jobId} />;
}

function CandidateUpload({ jobId }: { jobId?: string }) {
    const navigate = useNavigate();
    const { fetchJobById } = useJobContext();
    const [loadFailed, setLoadFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [job, setJob] = useState<Job | null>(null);

    const reducedMotion = useReducedMotion();
    const fileInput = useRef<HTMLInputElement>(null);
    const fields = useMemo(() => mergeUploadFields(job?.candidateFields || []), [job?.candidateFields]);
    const scoreFields = fields.filter(field => field.group === "score");
    const remarksField = fields.find(field => field.label === "Remarks");

    const [file, setFile] = useState<File | null>(null);
    const [isDragging, setIsDragging] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [uploadStatus, setUploadStatus] = useState<"idle" | "success" | "error">("idle");

    // Dynamic candidate details state
    const [formData, setFormData] = useState<Record<string, any>>({});
    const manuallyEdited = useRef(new Set<string>());
    const autofilled = useRef<Record<string, string>>({});
    const [resumeStatus, setResumeStatus] = useState("");
    const [screeningAnswers, setScreeningAnswers] = useState<Record<string, string>>({});

    useEffect(() => {
        if (!jobId) return;
        const controller = new AbortController();
        const timeout = window.setTimeout(() => {
            controller.abort();
            setLoadFailed(true);
        }, 15000);

        void fetchJobById(jobId, controller.signal).then(result => {
            window.clearTimeout(timeout);
            if (controller.signal.aborted) return;
            if (result) setJob(result);
            else setLoadFailed(true);
        });

        return () => {
            window.clearTimeout(timeout);
            controller.abort();
        };
    }, [jobId, fetchJobById, attempt]);

    // Initialize form data based on job.candidateFields
    useEffect(() => {
        if (job) {
            manuallyEdited.current.clear();
            autofilled.current = {};
            const initialData: Record<string, any> = {};
            job.candidateFields?.forEach(field => {
                initialData[field.name] = "";
            });
            setFormData(initialData);
            setContactSource("");

            const initialScreening: Record<string, string> = {};
            job.screeningQuestions?.forEach((q, index) => {
                initialScreening[`question_${index}`] = "";
            });
            setScreeningAnswers(initialScreening);
        }
    }, [job]);

    const clearAutofill = () => {
        const previous = autofilled.current;
        autofilled.current = {};
        setFormData(values => {
            const next = { ...values };
            for (const [name, value] of Object.entries(previous)) {
                if (!manuallyEdited.current.has(name) && next[name] === value) delete next[name];
            }
            return next;
        });
    };

    useEffect(() => {
        if (!file || !jobId) {
            setResumeStatus("");
            return;
        }
        const controller = new AbortController();
        const data = new FormData();
        data.append("resume", file);
        setResumeStatus("Reading resume…");

        void (async () => {
            try {
                const response = await fetch(`${import.meta.env.VITE_BACKEND_URL}/api/source-candidates/autofill`, {
                    method: "POST",
                    headers: { Authorization: `Bearer ${localStorage.getItem("token") || ""}` },
                    body: data,
                    signal: controller.signal,
                });
                if (!response.ok) throw new Error("Resume could not be read");
                const { fields: suggestions } = await response.json();
                if (controller.signal.aborted) return;

                const next: Record<string, string> = {};
                for (const field of fields) {
                    if (field.group === "score" || manuallyEdited.current.has(field.name)) continue;
                    const raw = suggestions?.[field.resumeKey] ?? Object.entries(suggestions || {}).find(([key]) => fieldKey(key) === fieldKey(field.resumeKey))?.[1];
                    if (typeof raw !== "string" || !raw.trim()) continue;
                    let value = raw.trim();
                    if (field.type === "number" && field.resumeKey === "Experience") value = value.match(/^\d+(?:\.\d+)?/)?.[0] || "";
                    if (field.type === "number" && !fieldKey(field.name).includes("ctc") && !Number.isFinite(Number(value))) continue;
                    if (field.type === "select") value = field.options?.find((option: string) => option.toLowerCase() === value.toLowerCase()) || "";
                    if (value) next[field.name] = value;
                }
                autofilled.current = next;
                setFormData(previous => {
                    const values = { ...previous };
                    for (const [name, value] of Object.entries(next)) {
                        if (!manuallyEdited.current.has(name) && !String(values[name] ?? "").trim()) values[name] = value;
                    }
                    return values;
                });
                setResumeStatus(Object.keys(next).length ? "Resume details added. Review them before submitting." : "No reliable details found. You can enter them manually.");
            } catch {
                if (!controller.signal.aborted) setResumeStatus("Could not read the resume automatically. You can enter the details manually.");
            }
        })();
        return () => controller.abort();
    }, [file, jobId, fields]);

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files[0]) {
            const selectedFile = e.target.files[0];

            // Validate file type - allow PDF and Word Documents
            const fileExtension = selectedFile.name.split('.').pop()?.toLowerCase();
            const allowedExtensions = ['pdf', 'doc', 'docx'];

            if (!allowedExtensions.includes(fileExtension || '')) {
                alert('Only PDF and Word documents (.doc, .docx) are allowed for resume uploads.');
                e.target.value = ''; // Clear the input
                return;
            }

            // Validate file size (5MB)
            if (selectedFile.size > 5 * 1024 * 1024) {
                alert("File size exceeds 5MB. Please upload a smaller file.");
                e.target.value = ""; // Clear selection
                return;
            }

            clearAutofill();
            setFile(selectedFile);
            setUploadStatus("idle");
        }
    };

    const handleDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(true);
    };

    const handleDragLeave = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(false);
    };

    const handleDrop = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(false);
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
            const selectedFile = e.dataTransfer.files[0];

            // Validate file type - allow PDF and Word Documents
            const fileExtension = selectedFile.name.split('.').pop()?.toLowerCase();
            const allowedExtensions = ['pdf', 'doc', 'docx'];

            if (!allowedExtensions.includes(fileExtension || '')) {
                alert('Only PDF and Word documents (.doc, .docx) are allowed for resume uploads.');
                return;
            }

            // Validate file size (5MB)
            if (selectedFile.size > 5 * 1024 * 1024) {
                alert("File size exceeds 5MB. Please upload a smaller file.");
                return;
            }

            clearAutofill();
            setFile(selectedFile);
            setUploadStatus("idle");
        }
    };

    const handleInputChange = (fieldName: string, value: any) => {
        manuallyEdited.current.add(fieldName);
        setFormData(prev => ({ ...prev, [fieldName]: value }));
    };

    const handleScreeningChange = (key: string, value: string) => {
        setScreeningAnswers(prev => ({ ...prev, [key]: value }));
    };

    const { createCandidate } = useCandidateContext();
    const { user } = useAuth();

    const [contactSource, setContactSource] = useState("");
    const [atsScore, setAtsScore] = useState("");

    const draftKey='candidate-upload:'+user?._id+':'+jobId;
    const [draftNote,setDraftNote]=useState('');
    function draft(restore:boolean){
      try{
        if(restore){
          const raw=sessionStorage.getItem(draftKey);
          if(!raw){setDraftNote('No saved draft for this role.');return}
          const d=JSON.parse(raw);setFormData(d.formData);setAtsScore(d.atsScore);setContactSource(d.contactSource || "");
          setScreeningAnswers(Object.fromEntries(questions(job).map((q,i)=>['question_'+i,d.answers[q.question]||''])));
          setDraftNote('Restored. Check the details and attach the correct resume.')
        }else{
          sessionStorage.setItem(draftKey,JSON.stringify({formData,atsScore,contactSource,answers:Object.fromEntries(questions(job).map((q,i)=>[q.question,screeningAnswers['question_'+i]]))}));
          setDraftNote('Draft saved in this tab without the resume.')
        }
      }catch{setDraftNote('Draft storage unavailable.')}
    }
    const handleUpload = async () => {
        if (!file || !job) return;

        if (!contactSource) { alert("Select where you found this profile."); return; }
        const score = Number(atsScore);
        if (!atsScore.trim() || !Number.isFinite(score) || score < 0 || score > 100) {
            alert("Enter an ATS Score between 0 and 100.");
            return;
        }

        const missingFields = fields.filter(field => field.group !== "score" && field.required && !String(formData[field.name] ?? "").trim());
        if (missingFields.length > 0) {
            alert(`Please fill in all required fields: ${missingFields.map(field => field.label).join(", ")}`);
            return;
        }

        for (const field of fields) {
            const value = String(formData[field.name] ?? "").trim();
            if (!value) continue;
            if ((field.type === "email" || fieldKey(field.name).includes("email")) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
                alert(`Please enter a valid email address for ${field.label}`);
                return;
            }
            if ((field.type === "tel" || /phone|mobile/.test(fieldKey(field.name))) && !/^\d{10}$/.test(value.replace(/\D/g, ""))) {
                alert(`Please enter a valid 10-digit phone number for ${field.label}`);
                return;
            }
        }

        setUploading(true);

        try {
            const payload = {
                jobId: job._id as string,
                contactSource,
                createdBy: user?._id || "",
                dynamicFields: {
                    ...formData,
                    ...screeningAnswers,
                    ...Object.fromEntries(scoreFields.map(field => [field.name, atsScore.trim()])),
                    "ATS Score": atsScore.trim(),
                },
                // Add these if your form collects them, otherwise they might be empty or part of dynamicFields
                linkedinUrl: formData.linkedinUrl || "",
                portfolioUrl: formData.portfolioUrl || "",
                notes: (remarksField && formData[remarksField.name]) || formData.notes || "",
            };

            const success = await createCandidate(payload, file);

            if (success) {
                try{sessionStorage.removeItem(draftKey)}catch{}
                setUploadStatus("success");
            } else {
                setUploadStatus("error");
                // Error message is already shown by CandidatesProvider
            }
        } catch (error) {
            console.error("Upload error:", error);
            setUploadStatus("error");
            // Error message is already shown by CandidatesProvider
        } finally {
            setUploading(false);
        }
    };

    if (!jobId || loadFailed) {
        return (
            <div className="flex flex-col items-center justify-center min-h-64 gap-4">
                <p role="alert">Unable to load this requirement. Retry or reopen it from My Requirements.</p>
                {jobId && <button type="button" className="candidate-upload-primary" onClick={() => {
                    setLoadFailed(false);
                    setAttempt(value => value + 1);
                }}>Retry</button>}
                <button type="button" onClick={() => navigate(-1)}>Go back</button>
            </div>
        );
    }

    if (!job) {
        return (
            <div className="flex items-center justify-center min-h-screen">
                <p className="text-slate-500">Loading job details...</p>
            </div>
        );
    }

    if (user?.designation === "Recruiter" && job.status !== "Open") {
        return (
            <div className="flex flex-col items-center justify-center min-h-screen space-y-4">
                <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center">
                    <ArrowLeft size={32} className="text-red-600" />
                </div>
                <h2 className="text-xl font-bold text-slate-800">UNAUTHORIZED ACCESS</h2>
                <p className="text-slate-500">Recruiters can only upload candidates for jobs with "Open" status.</p>
                <button
                    onClick={() => navigate(-1)}
                    className="px-6 py-2 bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors"
                >
                    GO BACK
                </button>
            </div>
        );
    }

    const renderField = (field: (typeof fields)[number]) => {
        const id = `candidate-field-${field.id}`;
        const value = formData[field.name] ?? "";
        const onChange = (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
            const value = event.target.value;
            handleInputChange(field.name, fieldKey(field.name).includes("ctc") ? value.replace(/[^0-9,]/g, "") : value);
        };
        const props = { id, value, onChange, required: field.required };
        return (
            <div key={field.id} className={field.type === "textarea" ? "candidate-upload-wide" : undefined}>
                <label htmlFor={id}>{field.label}{field.required && <b aria-hidden="true"> *</b>}</label>
                {field.type === "location" ? (
                    <UploadLocationField key={job._id} id={id} label={field.label} value={value} required={field.required} onChange={location => handleInputChange(field.name, location)} />
                ) : field.type === "select" ? (
                    <select {...props}>
                        <option value="">Select {field.label}</option>
                        {(field.options || []).map((option: string, index: number) => (
                            <option key={index} value={option}>{option}</option>
                        ))}
                    </select>
                ) : field.type === "textarea" ? (
                    <textarea {...props} rows={3} placeholder={`Enter ${field.label}`} />
                ) : (
                    <input {...props} placeholder={`Enter ${field.label}`} type={fieldKey(field.name).includes("ctc") ? "text" : ["number", "email", "tel", "url", "date"].includes(field.type) ? field.type : "text"} step={field.type === "number" ? "any" : undefined} />
                )}
            </div>
        );
    };

    return (
        <motion.div
            initial={reducedMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reducedMotion ? 0 : .3 }}
            className="candidate-upload-page"
        >
            <header className="candidate-upload-header">
                <button type="button" onClick={() => navigate(-1)} aria-label="Go back"><ArrowLeft size={20} /></button>
                <div><h1>Upload Candidate</h1><p>Role: <strong>{job.title}</strong></p></div>
            </header>

            {uploadStatus === "success" ? (
                <section className="candidate-upload-card candidate-upload-success" role="status">
                    <CheckCircle size={34} />
                    <h2>Upload successful</h2>
                    <p>The candidate was added to this position.</p>
                    <button type="button" className="candidate-upload-primary" onClick={() => navigate(-1)}>Done</button>
                </section>
            ) : (
                <form className="candidate-upload-form" onSubmit={event => { event.preventDefault(); void handleUpload(); }}>
                    <section className="candidate-upload-card candidate-upload-file">
                        <div className="candidate-upload-dropzone" data-dragging={isDragging} onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop}>
                            <input ref={fileInput} type="file" id="cv-upload" accept=".pdf,.doc,.docx" onChange={handleFileChange} hidden />
                            <span className="candidate-upload-file-icon">{file ? <FileText size={25} /> : <Upload size={25} />}</span>
                            <div className="candidate-upload-file-copy">
                                {file ? <><strong>{file.name}</strong><p>{(file.size / 1024 / 1024).toFixed(2)} MB</p></> : (
                                    <><label htmlFor="cv-upload">Click to Upload CV or Drag and Drop</label><p><span>PDF, DOC, DOCX</span> (Max 5MB)</p></>
                                )}
                            </div>
                            {file && <button type="button" className="candidate-upload-remove" disabled={uploading} onClick={() => {
                                clearAutofill();
                                setFile(null);
                                setContactSource("");
                                setUploadStatus("idle");
                                if (fileInput.current) fileInput.current.value = "";
                            }}>Remove</button>}
                            <button type="button" className="candidate-upload-browse" disabled={uploading} onClick={() => fileInput.current?.click()}>{file ? "Replace File" : "Browse Files"}</button>
                        </div>
                        {resumeStatus && <p className="candidate-upload-resume-status" role="status">{resumeStatus}</p>}
                    </section>

                    <div className="candidate-upload-columns">
                        <section className="candidate-upload-card">
                            <SectionHeading title="Personal Details" required />
                            <div className="candidate-upload-fields">{fields.filter(field => field.group === "personal").map(renderField)}</div>
                        </section>
                        <section className="candidate-upload-card">
                            <SectionHeading title="Role & Compensation" required />
                            <div className="candidate-upload-fields candidate-upload-role">
                                {fields.filter(field => field.group === "role").map(renderField)}
                                <ProfileSource value={contactSource} onChange={setContactSource}/>
                                <div>
                                    <label htmlFor="candidate-ats-score">ATS Score <b aria-hidden="true">*</b></label>
                                    <input id="candidate-ats-score" type="number" min={0} max={100} step="any" required value={atsScore} onChange={event => setAtsScore(event.target.value)} placeholder="0 to 100" />
                                </div>
                            </div>
                        </section>
                    </div>

                    <section className="candidate-upload-card">
                        <SectionHeading title="Location, Skills & Remarks" required />
                        <div className="candidate-upload-fields candidate-upload-location">{fields.filter(field => field.group === "location").map(renderField)}</div>
                    </section>

                    {fields.some(field => field.group === "custom") && (
                        <section className="candidate-upload-card">
                            <SectionHeading title="Additional Candidate Information" required={fields.some(field => field.group === "custom" && field.required)} />
                            <div className="candidate-upload-fields candidate-upload-role">{fields.filter(field => field.group === "custom").map(renderField)}</div>
                        </section>
                    )}
                    {Boolean(job.screeningQuestions?.length) && (
                        <section className="candidate-upload-card">
                            <SectionHeading title="Screening Questions" />
                            <div className="candidate-upload-fields"><AnswerFields rules={questions(job)} values={questions(job).map((_,i)=>screeningAnswers['question_'+i]||'')} change={(i,v)=>handleScreeningChange('question_'+i,v)}/></div>
                        </section>
                    )}
                    <div className="flex gap-4 text-sm text-blue-700"><button type="button" onClick={()=>draft(false)}>Save draft</button><button type="button" onClick={()=>draft(true)}>Restore draft</button><span role="status">{draftNote}</span></div>
                    {uploadStatus === "error" && <p className="candidate-upload-error" role="alert">Upload failed. Your entries are still here so you can try again.</p>}
                    <footer className="candidate-upload-card candidate-upload-footer">
                        <p role="status"><span aria-hidden="true" />{uploading ? "Processing candidate CV…" : file ? "Ready to process candidate CV" : "Attach a CV to continue"}</p>
                        <button className="candidate-upload-primary" type="submit" disabled={!file || uploading}>
                            {uploading ? <span className="candidate-upload-spinner" /> : <Upload size={17} />}
                            {uploading ? "Uploading…" : "Upload Candidate"}
                        </button>
                    </footer>
                </form>
            )}
        </motion.div>
    );
}

function SectionHeading({ title, required = false }: { title: string; required?: boolean }) {
    return <div className="candidate-upload-section-heading"><h2>{title}</h2>{required && <span><b>*</b> Required</span>}</div>;
}

const locationOptions = Array.from(new Set(allIndianCities.map(city => city.name))).filter(name => name.toLowerCase() !== "other");
const filterCities = createFilterOptions<string>({ limit: 50 });
const otherLocation = "Other";

function UploadLocationField({ id, label, value, required, onChange }: {
    id: string;
    label: string;
    value: string;
    required: boolean;
    onChange: (value: string) => void;
}) {
    const [choosingOther, setChoosingOther] = useState(false);
    const city = locationOptions.find(option => option.toLowerCase() === value.toLowerCase());
    const selection = choosingOther || (value && !city) ? otherLocation : city || null;
    return (
        <>
            <Autocomplete
                id={id}
                className="candidate-upload-location-search"
                value={selection}
                options={[...locationOptions, otherLocation]}
                filterOptions={(options, state) => [...filterCities(options.filter(option => option !== otherLocation), state), otherLocation]}
                onChange={(_, option) => {
                    setChoosingOther(option === otherLocation);
                    onChange(option === otherLocation ? "" : option ?? "");
                }}
                renderInput={params => <TextField {...params} size="small" placeholder={`Type ${label.toLowerCase()}`} required={required} />}
            />
            {selection === otherLocation && (
                <div className="candidate-upload-other">
                    <label htmlFor={`${id}-other`}>{label} (Other){required && <b aria-hidden="true"> *</b>}</label>
                    <input id={`${id}-other`} value={value} onChange={event => onChange(event.target.value)} placeholder="Enter location name" required={required} />
                </div>
            )}
        </>
    );
}
