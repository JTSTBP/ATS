import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import AdvancedAnalytics from "./AdvancedAnalytics"
import axios from "axios";
import { api } from "./Screening";
import { useAuth } from "../../context/AuthProvider";
import "./Workflow.css";
type Row = Record<string, any>;
const labels: Record<string, string> = {
  channel:"Source",
  name: "Candidate",
  stage: "Stage",
  requirement: "Requirement",
  client: "Client",
  recruiter: "Recruiter",
  mentor: "Mentor",
  manager: "Manager",
  days: "Days",
  reviewHours: "Hours to shortlist",
  feedbackDays: "Days to next update",
  selectDays: "Shared to select (days)",
  joinDays: "Shared to joining (days)",
  missing: "Missing",
  questions: "Questions",
  task: "Pending action",
  since: "Since",
  hours: "Working hours",
  tier: "Escalation level",
  resolved: "Resolved",
  uploaded: "Uploaded",
  shared: "Shared",
  joined: "Joined",
  remaining: "Remaining",
  deadline: "Target",
  priority: "Priority",
  date: "Added",
  shortlisted: "Shortlisted",
  interviewed: "Interviewed",
  selected: "Selected",
  rate: "Selection %",
  followUp: "Follow-up due",
  status: "Status",
  active: "Active",
};
const columns: Record<string, string[]> = {
  "Advanced analytics": [],
  "Candidate ageing": [
    "name",
    "requirement",
    "recruiter",
    "stage",
    "since",
    "days",
  ],
  "Screening quality": [
    "name",
    "requirement",
    "recruiter",
    "questions",
    "missing",
    "stage",
  ],
  "Mentor turnaround": [
    "name",
    "mentor",
    "requirement",
    "reviewHours",
    "stage",
  ],
  "Client feedback": [
    "client",
    "name",
    "requirement",
    "stage",
    "feedbackDays",
    "days",
  ],
  Escalations: [
    "task",
    "name",
    "requirement",
    "recruiter",
    "mentor",
    "hours",
    "tier",
    "since",
    "resolved",
  ],
  "Requirement ageing": [
    "requirement",
    "client",
    "priority",
    "status",
    "days",
    "uploaded",
    "shared",
    "remaining",
    "deadline",
  ],
  Conversion: [
    "requirement",
    "uploaded",
    "shortlisted",
    "shared",
    "interviewed",
    "selected",
    "joined",
    "rate",
  ],
  "Closure time": [
    "name",
    "requirement",
    "recruiter",
    "selectDays",
    "joinDays",
  ],
};
export async function download(rows: Row[], keys: string[], title: string) {
  const XLSX = await import("xlsx");
  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([
    keys.map((k) => labels[k] || k),
    ...rows.map((r) => keys.map((k) => r[k] ?? "")),
  ]);
  XLSX.utils.book_append_sheet(book, sheet, "Report");
  XLSX.writeFile(book, title + ".xlsx");
}
const show = (v: any) =>
  v === null || v === undefined || v === ""
    ? "—"
    : typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v)
      ? new Date(v).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })
      : String(v);
const unique = (list: Row[], key: string) =>
  [...new Set<string>(list.flatMap((r) => [r[key],...(r.assignees||[]).map((u:Row)=>u[key])]).filter(Boolean))].sort();
