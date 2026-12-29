import { useState, useRef } from "react";
import { createPortal } from "react-dom";
import axios from "axios";
import { api } from "./Screening";
import "./Evaluation.css";
type Row = Record<string, any>;
const error = (e: unknown) =>
  (axios.isAxiosError(e) && e.response?.data?.message) ||
  "Could not load evaluation. Try again.";
const templates = [
  [
    "Problem solving",
    "Analysis, Judgment, Results",
    "Describe a difficult problem. How did you identify its cause?\nWhat alternatives did you consider and why?\nHow did you measure the outcome?",
  ],
  [
    "Client communication",
    "Listening, Communication, Ownership",
    "How did you identify a client’s underlying need?\nHow did you explain a difficult trade-off?\nHow did you follow through and verify the outcome?",
  ],
  [
    "Technical interview",
    "Design, Implementation, Testing",
    "Describe a design decision and its constraints.\nHow did you implement it and handle failure?\nHow did you validate the result?",
  ],
];
export function Guide({
  form,
  change,
}: {
  form: Row;
  change: (v: Row) => void;
}) {
  return (
    <div className="eval-guide">
      <label>
        Interview guide
        <select
          value=""
          onChange={(e) => {
            if (!e.target.value) return;
            const [, criteria, guide] = templates[Number(e.target.value)];
            if (
              !(form.criteria || form.guide) ||
              confirm("Replace the current criteria and questions?")
            )
              change({ ...form, criteria, guide });
          }}
        >
          <option value="">Use a question template…</option>
          {templates.map(([name], i) => (
            <option key={name} value={i}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <textarea
        aria-label="Interview questions"
        maxLength={4000}
        value={form.guide || ""}
        placeholder="One question per criterion, in order"
        onChange={(e) => change({ ...form, guide: e.target.value })}
      />
      <small>
        Use comma-separated ATS emails in Panel. Reviewers also need access to
        this candidate. Blank questions use an example prompt.
      </small>
    </div>
  );
}
function Summary({ s }: { s: Row }) {
  return (
    <div className="eval-summary">
      <strong>
        {s.mean}/5 · {s.count} {s.count === 1 ? "review" : "reviews"} · {s.lean}
      </strong>
      <p>
        Proceed {s.counts[0]} · Discuss {s.counts[1]} · Do not proceed{" "}
        {s.counts[2]}
      </p>
      {s.split && (
        <b style={{ color: "#92400e" }}>Review differences before deciding</b>
      )}
      {s.skills.map((x: Row) => (
        <p key={x.skill}>
          {x.skill} · {x.mean}/5{" "}
          {x.spread >= 2 && " · " + x.spread + " points apart"}
        </p>
      ))}
    </div>
  );
}
function print(el: HTMLElement | null) {
  if (!el) return;
  const w = window.open("", "_blank");
  if (!w) {
    alert("Allow pop-ups to print.");
    return;
  }
  w.opener = null;
  const style = w.document.createElement("style");
  style.textContent =
    "@page{size:landscape;margin:12mm}body{font:14px system-ui;color:#162749}table{width:100%;border-collapse:collapse;table-layout:fixed}td,th{border:1px solid #aaa;padding:10px;vertical-align:top;overflow-wrap:anywhere;text-align:left}tr,article{break-inside:avoid}button,form{display:none}p{white-space:pre-wrap}";
  w.document.head.append(style);
  w.document.body.append(el.cloneNode(true));
  w.print();
}
export function Assessment({
  r,
  name,
  open,
  reload,
}: {
  r: Row;
  name: string;
  open: boolean;
  reload: () => Promise<void>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [busy, B] = useState(false),
    [err, E] = useState("");
  if (!r.guideRows) return null;
  return (
    <section className="eval-sheet">
      <div ref={ref}>
        <h3>
          {name} · {r.round} assessment
        </h3>
        <small>
          {r.scale.map((x: string, i: number) => i + 1 + " " + x).join(" · ")}
        </small>
        {r.guideRows.map((q: Row, i: number) => (
          <p key={i}>
            <strong>{q.skill}</strong> · {q.question}
          </p>
        ))}
        {r.summary ? (
          <Summary s={r.summary} />
        ) : (
          <p>
            {r.submitted} reviews submitted{" "}
            {r.canReview &&
              "· Submit your own review before seeing other scores."}
          </p>
        )}
        {r.cards.map((c: Row) => (
          <article key={c.reviewer}>
            <h4>
              {c.name} · {c.vote} · {new Date(c.at).toLocaleDateString()}
            </h4>
            <small>
              Rubric v{c.version} · {c.scale.join(" / ")}
            </small>
            <table>
              <thead>
                <tr>
                  <th>Question</th>
                  <th>Evidence</th>
                  <th>Rating</th>
                </tr>
              </thead>
              <tbody>
                {c.answers.map((a: Row, i: number) => (
                  <tr key={i}>
                    <td>
                      {a.skill} · {a.question}
                    </td>
                    <td>{a.answer}</td>
                    <td>
                      {a.score}/5 · {c.scale[a.score - 1]}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {c.concerns && <p>Concerns · {c.concerns}</p>}
          </article>
        ))}
      </div>
      <button type="button" onClick={() => print(ref.current)}>
        Print guide and reviews
      </button>
      {open && r.canReview && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            B(true);
            E("");
            try {
              await axios.post(
                api + "/interviews/" + r.candidate + "/assessment",
                {
                  id: r._id,
                  version: r.__v,
                  vote: f.get("vote"),
                  concerns: f.get("concerns"),
                  answers: r.guideRows.map((_: Row, i: number) => ({
                    score: Number(f.get("s" + i)),
                    answer: f.get("a" + i),
                  })),
                },
              );
              await reload();
            } catch (e) {
              E(error(e));
            } finally {
              B(false);
            }
          }}
        >
          {r.guideRows.map((q: Row, i: number) => (
            <fieldset key={i}>
              <legend>
                {q.skill} · {q.question}
              </legend>
              <textarea
                aria-label={q.skill + " evidence"}
                name={"a" + i}
                required
                maxLength={2000}
                placeholder="Record the answer and supporting evidence"
              />
              <select
                required
                aria-label={q.skill + " rating"}
                name={"s" + i}
                defaultValue=""
              >
                <option value="">Rate this answer</option>
                {r.scale.map((s: string, j: number) => (
                  <option value={j + 1} key={s}>
                    {j + 1} · {s}
                  </option>
                ))}
              </select>
            </fieldset>
          ))}
          <textarea
            name="concerns"
            aria-label="Concerns"
            maxLength={1000}
            placeholder="Concerns or follow-up questions"
          />
          <select
            name="vote"
            aria-label="Recommendation"
            required
            defaultValue=""
          >
            <option value="">Your recommendation</option>
            {r.votes.map((v: string) => (
              <option key={v}>{v}</option>
            ))}
          </select>
          <p>
            Reviews are final. Your submission leaves the hiring decision
            unchanged.
          </p>
          {err && <p role="alert">{err}</p>}
          <button className="primary" disabled={busy}>
            Submit my review
          </button>
        </form>
      )}
    </section>
  );
}
export function Compare({ ids, same }: { ids: string[]; same: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null),
    ref = useRef<HTMLDivElement>(null);
  const [data, D] = useState<Row>(),
    [err, E] = useState("");
  const valid = same && ids.length >= 2 && ids.length <= 4;
  return (
    <>
      <button
        disabled={!valid}
        onClick={async () => {
          D(undefined);
          E("");
          dialog.current?.showModal();
          try {
            D((await axios.post(api + "/compare-finalists", { ids })).data);
          } catch (e) {
            E(error(e));
          }
        }}
      >
        Compare selected
      </button>
      {!valid && <small>Select 2–4 candidates from one requirement</small>}
      {createPortal(
        <dialog ref={dialog} className="iv iv-dialog eval-compare">
          <div className="iv-bar">
            <button onClick={() => dialog.current?.close()}>Close</button>
            {data && (
              <button onClick={() => print(ref.current)}>
                Print comparison
              </button>
            )}
          </div>
          {!data ? (
            <p>{err || "Loading comparison…"}</p>
          ) : (
            <div ref={ref}>
              <h2>{data.title} · Candidate comparison</h2>
              <p>
                Days since entry or reopening. Scores are per round. Missing
                ratings are excluded.
              </p>
              <table>
                <thead>
                  <tr>
                    {data.people.map((p: Row, i: number) => (
                      <th key={i}>{p.name}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {["Overview", "Screening", "Interview feedback"].map(
                    (label) => (
                      <tr key={label}>
                        {data.people.map((p: Row, i: number) => (
                          <td key={i}>
                            <h4>{label}</h4>
                            {label === "Overview" ? (
                              <p>
                                {p.status} · {p.source || "Source unknown"} ·{" "}
                                {p.days ?? "Unknown"} days
                              </p>
                            ) : label === "Screening" ? (
                              p.screening.length ? (
                                p.screening.map((a: Row, k: number) => (
                                  <p key={k}>
                                    <b>{a.question}</b>
                                    <br />
                                    {a.answer || "Unanswered"}
                                  </p>
                                ))
                              ) : (
                                "No answers"
                              )
                            ) : p.rounds.length ? (
                              p.rounds.map((r: Row, k: number) => (
                                <article key={k}>
                                  <b>
                                    {r.round} · {r.state}
                                  </b>
                                  {r.summary ? (
                                    <Summary s={r.summary} />
                                  ) : (
                                    <p>
                                      {r.blind
                                        ? "Submit your review first"
                                        : "No panel scores"}
                                    </p>
                                  )}
                                  {r.concerns.map((x: string, n: number) => (
                                    <p key={n}>Concern · {x}</p>
                                  ))}
                                  {r.ratings && (
                                    <p>
                                      Coordinator ratings ·{" "}
                                      {Object.entries(r.ratings)
                                        .map(([k, v]) => k + " " + v + "/5")
                                        .join(", ")}
                                    </p>
                                  )}
                                </article>
                              ))
                            ) : (
                              "No interviews"
                            )}
                          </td>
                        ))}
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
          )}
        </dialog>,
        document.body,
      )}
    </>
  );
}
