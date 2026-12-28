import fs from 'node:fs';

const read=file=>fs.readFileSync(new URL(`../public/${file}`,import.meta.url),'utf8');
const html=read('provider-workspace.html');
const js=read('provider-workspace.js');
const app=read('app.html');
const onboarding=read('provider-onboarding.html');

for(const label of ['Case home','Add documents','Claim results','Missing proof','Attorney access']){
  if(!html.includes(label))throw new Error(`provider menu missing ${label}`);
}
for(const label of ['Linked for review','Possible match—check needed','Not checked yet','Provider cannot supply proof']){
  if(!html.includes(label))throw new Error(`provider result key missing ${label}`);
}
if((html.match(/data-provider-view=/g)||[]).length!==5)throw new Error('provider menu should stay focused at five items');
if(!html.includes('providerDocumentForm')||!js.includes('submission-proof'))throw new Error('provider evidence intake is incomplete');
if(!js.includes("status:'reconciled'")||!js.includes("status:'review'")||!js.includes("status:'unreviewed'")||!js.includes("status:'missing'"))throw new Error('provider reconciliation states are incomplete');
if(js.includes("claim.rebuttal==='A')return{status:'reconciled'"))throw new Error('payer support is incorrectly treated as reconciliation');
if(/equitable estoppel|unjust enrichment|procedural posture|likely outcome/i.test(html))throw new Error('provider workspace contains attorney-level language');
if(app.includes('data-view="policy"')||app.includes('data-view-target="policy"'))throw new Error('policy access remains in the app navigation');
if(!app.includes('href="/policies"'))throw new Error('app footer is missing public policy access');
if(!onboarding.includes('href="/provider/workspace"'))throw new Error('onboarding does not enter the provider workspace');
if(/file\.name|files\[0\]\?\.name/.test(js))throw new Error('Raw local filename must not be retained or repeated');
if(!html.includes('name="redactedAck"'))throw new Error('De-identification confirmation missing');
if(!html.includes('REF-017'))throw new Error('Provider workspace missing REF-017 reference example');
console.log('Provider workspace checks passed.');
