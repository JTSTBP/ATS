import { useEffect, useState } from "react";
import axios from "axios";
import { Link } from "react-router-dom";
import { useAuth } from "../../context/AuthProvider";
export const api = import.meta.env.VITE_BACKEND_URL + "/api/pipeline";
export type Rule = {
  question: string;
  type: string;
  required: boolean;
  options?: string[];
};
export const types = ["Text", "Number", "Yes/No", "Choice"];
export function questions(job: any): Rule[] {
  return (job?.screeningQuestions || []).map((q: string, i: number) =>
    job.screeningRules?.[i]?.question === q
      ? job.screeningRules[i]
      : { question: q, required: true, type: "Text" },
  );
}
export function invalid(r: Rule, a: string) {
  const s = String(a ?? "").trim();
  return !s
    ? r.required
    : (r.type === "Number" && !Number.isFinite(Number(s))) ||
        (r.type === "Choice" && !r.options?.includes(s)) ||
        (r.type === "Yes/No" && !["Yes", "No"].includes(s));
}
export function AnswerFields({
  rules,
  values,
  change,
  guide,
  disabled = false,
  partial = false,
}: {
  rules: Rule[];
  values: string[];
  change: (i: number, a: string) => void;
  guide?: string[];
  disabled?: boolean;
  partial?: boolean;
}) {
  return (
    <div className="space-y-3">
      {rules.map((r, i) => {
        const opts = r.type === "Yes/No" ? ["Yes", "No"] : r.options || [];
        const props = {
          disabled,
          required: r.required && !partial,
          value: values[i] || "",
          className:
            "block rounded-lg bg-white text-slate-800 border border-slate-300 w-full p-2 mt-1 text-sm",
          onChange: (e: any) => change(i, e.target.value),
        };
        return (
          <label className="block text-sm font-medium" key={i}>
            {r.question} {r.required ? "*" : "(optional)"}
            {["Choice", "Yes/No"].includes(r.type) ? (
              <select {...props}>
                <option value="">Choose an answer</option>
                {opts.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            ) : r.type === "Number" ? (
              <input type="number" step="any" {...props} />
            ) : (
              <textarea maxLength={1500} rows={2} {...props} />
            )}
            {guide?.[i] && (
              <small className="text-blue-700">
                Reviewer guidance · {guide[i]}
              </small>
            )}
          </label>
        );
      })}
    </div>
  );
}
export function ScreeningEditor({
  data,
  change,
}: {
  data: any;
  change: (patch: any) => void;
}) {
  const [templates, setTemplates] = useState<any[]>([]),
    [name, setName] = useState(""),
    [notice, setNotice] = useState(""),
    [limits, setLimits] = useState<any>({});
  const rows = questions(data),
    guide = data.reviewGuide || [];
  const load = () =>
    axios
      .get(api + "/templates")
      .then((r) => setTemplates(r.data))
      .catch(() => setNotice("Templates unavailable"));
  useEffect(() => {
    void load();
    axios
      .get(api + "/calendar")
      .then((r) => setLimits(r.data.limits))
      .catch(() => setNotice("Could not load escalation timings"));
  }, []);
  function replace(r: Rule[], g: string[]) {
    change({
      screeningQuestions: r.map((x) => x.question),
      screeningRules: r,
      reviewGuide: g,
    });
  }
  function patch(i: number, p: Partial<Rule>) {
    replace(
      rows.map((r, j) => (i === j ? { ...r, ...p } : r)),
      guide,
    );
  }
  const style =
    "rounded-lg border border-slate-300 p-2 text-sm bg-white w-full";
  return (
    <section className="grid gap-3 text-sm">
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          Priority
          <select
            className={style}
            value={data.priority || "Medium"}
            onChange={(e) => change({ priority: e.target.value })}
          >
            {["Low", "Medium", "High", "Critical"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          Expected closure
          <input
            className={style}
            type="date"
            value={data.closureDate?.slice(0, 10) || ""}
            onChange={(e) => change({ closureDate: e.target.value || null })}
          />
        </label>
      </div>
      <label>
        Screening guidelines for recruiters
        <textarea
          className={style}
          value={data.screeningGuidelines || ""}
          onChange={(e) => change({ screeningGuidelines: e.target.value })}
        />
      </label>
      <label>
        Use existing template
        <select
          className={style}
          value=""
          onChange={(e) => {
            const t = templates.find((x) => x._id === e.target.value);
            if (
              t &&
              (!rows.length ||
                confirm("Replace these questions with the selected template?"))
            )
              replace(
                t.rules?.length
                  ? t.rules
                  : questions({ screeningQuestions: t.questions }),
                t.guide || [],
              );
          }}
        >
          <option value="" disabled>
            Choose template
          </option>
          {templates.map((t) => (
            <option key={t._id} value={t._id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      {rows.map((r, i) => (
        <div className="bg-slate-50 border rounded-xl p-3 space-y-2" key={i}>
          <div className="flex gap-2">
            <input
              className={style}
              aria-label={"Question " + (i + 1)}
              placeholder="Screening question"
              maxLength={300}
              value={r.question}
              onChange={(e) => patch(i, { question: e.target.value })}
            />
            <button
              type="button"
              className="text-red-700"
              onClick={() =>
                replace(
                  rows.filter((_, j) => j !== i),
                  rows.flatMap((_, j) => (j === i ? [] : [guide[j] || ""])),
                )
              }
            >
              Remove
            </button>
          </div>
          <div className="flex gap-4">
            <select
              aria-label="Answer type"
              className={style}
              value={r.type}
              onChange={(e) => patch(i, { type: e.target.value })}
            >
              {types.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
            <label className="flex gap-2 items-center">
              <input
                type="checkbox"
                checked={r.required}
                onChange={(e) => patch(i, { required: e.target.checked })}
              />
              Mandatory
            </label>
          </div>
          {r.type === "Choice" && (
            <input
              className={style}
              placeholder="Options separated by commas"
              value={r.options?.join(",") || ""}
              onChange={(e) =>
                patch(i, {
                  options: e.target.value.split(",").map((s) => s.trimStart()),
                })
              }
            />
          )}
          <input
            className={style}
            value={guide[i] || ""}
            placeholder="Expected answer · reviewers only"
            onChange={(e) => {
              const g = [...guide];
              g[i] = e.target.value;
              change({ reviewGuide: g });
            }}
          />
        </div>
      ))}
      <button
        type="button"
        className="text-blue-700 font-semibold"
        disabled={rows.length >= 30}
        onClick={() =>
          replace(
            [...rows, { question: "", type: "Text", required: true }],
            guide,
          )
        }
      >
        + Add question
      </button>
      <div className="flex gap-3">
        <input
          className={style}
          placeholder="Template name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button
          className="shrink-0 text-blue-700"
          type="button"
          disabled={!name.trim() || !!questionError(data) || !rows.length}
          onClick={async () => {
            try {
              await axios.post(api + "/templates", {
                name,
                rules: rows,
                guide,
              });
              await load();
              setNotice("Template saved");
            } catch {
              setNotice("Unable to save template");
            }
          }}
        >
          Save as template
        </button>
      </div>
      {notice && <p role="status">{notice}</p>}
      <details>
        <summary className="cursor-pointer font-semibold">
          Escalation timings · working hours
        </summary>
        <p>
          First reminder / manager / admin. Leave unchanged to inherit company
          settings.
        </p>
        {Object.keys(limits).map((k) => (
          <div key={k} className="grid grid-cols-5 items-center gap-2 my-2">
            <span className="col-span-2">{k}</span>
            {limits[k].map((n: number, i: number) => (
              <input
                className={style}
                aria-label={k + " threshold " + (i + 1)}
                type="number"
                min="1"
                key={i}
                value={data.escalationHours?.[k]?.[i] ?? n}
                onChange={(e) => {
                  const a = [...(data.escalationHours?.[k] || limits[k])];
                  a[i] = Number(e.target.value);
                  change({
                    escalationHours: { ...data.escalationHours, [k]: a },
                  });
                }}
              />
            ))}
          </div>
        ))}
        <button type="button" onClick={() => change({ escalationHours: null })}>
          Reset to company defaults
        </button>
      </details>
    </section>
  );
}
export function questionError(data: any) {
  const r = questions(data);
  if (
    r.some((q) => !q.question.trim()) ||
    new Set(r.map((q) => q.question.trim().toLowerCase())).size !== r.length
  )
    return "Use a unique question on each row.";
  if (
    r.some(
      (q) =>
        q.type === "Choice" &&
        (!q.options ||
          q.options.length < 2 ||
          q.options.some((x) => !x.trim())),
    )
  )
    return "Add at least two choices per multiple-choice question.";
  return "";
}
export function RequirementSummary({ id }: { id: string }) {
  const { user } = useAuth();
  const [info, setInfo] = useState<any>();
  useEffect(() => {
    const c = new AbortController();
    setInfo(undefined);
    axios
      .get(api + "/requirement/" + id, { signal: c.signal })
      .then((r) => setInfo(r.data))
      .catch(() => {});
    return () => c.abort();
  }, [id]);
  if (!info) return null;
  const { job, counts, rules } = info;
  const age = Math.max(
    0,
    Math.floor((Date.now() - Date.parse(job.createdAt)) / 86400000),
  );
  const left = job.closureDate
    ? Math.ceil((Date.parse(job.closureDate) - Date.now()) / 86400000)
    : 30 - age;
  const n = (s: string) => counts.find((c: any) => c._id === s)?.count || 0;
  const remaining = Math.max(0, job.noOfPositions - n("Joined"));
  return (
    <section className="my-3 rounded-xl bg-white border p-4 text-sm space-y-2">
      <strong>
        {job.priority || "Medium"} priority · {age} days open · {remaining}{" "}
        remaining
      </strong>
      <p
        className={
          left < 0
            ? "text-red-700"
            : left <= 5
              ? "text-amber-700"
              : "text-green-700"
        }
      >
        {job.status !== "Open"
          ? job.status
          : !remaining
            ? "Filled"
            : left < 0
              ? "Past deadline"
              : left <= 5
                ? "At risk"
                : "On track"}{" "}
        ·{" "}
        {job.closureDate
          ? "Target " + job.closureDate.slice(0, 10)
          : "30-day target"}
      </p>
      <div className="flex gap-2 flex-wrap">
        {[
          "",
          "Shortlisted",
          "Profile Shared",
          "Interviewed",
          "Selected",
          "Joined",
        ].map((s) => (
          <Link
            key={s}
            className="bg-blue-50 text-blue-800 px-2 py-1 rounded"
            to={
              "/" +
              user?.designation +
              "/candidates?view=board&job=" +
              id +
              "&column=" +
              encodeURIComponent(s)
            }
          >
            {s || "Uploaded"}{" "}
            {s
              ? n(s)
              : counts.reduce((sum: number, c: any) => sum + c.count, 0)}
          </Link>
        ))}
      </div>
      <p>{job.screeningGuidelines}</p>
      {rules.length > 0 && (
        <details>
          <summary>Screening criteria ({rules.length})</summary>
          {rules.map((r: Rule, i: number) => (
            <p key={i}>
              {r.question} {r.required ? "*" : ""} {job.reviewGuide?.[i]}
            </p>
          ))}
        </details>
      )}
    </section>
  );
}
export function SourceScreen({
  candidate,
  refresh,
}: {
  candidate: any;
  refresh: () => void;
}) {
  const [data, setData] = useState<any>(),
    [error, setError] = useState(""),
    [tags, setTags] = useState("");
  const [values, setValues] = useState<string[]>([]);
  const url =
    import.meta.env.VITE_BACKEND_URL +
    "/api/recruiter/follow-ups/candidates/" +
    candidate._id +
    "/screening";
  return (
    <div
      className="text-xs whitespace-normal"
      onClick={(e) => e.stopPropagation()}
    >
      <button
        className="text-blue-700 underline"
        onClick={async () => {
          if (data) {
            setData(null);
            return;
          }
          try {
            const { data: d } = await axios.get(url);
            setData(d);
            setTags(d.tags.join(", "));
            setValues(
              d.questions.map(
                (q: Rule) =>
                  d.answers.find((a: any) => a.question === q.question)
                    ?.answer || "",
              ),
            );
            setError("");
          } catch {
            setError("Could not load questions");
          }
        }}
      >
        Screening & tags
      </button>
      <p>{candidate.pipelineTags?.join(" · ")}</p>
      {data && (
        <div className="min-w-52 py-2 space-y-2">
          <p>
            {
              data.questions.filter(
                (q: Rule, i: number) => !invalid(q, values[i]),
              ).length
            }{" "}
            / {values.length} complete
          </p>
          <AnswerFields
            rules={data.questions}
            values={values}
            partial
            change={(i, v) =>
              setValues(values.map((a, j) => (i === j ? v : a)))
            }
          />
          <input
            className="rounded border w-full p-2"
            placeholder="Tags separated by commas"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
          />
          <button
            className="text-blue-700 font-bold"
            onClick={async () => {
              try {
                await axios.patch(url, {
                  answers: data.questions.map((q: Rule, i: number) => ({
                    question: q.question,
                    answer: values[i],
                  })),
                  tags: tags
                    .split(",")
                    .map((t) => t.trim())
                    .filter(Boolean),
                });
                setData(null);
                setError("");
                refresh();
              } catch {
                setError("Unable to save. Refresh and check answers.");
              }
            }}
          >
            Save screening
          </button>
        </div>
      )}
      {error}
    </div>
  );
}
