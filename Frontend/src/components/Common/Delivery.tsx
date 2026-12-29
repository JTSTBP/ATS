import { useState, useEffect, useRef } from "react";
import "./Interviews.css";
import axios from "axios";
import { api } from "./Screening";
import { download } from "./WorkflowTools";
type Row = Record<string, any>;
const endpoint = api + "/delivery";
const names: Record<string, string> = {
  tasks: "Work planner",
  requirements: "Requirement health",
  clients: "Client ownership",
  feedback: "Client feedback",
  targets: "Targets & coaching",
  quality: "Quality reviews",
  placements: "Joining & replacements",
  daily: "Daily quality",
  sources: "Source conversion",
};
const views: Record<string, string[]> = {
  dashboard: ["tasks", "targets", "feedback", "placements", "requirements"],
  jobs: ["requirements", "tasks"],
  users: ["targets", "daily", "tasks"],
  clients: ["clients", "feedback", "placements"],
  candidates: ["quality", "placements", "feedback", "tasks"],
  reports: Object.keys(names),
  "follow-ups": ["sources", "tasks"],
};
const kinds: Record<string, string> = {
  requirements: "job",
  clients: "client",
  targets: "user",
};
const hidden = ["id", "owner", "subject", "kind", "ref"];
const errors = (e: any) =>
  e.response?.data?.message ||
  "Unable to load or save. Check your permissions and retry.";
