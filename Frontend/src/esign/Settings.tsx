import { useEffect, useState } from 'react';
import { request } from './api';
type Config = {
  enabled: boolean;
  financeCancel: boolean;
  company: string;
  consent: string;
  retention: string;
  authorized: string[];
  intervals: number[];
  daysOfWeek: number[];
  start: number;
  end: number;
  days: number;
};
type Health = { database: string; heartbeat?: string; storage: string };
export default function Settings() {
  const [cfg, set] = useState<Config>(),
    [health, status] = useState<Health>(),
    [message, show] = useState('');
  useEffect(() => {
    request<Config>('settings')
      .then(set)
      .catch((e) => show(e.message));
    request<Health>('health')
      .then(status)
      .catch((e) => show(e.message));
  }, []);
  return (
    <article className="es-card">
      <h2>Signing settings</h2>
      {health && (
        <p>
          {health.database} · {health.storage} · Last worker heartbeat{' '}
          {health.heartbeat ? new Date(health.heartbeat).toLocaleString() : 'not yet received'}
        </p>
      )}
      {cfg && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const rows = (k: string) =>
              String(form.get(k))
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean);
            try {
              const next = await request<Config>(
                'settings',
                {
                  ...cfg,
                  authorized: rows('authorized'),
                  intervals: rows('intervals').map(Number),
                  daysOfWeek: rows('week').map(Number),
                },
                'PATCH',
              );
              set(next);
              show('Settings saved');
            } catch (error) {
              show((error as Error).message);
            }
          }}
        >
          <div className="es-grid">
            <label>
              Company legal name
              <input value={cfg.company} onChange={(e) => set({ ...cfg, company: e.target.value })} />
            </label>
            <label>
              Company signer emails, comma separated
              <input name="authorized" defaultValue={cfg.authorized.join(', ')} />
            </label>
            <label>
              Default expiry in days
              <input
                type="number"
                value={cfg.days}
                onChange={(e) => set({ ...cfg, days: +e.target.value })}
              />
            </label>
            <label>
              Reminder hours after invitation
              <input name="intervals" defaultValue={cfg.intervals.join(', ')} />
            </label>
            <label>
              Working days · Sunday 0 to Saturday 6
              <input name="week" defaultValue={cfg.daysOfWeek.join(', ')} />
            </label>
            <label>
              Start hour
              <input
                type="number"
                value={cfg.start}
                onChange={(e) => set({ ...cfg, start: +e.target.value })}
              />
            </label>
            <label>
              End hour
              <input type="number" value={cfg.end} onChange={(e) => set({ ...cfg, end: +e.target.value })} />
            </label>
          </div>
          <label>
            Retention policy · recorded for manual enforcement
            <input value={cfg.retention} onChange={(e) => set({ ...cfg, retention: e.target.value })} />
          </label>
          <label>
            Approved consent wording
            <textarea
              required
              minLength={20}
              value={cfg.consent}
              onChange={(e) => set({ ...cfg, consent: e.target.value })}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={cfg.financeCancel}
              onChange={(e) => set({ ...cfg, financeCancel: e.target.checked })}
            />
            Allow Finance to cancel requests
          </label>
          <label>
            <input
              type="checkbox"
              checked={cfg.enabled}
              onChange={(e) => set({ ...cfg, enabled: e.target.checked })}
            />
            Allow signing and reminders
          </label>
          <button className="es-primary">Save settings</button>
        </form>
      )}
      <p role="status">{message}</p>
    </article>
  );
}
