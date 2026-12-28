import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const publicDir = path.join(root, 'public');
const htmlFiles = fs.readdirSync(publicDir).filter((file) => file.endsWith('.html') || file.endsWith('.js') || file.endsWith('.txt'));

for (const file of htmlFiles) {
  const source = fs.readFileSync(path.join(publicDir, file), 'utf8');
  if (/hello@heaude\.com|mailto:/i.test(source)) throw new Error(`${file}: public mailto or hello@ address remains`);
  if (/\bSEPA\b|\bEstonia\b|OÜ|\bTallinn\b/i.test(source)) throw new Error(`${file}: European entity or SEPA reference remains`);
  if (/\bBAA\b|Business Associate Agreement/i.test(source)) throw new Error(`${file}: BAA or PHI-hosting offer remains`);
}

const contact = fs.readFileSync(path.join(publicDir, 'contact.html'), 'utf8');
if (!contact.includes('id="contact-form"')) throw new Error('contact form missing');
if (/mailto:|hello@heaude\.com/i.test(contact)) throw new Error('contact page still exposes email');

const terms = fs.readFileSync(path.join(publicDir, 'terms.html'), 'utf8');
const privacy = fs.readFileSync(path.join(publicDir, 'privacy.html'), 'utf8');
const triage = fs.readFileSync(path.join(publicDir, 'triage.html'), 'utf8');
for (const [file, html] of [['terms.html', terms], ['privacy.html', privacy]]) {
  if (!html.includes('TSquare Ventures LLC')) throw new Error(`${file}: missing legal entity`);
  if (!html.includes('2026-002072750')) throw new Error(`${file}: missing Wyoming filing ID`);
  if (!/not a law firm/i.test(html) || !/not legal advice|does not provide legal advice/i.test(html)) throw new Error(`${file}: missing law-firm disclaimer`);
}
const statement = "Heaude manages the audit, not the patient records. Original clinical records remain in your practice's EHR; Heaude tracks stages, deadlines, financial exposure, and de-identified evidence references (e.g., REF-017). Do not enter patient identifiers or Protected Health Information (PHI).";
if (!privacy.includes(statement)) throw new Error('privacy missing records-boundary statement');
if (!terms.includes(statement)) throw new Error('terms missing records-boundary statement');
if (!triage.includes(statement)) throw new Error('triage missing records-boundary statement');
if (!/noindex, nofollow, noarchive/.test(triage)) throw new Error('triage missing robots meta');

const index = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
if (!index.includes('TSquare Ventures LLC')) throw new Error('footer missing legal entity');
if (!index.includes(statement)) throw new Error('homepage missing records-boundary statement');
if (/Do not upload PHI until secure document storage is available/.test(index)) throw new Error('homepage still has unfinished storage warning');

const robots = fs.readFileSync(path.join(publicDir, 'robots.txt'), 'utf8');
if (!robots.includes('Disallow: /')) throw new Error('robots.txt missing default disallow');
if (robots.includes('Allow: /\n') || /^Allow: \/$/m.test(robots) && !robots.includes('Allow: /$')) throw new Error('robots.txt still allows all');
for (const rule of ['Allow: /$', 'Allow: /provider', 'Allow: /attorneys', 'Allow: /resources', 'Allow: /terms', 'Allow: /privacy', 'Allow: /contact', 'Disallow: /app', 'Disallow: /triage', 'Disallow: /auth', 'Disallow: /admin', 'Disallow: /api']) {
  if (!robots.includes(rule)) throw new Error(`robots.txt missing ${rule}`);
}

const htaccess = fs.readFileSync(path.join(publicDir, '.htaccess'), 'utf8');
if (!htaccess.includes('Options -Indexes')) throw new Error('.htaccess missing Options -Indexes');
if (!htaccess.includes('X-Robots-Tag "noindex, nofollow, noarchive"')) throw new Error('.htaccess missing X-Robots-Tag');
for (const banned of ['vercel.json', 'firebase.json', 'public/firebase-client.js', 'firestore.rules']) {
  if (fs.existsSync(path.join(root, banned))) throw new Error(`${banned} must be removed`);
}
const pkg = fs.readFileSync(path.join(root, 'package.json'), 'utf8');
if (/firebase|vercel/i.test(pkg)) throw new Error('package.json still references Firebase or Vercel');

console.log('Compliance, crawler and contact checks passed.');