function Editor({
  item,
  data,
  close,
  refresh,
}: {
  item: Row;
  data: Row;
  close: () => void;
  refresh: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { kind, subject } = item;
  const path = endpoint + "/" + kind + "/" + subject;
  const choices: Record<string, string[]> = {
    job: [
      "Acknowledge",
      "Comment",
      "Duplicate requirement",
      "Reopen",
      "Briefing",
      "Pause",
      "Resume",
      "Pin",
    ],
    candidate: [
      "Comment",
      "Correction",
      "Resubmitted",
      "Accepted correction",
      "Client contacted",
      "Feedback received",
      "Client offer pending",
      "Offer released",
      "Offer accepted",
      "Resigned",
      "Notice period",
      "Joining confirmed",
      "Joined follow-up",
      "Counteroffer",
      "Competing offer",
      "Documents",
      "Dropout",
      "Replacement requested",
      "Replacement approved",
      "Replacement closed",
      "Private note",
    ],
    client: ["Meeting", "Instructions", "Comment", "Assign coordinator"],
    user: ["Coaching", "Training", "Improvement plan", "Target"],
  };
  const options =
    kind === "coordination"
      ? ["Client contacted", "Feedback received"]
      : [
          ...(item.ref
            ? [item.ref === "milestone" ? "Milestone complete" : "Complete"]
            : []),
          ...choices[kind],
          "Task",
        ].filter((k) =>
          [
            "Assign coordinator",
            "Duplicate requirement",
            "Reopen",
            "Replacement approved",
          ].includes(k)
            ? data.admin
            : data.lead ||
              ![
                "Briefing",
                "Pause",
                "Resume",
                "Correction",
                "Accepted correction",
                "Replacement approved",
                "Replacement closed",
                "Target",
                "Coaching",
                "Training",
                "Improvement plan",
                "Pin",
              ].includes(k),
        );
  const [action, select] = useState(options[0]),
    [rows, set] = useState<Row[]>([]),
    [failure, fail] = useState(""),
    [busy, wait] = useState(false),
    [reply, respond] = useState("");
  async function load() {
    try {
      set((await axios.get(path)).data);
    } catch (e) {
      fail(errors(e));
    }
  }
  useEffect(() => {
    dialog.current?.showModal();
    void load();
  }, []);
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (
      ["Duplicate requirement", "Replacement approved", "Reopen"].includes(
        action,
      ) &&
      !confirm("Open this requirement with the previous team assignments?")
    )
      return;
    const body = Object.fromEntries(new FormData(e.currentTarget));
    wait(true);
    fail("");
    try {
      await axios.post(path, {
        ...body,
        action: reply ? "Reply" : action,
        month: data.month,
        ref: reply || (action === "Milestone complete" ? item.Task : item.ref),
        due: action === "Milestone complete" ? item.Due : body.due,
      });
      window.dispatchEvent(new Event("pipeline-change"));
      refresh();
      close();
    } catch (e) {
      fail(errors(e));
    } finally {
      wait(false);
    }
  }
  const person = (key: string, label: string) => (
    <label>
      {label}
      <select
        name={key}
        defaultValue={
          key === "assignee" && (action === "Task" || action === "Briefing")
            ? kind === "user"
              ? subject
              : data.me
            : ""
        }
      >
        <option value="">Choose</option>
        {data.people
          .filter(
            (x: Row) => data.lead || action !== "Task" || x._id === data.me,
          )
          .map((x: Row) => (
            <option key={x._id} value={x._id}>
              {x.name} · {x.designation}
            </option>
          ))}
      </select>
    </label>
  );
  return (
    <dialog ref={dialog} className="iv iv-dialog" onCancel={close}>
      <div className="iv-bar">
        <h1 className="grow">
          {item.Subject ||
            item.Candidate ||
            item.Requirement ||
            item.Client ||
            item.Recruiter}
        </h1>
        <button onClick={close}>Close</button>
      </div>
      {failure && <p role="alert">{failure}</p>}
      {item.Task && (
        <p>
          {item.Task} · {item.Due}
        </p>
      )}
      <form onSubmit={save}>
        <label>
          Update
          <select
            value={action}
            onChange={(e) => {
              select(e.target.value);
              respond("");
            }}
          >
            {options.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <section key={action + reply}>
          {reply && (
            <p>
              Replying to {rows.find((r) => r._id === reply)?.actor}{" "}
              <button type="button" onClick={() => respond("")}>
                Cancel reply
              </button>
            </p>
          )}
          {["Briefing", "Assign coordinator", "Task", "Comment"].includes(
            action,
          ) &&
            person(
              "assignee",
              action === "Comment"
                ? "Mention a team member"
                : action === "Assign coordinator"
                  ? "Coordinator"
                  : "Owner",
            )}
          {["Briefing", "Assign coordinator"].includes(action) &&
            person("backup", "Backup")}
          {action === "Assign coordinator" && (
            <label>
              Replacement period in days
              <input
                type="number"
                name="period"
                defaultValue={item.period || 90}
              />
            </label>
          )}
          {["Reopen", "Duplicate requirement", "Replacement approved"].includes(
            action,
          ) && (
            <label>
              New closure deadline
              <input type="date" name="deadline" />
            </label>
          )}
          {action === "Briefing" && (
            <>
              <label>
                Difficulty
                <select name="reason">
                  {["Easy", "Medium", "Difficult", "Critical"].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <label>
                Closure commitment
                <input type="date" name="deadline" />
              </label>
            </>
          )}
          {[
            "Task",
            "Briefing",
            "Correction",
            "Offer accepted",
            "Joining confirmed",
            "Client contacted",
            "Replacement requested",
            "Replacement approved",
          ].includes(action) && (
            <label>
              {action === "Briefing"
                ? "Submission commitment"
                : ["Offer accepted", "Joining confirmed"].includes(action)
                  ? "Expected joining"
                  : "Next action due"}
              <input type="date" name="due" />
            </label>
          )}
          {["Briefing", "Target"].includes(action) && (
            <label>
              {action === "Target"
                ? "Selection target · " + data.month
                : "Daily submissions"}
              <input
                type="number"
                min="1"
                name="goal"
                defaultValue={item.Target || 1}
              />
            </label>
          )}
          {action === "Task" && (
            <>
              <label>
                Priority
                <select name="priority">
                  <option>Normal</option>
                  <option>High</option>
                </select>
              </label>
              <label>
                Repeat after completion
                <select name="repeat">
                  <option value="0">Once</option>
                  {[1, 7, 14, 30].map((n) => (
                    <option value={n} key={n}>
                      Every {n} days
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          {["Correction", "Dropout"].includes(action) && (
            <label>
              Reason
              <select name="reason">
                {(action === "Correction"
                  ? [
                      "Salary",
                      "Experience",
                      "Location",
                      "Notice period",
                      "Industry",
                      "Incomplete profile",
                      "Screening missing",
                      "Other",
                    ]
                  : [
                      "Counteroffer",
                      "Other offer",
                      "Personal",
                      "Unreachable",
                      "Client change",
                      "Other",
                    ]
                ).map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          )}
          {action !== "Complete" && action !== "Milestone complete" && (
            <label>
              {action === "Task"
                ? "Task"
                : ["Duplicate requirement", "Replacement approved"].includes(
                      action,
                    )
                  ? "New requirement title · creates an open position"
                  : "Notes"}
              <textarea name="note" maxLength={800} />
            </label>
          )}
          <button className="primary" disabled={busy}>
            Save update
          </button>
        </section>
      </form>
      <h2>Activity history</h2>
      {rows.map((x) => (
        <article key={x._id}>
          <small>
            {x.actor} ·{" "}
            {new Date(x.at).toLocaleString("en-IN", {
              timeZone: "Asia/Kolkata",
            })}{" "}
            IST
          </small>
          <p>
            <b>{x.action}</b> {x.reason} {x.note}{" "}
            {x.action.startsWith("Replacement") && x.ref} {x.goal} {x.due}{" "}
            {data.people.find((p: Row) => p._id === x.assignee)?.name}
          </p>
          {["Comment", "Reply"].includes(x.action) && (
            <button
              onClick={() => {
                select("Comment");
                respond(x._id);
                dialog.current?.scrollTo(0, 0);
              }}
            >
              Reply
            </button>
          )}
        </article>
      ))}
    </dialog>
  );
}
export function CandidateWork({ id, name }: { id: string; name: string }) {
  const [data, set] = useState<Row>(),
    [error, fail] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() =>
          axios
            .get(endpoint + "/team")
            .then((r) => {
              set(r.data);
              fail(false);
            })
            .catch(() => fail(true))
        }
      >
        Notes & actions
      </button>
      {error && <span>Unable to open actions</span>}
      {data && (
        <Editor
          item={{ subject: id, kind: "candidate", Candidate: name }}
          data={data}
          close={() => set(undefined)}
          refresh={() => window.dispatchEvent(new Event("delivery-change"))}
        />
      )}
    </>
  );
}
export default function Delivery({
  area,
  late,
}: {
  area: string;
  late: boolean;
}) {
  const [open, toggle] = useState(late),
    [data, set] = useState<Row>(),
    [failure, fail] = useState(""),
    [month, pick] = useState(""),
    [view, select] = useState(late ? "tasks" : views[area][0]),
    [query, search] = useState(""),
    [item, edit] = useState<Row>(),
    [limit, more] = useState(50),
    [mine, personal] = useState(false);
  const request = useRef(0);
  async function load() {
    const n = ++request.current;
    fail("");
    try {
      const { data: d } = await axios.get(endpoint, { params: { month } });
      if (request.current === n) set(d);
    } catch (e) {
      if (request.current === n) fail(errors(e));
    }
  }
  useEffect(() => {
    const reload = () => {
      if (open) void load();
    };
    reload();
    window.addEventListener("delivery-change", reload);
    return () => window.removeEventListener("delivery-change", reload);
  }, [open, month]);
  const rows: Row[] = (data?.[view] || []).filter(
    (r: Row) =>
      (!mine || r.owner === data?.me) &&
      Object.values(r).join(" ").toLowerCase().includes(query.toLowerCase()),
  );
  const keys = Array.from(new Set(rows.flatMap((r) => Object.keys(r)))).filter(
    (k) => !hidden.includes(k),
  );
  const sum = (k: string) => rows.reduce((n, r) => n + Number(r[k] || 0), 0);
  return (
    <section className="wf-box">
      <div className="wf-row">
        <button aria-expanded={open} onClick={() => toggle(!open)}>
          {names[late ? "tasks" : views[area][0]]} {open ? "−" : "+"}
        </button>
        {!open && (
          <span className="text-xs text-slate-500">
            {views[area]
              .slice(1)
              .map((k) => names[k])
              .join(" · ")}
          </span>
        )}
      </div>
      {open && (
        <>
          {failure && <p role="alert">{failure}</p>}
          {!data && !failure && <p>Loading team activity…</p>}
          {data && (
            <>
              <div className="wf-row">
                {views[area].map((k) => (
                  <button
                    key={k}
                    aria-pressed={view === k}
                    onClick={() => {
                      select(k);
                      search("");
                      personal(false);
                      more(50);
                    }}
                  >
                    {names[k]} <b>{data[k].length}</b>
                  </button>
                ))}
              </div>
              <div className="wf-row">
                <input
                  aria-label="Filter activity"
                  placeholder="Filter names or status"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
                {view === "tasks" && (
                  <button aria-pressed={mine} onClick={() => personal(!mine)}>
                    My tasks
                  </button>
                )}
                {["targets", "sources", "daily"].includes(view) && (
                  <input
                    aria-label="Month"
                    type="month"
                    value={month || data.month}
                    onChange={(e) => {
                      pick(e.target.value);
                      set(undefined);
                    }}
                  />
                )}
                <button onClick={load}>Refresh</button>
                {!!rows.length && data.lead && (
                  <button onClick={() => download(rows, keys, names[view])}>
                    Export Excel
                  </button>
                )}
              </div>
              {view === "tasks" && (
                <p>
                  {rows.filter((r) => r.Due <= data.today).length} due or
                  overdue · Open a task to complete it. Interview and sourcing
                  reminders remain in their existing views.
                </p>
              )}
              {view === "requirements" && (
                <p>
                  Health uses visible profiles and a 30-day fallback deadline.
                  Pause applies to planning age. Extra recruiters assumes three
                  active profiles per remaining position and uses the daily
                  briefing target per recruiter. Open a row for briefing,
                  ownership and acknowledgement.
                </p>
              )}
              {view === "targets" && (
                <>
                  <div className="wf-row">
                    <strong>
                      {sum("Selections")} of {sum("Target")} selections
                    </strong>
                    <b>
                      {sum("Remaining")} remaining across individual targets
                    </b>
                  </div>
                  <p>
                    Uploads and approvals use upload month. Selections and
                    joinings use event dates. Forecast projects current pace
                    over working days. Upload estimates use candidates uploaded
                    30–120 days before the month. A dash means insufficient
                    history.
                  </p>
                </>
              )}
              {view === "daily" && (
                <p>
                  Credited to upload day even when approved later. First pass
                  excludes profiles returned for correction.
                </p>
              )}
              {view === "sources" && (
                <p>
                  Selection rate for candidates uploaded in this month, by
                  recorded source.
                </p>
              )}
              {view === "placements" && (
                <p>
                  These are coordination notes. Record official joining and
                  dropout decisions using the existing candidate status
                  controls.
                </p>
              )}
              {view === "clients" && (
                <p>
                  Coordinators and backups can see shared candidate names and
                  update client feedback for their assigned clients.
                </p>
              )}
              <div className="wf-scroll">
                <table>
                  <thead>
                    <tr>
                      {!["daily", "sources"].includes(view) && (
                        <th>Activity</th>
                      )}
                      {keys.map((k) => (
                        <th key={k}>{k}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, limit).map((r, i) => (
                      <tr
                        key={i}
                        className={
                          r.Health === "Critical" || r.Due < data.today
                            ? "bg-amber-50"
                            : ""
                        }
                      >
                        {!["daily", "sources"].includes(view) && (
                          <td>
                            <button
                              onClick={() =>
                                edit({
                                  ...r,
                                  kind: r.kind || kinds[view] || "candidate",
                                  subject: r.subject || r.id,
                                })
                              }
                            >
                              Open
                            </button>
                          </td>
                        )}
                        {keys.map((k) => (
                          <td key={k}>{r[k] ?? "—"}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!rows.length && <p>No matching records.</p>}
              {rows.length > limit && (
                <button onClick={() => more(limit + 50)}>Show 50 more</button>
              )}
              {item && (
                <Editor
                  item={item}
                  data={data}
                  close={() => edit(undefined)}
                  refresh={load}
                />
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
