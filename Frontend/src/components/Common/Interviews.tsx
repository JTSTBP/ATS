import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import {Assessment,Guide} from "./Evaluation"
import axios from "axios";
import { api } from "./Screening";
import { when, calendarLinks } from "./InterviewInvite";
import { download } from "./WorkflowTools";
import { Link } from "react-router-dom";
type Row = Record<string, any>;
const base = api + "/interviews";
const message = (e: any) =>
  e.response?.data?.message || "Could not load interviews. Try again.";
const unique = (rows: Row[], key: string) =>
  Array.from(new Set<string>(rows.map((r) => r[key]).filter(Boolean))).sort();
function Editor({
  id,
  name,
  close,
  refresh,
}: {
  id: string;
  name: string;
  close: () => void;
  refresh?: () => void;
}) {
  const [data, set] = useState<Row>(),
    [form, change] = useState<Row>({}),
    [times, choose] = useState([""]),
    [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [link, share] = useState(""),
    [note, type] = useState(""),
    [ratings, rate] = useState<Row>({}),
    [decision, decide] = useState("Next round");
  const dialog = useRef<HTMLDialogElement>(null);
  const rounds: Row[] = data?.rounds || [],
    current = rounds.find(x=>!x.priorCycle),
    r = current?.active ? current : null;
  const stages: Row[] = (data?.job.stages || []).filter(
    (s: Row) => !/^profiles? shared$/i.test(s.name),
  );
  function defaults(s: Row) {
    return {
      round: s.name || "",
      duration: s.duration || 30,
      panel: s.panel || "",
      mode: s.mode || "Video",
      venue: "",
      guide:s.guide||"",
      criteria: s.criteria || "",
      prep: s.prep || "",
      coordinator: "",
    };
  }
  async function load() {
    try {
      const { data: d } = await axios.get(base + "/" + id);
      set(d);
      const cycle = d.rounds.filter((x:Row)=>!x.priorCycle), last = cycle[0],
        active = last?.active ? last : null;
      const stage = d.job.stages.find((s: Row) =>
        active
          ? s.name === active.round
          : !/^profiles? shared$/i.test(s.name) &&
            !cycle.some(
              (x: Row) => x.round === s.name && x.state !== "Cancelled",
            ),
      );
      change({
        ...defaults(
          stage || { name: active?.round || "Round " + (cycle.length + 1) },
        ),
        coordinator: last?.coordinator || "",
        ...(active || {}),
      });
      choose([""]);
      type("");
      rate({});
    } catch (e) {
      fail(message(e));
    }
  }
  useEffect(() => {
    dialog.current?.showModal();
    void load();
  }, [id]);
  async function save(action: string) {
    wait(true);
    fail("");
    try {
      const {
        round,
        mode,
        panel,
        duration,
        coordinator,
        prep,
        criteria,
        venue,
      } = form;
      const { data: d } = await axios.post(base + "/" + id, {
        round,
        mode,
        panel,
        duration: Number(duration),
        coordinator,
        prep,
        criteria,
        venue,
        guide:form.guide,
        action,
        id: r?._id,
        version: r?.__v,
        note,
        decision,
        ratings,
        times: times.filter(Boolean).map((t) => t + ":00+05:30"),
      });
      share(d.token ? location.origin + "/?interview=1#" + d.token : "");
      window.dispatchEvent(new Event("pipeline-change"));
      refresh?.();
      await load();
    } catch (e) {
      fail(message(e));
    } finally {
      wait(false);
    }
  }
  const field = (key: string, label: string, options?: string[]) => (
    <label key={key}>
      {label}
      {options ? (
        <select
          value={form[key]}
          onChange={(e) => change({ ...form, [key]: e.target.value })}
        >
          {options.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      ) : (
        <input
          type={key === "duration" ? "number" : "text"}
          value={form[key] || ""}
          onChange={(e) => change({ ...form, [key]: e.target.value })}
        />
      )}
    </label>
  );
  const btn = (action: string, label = action, primary = false) => (
    <button
      type="button"
      className={primary ? "primary" : ""}
      disabled={busy}
      onClick={() => save(action)}
    >
      {label}
    </button>
  );
  const invite =
    "Hi " +
    name +
    ", please review your " +
    form.round +
    " interview for " +
    data?.job.title +
    " and confirm here: " +
    link;
  const scheduled = ["Scheduled", "Confirmed"].includes(r?.state);
  return createPortal(
    <dialog
      className="iv iv-dialog"
      ref={dialog}
      onCancel={close}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="iv-bar">
        <div className="grow">
          <small>INTERVIEWS / {data?.job.title}</small>
          <h1>{name}</h1>
        </div>
        <button onClick={close}>Close</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {current && (
        <section>
          <h2>
            {current.round} · {current.state}
          </h2>
          <p>
            {when(current.start)} · {current.coordinator}{" "}
            {current.panel && " · Panel: " + current.panel}
          </p>
          {current.state === "Choose slot" &&
            current.options.map((x: string) => <p key={x}>{when(x)}</p>)}
          <Assessment key={current._id} name={name} r={current} open={!!data?.open} reload={load}/>
          {current.task && <b>{current.task}</b>}
          {r && data?.open && (
            <>
              {scheduled && calendarLinks(r)}
              <div className="iv-bar">
                {r.state === "Scheduled" &&
                  btn("Confirm", "Candidate confirmed")}
                {scheduled &&
                  (r.panelConfirmed ? (
                    <b>Panel confirmed</b>
                  ) : (
                    btn("Panel confirmed")
                  ))}
                {(scheduled || r.state === "Choose slot") &&
                  !link &&
                  btn("Invite", "Replace invitation link")}
              </div>
            </>
          )}
          {["Selected", "Rejected", "Withdrawn"].includes(current.state) &&
            data?.open && (
              <p>
                Record the final candidate status in the existing Candidates
                workflow. This decision is interview feedback only.
              </p>
            )}
        </section>
      )}
      {link && (
        <section>
          <b>Invitation ready · expires {when(r?.expires)}</b>
          <p>
            Share privately with this candidate only. A replacement link
            invalidates the previous one.
          </p>
          <input readOnly onFocus={(e) => e.target.select()} value={link} />
          <div className="iv-bar">
            <button
              onClick={() =>
                navigator.clipboard
                  .writeText(invite)
                  .catch(() => fail("Select and copy the link above."))
              }
            >
              Copy message
            </button>
            <a
              href={
                "mailto:" +
                encodeURIComponent(r?.email || "") +
                "?subject=Interview&body=" +
                encodeURIComponent(invite)
              }
            >
              Email draft
            </a>
            <a
              target="_blank"
              rel="noreferrer"
              href={"https://wa.me/?text=" + encodeURIComponent(invite)}
            >
              WhatsApp draft
            </a>
          </div>
        </section>
      )}
      {data &&
        (!data.open ? (
          <p>
            Scheduling requires an open requirement and a shared or interviewed
            profile.
          </p>
        ) : (
          <>
            {(!current ||
              (!r &&
                ["Cancelled", "Next round", "Additional interview"].includes(
                  current.state,
                )) ||
              [
                "Scheduling pending",
                "Reschedule",
                "No-show",
                "Choose slot",
              ].includes(r?.state)) && (
              <section>
                <h2>
                  {!current
                    ? "Client shortlisted · arrange interview"
                    : "Arrange interview"}
                </h2>
                <div className="iv-grid">
                  <label>
                    Round
                    <input
                      list="round-names"
                      disabled={!!r}
                      value={form.round || ""}
                      onChange={(e) => {
                        const s = stages.find((x) => x.name === e.target.value);
                        change(
                          s
                            ? { ...defaults(s), coordinator: form.coordinator }
                            : { ...form, round: e.target.value },
                        );
                      }}
                    />
                    <datalist id="round-names">
                      {stages.map((s) => (
                        <option key={s.name}>{s.name}</option>
                      ))}
                    </datalist>
                  </label>
                  {field("coordinator", "Coordinator name")}
                  {field("mode", "Mode", ["Phone", "Video", "In person"])}
                  {field("duration", "Minutes")}
                  {field("panel", "Panel names or emails, comma separated")}
                  {field(
                    "venue",
                    form.mode === "Video"
                      ? "HTTPS meeting link"
                      : form.mode === "Phone"
                        ? "Call instructions"
                        : "Address",
                  )}
                  {field("criteria", "Rating criteria, comma separated")}
                  <Guide form={form} change={change}/>
                  {field("prep", "Candidate preparation")}
                </div>
                {times.map((t, i) => (
                  <div className="iv-bar" key={i}>
                    <label>
                      Option {i + 1} · IST
                      <input
                        type="datetime-local"
                        value={t}
                        onChange={(e) =>
                          choose(
                            times.map((v, k) => (k === i ? e.target.value : v)),
                          )
                        }
                      />
                    </label>
                    {i > 0 && (
                      <button
                        onClick={() => choose(times.filter((_, k) => k !== i))}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ))}
                <div className="iv-bar">
                  {times.length < 10 && (
                    <button onClick={() => choose([...times, ""])}>
                      + Time
                    </button>
                  )}
                  {!r && btn("Queue", "Schedule later")}
                  {times.length === 1 && btn("Schedule", "Book time", true)}
                  {btn("Offer", "Let candidate choose", times.length > 1)}
                </div>
                <p>
                  One seat per panel at a time. Offered times stay available
                  until booked.
                </p>
              </section>
            )}
            {r && (
              <section>
                <label>
                  Notes or reason
                  <textarea
                    value={note}
                    onChange={(e) => type(e.target.value)}
                  />
                </label>
                {scheduled && (
                  <div className="iv-bar">
                    {btn("Attended")}
                    {btn("No-show")}
                    {btn("Reschedule")}
                  </div>
                )}
                {["Awaiting feedback", "Hold"].includes(r.state) && (
                  <>
                    <h2>Client feedback</h2>
                    <div className="iv-grid">
                      {(r.criteria || "")
                        .split(",")
                        .map((x: string) => x.trim())
                        .filter(Boolean)
                        .map((x: string) => (
                          <label key={x}>
                            {x}
                            <select
                              value={ratings[x] || ""}
                              onChange={(e) =>
                                rate({
                                  ...ratings,
                                  [x]: Number(e.target.value),
                                })
                              }
                            >
                              {["", 1, 2, 3, 4, 5].map((n) => (
                                <option key={n}>{n}</option>
                              ))}
                            </select>
                          </label>
                        ))}
                      <label>
                        Decision
                        <select
                          value={decision}
                          onChange={(e) => decide(e.target.value)}
                        >
                          {[
                            "Next round",
                            "Additional interview",
                            "Selected",
                            "Rejected",
                            "Hold",
                            "Awaiting feedback",
                          ].map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                      </label>
                    </div>
                    {btn("Feedback", "Save feedback", true)}
                  </>
                )}
                <div className="iv-bar">
                  {btn("Withdrawn", "Record withdrawal")}
                  {btn("Cancelled", "Cancel round")}
                </div>
              </section>
            )}
          </>
        ))}
      {rounds.map((x) => (
        <details key={x._id}>
          <summary>{x.round} · History</summary>
          {current?._id!==x._id&&<Assessment name={name} r={x} open={false} reload={load}/>}
          {x.history.map((h: Row, i: number) => (
            <p key={i}>
              {when(h.at)} · {h.actor} · {h.state} {h.note}{" "}
              {Object.entries(h.ratings || {})
                .map(([k, v]) => k + " " + v + "/5")
                .join(", ")}
            </p>
          ))}
        </details>
      ))}
    </dialog>,
    document.body,
  );
}
export function InterviewButton({
  id,
  name,
  refresh,
}: {
  id: string;
  name: string;
  refresh?: () => void;
}) {
  const [open, toggle] = useState(false);
  return (
    <>
      <button type="button" onClick={() => toggle(true)}>
        Interviews
      </button>
      {open && (
        <Editor
          id={id}
          name={name}
          refresh={refresh}
          close={() => toggle(false)}
        />
      )}
    </>
  );
}

const day = (t: number) => new Date(t + 19800000).toISOString().slice(0, 10);
const date = (s: string) => Date.parse(s + "T00:00:00+05:30");
const dims = [
  "recruiter",
  "mentor",
  "coordinator",
  "client",
  "requirement",
  "round",
  "state",
];
const stamp = (r: Row) => Date.parse(r.start || r.createdAt);
export function Interviews({
  mode,
}: {
  mode: "dashboard" | "late" | "reports" | "calendar";
}) {
  const [rows, set] = useState<Row[]>([]),
    [error, fail] = useState(""),
    [filters, filter] = useState<Row>({}),
    [period, range] = useState("Agenda"),
    [anchor, move] = useState(day(Date.now())),
    [by, group] = useState("recruiter"),
    [from, begin] = useState(""),
    [to, end] = useState(""),
    [target, goal] = useState(5);
  const job = new URLSearchParams(location.search).get("job");
  async function load() {
    try {
      const { data } = await axios.get(mode==="dashboard"?base+"?summary=1":base);
      set(data);
      fail("");
    } catch (e) {
      fail(message(e));
    }
  }
  useEffect(() => {
    void load();
    const t = setInterval(load, 120000);
    window.addEventListener("pipeline-change", load);
    return () => {
      clearInterval(t);
      window.removeEventListener("pipeline-change", load);
    };
  }, []);
  const list = rows.filter(
    (r) =>
      (!job || job === r.job) &&
      dims.every((k) => !filters[k] || filters[k] === r[k]) &&
      (mode !== "late" || r.alert),
  );
  const calendar =
    "/" + location.pathname.split("/")[1] + "/candidates?view=calendar";
  if (error)
    return (
      <div className="iv" role="alert">
        {error} <button onClick={load}>Retry</button>
      </div>
    );
  if (mode === "dashboard")
    return (
      <div className="iv iv-bar mb-4">
        <b>Interviews</b>
        {["Scheduling", "Today", "Attendance", "Feedback", "Alerts"].map(
          (x, i) => (
            <Link key={x} to={calendar + "&focus=" + i}>
              {x} · {rows.filter((r) => matches(r, i)).length}
            </Link>
          ),
        )}
      </div>
    );
  function matches(r: Row, i: number) {
    return [
      r.open &&
        [
          "Scheduling pending",
          "Choose slot",
          "Reschedule",
          "No-show",
          "Next round",
          "Additional interview",
        ].includes(r.state) &&
        r.latest,
      r.open &&
        r.start &&
        day(stamp(r)) === day(Date.now()) &&
        ["Scheduled", "Confirmed"].includes(r.state),
      r.task === "Check attendance",
      r.open && ["Awaiting feedback", "Hold"].includes(r.state),
      r.alert,
    ][i];
  }
  const focus = new URLSearchParams(location.search).get("focus");
  const filtered = list
    .filter(
      (r) =>
        (focus === null || matches(r, Number(focus))) &&
        (!from || day(stamp(r)) >= from) &&
        (!to || day(stamp(r)) <= to),
    )
    .sort((a, b) => stamp(a) - stamp(b));
  const reports = mode === "reports";
  const summary = Array.from(
    new Set(
      filtered.map((r) =>
        by === "day" ? day(stamp(r)) : r[by] || "Unassigned",
      ),
    ),
  ).map((label) => {
    const batch = filtered.filter(
      (r) => (by === "day" ? day(stamp(r)) : r[by] || "Unassigned") === label,
    );
    const count = (state: string) =>
      batch.filter((r) => r.state === state).length;
    const events = (state: string) =>
      batch.reduce(
        (n, r) => n + r.history.filter((h: Row) => h.state === state).length,
        0,
      );
    const attended = unique(
      batch.filter((r) =>
        r.history.some((h: Row) => h.state === "Awaiting feedback"),
      ),
      "candidate",
    ).length;
    const selected = count("Selected");
    return {
      [by]: label,
      Rounds: batch.length,
      Interviewed: attended,
      Selected: selected,
      Rejected: count("Rejected"),
      "No shows": events("No-show"),
      Rescheduled: events("Reschedule") + events("Rescheduled"),
      "Feedback pending": count("Awaiting feedback"),
      Alerts: batch.filter((r) => r.alert).length,
      Conversion: attended
        ? ((selected * 100) / attended).toFixed(1) + "%"
        : "—",
      "Interviews for target":
        selected && attended ? Math.ceil((target * attended) / selected) : "—",
    };
  });
  const first =
    period === "Month" ? date(anchor.slice(0, 7) + "-01") : date(anchor);
  const days =
    period === "Month"
      ? new Date(
          Date.UTC(+anchor.slice(0, 4), +anchor.slice(5, 7), 0),
        ).getUTCDate()
      : period === "Week"
        ? 7
        : 1;
  const detail = filtered.map((r) => ({
    Candidate: r.name,
    Requirement: r.requirement,
    Client: r.client,
    Recruiter: r.recruiter,
    Mentor: r.mentor,
    Coordinator: r.coordinator,
    Round: r.round,
    Time: when(r.start),
    Status: r.state,
    Task: r.task,
    "Hours elapsed": r.elapsed,
    Panel: r.panel,
  }));
  function card(r: Row) {
    return (
      <article
        key={r._id}
        className={
          r.alert ? "urgent" : r.state === "Confirmed" ? "confirmed" : ""
        }
      >
        <small>
          {when(r.start)} · {r.round}
        </small>
        <h2>{r.name}</h2>
        <p>
          {r.requirement} · {r.client}
        </p>
        <p>
          {r.coordinator} · {r.recruiter}
        </p>
        <b>{r.state}</b>
        {r.task && r.task !== r.state && <p>{r.task}</p>}
        {r.elapsed != null && <p>{r.elapsed} h elapsed</p>}
        <div>
          <InterviewButton id={r.candidate} name={r.name} />
        </div>
      </article>
    );
  }
  if (mode === "late" && !list.length) return null;
  return (
    <div className="iv mb-5">
      <h1>
        {reports
          ? "Interview outcomes"
          : mode === "late"
            ? "Interview alerts"
            : "Interview calendar"}
      </h1>
      <div className="iv-bar">
        {dims.map((k) => (
          <label key={k}>
            {k}
            <select
              value={filters[k] || ""}
              onChange={(e) => filter({ ...filters, [k]: e.target.value })}
            >
              <option value="">All</option>
              {unique(rows, k).map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        ))}
        {focus !== null && <Link to={calendar}>Show all interviews</Link>}
      </div>
      {(reports || period === "Agenda") && (
        <div className="iv-bar">
          <label>
            From
            <input
              type="date"
              value={from}
              onChange={(e) => begin(e.target.value)}
            />
          </label>
          <label>
            Through
            <input
              type="date"
              value={to}
              onChange={(e) => end(e.target.value)}
            />
          </label>
          {!!detail.length && (
            <button
              onClick={() =>
                download(detail, Object.keys(detail[0]), "Interview details")
              }
            >
              Excel · details
            </button>
          )}
        </div>
      )}
      {reports ? (
        <>
          <div className="iv-bar">
            <label>
              Group by
              <select value={by} onChange={(e) => group(e.target.value)}>
                {[...dims.slice(0, -1), "day"].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            <label>
              Selection goal per group
              <input
                type="number"
                min={1}
                value={target}
                onChange={(e) => goal(+e.target.value)}
              />
            </label>
            {!!summary.length && (
              <button
                onClick={() =>
                  download(
                    summary,
                    Object.keys(summary[0]),
                    "Interview outcomes",
                  )
                }
              >
                Excel · summary
              </button>
            )}
          </div>
          <p>
            Based on interview decisions. Conversion uses unique attendees per
            group. Dates use the scheduled time or creation date for unscheduled
            rounds.
          </p>
          {!!summary.length && (
            <div className="overflow-auto">
              <table>
                <thead>
                  <tr>
                    {Object.keys(summary[0]).map((k) => (
                      <th key={k}>{k}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {summary.map((s, i) => (
                    <tr key={i}>
                      {Object.values(s).map((v, k) => (
                        <td key={k}>{v}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="iv-bar">
            {["Agenda", "Day", "Week", "Month"].map((k) => (
              <button
                key={k}
                className={period === k ? "primary" : ""}
                onClick={() => {
                  range(k);
                  begin("");
                  end("");
                }}
              >
                {k}
              </button>
            ))}
            {period !== "Agenda" && (
              <input
                aria-label="Calendar date"
                type="date"
                value={anchor}
                onChange={(e) => e.target.value && move(e.target.value)}
              />
            )}
            <small>
              IST · Blue = interview · Green = confirmed · Amber = alert
            </small>
          </div>
          {period === "Agenda" ? (
            <div className="iv-cards">{filtered.map(card)}</div>
          ) : (
            <div className="iv-cards">
              {Array.from({ length: days }, (_, i) =>
                day(first + 86400000 * i),
              ).map((d) => (
                <section key={d}>
                  <h2>
                    {new Date(d).toLocaleDateString("en-IN", {
                      timeZone: "Asia/Kolkata",
                      weekday: "short",
                      day: "numeric",
                      month: "short",
                    })}
                  </h2>
                  {filtered
                    .filter((r) => r.start && day(stamp(r)) === d)
                    .map(card)}
                </section>
              ))}
            </div>
          )}
        </>
      )}
      {!filtered.length && (
        <p>
          No matching rounds. Open a shared candidate and choose Interviews to
          get started.
        </p>
      )}
    </div>
  );
}
