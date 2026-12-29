import { useState } from "react";
import { Link } from "react-router-dom";
import "./AdvancedAnalytics.css";

type Row = Record<string, any>;
type Group = { label: string; rows: Row[] };
const flow = [
  "New",
  "Shortlisted",
  "Profile Shared",
  "Interviewed",
  "Selected",
  "Joined",
];
const title = (s: string) => (s === "New" ? "Uploaded" : s);
const ratio = (n: number, total: number) =>
  total ? Math.round((1000 * n) / total) / 10 : null;
const pct = (n: number | null) => (n === null ? "—" : n + "%");
const days = (ms: number, n: number) =>
  n ? Math.round(ms / 864000 / n) / 100 : null;
function median(values: number[]) {
  if (!values.length) return null;
  values.sort((a, b) => a - b);
  return (
    (values[Math.floor((values.length - 1) / 2)] +
      values[Math.floor(values.length / 2)]) /
    2
  );
}
function outcomes(rows: Row[]) {
  const count = (s: string) =>
    rows.filter((r) => r.analytics.reached.includes(s));
  const selected = count("Selected"),
    joined = count("Joined"),
    dropped = count("Dropped");
  const selections = selected
    .map((r) => r.analytics.selection)
    .filter(Number.isFinite);
  const joins = joined.map((r) => r.analytics.joining).filter(Number.isFinite);
  return {
    selected,
    joined,
    dropped,
    selections,
    joins,
    selectMedian: median(selections),
    joinMedian: median(joins),
  };
}
const dimensions: Record<string, string> = {
  channel: "Source",
  requirement: "Requirement",
  recruiter: "Recruiter",
  mentor: "Mentor",
  client: "Client",
};
function tableData(rows: Row[], key: string) {
  const groups = new Map<string, Group>();
  for (const r of rows) {
    const id = (key === "requirement" ? r.job : r[key]) || "Unknown";
    const label =
      key === "requirement"
        ? [r.requirement, r.client].filter(Boolean).join(" · ")
        : id;
    if (!groups.has(id)) groups.set(id, { label, rows: [] });
    groups.get(id)!.rows.push(r);
  }
  return [...groups.values()]
    .sort((a, b) => b.rows.length - a.rows.length)
    .map((g) => ({ ...g, ...outcomes(g.rows) }));
}
export default function AdvancedAnalytics({
  records,
  base,
}: {
  records: Row[];
  base: string;
}) {
  const [by, setBy] = useState("channel"),
    [detail, setDetail] = useState<Group>(),
    [page, setPage] = useState(0),
    [error, fail] = useState("");
  const rows = records.filter((r) => r.analytics);
  if (!rows.length)
    return (
      <p>
        {records.length
          ? "Analytics data is unavailable. Refresh the report."
          : "No uploads match these filters."}
      </p>
    );
  const total = outcomes(rows);
  const groups = tableData(rows, by);
  const funnel = flow.slice(0, -1).map((s, i) => {
    const reached = rows.filter((r) => r.analytics.reached.includes(s)),
      advanced = reached.filter((r) => r.analytics.advanced.includes(s)),
      skipped = reached.filter((r) => r.analytics.skipped.includes(s));
    return {
      label: title(s) + " → " + flow[i + 1],
      reached,
      advanced,
      skipped,
      rate: ratio(advanced.length, reached.length),
    };
  });
  const stages = [...flow.slice(0, -1), "Hold", "Not responding"].map((s) => {
    const visits = rows.flatMap((r) =>
      r.analytics.visits.filter(([k]: [string]) => k === s),
    );
    const n = visits.reduce((a, v) => a + v[1], 0);
    const open = rows.filter((r) => r.analytics.open === s);
    const ages = open.map((r) => r.analytics.age).filter(Number.isFinite);
    return {
      label: s === "New" ? "New / mentor review" : s,
      n,
      mean: days(
        visits.reduce((a, v) => a + v[2], 0),
        n,
      ),
      open,
      age: days(
        ages.reduce((a, b) => a + b, 0),
        ages.length,
      ),
      dated: ages.length,
    };
  });
  function count(label: string, list: Row[]) {
    return list.length ? (
      <button
        type="button"
        aria-label={label + " · " + list.length}
        onClick={() => {
          setDetail({ label, rows: list });
          setPage(0);
          requestAnimationFrame(() =>
            document
              .getElementById("analytics-detail")
              ?.scrollIntoView({ block: "nearest" }),
          );
        }}
      >
        {list.length}
      </button>
    ) : (
      0
    );
  }
  const headers = [
    dimensions[by],
    "Uploads",
    "Selected",
    "Joined",
    "Dropped",
    "Selection %",
    "Joining %",
    "Median days to selection",
    "Median days to joining",
  ];
  async function exportReport() {
    try {
      const x = await import("xlsx");
      const book = x.utils.book_new();
      const add = (name: string, table: unknown[][]) =>
        x.utils.book_append_sheet(book, x.utils.aoa_to_sheet(table), name);
      add("Outcomes", [
        headers,
        ...groups.map((g) => [
          g.label,
          g.rows.length,
          g.selected.length,
          g.joined.length,
          g.dropped.length,
          ratio(g.selected.length, g.rows.length),
          ratio(g.joined.length, g.rows.length),
          g.selectMedian,
          g.joinMedian,
        ]),
      ]);
      add("Conversions", [
        ["Transition", "Reached", "Advanced", "Skipped", "Conversion %"],
        ...funnel.map((f) => [
          f.label,
          f.reached.length,
          f.advanced.length,
          f.skipped.length,
          f.rate,
        ]),
      ]);
      add("Stage duration", [
        [
          "Stage",
          "Finished visits",
          "Mean days",
          "Open",
          "Open with dates",
          "Mean open days",
        ],
        ...stages.map((s) => [
          s.label,
          s.n,
          s.mean,
          s.open.length,
          s.dated,
          s.age,
        ]),
      ]);
      add("Overall", [
        ["Outcome", "Count", "Dated records", "Median days from upload"],
        ["Uploads", rows.length],
        [
          "Selected",
          total.selected.length,
          total.selections.length,
          total.selectMedian,
        ],
        ["Joined", total.joined.length, total.joins.length, total.joinMedian],
        ["Dropped", total.dropped.length],
      ]);
      x.writeFile(book, "Recruitment analytics.xlsx");
    } catch {
      fail("Export failed. Please retry.");
    }
  }
  return (
    <div className="ats-analysis">
      <div className="wf-row">
        <strong>Hiring outcomes</strong>
        <button onClick={exportReport}>Export analytics to Excel</button>
      </div>
      {error && <p role="alert">{error}</p>}
      <p>
        Dates filter uploads in Indian time. Outcomes include later activity
        through the last refresh. Select a count to review profiles.
      </p>
      <div className="aa-grid">
        <div>
          Uploaded<b>{count("Uploads", rows)}</b>Candidate records
        </div>
        <div>
          Selected<b>{count("Selections", total.selected)}</b>
          {pct(ratio(total.selected.length, rows.length))} of uploads
        </div>
        <div>
          Joined<b>{count("Joinings", total.joined)}</b>
          {pct(ratio(total.joined.length, rows.length))} of uploads
        </div>
        <div>
          Median days to selection<b>{total.selectMedian ?? "—"}</b>
          {total.selections.length} dated selections
        </div>
        <div>
          Median days to joining<b>{total.joinMedian ?? "—"}</b>
          {total.joins.length} dated joinings
        </div>
      </div>
      <h3>Stage conversion</h3>
      <p>
        Advanced counts records that reached the next stage later in the same
        hiring cycle. Skipped means a later stage was recorded without that next
        step. Pending and rejected records stay in the denominator.
      </p>
      <div className="wf-scroll">
        <table>
          <thead>
            <tr>
              <th>Transition</th>
              <th>Reached</th>
              <th>Advanced</th>
              <th>Skipped</th>
              <th>Conversion</th>
            </tr>
          </thead>
          <tbody>
            {funnel.map((f) => (
              <tr key={f.label}>
                <td>{f.label}</td>
                <td>{count(f.label + " reached", f.reached)}</td>
                <td>{count(f.label + " advanced", f.advanced)}</td>
                <td>{count(f.label + " skipped", f.skipped)}</td>
                <td>
                  <div className="aa-rate">
                    <progress
                      max={100}
                      value={f.rate ?? 0}
                      aria-label={f.label}
                    />
                    {pct(f.rate)}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3>Time in stage</h3>
      <p>
        Each completed visit counts, including returns. Open visits on active
        requirements are measured separately. Missing timestamps are excluded.
        Durations use elapsed days.
      </p>
      <div className="wf-scroll">
        <table>
          <thead>
            <tr>
              <th>Stage</th>
              <th>Completed visits</th>
              <th>Average days</th>
              <th>Open now</th>
              <th>Open with dates</th>
              <th>Average open days</th>
            </tr>
          </thead>
          <tbody>
            {stages.map((s) => (
              <tr key={s.label}>
                <td>{s.label}</td>
                <td>{s.n}</td>
                <td>{s.mean ?? "—"}</td>
                <td>{count("Open · " + s.label, s.open)}</td>
                <td>{s.dated}</td>
                <td>{s.age ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="wf-row">
        <strong>Outcomes by {dimensions[by].toLowerCase()}</strong>
        <select
          aria-label="Group outcomes by"
          value={by}
          onChange={(e) => {
            setBy(e.target.value);
            setDetail(undefined);
          }}
        >
          {Object.entries(dimensions).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      <p>
        Each candidate record counts once per recorded outcome. A selection can
        also result in a joining or dropout. Both rates use uploads. Medians use
        calendar days from upload in India.
      </p>
      <div className="wf-scroll">
        <table>
          <thead>
            <tr>
              {headers.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((g, i) => (
              <tr key={i}>
                <td>{g.label}</td>
                <td>{count(g.label + " uploads", g.rows)}</td>
                <td>{count(g.label + " selected", g.selected)}</td>
                <td>{count(g.label + " joined", g.joined)}</td>
                <td>{count(g.label + " dropped", g.dropped)}</td>
                <td>{pct(ratio(g.selected.length, g.rows.length))}</td>
                <td>{pct(ratio(g.joined.length, g.rows.length))}</td>
                <td>{g.selectMedian ?? "—"}</td>
                <td>{g.joinMedian ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {detail && (
        <section id="analytics-detail">
          <div className="wf-row">
            <strong>
              {detail.label} · {detail.rows.length}
            </strong>
            <button onClick={() => setDetail(undefined)}>Close</button>
          </div>
          <div className="wf-scroll">
            <table>
              <thead>
                <tr>
                  <th>Candidate</th>
                  <th>Requirement</th>
                  <th>Recruiter</th>
                  <th>Source</th>
                  <th>Current stage</th>
                </tr>
              </thead>
              <tbody>
                {detail.rows.slice(page * 25, page * 25 + 25).map((r) => (
                  <tr key={r.candidate}>
                    <td>
                      <Link
                        to={
                          base +
                          "/candidates?view=" +
                          (r.archived ? "archived" : "board") +
                          "&job=" +
                          r.job +
                          "&focus=" +
                          r.candidate
                        }
                      >
                        {r.name || "Open profile"}
                      </Link>
                    </td>
                    <td>{r.requirement}</td>
                    <td>{r.recruiter}</td>
                    <td>{r.channel}</td>
                    <td>{r.stage}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {detail.rows.length > 25 && (
            <div className="wf-row">
              <button disabled={!page} onClick={() => setPage(page - 1)}>
                Previous
              </button>
              Page {page + 1}
              <button
                disabled={25 * (page + 1) >= detail.rows.length}
                onClick={() => setPage(page + 1)}
              >
                Next
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
