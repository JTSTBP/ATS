import { useState } from "react";
import axios from "axios";
export const teamsUrl = import.meta.env.VITE_BACKEND_URL + "/api/users/teams";
export type Team = {
  _id: string;
  name: string;
  manager: string;
  mentor: string;
  coordinator: string;
  __v?: number;
};
type Person = {
  _id: string;
  name: string;
  email: string;
  designation: string;
  teamId?: string;
  isDisabled?: boolean;
};
export function RecruitmentTeams({
  teams,
  users,
  refresh,
  error,
}: {
  teams: Team[];
  users: Person[];
  refresh: () => Promise<void>;
  error: string;
}) {
  const [draft, setDraft] = useState<Team>();
  const [members, setMembers] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const name = (id: string) =>
    users.find((u) => u._id === id)?.name || "Unavailable";
  const roster = (id: string) =>
    users.filter((u) => u.designation === "Recruiter" && u.teamId === id);
  function edit(t: Team) {
    setDraft(t);
    setQuery("");
    setMessage("");
    setMembers(t._id ? roster(t._id).map((u) => u._id) : []);
  }
  async function save() {
    if (!draft) return;
    const moves = users.filter(
      (u) => members.includes(u._id) && u.teamId && u.teamId !== draft._id,
    );
    const removed = draft._id
      ? roster(draft._id).filter((u) => !members.includes(u._id))
      : [];
    const changes = [
      ...moves.map(
        (u) =>
          "Transfer " +
          u.name +
          " from " +
          teams.find((t) => t._id === u.teamId)?.name,
      ),
      ...removed.map((u) => "Remove " + u.name + " from this team"),
    ];
    if (changes.length && !window.confirm(changes.join("\n") + "\nContinue?"))
      return;
    setBusy(true);
    setMessage("");
    try {
      const data = {
        ...draft,
        members,
        transfers: Object.fromEntries(moves.map((u) => [u._id, u.teamId])),
      };
      if (draft._id) await axios.put(teamsUrl + "/" + draft._id, data);
      else await axios.post(teamsUrl, data);
      setDraft(undefined);
      await refresh();
    } catch (e: any) {
      setMessage(
        e.response?.data?.message || "Could not save team. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  const field =
    "block mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-sm font-normal";
  return (
    <section className="border-b bg-slate-50 p-5 text-sm text-slate-800">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold">
            Recruitment teams · {teams.length}
          </h2>
          <p className="text-slate-600">
            One mentor and one coordinator share access to the same recruiters.
          </p>
        </div>
        {!draft && (
          <button
            className="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white"
            onClick={() =>
              edit({
                _id: "",
                name: "",
                manager: "",
                mentor: "",
                coordinator: "",
              })
            }
          >
            + Create team
          </button>
        )}
      </div>
      {error && (
        <p role="alert">
          {error}{" "}
          <button className="underline" onClick={refresh}>
            Retry
          </button>
        </p>
      )}
      {draft ? (
        <fieldset
          disabled={busy}
          className="mt-4 rounded-xl border bg-white p-4"
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="font-semibold">
              Team name
              <input
                className={field}
                value={draft.name}
                maxLength={80}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </label>
            {(["manager", "mentor", "coordinator"] as const).map((key) => (
              <label className="font-semibold capitalize" key={key}>
                {key}
                <select
                  className={field}
                  value={draft[key]}
                  onChange={(e) =>
                    setDraft({ ...draft, [key]: e.target.value })
                  }
                >
                  <option value="">Choose {key}</option>
                  {users
                    .filter(
                      (u) =>
                        u.designation ===
                          (key === "manager" ? "Manager" : "Mentor") &&
                        (!u.teamId || u.teamId === draft._id),
                    )
                    .map((u) => (
                      <option
                        key={u._id}
                        value={u._id}
                        disabled={
                          u.isDisabled ||
                          (key !== "manager" &&
                            draft[
                              key === "mentor" ? "coordinator" : "mentor"
                            ] === u._id)
                        }
                      >
                        {u.name} {u.isDisabled ? "(disabled)" : ""}
                      </option>
                    ))}
                </select>
              </label>
            ))}
          </div>
          <p className="my-3 text-xs text-slate-600">
            Use two accounts with Mentor access. Saving replaces reporting links
            for these leads and recruiters. Removed members become unassigned.
          </p>
          <label className="font-semibold">
            Recruiters · {members.length} selected
            <input
              type="search"
              className={field}
              placeholder="Search name or email"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div className="my-3 grid max-h-52 gap-2 overflow-auto sm:grid-cols-2 lg:grid-cols-3">
            {users
              .filter(
                (u) =>
                  u.designation === "Recruiter" &&
                  (!u.isDisabled || members.includes(u._id)) &&
                  (u.name + " " + u.email)
                    .toLowerCase()
                    .includes(query.toLowerCase()),
              )
              .map((u) => (
                <label key={u._id} className="rounded-lg border p-2">
                  <input
                    type="checkbox"
                    checked={members.includes(u._id)}
                    onChange={(e) =>
                      setMembers(
                        e.target.checked
                          ? [...members, u._id]
                          : members.filter((id) => id !== u._id),
                      )
                    }
                  />{" "}
                  {u.name}{" "}
                  <small className="text-slate-500">
                    {u.isDisabled
                      ? "Disabled · remove"
                      : teams.find((t) => t._id === u.teamId)?.name}
                  </small>
                </label>
              ))}
          </div>
          {message && (
            <p role="alert" className="mb-2 text-red-700">
              {message}
            </p>
          )}
          <button
            disabled={
              !draft.name.trim() ||
              !draft.manager ||
              !draft.coordinator ||
              !draft.mentor ||
              !members.length
            }
            className="rounded-lg bg-blue-600 px-4 py-2 text-white disabled:opacity-50"
            onClick={save}
          >
            {busy ? "Saving…" : "Save team"}
          </button>
          <button className="ml-4" onClick={() => setDraft(undefined)}>
            Cancel
          </button>
        </fieldset>
      ) : (
        teams.map((t) => (
          <div
            key={t._id}
            className="mt-3 flex flex-wrap items-center gap-4 rounded-xl border bg-white px-4 py-3"
          >
            <strong>{t.name}</strong>
            <span>Manager · {name(t.manager)}</span>
            <span>Mentor · {name(t.mentor)}</span>
            <span>Coordinator · {name(t.coordinator)}</span>
            <details>
              <summary className="cursor-pointer">
                {roster(t._id).length} recruiters
              </summary>
              {roster(t._id)
                .map((u) => u.name)
                .join(", ")}
            </details>
            <button
              className="ml-auto font-semibold text-blue-700"
              onClick={() => edit(t)}
            >
              Edit team
            </button>
          </div>
        ))
      )}
    </section>
  );
}
