import { Suspense, lazy } from "react";
import { Outlet, Link, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthProvider";
import "./Common/Workflow.css";
import {Business,useBusiness} from "./Common/Business"
const Delivery=lazy(()=>import("./Common/Delivery"))
const Interviews=lazy(()=>import("./Common/Interviews").then(m=>({default:m.Interviews})))
const Board = lazy(() => import("./Common/Pipeline"));
const Candidates = lazy(() =>
  import("./Common/CandidateTools").then((m) => ({
    default: m.CandidateTools,
  })),
);
const Operations = lazy(() =>
  import("./Common/WorkflowTools").then((m) => ({ default: m.Operations })),
);
const Recovery = lazy(()=>import("./Common/Recovery"))
const Calendar = lazy(() =>
  import("./Common/WorkflowTools").then((m) => ({
    default: m.CalendarSettings,
  })),
);
export default function PanelOutlet() {
  const { user } = useAuth();
  const { pathname, search } = useLocation();
  const [, role, section, id, child] = pathname.replace(/\/$/, "").split("/");
  const query = new URLSearchParams(search);
  const view = query.get("view") || "list";
  const allowed = ["Admin", "Recruiter", "Mentor", "Manager"].includes(
    user?.designation || "",
  );
  const candidates =
    allowed &&
    ((section === "candidates" && !id) ||
      (section === "jobs" && child === "candidates"));
  const tab = (key: string) => {
    const q = new URLSearchParams();
    if (key !== "list") q.set("view", key);
    if (child === "candidates" && key !== "list") q.set("job", id);
    return pathname + (q.size ? "?" + q : "");
  };
  const {owner}=useBusiness()
  const area=(section||"dashboard").toLowerCase()
  if(!owner&&["finance","statements-upload","return-invoices"].includes(area))return <p>Restricted financial area.</p>
  const reports = allowed && section === "reports";
  return (
    <Suspense
      fallback={
        <div role="status" className="animate-pulse p-5 text-slate-600">
          Loading…
        </div>
      }
    >
      {!section&&<Business/>}
      {area==="users"&&<Business manage/>}
      {allowed&&!id&&["dashboard","jobs","clients","candidates","reports","follow-ups","users"].includes(area)&&<Delivery key={area+view} area={area} late={view==="late"}/>}
      {allowed && !section && <><Interviews mode="dashboard"/><Operations mode="dashboard" /></>}
      {role === "Admin" &&
        user?.designation === "Admin" &&
        section === "ceo-daily-report-settings" && <>{owner&&<Recovery settings/>}<Calendar /></>}
      {reports && (
        <nav className="wf-row mb-4">
          <Link
            aria-current={view !== "workflow" ? "page" : undefined}
            to={pathname}
          >
            Reports
          </Link>
          <Link
            aria-current={view === "workflow" ? "page" : undefined}
            to={tab("workflow")}
          >
            Recruitment analysis
          </Link>
        </nav>
      )}
      {candidates ? (
        <>
          <nav className="wf-row mb-4" aria-label="Candidate views">
            {Object.entries({
              list: "List view",
              board: "Board view", calendar:"Interview calendar",
              late: "Escalations",
              archived: "Archived", ...(owner?{recovery:"Recovery"}:{}),
            }).map(([k, v]) => (
              <Link
                key={k}
                aria-current={view === k ? "page" : undefined}
                to={tab(k)}
              >
                {v}
              </Link>
            ))}
          </nav>
          {view==="recovery"&&owner?<Recovery/>:view==="calendar"?<Interviews key={search} mode="calendar"/>:view === "late" ? (
            <><Interviews mode="late"/><Operations key={search} mode="late" /></>
          ) : view === "board" || view === "archived" ? (
            <Board key={search} />
          ) : (
            <Candidates>
              <Outlet />
            </Candidates>
          )}
        </>
      ) : reports && view === "workflow" ? (
        <><Interviews mode="reports"/><Operations mode="reports" /></>
      ) : (
        <Outlet />
      )}
    </Suspense>
  );
}