function conversion(rows: Row[]) {
  const groups = new Map<string, Row>();
  for (const r of rows) {
    const n = groups.get(r.job) || {
      job: r.job,
      requirement: r.requirement,
      uploaded: 0,
      shortlisted: 0,
      shared: 0,
      interviewed: 0,
      selected: 0,
      joined: 0,
    };
    n.uploaded++;
    for (const [k, s] of Object.entries({
      shortlisted: "Shortlisted",
      shared: "Profile Shared",
      interviewed: "Interviewed",
      selected: "Selected",
      joined: "Joined",
    }))
      if (r.reached?.includes(s)) n[k]++;
    n.rate = Math.round((n.selected * 1000) / n.uploaded) / 10;
    groups.set(r.job, n);
  }
  return [...groups.values()];
}
export function Operations({
  mode,
}: {
  mode: "reports" | "dashboard" | "late";
}) {
  const { user } = useAuth();

  const [data, setData] = useState<{
    records: Row[];
    alerts: Row[];
    requirements: Row[];
    sourcingUnavailable: boolean;
  }>();
  const [error, setError] = useState(false),
    [reload, refresh] = useState(0);
  const [filter, change] = useState<Row>({}),
    [report, setReport] = useState("Candidate ageing"),
    [page, setPage] = useState(0);
  const [chosen, setChosen] = useState(mode === "late" ? "Escalations" : "");
  const base = "/" + user?.designation;
  useEffect(() => {
    const ctrl = new AbortController();
    setError(false);
    axios
      .get(api + "/operations", { params: { mode }, signal: ctrl.signal })
      .then(({ data }) => {
        if (!ctrl.signal.aborted) setData(data);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setError(true);
      });
    return () => ctrl.abort();
  }, [mode, reload]);
  const parts = useMemo(() => {
    const records = data?.records || [],
      jobs = data?.requirements || [];
    const stage = (s: string) =>
      records.filter((r) => r.stage === s && r.active);
    const buckets: Record<string, Row[]> = {
      Escalations: data?.alerts || [],
      "Screening incomplete": records.filter((r) => r.active && r.missing > 0),
      "Mentor review": stage("New"),
      "Ready to share": stage("Shortlisted"),
      "Client feedback": stage("Profile Shared"),
      "Interview feedback": stage("Interviewed"),
      "Follow-ups due": records.filter(
        (r) => r.followUp && Date.parse(r.followUp) <= Date.now(),
      ),
      "Interview confirmation": records.filter(r=>r.active&&r.interviewDate&&!r.confirmed&&r.stage!=='Interviewed'),
      "On hold": stage("Hold"),
      "No submissions": jobs.filter((r) => !r.uploaded),
      "No profiles shared":jobs.filter(r=>r.uploaded&&!r.shared),
      "Approaching deadline": jobs.filter(
        (r) =>
          r.remaining &&
          (r.deadline
            ? Date.parse(r.deadline) - Date.now() <= 5 * 86400000
            : r.days >= 25),
      ),
    };
    return buckets;
  }, [data]);
  if (error)
    return (
      <button
        className="p-3 text-red-700"
        onClick={() => refresh((n) => n + 1)}
      >
        Could not load pending work. Retry
      </button>
    );
  if (!data)
    return (
      <p className="p-4 text-sm" role="status">
        Checking recruitment activity…
      </p>
    );
  const reports = mode === "reports",
    late = mode === "late";
  const group = reports ? report : chosen;
  const advanced = reports && group === "Advanced analytics";
  const pool =
    !reports ? (parts[group]||[]) : group === "Escalations"
      ? data.alerts
      : [
            "Requirement ageing",
            "No submissions",
            "Approaching deadline",
          ].includes(group)
        ? data.requirements
        : reports
          ? data.records
          : parts[group] || [];
  const filtered = pool.filter((r) => {
    const date = r.since && group === "Escalations" ? r.since : r.date;
    const d = date
      ? new Date(Date.parse(date) + 19800000).toISOString().slice(0, 10)
      : "";
    if ((filter.from && d < filter.from) || (filter.to && d > filter.to))
      return false;
    if(r.assignees?.length&&['mentor','manager','recruiter'].some(k=>filter[k])){
      return (!filter.client||filter.client===r.client)&&(!filter.requirement||filter.requirement===r.requirement)&&r.assignees.some((u:Row)=>['mentor','manager','recruiter'].every(k=>!filter[k]||filter[k]===u[k]))
    }
    return [
      "client",
      "requirement",
      "mentor",
      "manager",
      "recruiter",
      "task","channel",
    ].every((k) => !filter[k] || r[k] === filter[k]);
  });
  const rows = group === "Conversion" ? conversion(filtered) : filtered;
  const cols =
    reports || group === "Escalations"
      ? columns[group]
      : group === "No submissions" || group === "No profiles shared" || group === "Approaching deadline"
        ? columns["Requirement ageing"]
        : [
            "name",
            "requirement",
            "recruiter",
            "mentor",
            "stage",
            "days",
            "followUp",
          ];
  function select(k: string, v: string) {
    change({ ...filter, [k]: v });
    setPage(0);
  }
  const actions =
    user?.designation === "Recruiter"
      ? [
          "Screening incomplete",
          "Mentor review",
          "Client feedback",
          "Interview feedback",
          "Interview confirmation",
          "Follow-ups due",
          "Escalations",
        ]
      : Object.keys(parts);
  return (
    <section className="wf-box">
      <div className="wf-row">
        <strong>
          {reports
            ? "Recruitment reports"
            : late
              ? "Overdue work"
              : "Pending actions"}
        </strong>
        <button
          onClick={() => {
            setPage(0);
            refresh((n) => n + 1);
          }}
        >
          Refresh
        </button>
        {reports && (
          <select
            aria-label="Report type"
            value={report}
            onChange={(e) => {
              setReport(e.target.value);
              change({});
              setPage(0);
            }}
          >
            {Object.keys(columns).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        )}
      </div>
      {data.sourcingUnavailable && (
        <p role="alert">Sourcing follow-ups unavailable. Refresh to retry.</p>
      )}
      {!reports && !late && (
        <div className="wf-row">
          {actions.map((k) => (
            <button
              key={k}
              aria-pressed={chosen === k}
              onClick={() => {
                setChosen(chosen === k ? "" : k);
                change({});
                setPage(0);
              }}
            >
              {k} <b>{parts[k].length}</b>
            </button>
          ))}
        </div>
      )}
      {group && (
        <>
          <div className="wf-row">
            {reports &&
              ["from", "to"].map((k) => (
                <label key={k}>
                  {k === "from" ? "From" : "To"}{" "}
                  <input
                    type="date"
                    value={filter[k] || ""}
                    onChange={(e) => select(k, e.target.value)}
                  />
                </label>
              ))}
            {[
              "requirement",
              "client",
              "recruiter",
              "mentor",
              "manager",
              "task",...(advanced?["channel"]:[]),
            ].map(
              (k) =>
                unique(pool, k).length > 0 && (
                  <select
                    key={k}
                    aria-label={labels[k]}
                    value={filter[k] || ""}
                    onChange={(e) => select(k, e.target.value)}
                  >
                    <option value="">{labels[k]} · All</option>
                    {unique(pool, k).map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                ),
            )}
            <button
              onClick={() => {
                change({});
                setPage(0);
              }}
            >
              Clear
            </button>
            {reports && !advanced && (
              <button
                disabled={!rows.length}
                onClick={() => download(rows, cols, group)}
              >
                Export Excel
              </button>
            )}
          </div>
          {advanced ? <AdvancedAnalytics key={JSON.stringify(filter)+reload} records={filtered} base={base}/> : <>
          <p>
            {rows.length} results ·{" "}
            {group === "Escalations"
              ? "Working hours. Levels 1, 2 and 3 correspond to reminder, manager and admin."
              : reports
                ? "Dates filter records by creation date. Missing timestamps appear as —."
                : "Open a row to review the record."}
          </p>
          {reports && group === "Escalations" && (
            <p>
              Reconstructed from recorded stage changes and current office
              hours. Dates filter stage entry. Historical follow-up records may
              be incomplete.
            </p>
          )}
          {reports && group === "Conversion" && (
            <p>
              Counts are based on recorded stages reached. Selection rate uses
              uploaded candidates.
            </p>
          )}
          {reports && group === "Screening quality" && (
            <p>
              Missing counts required answers that are blank or invalid. This
              measures completeness.
            </p>
          )}
          {reports && group === "Client feedback" && (
            <p>
              Time from profile sharing to the next recorded stage is a proxy
              for client response time.
            </p>
          )}
          {rows.length > 0 && (
            <div className="wf-scroll">
              <table>
                <thead>
                  <tr>
                    {cols.map((k) => (
                      <th key={k}>{labels[k]}</th>
                    ))}
                    <th>Review</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(page * 25, page * 25 + 25).map((r, i) => (
                    <tr key={i}>
                      {cols.map((k) => (
                        <td key={k}>{show(r[k])}</td>
                      ))}
                      <td>
                        <Link
                          to={
                            r.source
                              ? base +
                                "/follow-ups?requirement=" +
                                r.job +
                                "&focus=" +
                                r.candidate
                              : base +
                                "/candidates?view="+(r.archived?"archived":"board")+"&job=" +
                                r.job +
                                (r.candidate ? "&focus=" + r.candidate : "")
                          }
                        >
                          Open
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {rows.length > 25 && (
            <div className="wf-row">
              <button disabled={!page} onClick={() => setPage(page - 1)}>
                Previous
              </button>{" "}
              Page {page + 1}{" "}
              <button
                disabled={(page + 1) * 25 >= rows.length}
                onClick={() => setPage(page + 1)}
              >
                Next
              </button>
            </div>
          )}
          </>}
        </>
      )}
    </section>
  );
}
export function CalendarSettings() {
  const [cfg, set] = useState<any>(),
    [msg, say] = useState("");
  useEffect(() => {
    axios
      .get(api + "/calendar")
      .then((r) => set(r.data))
      .catch(() => say("Unable to load settings"));
  }, []);
  return (
    <details className="wf-box">
      <summary>Recruitment reminders & working hours</summary>
      {cfg && (
        <>
          <p>
            Monday to Saturday, India time. Sundays and listed holidays are
            excluded. Requirement overrides take precedence.
          </p>
          <div className="wf-row">
            {["start", "end"].map((k) => (
              <label key={k}>
                {k === "start" ? "Start hour" : "End hour"}{" "}
                <input
                  type="number"
                  min={0}
                  max={24}
                  value={cfg[k]}
                  onChange={(e) => set({ ...cfg, [k]: Number(e.target.value) })}
                />
              </label>
            ))}
            <label>
              Exclude a holiday{" "}
              <input
                type="date"
                onChange={(e) => {
                  if (e.target.value)
                    set({
                      ...cfg,
                      holidays: [...new Set([...cfg.holidays, e.target.value])],
                    });
                }}
              />
            </label>
            {cfg.holidays.map((d: string) => (
              <button
                key={d}
                onClick={() =>
                  set({
                    ...cfg,
                    holidays: cfg.holidays.filter((v: string) => v !== d),
                  })
                }
              >
                {d} ×
              </button>
            ))}
          </div>
          <div className="wf-scroll">
            <table>
              <thead>
                <tr>
                  <th>Stage</th>
                  <th>Reminder (h)</th>
                  <th>Manager (h)</th>
                  <th>Admin (h)</th>
                </tr>
              </thead>
              <tbody>
                {Object.keys(cfg.limits).map((k) => (
                  <tr key={k}>
                    <td>{k}</td>
                    {cfg.limits[k].map((v: number, i: number) => (
                      <td key={i}>
                        <input
                          aria-label={k + " " + i}
                          type="number"
                          min="1"
                          value={v}
                          onChange={(e) =>
                            set({
                              ...cfg,
                              limits: {
                                ...cfg.limits,
                                [k]: cfg.limits[k].map(
                                  (n: number, j: number) =>
                                    i === j ? Number(e.target.value) : n,
                                ),
                              },
                            })
                          }
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button
            onClick={async () => {
              try {
                await axios.post(api + "/calendar", cfg);
                say("Working hours and escalation rules saved");
                window.dispatchEvent(new Event("pipeline-change"));
              } catch {
                say(
                  "Check the hours and make sure each threshold is higher than the previous one.",
                );
              }
            }}
          >
            Save escalation settings
          </button>
        </>
      )}
      <span role="status">{msg}</span>
    </details>
  );
}
