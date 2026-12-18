export type Field = {
  id: string;
  owner: number;
  type: string;
  required: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
  page: number;
};
export type Person = {
  name: string;
  email: string;
  signingStep: number;
  company: boolean;
  status?: string;
  signed?: string;
  verified?: string;
  invitationSent?: string;
};
export type Party = {
  id: string;
  kind: string;
  name: string;
  email: string;
  company?: string;
  phone?: string;
  address?: string;
  gst?: string;
  billing?: string;
  percentage?: number;
  fee?: number;
  department?: string;
  designation?: string;
  joining?: string;
};
export type Doc = {
  id: string;
  title: string;
  type: string;
  number: string;
  status: string;
  version: number;
  fields: Field[];
  signers: Person[];
  content: string;
  values: Record<string, string>;
  party?: Pick<Party, 'kind' | 'id'>;
  expires: string;
  digest?: string;
  creatorName: string;
  created: string;
  sent?: string;
  lastReminder?: string;
  finalHash?: string;
  reference?: string;
  archived?: boolean;
  previous?: string;
  template?: string;
};
export type EventRow = { actor: string; action: string; at: string; doc: string };
export type Template = { id: string; family: string; version: number; type: string; title: string };
export const base = (import.meta.env.VITE_BACKEND_URL || '') + '/api/esign/';
export async function request<T>(
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
  version?: number,
  key?: string,
): Promise<T> {
  const headers: Record<string, string> = {};
  if (!path.startsWith('public/')) headers.Authorization = 'Bearer ' + localStorage.getItem('token');
  if (version !== undefined) headers['If-Match'] = String(version);
  if (key) headers['Idempotency-Key'] = key;
  if (body !== undefined)
    headers['Content-Type'] = body instanceof Blob ? 'application/pdf' : 'application/json';
  const res = await fetch(base + path, {
    method,
    headers,
    body: body instanceof Blob ? body : JSON.stringify(body),
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
  });
  if (!res.ok)
    throw Error(
      (await res.json().catch(() => null))?.message || 'Request failed. Check your access and configuration.',
    );
  if (res.headers.get('content-type')?.includes('application/pdf')) return (await res.blob()) as T;
  return res.json();
}
export function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export async function digest(blob: Blob) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))]
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('');
}
