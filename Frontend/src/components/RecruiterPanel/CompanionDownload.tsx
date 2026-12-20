import { useRef, useState } from 'react';
import { Download, Puzzle, X } from 'lucide-react';

async function downloadPackage() {
  const site = new URL(window.location.origin);
  const backend = new URL(import.meta.env.VITE_BACKEND_URL || '/', site);
  for (const url of [site, backend]) {
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if ((!local && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash)
      throw new Error('Use the secure ATS website or a local development server.');
  }
  const { unzipSync, zipSync, strFromU8, strToU8 } = await import('fflate');
  const response = await fetch(import.meta.env.BASE_URL + 'linkedin-companion.zip', { cache: 'no-cache' });
  if (!response.ok) throw new Error('Extension download unavailable. Please try again.');
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
  const manifest = JSON.parse(strFromU8(files['manifest.json']));
  // Chrome match patterns omit ports. The popup verifies the exact origin as well.
  manifest.host_permissions = [site.protocol + '//' + site.hostname + '/*'];
  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));
  const html = new DOMParser().parseFromString(strFromU8(files['popup.html']), 'text/html');
  const link = html.querySelector('header a');
  if (!link) throw new Error('Invalid extension package.');
  link.setAttribute('href', site.href);
  link.setAttribute('data-api', backend.href.replace(/\/$/, ''));
  files['popup.html'] = strToU8('<!doctype html>\n' + html.documentElement.outerHTML);
  const blob = new Blob([new Uint8Array(zipSync(files))], { type: 'application/zip' });
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(blob);
  anchor.download = 'Jobs-Territory-LinkedIn-Companion-' + manifest.version + '.zip';
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(anchor.href), 30000);
}

export default function CompanionDownload() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function download() {
    setBusy(true);
    setMessage('');
    try {
      await downloadPackage();
      setMessage('Download started. Extract the ZIP before loading the folder.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Download failed. Please try again.');
    } finally { setBusy(false); }
  }
  return <>
    <button type="button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
      <Download size={16}/>Shine + LinkedIn extension
    </button>
    <dialog ref={dialog} aria-labelledby="companion-title"
      className="m-auto w-[min(92vw,460px)] rounded-2xl border-0 p-6 text-slate-800 shadow-xl backdrop:bg-slate-950/40">
      <div className="flex items-center gap-3">
        <Puzzle className="text-blue-700" size={24}/>
        <h2 id="companion-title" className="flex-1 text-lg font-bold">Sourcing Companion</h2>
        <button type="button" aria-label="Close installation instructions" onClick={() => dialog.current?.close()}><X size={16}/></button>
      </div>
      <p className="mt-3 text-sm">Capture Shine and LinkedIn profiles. Attach the downloaded resume for Shine candidates.</p>
      <ol className="my-5 list-decimal space-y-3 pl-5 text-sm">
        <li>Download and extract the ZIP into a folder you’ll keep.</li>
        <li>Open <strong>chrome://extensions</strong> and enable Developer mode.</li>
        <li>Choose <strong>Load unpacked</strong>, select the extracted folder and pin the extension.</li>
        <li>Keep this ATS open in the same browser profile. Open a Shine Recruiter or LinkedIn profile and click the extension.</li>
      </ol>
      <div className="mb-4 rounded-lg bg-blue-50 p-3 text-xs text-blue-900">
        Configured for <strong>{window.location.host}</strong>. To update, replace the files in your existing folder and click Reload on the extension.
      </div>
      <button type="button" className="source-primary w-full justify-center" disabled={busy} onClick={download}>
        <Download size={16}/>{busy ? 'Preparing ZIP…' : 'Download extension ZIP'}
      </button>
      {message && <div role="status" className="mt-3 text-sm">{message}</div>}
    </dialog>
  </>;
}
