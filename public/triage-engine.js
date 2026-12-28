(function(root,factory){
  const api=factory(typeof module==='object'&&module.exports?require('./pricing.js'):root.HeaudePricing);
  if(typeof module==='object'&&module.exports)module.exports=api;
  root.HeaudeTriage=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(pricing){
  'use strict';
  const HANDOFF_KEY='heaude-triage-handoff-v1';
  const payerTypes=['Commercial insurance','Medicare','Medicaid / Medicaid managed care','Other / not sure'];
  const auditTypes=['SIU / overpayment demand','Medical records review','Prepayment review','Medicaid audit','Credentialing / enrollment dispute','Other payer audit'];
  const issueItems={
    'Documentation support':['Locate the relevant records and the payer’s requested documentation list.','Map each finding to the corresponding record reference; mark missing records for review.'],
    'Signatures / authentication':['Gather applicable signature and authentication records, timestamps and correction history.','Preserve originals and any amendments; flag gaps for counsel.'],
    'Assessment / treatment plan':['Locate assessment and treatment-plan versions applicable to the reviewed services.','Record effective periods and related approvals; leave clinical determinations to qualified reviewers.'],
    'Provider / NPI enrollment':['Gather enrollment records, effective-date notices and provider-role information.','Compare the payer’s provider attribution with the relevant enrollment records.'],
    'Authorization / units':['Locate authorizations, effective periods, approved units and utilization records.','Separate requested, authorized, billed and paid units in the working records.'],
    'Credentialing / network':['Gather credentialing and network-participation records, agreements and effective dates.','Preserve the payer correspondence about participation status.'],
    'Coding / NCCI':['Gather the billed code lists, remittances, payer policy references and documentation support.','Flag code or modifier disputes for qualified coding and legal review.'],
    'Other / not sure':['Categorize the payer’s written findings before deciding which evidence is relevant.']
  };
  const issues=Object.keys(issueItems);
  const day=86400000;
  function parseDate(value){
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
    const ms=Date.parse(value+'T00:00:00Z');
    if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,10)!==value)return null;
    return ms;
  }
  const dateString=ms=>new Date(ms).toISOString().slice(0,10);
  function localToday(now=new Date()){
    return [now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
  }
  function numeric(value,max,integer){
    if(value==null||String(value).trim()==='')return null;
    const raw=String(value).trim();
    if(!(integer?/^\d+$/:/^\d+(?:\.\d{1,2})?$/).test(raw))throw Error(integer?'Enter a whole claim count or leave it unknown.':'Enter the asserted dollar amount with at most two decimals.');
    const n=Number(raw);
    if(!Number.isFinite(n)||n>max||n<(integer?1:0))throw Error(integer?'Enter a claim count between 1 and 5,000.':'Enter an amount between $0 and $1 billion.');
    return n;
  }
  function validate(input){
    if(!input||!payerTypes.includes(input.payerType)||!auditTypes.includes(input.auditType)||!issues.includes(input.issue))throw Error('Choose the payer, audit type and issue.');
    const exposure=numeric(input.exposure,1000000000,false),claimCount=numeric(input.claimCount,5000,true);
    const deadline=input.deadline||'';
    if(deadline&&parseDate(deadline)===null)throw Error('Enter the exact response date shown on your notice.');
    return {payerType:input.payerType,auditType:input.auditType,issue:input.issue,exposure,claimCount,deadline,multiplePayers:input.multiplePayers===true,unstructuredData:input.unstructuredData===true};
  }
  function calculate(raw,today=localToday()){
    const input=validate(raw),todayMs=parseDate(today);
    if(todayMs===null)throw Error('Invalid calendar date.');
    const deadlineMs=parseDate(input.deadline);
    const difference=deadlineMs===null?null:Math.round((deadlineMs-todayMs)/day);
    let urgency,recommendation;
    if(difference===null){urgency='Deadline not established';recommendation='Confirm the exact response date from the notice with your payer or qualified counsel as soon as possible.';}
    else if(difference<0){urgency='Entered date has passed';recommendation='Contact qualified counsel promptly to confirm your available options and any other applicable dates. Do not assume that an extension is available.';}
    else if(difference<=7){urgency=difference===0?'Entered deadline is today':difference+' calendar days to entered deadline';recommendation='Prioritize this case now. Confirm the deadline and applicable response requirements with qualified counsel; keep the notice and evidence together.';}
    else{urgency=difference+' calendar days to entered deadline';recommendation='Organize the case now and agree an internal review target with counsel before the entered date.';}
    const calendar=[{date:today,label:'Start: preserve the notice and confirm scope, owner and deadline',type:'suggested'}];
    if(difference!==null&&difference>=0){
      if(difference>7)calendar.push({date:dateString(deadlineMs-7*day),label:'Suggested internal target: organize records for counsel',type:'suggested'});
      if(difference>2)calendar.push({date:dateString(deadlineMs-2*day),label:'Suggested internal check: confirm response arrangements with counsel',type:'suggested'});
      calendar.push({date:input.deadline,label:'Response date you entered — verify against notice and counsel',type:'entered'});
    }else if(difference!==null)calendar.push({date:input.deadline,label:'Response date you entered — already passed',type:'entered'});
    const checklist=[
      'Preserve the payer’s original notice, attachments and all dated correspondence.',
      'Identify the reviewed claim population, payer finding categories and the calculation behind the asserted amount.',
      'Gather remittance records, submitted claim information and the applicable payer agreement or policy versions.',
      ...issueItems[input.issue],
      'Keep a chronology of submissions, rebuttals, payer decisions and any written deadline changes.',
      'Prepare a list of missing items and questions for qualified counsel. Keep original records in your existing authorized storage.'
    ];
    const scope=pricing.quote({exposure:input.exposure,claimCount:input.claimCount,multiplePayers:input.multiplePayers,unstructuredData:input.unstructuredData,memberStatus:'standard'});
    return {input,urgency,recommendation,calendar,checklist,scope,scopeUnknown:input.claimCount===null,payerNote:input.payerType==='Medicare'||input.payerType==='Medicaid / Medicaid managed care'?'Program-specific review, appeal and recovery rules can differ. Confirm the actual notice and applicable process with counsel.':'Payer contracts, notices and applicable requirements can differ. Confirm the actual response process with counsel.'};
  }
  function formatDate(value){const ms=parseDate(value);return ms===null?'Not provided':new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeZone:'UTC'}).format(ms);}
  function prefill(storage,form){
    let raw;try{raw=storage.getItem(HANDOFF_KEY);storage.removeItem(HANDOFF_KEY);}catch(_){return false;}
    if(!raw)return false;
    try{
      const saved=JSON.parse(raw);if(Date.now()-saved.at>15*60*1000||saved.at>Date.now())return false;
      const v=validate(saved.input),el=name=>form.elements[name];
      if(v.exposure!==null&&el('exposure'))el('exposure').value=String(v.exposure);
      if(v.claimCount!==null&&el('claimCount'))el('claimCount').value=String(v.claimCount);
      if(el('deadline'))el('deadline').value=v.deadline;
      if(el('auditType'))el('auditType').value=v.auditType;
      if(el('multiplePayers'))el('multiplePayers').checked=v.multiplePayers;
      if(el('unstructuredData'))el('unstructuredData').checked=v.unstructuredData;
      form.querySelectorAll('input[name="issueCategory"]').forEach(x=>x.checked=x.value===v.issue);
      // Payer type is not a payer name, and must not be substituted for it.
      return true;
    }catch(_){return false;}
  }
  function calendarFile(result,stamp=new Date()){
    const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Heaude//Audit Triage//EN','CALSCALE:GREGORIAN'];
    const timestamp=stamp.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
    for(const [i,event] of result.calendar.entries()){
      if(event.type!=='entered'&&event.date===localToday(stamp))continue;
      lines.push('BEGIN:VEVENT','UID:heaude-triage-'+timestamp+'-'+i+'@heaude.com','DTSTAMP:'+timestamp,'DTSTART;VALUE=DATE:'+event.date.replace(/-/g,''),'DTEND;VALUE=DATE:'+dateString(parseDate(event.date)+day).replace(/-/g,''),'SUMMARY:'+(event.type==='entered'?'Heaude: verify entered response date':'Heaude: suggested case preparation'),'DESCRIPTION:Planning reminder only. Confirm all formal deadlines with counsel.','END:VEVENT');
    }
    lines.push('END:VCALENDAR');return lines.join('\r\n')+'\r\n';
  }
  return {HANDOFF_KEY,payerTypes,auditTypes,issues,validate,calculate,formatDate,localToday,prefill,calendarFile};
});
