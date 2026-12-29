import axios from "axios";
import { useState, useEffect } from "react";
import "./Workflow.css";
const base = import.meta.env.VITE_BACKEND_URL + "/api/recovery";
type Row = {
  _id: string;
  label: string;
  jobTitle: string;
  field: string;
  at: string;
  by: string;
  reason: string;
  action: string;
  target: string;
};
type Data = {
  rows?: Row[];
  days: number;
  more?: boolean;
  configured?: boolean;
  running?: boolean;
  daily?: boolean;
  last?: string;
  files?: string[];
};
const views = {
  records: "Deleted profiles",
  versions: "Previous versions",
  review: "Retention review",
  audit: "Recovery history",
};
export default function Recovery({ settings = false }: { settings?: boolean }) {
  const [kind, K] = useState("candidate"),
    [view, V] = useState("records"),
    [page, P] = useState(0),
    [search, S] = useState(""),
    [data, D] = useState<Data>(),
    [error, E] = useState(""),
    [busy, B] = useState(false),
    [tick, T] = useState(0),
    [notice, N] = useState("");
  const refresh = () => T((n) => n + 1);
  useEffect(() => {
    const ctrl = new AbortController();
    D(undefined);
    E("");
    const timer = setTimeout(
      () =>
        axios
          .get(base + (settings ? "/settings" : "/list"), {
            signal: ctrl.signal,
            params: { kind, view, page, search },
          })
          .then((r) => {
            if (!ctrl.signal.aborted) D(r.data);
          })
          .catch((e) => {
            if (!ctrl.signal.aborted)
              E(e.response?.data?.message || "Unable to load recovery data.");
          }),
      200,
    );
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [settings, kind, view, page, search, tick]);
  useEffect(() => {
    if (data?.running) {
      const timer = setTimeout(refresh, 5000);
      return () => clearTimeout(timer);
    }
  }, [data]);
  async function post(path: string, body: object) {
    B(true);
    N("");
    E("");
    try {
      const { data: r } = await axios.post(base + path, body);
      N(
        path === "/verify"
          ? "Verified " + r.documents + " documents and " + r.files + " files."
          : path === "/backup"
            ? "Backup requested. Check the result below."
            : "Saved.",
      );
      window.dispatchEvent(new Event("pipeline-change"));
      refresh();
    } catch (e) {
      E(
        (axios.isAxiosError(e) && e.response?.data?.message) ||
          "Action failed. Refresh to check its status.",
      );
    } finally {
      B(false);
    }
  }
  function change(row: Row, purge = false) {
    const reason = window.prompt(
      (purge
        ? "Permanently erase this recovery copy only"
        : row.field === "record"
          ? "Restore this profile without restarting outreach"
          : "Replace the current " + row.field + " with this version") +
        " for " +
        row.label +
        "? Enter a reason.",
    );
    if (!reason?.trim()) return;
    if (
      purge &&
      window.prompt("This cannot be undone. Type PURGE to continue.") !==
        "PURGE"
    )
      return;
    void post("/" + kind + "/" + row._id + (purge ? "/purge" : "/restore"), {
      reason,
      confirm: purge ? "PURGE" : undefined,
    });
  }
  return (
    <section className="wf-box mb-5">
      <div className="wf-row">
        <h2 className="font-bold">
          {settings ? "Data protection and recovery" : "Candidate recovery"}
        </h2>
        <button disabled={busy} onClick={refresh}>
          Refresh
        </button>
      </div>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {!settings && (
        <div className="wf-row">
          <select
            aria-label="Candidate collection"
            value={kind}
            onChange={(e) => {
              K(e.target.value);
              P(0);
              N("");
            }}
          >
            <option value="candidate">Candidates</option>
            <option value="source">Candidate sourcing</option>
          </select>
          {Object.entries(views).map(([k, v]) => (
            <button
              key={k}
              aria-pressed={view === k}
              className={view === k ? "font-bold underline" : ""}
              onClick={() => {
                V(k);
                P(0);
                S("");
                N("");
              }}
            >
              {v}
            </button>
          ))}
          <input
            placeholder={
              view === "audit"
                ? "Search by staff name"
                : "Search candidate name"
            }
            value={search}
            onChange={(e) => {
              S(e.target.value);
              P(0);
            }}
          />
        </div>
      )}
      {!data ? (
        !error && <p>Loading…</p>
      ) : settings ? (
        <div className="space-y-3">
          <p>
            Recover profiles and earlier versions under Candidates → Recovery.
            Copies stay until you manually erase them. Set 0 to disable erasure.
          </p>
          <form
            className="wf-row"
            onSubmit={(e) => {
              e.preventDefault();
              void post("/settings", {
                days: Number(new FormData(e.currentTarget).get("days")),
              });
            }}
          >
            <label>
              Minimum days before erasure{" "}
              <input
                name="days"
                required
                type="number"
                min={0}
                max={3650}
                defaultValue={data.days}
              />
            </label>
            <button disabled={busy}>Save retention</button>
          </form>
          <h3 className="font-semibold">Encrypted backups</h3>
          <p>
            {!data.configured
              ? "Disabled. Configure a private backup directory and encryption key on the server."
              : data.running
                ? "Backup in progress…"
                : data.daily
                  ? "Daily backups enabled"
                  : "Manual backups only"}
          </p>
          <p>
            Cloud files require configured storage access. Restore to an
            isolated system using the recovery guide.
          </p>
          <button
            disabled={busy || !data.configured || data.running}
            onClick={() => post("/backup", {})}
          >
            Back up now
          </button>
          <p>{data.last}</p>
          {data.files?.map((name) => (
            <div key={name} className="wf-row">
              {name}
              <button disabled={busy} onClick={() => post("/verify", { name })}>
                Verify
              </button>
            </div>
          ))}
        </div>
      ) : (
        <>
          {view === "review" && (
            <p>
              {data.days
                ? "Copies at least " +
                  data.days +
                  " days old. Erasing a copy leaves files, history and backups intact."
                : "Erasure is disabled in report and alert settings."}
            </p>
          )}
          {!data.rows?.length ? (
            <p>No matching entries.</p>
          ) : (
            <div className="wf-scroll">
              <table>
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Staff</th>
                    <th>{view === "audit" ? "Record ID" : "Candidate"}</th>
                    <th>Details</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r) => (
                    <tr key={r._id}>
                      <td>{new Date(r.at).toLocaleString()}</td>
                      <td>{r.by}</td>
                      <td>
                        {r.label || r.target}
                        <br />
                        {r.jobTitle}
                      </td>
                      <td>
                        {r.action || r.field} {r.reason}
                      </td>
                      <td>
                        {view !== "audit" && (
                          <>
                            <button disabled={busy} onClick={() => change(r)}>
                              Restore
                            </button>
                            {view === "review" && (
                              <button
                                disabled={busy}
                                onClick={() => change(r, true)}
                              >
                                Erase copy
                              </button>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="wf-row">
            <button disabled={!page} onClick={() => P(page - 1)}>
              Previous
            </button>
            Page {page + 1}
            <button disabled={!data.more} onClick={() => P(page + 1)}>
              Next
            </button>
          </div>
        </>
      )}
    </section>
  );
}
