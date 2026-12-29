import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {CandidateWork} from "./Delivery"
import {InterviewButton} from "./Interviews"
import axios from "axios";
import { useAuth } from "../../context/AuthProvider";
import { api, AnswerFields, invalid } from "./Screening";
import { download } from "./WorkflowTools";
import "./Workflow.css";
type Row = Record<string, any>;
const Cards = createContext<{
  register: (id: string) => () => void;
  rows: Row[];
  selected: string[];
  toggle: (id: string) => void;
  open: (c: Row) => void;
} | null>(null);
const date = (v: string) => (v ? new Date(v).toLocaleString("en-IN") : "—");
const err = (e: any) =>
  e.response?.data?.message || "Something changed. Refresh and try again.";
export function CandidateExtras({ id }: { id?: string }) {
  const ctx = useContext(Cards),
    register = ctx?.register;
  useEffect(() => {
    if (register && id) return register(id);
  }, [register, id]);
  const r = ctx?.rows.find((x) => x._id === id);
  if (!ctx || !id || !r) return null;
  const days = Math.max(
    0,
    Math.floor((Date.now() - Date.parse(r.since)) / 86400000),
  );
  return (
    <div className="wf-inline" onClick={(e) => e.stopPropagation()}>
      <label>
        <input
          type="checkbox"
          checked={ctx.selected.includes(id)}
          onChange={() => ctx.toggle(id)}
        />
        Select
      </label>
      <button type="button" onClick={() => ctx.open(r)}>
        Screening{" "}
        {r.questions ? String(r.questions - r.missing) + "/" + r.questions : ""}{" "}
        & history
      </button>
      <CandidateWork id={id} name={r.name}/>
      {["Profile Shared","Interviewed","Selected","Client Rejected"].includes(r.stage)&&<InterviewButton id={id} name={r.name}/>}
      <span className={r.overdue ? "delay" : ""}>
        {r.archived ? "Archived · " : r.overdue ? "Overdue · " : ""}
        {days}d in stage
      </span>
      <span>
        Owner ·{" "}
        {["New", "Hold"].includes(r.stage)
          ? "Mentor"
          : ["Shortlisted", "Profile Shared", "Interviewed"].includes(r.stage)
            ? "Coordinator"
            : "Recruiter"}
      </span>
      <span>Last contact · {date(r.last)}</span>
      {r.interviewDate&&<span>Interview · {String(r.interviewDate).slice(0,10)} {r.confirmed?'confirmed':'awaiting confirmation'}</span>}
      {r.next && <span>Due · {date(r.next)}</span>}
      {r.tags?.map((tag: string) => (
        <span key={tag}>#{tag}</span>
      ))}
    </div>
  );
}
function Profile({
  row,
  close,
  saved,
}: {
  row: Row;
  close: () => void;
  saved: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [data, set] = useState<Row>(),
    [values, update] = useState<string[]>([]),
    [problem, say] = useState("");
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    const c = new AbortController();
    axios
      .get(api + "/" + row._id, { signal: c.signal })
      .then(({ data }) => {
        set(data);
        update(
          data.rules.map(
            (r: Row) =>
              data.answers.find((a: Row) => a.question === r.question)
                ?.answer || "",
          ),
        );
      })
      .catch((e) => {
        if (!c.signal.aborted) say(err(e));
      });
    return () => {
      c.abort();
      el.close();
    };
  }, [row]);
  return (
    <dialog
      ref={ref}
      onCancel={close}
      className="wf-box"
      style={{ margin: "auto", width: "min(95vw,580px)", maxHeight: "90vh" }}
    >
      <div className="wf-row">
        <strong>
          {row.name} · {row.stage}
        </strong>
        <button onClick={close}>Close</button>
      </div>
      {problem && <p role="alert">{problem}</p>}
      {data && (
        <>
          <p>
            {[data.profile?.phone, data.profile?.email, data.profile?.source]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <p>{data.notes}</p>
          <h3 className="font-bold mb-2">Screening</h3>
          <AnswerFields
            rules={data.rules}
            values={values}
            guide={data.guide}
            disabled={row.archived}
            change={(i, v) => update(values.map((a, j) => (i === j ? v : a)))}
          />
          {!data.rules.length ? (
            <p>No screening questions set.</p>
          ) : (
            !row.archived && (
              <button
                disabled={data.rules.some((r: any, i: number) =>
                  invalid(r, values[i]),
                )}
                onClick={async () => {
                  try {
                    await axios.post(api + "/bulk", {
                      action: "screen",
                      ids: [row._id],
                      answers: values,
                      questions: data.rules.map((q: Row) => q.question),
                      version: data.version,
                    });
                    saved();
                  } catch (e) {
                    say(err(e));
                  }
                }}
              >
                Save screening
              </button>
            )
          )}
          <h3 className="font-bold mt-4">Activity & communications</h3>
          {data.incomplete && <p>Some sourcing history is unavailable.</p>}
          {data.events.map((ev: Row, i: number) => (
            <p key={i}>
              {date(ev.timestamp)} · {ev.actor} {ev.action}
            </p>
          ))}
        </>
      )}
    </dialog>
  );
}
export function CandidateTools({ children }: { children: ReactNode }) {
  const { user } = useAuth(),
    lead = user?.designation !== "Recruiter";
  const [rows, setRows] = useState<Row[]>([]),
    [selected, select] = useState<string[]>([]),
    [record, open] = useState<Row>();
  const ids = useRef(new Set<string>());
  const [rev, bump] = useState(0);
  const [owners, setOwners] = useState<Row[]>([]),
    [owner, setOwner] = useState(""),
    [when, setWhen] = useState(""),
    [tag, setTag] = useState(""),
    [notice, say] = useState(""),
    [working, lock] = useState(false);
  const register = useCallback((id: string) => {
    ids.current.add(id);
    bump((v) => v + 1);
    return () => {
      ids.current.delete(id);
      bump((v) => v + 1);
    };
  }, []);
  useEffect(() => {
    const refresh = () => bump((v) => v + 1);
    window.addEventListener("pipeline-change", refresh);
    return () => window.removeEventListener("pipeline-change", refresh);
  }, []);
  useEffect(() => {
    const c = new AbortController();
    const timer = setTimeout(async () => {
      const a = [...ids.current];
      const all: Row[] = [];
      try {
        for (let i = 0; i < a.length; i += 150) {
          const { data } = await axios.post(
            api + "/cards",
            { ids: a.slice(i, i + 150) },
            { signal: c.signal },
          );
          all.push(...data);
        }
        if (c.signal.aborted) return;
        setRows(all);
        select((prev) => prev.filter((id) => a.includes(id)));
      } catch (e) {
        if (!c.signal.aborted) say(err(e));
      }
    }, 120);
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [rev]);
  useEffect(() => {
    if (lead && selected.length && !owners.length)
      axios
        .get(api + "/owners")
        .then((r) => setOwners(r.data))
        .catch((e) => say(err(e)));
  }, [lead, selected.length]);
  const picked = rows.filter((r) => selected.includes(r._id));
  const common = ["New", "Hold", "Not responding", "Profile Shared"].filter(
    (t) => picked.length && picked.every((r) => r.moves.includes(t)),
  );
  function saved() {
    open(undefined);
    select([]);
    window.dispatchEvent(new Event("pipeline-change"));
    say("Saved. Refresh the candidate list to update status filters.");
  }
  async function run(action: string, target?: string) {
    if (
      working ||
      !picked.length ||
      !confirm(
        "Confirm " +
          (target || action) +
          " for " +
          picked.length +
          " selected candidates?",
      )
    )
      return;
    lock(true);
    try {
      if (target) {
        const errors: string[] = [];
        for (const c of picked)
          try {
            await axios.post(api + "/" + c._id + "/move", {
              target,
              version: c.version,
            });
          } catch (e) {
            errors.push(c.name + " · " + err(e));
          }
        if (errors.length) {
          saved();
          say("Skipped " + errors.join(" / "));
          return;
        }
      } else
        await axios.post(api + "/bulk", {
          action,
          ids: selected,
          tag,
          owner,
          date: when ? new Date(when).toISOString() : null,
        });
      saved();
    } catch (e) {
      say(err(e));
    } finally {
      lock(false);
    }
  }
  function compose() {
    const emails = [
      ...new Set(
        picked
          .map((c) => c.email)
          .filter(
            (v) => typeof v === "string" && /^[^\s,;@]+@[^\s,;@]+$/.test(v),
          ),
      ),
    ];
    if (!emails.length) {
      say("No email address available.");
      return;
    }
    if (
      confirm(
        "Open a BCC draft for " +
          emails.length +
          " unique addresses? Review and send in your email app.",
      )
    )
      window.location.href =
        "mailto:?bcc=" + encodeURIComponent(emails.join(","));
  }
  return (
    <Cards.Provider
      value={{
        register,
        rows,
        selected,
        toggle: (id) =>
          select((prev) =>
            prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
          ),
        open,
      }}
    >
      {rows.length > 0 && (
        <div className="wf-row">
          <button
            onClick={() =>
              select(selected.length ? [] : rows.slice(0, 80).map((r) => r._id))
            }
          >
            {selected.length
              ? "Clear selection (" + selected.length + ")"
              : "Select visible (up to 80)"}
          </button>
          {picked.length > 0 && (
            <>
              <input
                placeholder="Tag"
                maxLength={40}
                value={tag}
                onChange={(e) => setTag(e.target.value)}
              />
              <button
                disabled={working || !tag.trim()}
                onClick={() => run("tag")}
              >
                Add tag
              </button>
              <button
                disabled={working || !tag.trim()}
                onClick={() => run("untag")}
              >
                Remove tag
              </button>
              {common.length > 0 && (
                <select
                  value=""
                  aria-label="Move selected"
                  onChange={(e) => run("move", e.target.value)}
                >
                  <option value="" disabled>
                    Move selected
                  </option>
                  {common.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              )}
              {lead && (
                <>
                  <select
                    value={owner}
                    onChange={(e) => setOwner(e.target.value)}
                    aria-label="Assign recruiter"
                  >
                    <option value="">Choose recruiter</option>
                    {owners.map((o) => (
                      <option key={o._id} value={o._id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                  <button
                    disabled={!owner || working}
                    onClick={() => run("assign")}
                  >
                    Reassign
                  </button>
                </>
              )}
              <input
                type="datetime-local"
                value={when}
                onChange={(e) => setWhen(e.target.value)}
                aria-label="Next contact"
              />
              <button disabled={working || !when} onClick={() => run("follow")}>
                Schedule follow-up
              </button>
              {picked.every(r=>r.interviewDate&&!r.confirmed)&&<button disabled={working} onClick={()=>run('confirm')}>Confirm interview</button>}
            {picked.some((r) => r.next) && (
                <button disabled={working} onClick={() => run("done")}>
                  Complete follow-up
                </button>
              )}
              <button onClick={compose}>Email via BCC</button>
              <button
                onClick={() =>
                  download(
                    picked,
                    ["name", "email", "stage", "since", "missing", "next"],
                    "Candidates",
                  )
                }
              >
                Export
              </button>
              {lead && (
                <button
                  disabled={working}
                  onClick={() =>
                    run(picked.every((r) => r.archived) ? "restore" : "archive")
                  }
                >
                  {picked.every((r) => r.archived)
                    ? "Restore"
                    : "Archive closed"}
                </button>
              )}
            </>
          )}
        </div>
      )}
      {notice && (
        <div className="wf-row" role="status">
          {notice}
          <button onClick={() => window.location.reload()}>Refresh list</button>
        </div>
      )}
      {record && (
        <Profile row={record} close={() => open(undefined)} saved={saved} />
      )}
      {children}
    </Cards.Provider>
  );
}
