import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { zipSync } from 'fflate';

const source = new URL('../../LinkedInCompanion/', import.meta.url);
const target = new URL('../public/linkedin-companion.zip', import.meta.url);
// Frontend-only builds use the checked-in package.
if (existsSync(source) || !existsSync(target)) {
  const files = ['manifest.json', 'popup.html', 'popup.css', 'popup.js', 'shine.js', 'README.md',
    'logo.png', 'icon-16.png', 'icon-32.png', 'icon-48.png', 'icon-128.png'];
  const entries = files.map(name => [name, readFileSync(new URL(name, source))]);
  writeFileSync(target, zipSync(Object.fromEntries(entries)));
}
