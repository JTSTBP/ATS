import {
  useState,
  useEffect,
  createContext,
  useContext,
  type ReactNode,
} from "react";
import axios from "axios";
import { useAuth } from "../../context/AuthProvider";
const url = import.meta.env.VITE_BACKEND_URL + "/api/business";
type Row = Record<string, any>;
const Access = createContext({ owner: false, read: false });
export const useBusiness = () => useContext(Access);
export function BusinessProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [access, set] = useState({ owner: false, read: false });
  useEffect(() => {
    let active = true;
    async function check() {
      try {
        const { data } = await axios.get(url + "/access");
        if (active) set(data);
      } catch {
        if (active) set({ owner: false, read: false });
      }
    }
    if (user) void check();
    const t = setInterval(check, 60000);
    window.addEventListener("focus", check);
    return () => {
      active = false;
      clearInterval(t);
      window.removeEventListener("focus", check);
    };
  }, [user]);
  return <Access.Provider value={access}>{children}</Access.Provider>;
}
const money = (n: number) =>
  n.toLocaleString("en-IN", { style: "currency", currency: "INR" });
function Forecast() {
  const [list, set] = useState<Row[]>([]),
    [msg, say] = useState(""),
    [query, find] = useState("");
  async function load() {
    try {
      set((await axios.get(url + "/forecast")).data);
      say("");
    } catch {
      set([]);
      say("Forecast unavailable.");
    }
  }
  useEffect(() => {
    void load();
  }, []);
  async function save(e: React.FormEvent<HTMLFormElement>, id: string) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    try {
      await axios.post(url + "/forecast/" + id, {
        ctc: Number(d.get("ctc")),
        terms: Number(d.get("terms")),
      });
      await load();
    } catch {
      say("Unable to save this estimate. Check CTC and payment terms.");
    }
  }
  const rows = list.filter((x) =>
    [x.candidate, x.job, x.client]
      .join(" ")
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  return (
    <details>
      <summary>Unbilled placement forecast · Super Admin</summary>
      <p>
        All unbilled placements, independent of invoice month. Estimates use
        current client rates and annual CTC. Expected payment dates assume
        invoicing on joining. Missing values are excluded.
      </p>
      <input
        placeholder="Filter client or candidate"
        value={query}
        onChange={(e) => find(e.target.value)}
      />
      <div className="wf-row">
        {["Selected", "Joined", "Dropped"].map((s, i) => (
          <b key={s}>
            {["Expected", "Joined, unbilled", "Potential loss"][i]}{" "}
            {money(
              rows
                .filter((x) => x.status === s)
                .reduce((n, r) => n + (r.amount || 0), 0),
            )}
          </b>
        ))}
        <span>
          {rows.filter((x) => x.amount == null).length} missing estimates
        </span>
      </div>
      {msg && <p role="alert">{msg}</p>}
      <div className="wf-scroll">
        <table>
          <thead>
            <tr>
              <th>Client</th>
              <th>Candidate</th>
              <th>Stage</th>
              <th>Annual CTC (₹) · Terms (days)</th>
              <th>Fee</th>
              <th>Expected payment</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 100).map((r) => (
              <tr key={r.id}>
                <td>
                  {r.client} · {r.job}
                </td>
                <td>{r.candidate}</td>
                <td>{r.status}</td>
                <td>
                  <form onSubmit={(e) => save(e, r.id)}>
                    <input
                      name="ctc"
                      aria-label="Annual CTC"
                      type="number"
                      min={1}
                      required
                      defaultValue={r.ctc}
                    />
                    <input
                      name="terms"
                      aria-label="Payment days"
                      type="number"
                      min={0}
                      max={730}
                      required
                      defaultValue={r.terms ?? 30}
                    />
                    <button>Save</button>
                  </form>
                </td>
                <td>{r.amount == null ? "—" : money(r.amount)}</td>
                <td>
                  {r.expected && r.status !== "Dropped"
                    ? new Date(r.expected).toLocaleDateString("en-IN")
                    : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > 100 && (
        <p>Showing 100 entries. Filter to narrow the list.</p>
      )}
    </details>
  );
}
export function Business({ manage = false }: { manage?: boolean }) {
  const { owner, read } = useBusiness();
  const [rows, set] = useState<Row[]>([]),
    [err, fail] = useState(""),
    [open, toggle] = useState(false),
    [month, pick] = useState(""),
    [group, by] = useState("client"),
    [busy, wait] = useState(false);
  const visible = manage ? owner : read;
  async function load() {
    fail("");
    wait(true);
    try {
      set((await axios.get(url + (manage ? "/grants" : "/revenue"))).data);
    } catch {
      set([]);
      fail("Unable to retrieve business data. Check access and retry.");
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (visible && open) void load();
    else set([]);
  }, [open, visible, manage]);
  if (!visible) return null;
  async function grant(u: Row) {
    if (
      !confirm(
        (u.reader
          ? "Revoke revenue access for "
          : "Allow company-wide revenue viewing for ") +
          u.name +
          " (" +
          u.email +
          ")?",
      )
    )
      return;
    wait(true);
    try {
      await axios.post(url + "/grants/" + u._id, { reader: !u.reader });
      await load();
    } catch {
      fail("Permission change failed.");
      wait(false);
    }
  }
  const invoices = rows.filter(
    (x) =>
      !month ||
      new Date(+new Date(x.date) + 19800000).toISOString().startsWith(month),
  );
  const total = (k: string) => invoices.reduce((n, x) => n + x[k], 0);
  const buckets = new Map<string, number>();
  if (!manage)
    for (const inv of invoices)
      for (const item of inv.items) {
        const k = group === "client" ? inv.client || "Unknown" : item[group];
        buckets.set(k, (buckets.get(k) || 0) + item.amount);
      }
  return (
    <section className="wf-box">
      <button aria-expanded={open} onClick={() => toggle(!open)}>
        {manage
          ? "Super Admin · Revenue permissions"
          : "Revenue & business tracking"}{" "}
        {open ? "−" : "+"}
      </button>
      {open && (
        <>
          {err && <p role="alert">{err}</p>}
          <button disabled={busy} onClick={load}>
            Refresh
          </button>
          {manage ? (
            <>
              <p>
                Only you can grant access. Readers can view company invoice
                totals, receipts and recruiter and team revenue on their
                dashboard. Billing details and financial editing remain
                restricted to you.
              </p>
              <div className="wf-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Account</th>
                      <th>Role</th>
                      <th>Last change</th>
                      <th>Revenue report</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((u) => (
                      <tr key={u._id}>
                        <td>
                          {u.name} · {u.email}
                        </td>
                        <td>{u.designation}</td>
                        <td>
                          {u.events?.at(-1)?.at
                            ? new Date(u.events.at(-1).at).toLocaleString(
                                "en-IN",
                              )
                            : "—"}
                        </td>
                        <td>
                          <button disabled={busy} onClick={() => grant(u)}>
                            {u.reader ? "Revoke access" : "Grant read access"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <>
              <div className="wf-row">
                <label>
                  Invoice month{" "}
                  <input
                    type="month"
                    value={month}
                    onChange={(e) => pick(e.target.value)}
                  />
                </label>
                <button onClick={() => pick("")}>All time</button>
                <b>Billed {money(total("amount"))}</b>
                <b>Payments recorded {money(total("received"))}</b>
                <b>
                  Overdue invoices{" "}
                  {invoices.filter((x) => x.status === "Overdue").length}
                </b>
              </div>
              <p>
                Amounts use invoice line items before tax. Receipts use payment
                entries against these invoices, regardless of payment date.
                Returns and tax adjustments are excluded.
              </p>
              {owner && <Forecast />}
              <select
                aria-label="Group revenue by"
                value={group}
                onChange={(e) => by(e.target.value)}
              >
                <option value="client">Client</option>
                <option value="recruiter">Recruiter</option>
                <option value="mentor">Reporting lead</option>
              </select>
              <div className="wf-scroll">
                <table>
                  <tbody>
                    {[...buckets].map(([k, v]) => (
                      <tr key={k}>
                        <td>{k}</td>
                        <td>{money(v)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
