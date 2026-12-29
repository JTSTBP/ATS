import { useEffect, useState } from "react";
import "./Interviews.css";
export const when = (x: any) =>
  x
    ? new Date(x).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        dateStyle: "medium",
        timeStyle: "short",
      }) + " IST"
    : "Unscheduled";
export function calendarLinks(r: any) {
  if (!r.start || !["Confirmed", "Scheduled"].includes(r.state)) return null;
  const stamp = (d: number) =>
    new Date(d).toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
  const start = Date.parse(r.start),
    end = start + r.duration * 60000;
  const title = "Interview · " + r.round;
  const safe = (s: string) =>
    String(s || "")
      .replace(/([\\,;])/g, "\\$1")
      .replace(/[\r\n]+/g, "\\n");
  const data = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Jobs Territory//Interview//EN",
    "BEGIN:VEVENT",
    "UID:" + (r._id || start) + "@jobsterritory.co.in",
    "DTSTAMP:" + stamp(Date.now()),
    "DTSTART:" + stamp(start),
    "DTEND:" + stamp(end),
    "SUMMARY:" + safe(title),
    "LOCATION:" + safe(r.venue),
    "DESCRIPTION:" + safe(r.prep),
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "DESCRIPTION:Interview reminder",
    "TRIGGER:-PT30M",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
  return (
    <div className="iv-bar">
      <a
        download="interview.ics"
        href={"data:text/calendar;charset=utf-8," + encodeURIComponent(data)}
      >
        Download calendar invite
      </a>
      <a
        target="_blank"
        rel="noreferrer"
        href={
          "https://calendar.google.com/calendar/render?" +
          new URLSearchParams({
            action: "TEMPLATE",
            text: title,
            dates: stamp(start) + "/" + stamp(end),
            location: r.venue || "",
          })
        }
      >
        Google Calendar
      </a>
      <a
        target="_blank"
        rel="noreferrer"
        href={
          "https://outlook.office.com/calendar/0/deeplink/compose?" +
          new URLSearchParams({
            subject: title,
            startdt: new Date(start).toISOString(),
            enddt: new Date(end).toISOString(),
            location: r.venue || "",
          })
        }
      >
        Outlook
      </a>
    </div>
  );
}
export default function Invite() {
  const [r, set] = useState<any>(),
    [error, fail] = useState(""),
    [time, pick] = useState(""),
    [reason, type] = useState(""),
    [busy, wait] = useState(false);
  async function act(action?: string) {
    wait(true);
    fail("");
    try {
      const res = await fetch(
        import.meta.env.VITE_BACKEND_URL + "/api/pipeline/rsvp",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            time,
            reason,
            token: location.hash.slice(1),
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw Error(data.message);
      set(data);
      pick(data.options.length === 1 ? data.options[0] : "");
    } catch (e: any) {
      fail(e.message);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void act();
  }, []);
  return (
    <main className="iv iv-public">
      <section>
        <small>JOBS TERRITORY / INTERVIEWS</small>
        <h1>{r?.round || "Interview invitation"}</h1>
        {error && <p role="alert">{error}</p>}
        {r && (
          <>
            <p>
              {r.mode} · {r.duration} min · <b>{r.state}</b>
            </p>
            {r.state === "Withdrawn" || r.state === "Reschedule" ? (
              <p>
                {r.state === "Withdrawn"
                  ? "Your withdrawal was recorded."
                  : "Your request was sent to the recruiting team."}
              </p>
            ) : (
              <>
                {r.prep && <p>{r.prep}</p>}
                {r.venue && (
                  <p>
                    {/^https:\/\//i.test(r.venue) ? (
                      <a href={r.venue} rel="noreferrer" target="_blank">
                        Join meeting
                      </a>
                    ) : (
                      r.venue
                    )}
                  </p>
                )}
                {r.state === "Confirmed" ? (
                  <h2>{when(r.start)}</h2>
                ) : (
                  <>
                    {r.options.map((x: string) => (
                      <label key={x}>
                        <input
                          type="radio"
                          checked={time === x}
                          onChange={() => pick(x)}
                        />{" "}
                        {when(x)}
                      </label>
                    ))}
                    <button
                      className="primary"
                      disabled={busy || !time}
                      onClick={() => act("Confirm")}
                    >
                      Confirm interview
                    </button>
                  </>
                )}
                {calendarLinks(r)}
                <details>
                  <summary>Can’t attend?</summary>
                  <label>
                    Reason
                    <input
                      value={reason}
                      onChange={(e) => type(e.target.value)}
                    />
                  </label>
                  <div className="iv-bar">
                    <button
                      disabled={busy || !reason.trim()}
                      onClick={() => act("Reschedule")}
                    >
                      Request another time
                    </button>
                    <button
                      disabled={busy || !reason.trim()}
                      onClick={() =>
                        confirm("Withdraw from this interview?") &&
                        act("Withdrawn")
                      }
                    >
                      Withdraw
                    </button>
                  </div>
                </details>
              </>
            )}
          </>
        )}
      </section>
    </main>
  );
}
