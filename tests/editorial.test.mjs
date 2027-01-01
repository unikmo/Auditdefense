import fs from 'node:fs';
import path from 'node:path';

const publicDir = path.join(process.cwd(), 'public');
const marketing = [
  'index.html',
  'provider.html',
  'attorney.html',
  'attorneys.html',
  'resources.html',
  'contact.html',
  'triage.html',
  'policies.html',
  'healthcare-payer-audit-response.html',
  'healthcare-overpayment-demand.html',
  'medicaid-provider-audit.html',
  'behavioral-health-audit-response.html',
  'aba-provider-audit.html',
  'npi-provider-enrollment-audit.html',
];

function textOf(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function words(value) {
  return textOf(value).split(' ').filter(Boolean);
}

function heroLead(html) {
  const labeled = html.match(/<(?:p)[^>]*class="[^"]*(?:m-lead|seo-lead)[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
  if (labeled) return labeled[1];
  const afterH1 = html.match(/<h1[^>]*>[\s\S]*?<\/h1>\s*<p[^>]*>([\s\S]*?)<\/p>/i);
  return afterH1 ? afterH1[1] : '';
}

for (const file of marketing) {
  const html = fs.readFileSync(path.join(publicDir, file), 'utf8');
  for (const match of html.matchAll(/<(h[12])(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)) {
    const count = words(match[2]).length;
    if (count >= 10) throw new Error(`${file}: ${match[1]} has ${count} words: ${textOf(match[2])}`);
  }
  const lead = heroLead(html);
  if (!lead) throw new Error(`${file}: missing hero subheadline`);
  const leadCount = words(lead).length;
  if (leadCount >= 25) throw new Error(`${file}: hero subheadline has ${leadCount} words: ${textOf(lead)}`);
}

console.log(`Editorial heading checks passed for ${marketing.length} marketing pages.`);
