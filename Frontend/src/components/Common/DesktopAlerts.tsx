import { useCallback, useEffect, useRef, useState } from "react";
import logo from "../../images/logo.png";

type Kind = "workflow" | "interview" | "planner" | "reply";
type AlertEvent = { category: Kind; key: string };
const names: Record<Kind, string> = {
  workflow: "Recruitment",
  interview: "Interviews",
  planner: "Work planner",
  reply: "Email replies",
};
const supported = () =>
  window.isSecureContext &&
  "Notification" in window &&
  typeof Notification.requestPermission === "function";
const permission = () =>
  supported() ? Notification.permission : "unsupported";
function preference(key: string) {
  try {
    return localStorage.getItem(key) === "on";
  } catch {
    return false;
  }
}
function sameAccount(id: string) {
  try {
    return (
      !!id &&
      !!localStorage.getItem("token") &&
      JSON.parse(localStorage.getItem("user") || "null")?._id === id
    );
  } catch {
    return false;
  }
}

export function useDesktopAlerts(
  id: string,
  recruiter: boolean,
  open: (channel: "alerts" | "replies") => void,
) {
  const key = "jt.desktop.v1." + id;
  const [enabled, setEnabled] = useState(() => preference(key));
  const [access, setAccess] = useState(permission);
  const [message, say] = useState("");
  const [asking, setAsking] = useState(false);
  const active = enabled && access === "granted";
  const navigate = useRef(open);
  navigate.current = open;
  const shown = useRef(new Set<Notification>());
  const alive = useRef(false);
  const closeAll = useCallback(() => {
    shown.current.forEach((n) => n.close());
    shown.current.clear();
  }, []);
  useEffect(() => {
    alive.current = true;
    const sync = () => {
      setAccess(permission());
      const on = preference(key) && sameAccount(id);
      setEnabled(on);
      if (!on || permission() !== "granted") closeAll();
    };
    sync();
    const storage = (e: StorageEvent) => {
      if (!e.key || [key, "user", "token"].includes(e.key)) sync();
    };
    window.addEventListener("storage", storage);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      alive.current = false;
      closeAll();
      window.removeEventListener("storage", storage);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [key, id, closeAll]);

  const show = useCallback(
    (body: string, channel: "alerts" | "replies" | "test") => {
      const n = new Notification("Jobs Territory ATS", {
        body,
        icon: logo,
        tag: key + "." + channel,
      });
      shown.current.add(n);
      n.onclose = () => shown.current.delete(n);
      n.onerror = () => {
        if (alive.current)
          say(
            "Could not show the alert. Check browser and system notification settings.",
          );
      };
      n.onclick = () => {
        n.close();
        if (!alive.current || !sameAccount(id) || !preference(key)) return;
        window.focus();
        if (channel !== "test") navigate.current(channel);
      };
    },
    [key, id],
  );

  const deliver = useCallback(
    (channel: "alerts" | "replies", items: AlertEvent[]) => {
      if (!active || !Array.isArray(items)) return;
      const cache = key + "." + channel;
      const update = () => {
        if (
          !alive.current ||
          !sameAccount(id) ||
          !preference(key) ||
          permission() !== "granted"
        )
          return;
        const now = Date.now();
        const raw = localStorage.getItem(cache);
        const seen: Record<string, number> = raw ? JSON.parse(raw) : {};
        const counts = new Map<Kind, number>();
        for (const item of items) {
          if (
            !item?.key ||
            !Object.prototype.hasOwnProperty.call(names, item.category)
          )
            continue;
          const k = item.category + "." + item.key;
          if (!seen[k])
            counts.set(item.category, (counts.get(item.category) || 0) + 1);
          seen[k] = now;
        }
        // Keep recent fingerprints across reloads and temporary outages.
        for (const k of Object.keys(seen))
          if (now - seen[k] > 7 * 86400000) delete seen[k];
        localStorage.setItem(cache, JSON.stringify(seen));
        if (raw !== null && counts.size) {
          const summary = Array.from(
            counts,
            ([kind, n]) => names[kind] + " (" + n + ")",
          ).join(" · ");
          show(summary + " — open to review", channel);
        }
      };
      const run = async () => {
        try {
          if (navigator.locks) await navigator.locks.request(cache, update);
          else update();
        } catch {
          say(
            "Desktop alerts unavailable. Check browser permissions and site storage.",
          );
        }
      };
      void run();
    },
    [key, id, active, show],
  );

  async function toggle() {
    say("");
    setAsking(true);
    try {
      if (active) {
        localStorage.removeItem(key);
        closeAll();
        setEnabled(false);
        return;
      }
      const result =
        permission() === "default"
          ? await Notification.requestPermission()
          : permission();
      if (!alive.current || !sameAccount(id)) return;
      setAccess(result);
      if (result !== "granted") {
        if (result === "default")
          say("Permission was not granted. You can try again.");
        return;
      }
      localStorage.removeItem(key + ".alerts");
      localStorage.removeItem(key + ".replies");
      localStorage.setItem(key, "on");
      setEnabled(true);
      say(
        "Enabled. Current items stay in the bell. Only new items will trigger desktop alerts.",
      );
    } catch {
      say(
        "Unable to change desktop alerts. Check browser permissions and site storage.",
      );
    } finally {
      setAsking(false);
    }
  }
  const description =
    access === "unsupported"
      ? "Use a supported desktop browser on HTTPS or localhost."
      : access === "denied"
        ? "Blocked. Allow notifications in your browser’s site settings, then return to the ATS."
        : "New tasks, escalations and interviews" +
          (recruiter ? ", plus email replies" : "") +
          ". Keep an ATS tab open. No candidate details are displayed.";
  const controls = (
    <section
      aria-label="Desktop notifications"
      className="border-b border-slate-200 p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-slate-900">
          Desktop notifications
        </h4>
        {access !== "unsupported" && access !== "denied" && (
          <button
            type="button"
            role="switch"
            aria-label="Desktop notifications"
            aria-checked={active}
            disabled={asking}
            onClick={() => void toggle()}
            className={
              "rounded-full px-3 py-1.5 text-xs font-semibold " +
              (active ? "bg-blue-700 text-white" : "bg-slate-100 text-blue-800")
            }
          >
            {asking ? "Waiting…" : active ? "On" : "Enable"}
          </button>
        )}
      </div>
      <p className="mt-1 text-xs leading-5 text-slate-600">{description}</p>
      {active && (
        <button
          type="button"
          className="mt-2 text-xs font-semibold text-blue-700 underline"
          onClick={() => {
            try {
              say("");
              show("Test notification · Desktop alerts are enabled.", "test");
            } catch {
              say(
                "Unable to show a test. Check your system notification settings.",
              );
            }
          }}
        >
          Send test notification
        </button>
      )}
      {message && (
        <p role="status" className="mt-1 text-xs text-slate-700">
          {message}
        </p>
      )}
    </section>
  );
  return { active, deliver, controls };
}
