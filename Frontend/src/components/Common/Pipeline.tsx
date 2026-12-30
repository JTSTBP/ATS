import { AnswerFields, invalid, type Rule } from "./Screening";
import { useEffect, useState, useRef, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import {Compare} from "./Evaluation"
import axios from "axios";
import { RefreshCw, X } from "lucide-react";
import { useAuth } from "../../context/AuthProvider";
import "./Pipeline.css";

const api = import.meta.env.VITE_BACKEND_URL + "/api/pipeline";
const stages = [
  "New",
  "Shortlisted",
  "Internal Rejected",
  "Profile Shared",
  "Interviewed",
  "Client Rejected",
  "Selected",
  "Joined",
  "Dropped",
  "Hold",
  "Not responding",
];
const terminal = ["Joined", "Dropped", "Internal Rejected", "Client Rejected"];
type Job = {
  _id: string;
  title: string;
  clientId?: { companyName?: string; clientName?: string };
  status: string;
  screeningQuestions: string[];
  stages: { name: string }[];
};
type Setup = {
  jobs: Job[];
  templates: { _id: string; name: string; questions: string[] }[];
  hours: Record<string, number>;
};
type Card = {
  _id: string;
  name: string;
  jobId: string;
  createdBy: string;
  label: string;
  since: string;
  due?: string;
  updatedAt: string;
  lineupApproval?: { status?: string };
  pipelineTags?: string[];
  moves: string[];
  interviewStage?: string;
};
type Board = {
  rows: Card[];
  counts: { _id: string; count: number }[];
  owners: { _id: { _id: string; name: string } | null; count: number }[];
};
type Detail = {
  rules: Rule[];
  guide?: string[];
  version: string;
  notes?: string;
  incomplete: boolean;
  events: { timestamp: string; action: string; actor?: string }[];
  answers: { question: string; answer: string }[];
};
const jobName = (j?: Job) =>
  j
    ? [j.title, j.clientId?.companyName || j.clientId?.clientName]
        .filter(Boolean)
        .join(" · ")
    : "Unknown requirement";
const time = (s: string) =>
  new Date(s).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
const errorText = (e: unknown) =>
  axios.isAxiosError(e)
    ? e.response?.data?.message || "Could not reach the ATS. Try again."
    : "Unable to process request.";
function age(s: string) {
  const h = Math.max(0, Math.floor((Date.now() - Date.parse(s)) / 3600000));
  return h >= 24 ? Math.floor(h / 24) + "d " + (h % 24) + "h" : h + "h";
}
function Dialog({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className="pipe-modal"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button aria-label="Close" onClick={close}>
          <X size={18} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
export default function Pipeline() {
  const { user } = useAuth();
  const lead = user?.designation !== "Recruiter";
  const [params, setParams] = useSearchParams();
  const view = params.get("view") || "board";
  const [setup, setSetup] = useState<Setup>();
  const [board, setBoard] = useState<Board>();
  const [setupError, setSetupError] = useState(false);
  const [, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  const [job, setJob] = useState(params.get("job") || ""),
    [owner, setOwner] = useState(""),
    [search, setSearch] = useState(""),
    [tag, setTag] = useState("");
  const [column, setColumn] = useState(params.get("column") || ""),
    [page, setPage] = useState(1),
    [refresh, setRefresh] = useState(0);
  const [picked, pick] = useState<string[]>([]),
    [newTag, setNewTag] = useState("");
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState(""),
    [card, setCard] = useState<Card>(),
    [detail, setDetail] = useState<Detail>();
  const [answers, setAnswers] = useState<string[]>([]);
  const [target, setTarget] = useState(""),
    [moveScore, setMoveScore] = useState(""),
    [value, setValue] = useState("");

  const currentJob = setup?.jobs.find((j) => j._id === card?.jobId);
  const selected = board?.rows.filter((r) => picked.includes(r._id)) || [];
  const events = () => window.dispatchEvent(new Event("pipeline-change"));
  function reset() {
    setPage(1);
    pick([]);
    setColumn("");
    setNotice("");
  }
  function reload() {
    setRefresh((n) => n + 1);
    pick([]);
  }
  function close() {
    if (!busy) {
      setDialog("");
      setError("");
      setDetail(undefined);
      setCard(undefined);
    }
  }
  useEffect(() => {
    const ctrl = new AbortController();
    axios
      .get(api + "/jobs", { signal: ctrl.signal })
      .then((r) => {
        setSetup(r.data);
        setSetupError(false);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setSetupError(true);
      });
    return () => ctrl.abort();
  }, [refresh]);
  useEffect(() => {
    const ctrl = new AbortController();
    setBoard(undefined);
    pick([]);
    setError("");
    const t = setTimeout(
      () =>
        axios
          .get(api, {
            params: {
              job,
              owner,
              search,
              tag,
              view,
              column,
              page,
              focus: params.get("focus"),
            },
            signal: ctrl.signal,
          })
          .then((r) => {
            if (!ctrl.signal.aborted) setBoard(r.data);
          })
          .catch((e) => {
            if (!ctrl.signal.aborted) setError(errorText(e));
          }),
      220,
    );
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [job, owner, search, tag, view, column, page, refresh]);
  useEffect(() => {
    if (dialog !== "detail" || !card) return;
    const ctrl = new AbortController();
    axios
      .get<Detail>(api + "/" + card._id, { signal: ctrl.signal })
      .then(({ data }) => {
        if (ctrl.signal.aborted) return;
        setDetail(data);
        setAnswers(
          (currentJob?.screeningQuestions || []).map(
            (q) => data.answers.find((a) => a.question === q)?.answer || "",
          ),
        );
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setError(errorText(e));
      });
    return () => ctrl.abort();
  }, [dialog, card, currentJob]);
  async function save(path: string, body: object, message: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await axios.post(api + path, body);
      setDialog("");
      setCard(undefined);
      setDetail(undefined);
      setNotice(message);
      setNewTag("");
      setPage(1);
      reload();
      events();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  function move(r: Card, t: string) {
    setDetail(undefined);
    setCard(r);
    setTarget(t);
    setValue("");
    setMoveScore("");
    setDialog("move");
    setError("");
  }
  const commonMoves = [
    "New",
    "Hold",
    "Not responding",
    "Profile Shared",
  ].filter(
    (t) =>
      selected.length > 1 &&
      selected.every(
        (c) =>
          c.moves.includes(t) &&
          setup?.jobs.find((j) => j._id === c.jobId)?.status === "Open",
      ),
  );
  async function moveSelected() {
    if (busy || !commonMoves.includes(target)) return;
    setBusy(true);
    setError("");
    const failures: string[] = [];
    for (const c of selected) {
      try {
        await axios.post(api + "/" + c._id + "/move", {
          target,
          version: c.updatedAt,
        });
      } catch (e) {
        failures.push((c.name || "Candidate") + " — " + errorText(e));
      }
    }
    setBusy(false);
    setDialog("");
    setNotice(
      selected.length -
        failures.length +
        " of " +
        selected.length +
        " moved. " +
        failures.join(" · "),
    );
    setPage(1);
    reload();
    events();
  }
  const count = (s: string) =>
    board?.counts.find((x) => x._id === s)?.count || 0;
  const total = board?.counts.reduce((n, c) => n + c.count, 0) || 0;
  const pages = Math.max(1, Math.ceil((column ? count(column) : total) / 80));
  const fields = currentJob?.screeningQuestions || [];
  const problem = error && (
    <div className="pipe-error" role="alert">
      {error}
    </div>
  );
  const dateMove = ["Selected", "Joined"].includes(target);
  const needsScore = target === "Shortlisted" || target.endsWith("Rejected");
  const reasonMove = target.endsWith("Rejected") || target === "Dropped";
  const boardStages = column
    ? [column]
    : stages.filter((s) =>
        view === "archived"
          ? terminal.includes(s)
          : view === "late"
            ? setup?.hours[s]
            : !terminal.includes(s) || count(s),
      );
  return (
    <main className="pipe">
      <header>
        <div>
          <h1>Candidates · {view === "archived" ? "Archived" : "Board"}</h1>
          <p>Review screening, move candidates and resolve overdue work.</p>
        </div>
        <div className="pipe-row">
          <button onClick={reload}>
            <RefreshCw size={15} /> Refresh
          </button>
        </div>
      </header>
      {params.get("focus") && (
        <button onClick={() => setParams({ view, job })}>
          Show whole requirement
        </button>
      )}
      <section className="pipe-controls">
        <div className="pipe-row">
          <select
            aria-label="Requirement"
            value={job}
            onChange={(e) => {
              setJob(e.target.value);
              setOwner("");
              reset();
            }}
          >
            <option value="">
              {view === "archived"
                ? "All requirements"
                : "All open requirements"}
            </option>
            {setup?.jobs
              .filter((j) => view === "archived" || j.status === "Open" || j._id===job)
              .map((j) => (
                <option key={j._id} value={j._id}>
                  {jobName(j)} · {j.status}
                </option>
              ))}
          </select>
          {lead && (
            <select
              aria-label="Recruiter"
              value={owner}
              onChange={(e) => {
                setOwner(e.target.value);
                reset();
              }}
            >
              <option value="">All recruiters</option>
              {board?.owners.map(
                (o) =>
                  o._id && (
                    <option key={o._id._id} value={o._id._id}>
                      {o._id.name} ({o.count})
                    </option>
                  ),
              )}
              {owner && !board?.owners.some((o) => o._id?._id === owner) && (
                <option value={owner}>Selected recruiter</option>
              )}
            </select>
          )}
          <input
            type="search"
            placeholder="Search name, email or phone"
            aria-label="Search candidates"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              reset();
            }}
          />
          <input
            type="search"
            placeholder="Exact tag"
            aria-label="Filter by tag"
            value={tag}
            onChange={(e) => {
              setTag(e.target.value);
              reset();
            }}
          />
          <button
            onClick={() => {
              setJob("");
              setOwner("");
              setTag("");
              setSearch("");
              reset();
            }}
          >
            Clear
          </button>
        </div>

        {view === "archived" && (
          <p>
            Archived outcomes stay in reports and candidate history. Restoring
            returns them to the board.
          </p>
        )}
        {board && (
          <div className="pipe-row filters">
            <button
              aria-pressed={!column}
              onClick={() => {
                setColumn("");
                setPage(1);
              }}
            >
              All {total}
            </button>
            {stages
              .filter((s) => count(s) > 0)
              .map((s) => (
                <button
                  key={s}
                  aria-pressed={column === s}
                  onClick={() => {
                    setColumn(column === s ? "" : s);
                    setPage(1);
                  }}
                >
                  {s} {count(s)}
                </button>
              ))}
          </div>
        )}
      </section>
      {setupError && (
        <p role="alert">Could not load requirements. Please refresh.</p>
      )}
      {notice && <p role="status">{notice}</p>}
      {!dialog && problem}
      {board && setup ? (
        <>
          <div className="pipe-row bulk">
            <label>
              <input
                type="checkbox"
                checked={
                  !!board.rows.length && picked.length === board.rows.length
                }
                onChange={(e) =>
                  pick(e.target.checked ? board.rows.map((r) => r._id) : [])
                }
              />{" "}
              Select page ({picked.length})
            </label>
            {lead && picked.length>0 && <Compare ids={picked} same={selected.every(x=>x.jobId===selected[0].jobId)}/>}
            {picked.length > 0 && (
              <>
                <input
                  maxLength={40}
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  placeholder="Tag name"
                />
                {["tag", "untag"].map((action) => (
                  <button
                    key={action}
                    disabled={!newTag.trim() || busy}
                    onClick={() =>
                      save(
                        "/bulk",
                        { ids: picked, action, tag: newTag },
                        "Tags updated",
                      )
                    }
                  >
                    {action === "tag" ? "Add tag" : "Remove tag"}
                  </button>
                ))}
                {commonMoves.length > 0 && (
                  <select
                    aria-label="Move selected"
                    value=""
                    disabled={busy}
                    onChange={(e) => {
                      setTarget(e.target.value);
                      setDialog("batch");
                    }}
                  >
                    <option value="" disabled>
                      Move selected
                    </option>
                    {commonMoves.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                )}
                {lead && (
                  <button
                    disabled={
                      view !== "archived" &&
                      selected.some((c) => !terminal.includes(c.label))
                    }
                    onClick={() => setDialog("archive")}
                  >
                    {view === "archived" ? "Unarchive" : "Archive closed"}
                  </button>
                )}
              </>
            )}
            <span className="pager">
              <button disabled={page <= 1} onClick={() => setPage(page - 1)}>
                Previous
              </button>{" "}
              {page} / {pages}{" "}
              <button
                disabled={page >= pages}
                onClick={() => setPage(page + 1)}
              >
                Next
              </button>
            </span>
          </div>
          {!board.rows.length ? (
            <p className="pipe-empty">
              No matching candidates. Try another filter.
            </p>
          ) : (
            <>
              <p className="pipe-hint">
                Showing {board.rows.length} of {column ? count(column) : total}.
                Choose a stage count to see its candidates. Drag a card or use
                Move to change stage.
              </p>
              <div className="pipe-board">
                {boardStages.map((s) => (
                  <section
                    key={s}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const r = board.rows.find(
                        (x) => x._id === e.dataTransfer.getData("text/plain"),
                      );
                      if (r?.moves.includes(s)) move(r, s);
                      else
                        setError(
                          "This move is unavailable. Use Move to see eligible stages.",
                        );
                    }}
                  >
                    <header>
                      <strong>{s}</strong>
                      <span>{count(s)}</span>
                    </header>
                    {setup.hours[s] && (
                      <small>
                        Default threshold · {setup.hours[s]} working hours
                      </small>
                    )}
                    {board.rows
                      .filter((c) => c.label === s)
                      .map((r) => {
                        const j = setup.jobs.find((x) => x._id === r.jobId),
                          late =
                            view !== "archived" &&
                            r.lineupApproval?.status !== "Rejected" &&
                            j?.status === "Open" &&
                            Boolean(r.due);
                        return (
                          <article
                            key={r._id}
                            draggable={!!r.moves.length}
                            onDragStart={(e) =>
                              e.dataTransfer.setData("text/plain", r._id)
                            }
                          >
                            <div className="pipe-row">
                              <input
                                aria-label={"Select " + r.name}
                                type="checkbox"
                                checked={picked.includes(r._id)}
                                onChange={(e) =>
                                  pick(
                                    e.target.checked
                                      ? [...picked, r._id]
                                      : picked.filter((i) => i !== r._id),
                                  )
                                }
                              />
                              <button
                                className="person"
                                onClick={() => {
                                  setCard(r);
                                  setDetail(undefined);
                                  setDialog("detail");
                                }}
                              >
                                {r.name || "View candidate"}
                              </button>
                            </div>
                            <p>{jobName(j)}</p>
                            {lead && j?.status === "Open" && ["Internal Rejected","Client Rejected","Dropped"].includes(r.label) && (
                              <button onClick={async () => {
                                const reason = window.prompt("Return this candidate to New? Enter a reason.")
                                if (!reason?.trim()) return
                                try {
                                  await axios.post(import.meta.env.VITE_BACKEND_URL + "/api/recovery/reopen/" + r._id, {reason})
                                  reload()
                                  events()
                                } catch (e) { setError(errorText(e)) }
                              }}>Reopen candidate</button>
                            )}
                            <small>
                              {board.owners.find(
                                (o) => o._id?._id === r.createdBy,
                              )?._id?.name || "Former recruiter"}
                            </small>
                            {r.lineupApproval?.status === "Rejected" && (
                              <p>Line-up rejected</p>
                            )}
                            {r.label === "Interviewed" && (
                              <p>{r.interviewStage}</p>
                            )}
                            <div className="pipe-row">
                              {r.pipelineTags?.map((t) => (
                                <button
                                  key={t}
                                  className="chip"
                                  onClick={() => {
                                    setTag(t);
                                    reset();
                                  }}
                                >
                                  {t}
                                </button>
                              ))}
                            </div>
                            <footer>
                              <span
                                className={late ? "late" : ""}
                                title={"Since " + time(r.since)}
                              >
                                {late ? "Overdue · " : ""}
                                {age(r.since)} in stage
                              </span>
                              {r.moves.length > 0 && j?.status === "Open" && (
                                <select
                                  aria-label={"Move " + r.name}
                                  value=""
                                  onChange={(e) => move(r, e.target.value)}
                                >
                                  <option value="" disabled>
                                    Move
                                  </option>
                                  {r.moves.map((m) => (
                                    <option key={m}>{m}</option>
                                  ))}
                                </select>
                              )}
                            </footer>
                          </article>
                        );
                      })}
                  </section>
                ))}
              </div>
            </>
          )}
        </>
      ) : (
        !error && !setupError && <p role="status">Loading candidates…</p>
      )}
      {dialog && (
        <Dialog
          title={
            dialog === "move"
              ? "Confirm stage change"
              : ["archive", "batch"].includes(dialog)
                ? "Confirm bulk action"
                : card?.name || "Candidate"
          }
          close={close}
        >
          {problem}
          {dialog === "batch" && (
            <>
              <p>
                Move {selected.length} candidates to {target}? Each move uses
                the normal status checks and notifications.
              </p>
              <button
                className="primary"
                disabled={busy}
                onClick={moveSelected}
              >
                {busy ? "Moving…" : "Confirm moves"}
              </button>
            </>
          )}
          {dialog === "archive" && (
            <>
              <p>
                {view === "archived" ? "Unarchive" : "Archive"} {picked.length}{" "}
                candidate records? Their reports and files stay intact.
              </p>
              <button
                className="primary"
                disabled={busy}
                onClick={() =>
                  save(
                    "/bulk",
                    {
                      ids: picked,
                      action: view === "archived" ? "restore" : "archive",
                    },
                    "Candidate records updated",
                  )
                }
              >
                Confirm
              </button>
            </>
          )}
          {dialog === "move" && card && (
            <>
              <p>
                {card.name} · {card.label} → <strong>{target}</strong>
              </p>
              {needsScore && (
                <label>
                  Mentor ATS score (0 to 100) *
                  <input
                    type="number"
                    min="0"
                    max="100" step="any" required
                    value={moveScore}
                    onChange={(e) => setMoveScore(e.target.value)}
                  />
                </label>
              )}
              {target === "Interviewed" && (
                <label>
                  Interview round
                  <input
                    list="rounds"
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                  />
                  <datalist id="rounds">
                    {currentJob?.stages.map((s, i) => (
                      <option key={i} value={s.name} />
                    ))}
                  </datalist>
                </label>
              )}
              {reasonMove && (
                <label>
                  Reason
                  <textarea
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                  />
                </label>
              )}
              {dateMove && (
                <label>
                  {target === "Joined" ? "Joining date" : "Selection date"}
                  <input
                    type="date"
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                  />
                </label>
              )}
              <p>
                This updates the candidate record and uses the usual status
                notifications.
              </p>
              <button
                disabled={busy || (needsScore && (!moveScore.trim() || Number(moveScore)<0 || Number(moveScore)>100))}
                className="primary"
                onClick={() =>
                  save(
                    "/" + card._id + "/move",
                    {
                      target,
                      version: card.updatedAt,
                      score: needsScore ? moveScore : undefined,
                      date: value,
                      reason: value,
                      round: value,
                    },
                    "Stage updated",
                  )
                }
              >
                Confirm move
              </button>
            </>
          )}
          {dialog === "detail" && card && (
            <>
              <p>
                {jobName(currentJob)} · {card.label} since {time(card.since)}
              </p>
              {detail ? (
                <>
                  {detail.notes && <p>{detail.notes}</p>}
                  <h3>Screening</h3>
                  {fields.length ? (
                    <AnswerFields
                      rules={detail.rules}
                      guide={detail.guide}
                      values={answers}
                      disabled={view === "archived"}
                      change={(i, v) =>
                        setAnswers(answers.map((a, j) => (i === j ? v : a)))
                      }
                    />
                  ) : (
                    <p>No mandatory questions set.</p>
                  )}
                  {fields.length > 0 && view !== "archived" && (
                    <button
                      disabled={
                        busy ||
                        detail.rules.some((r, i) => invalid(r, answers[i]))
                      }
                      className="primary"
                      onClick={() =>
                        save(
                          "/bulk",
                          {
                            ids: [card._id],
                            action: "screen",
                            answers,
                            questions: fields,
                            version: detail.version,
                          },
                          "Screening saved",
                        )
                      }
                    >
                      Save answers
                    </button>
                  )}
                  {detail.answers
                    .filter((a) => a.answer && !fields.includes(a.question))
                    .map((a, i) => (
                      <p key={i}>
                        {a.question} · {a.answer}
                      </p>
                    ))}
                  <h3>Activity timeline</h3>
                  {detail.incomplete && (
                    <p>Some sourcing history is unavailable.</p>
                  )}
                  {detail.events.map((e, i) => (
                    <div className="pipe-event" key={i}>
                      <small>
                        {time(e.timestamp)} {e.actor}
                      </small>
                      <p>{e.action}</p>
                    </div>
                  ))}
                </>
              ) : (
                !error && <p>Loading activity…</p>
              )}
            </>
          )}
        </Dialog>
      )}
    </main>
  );
}
