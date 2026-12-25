(()=>{
'use strict';
const T=window.HeaudeTriage,$=id=>document.getElementById(id),form=$('triageForm');
if(!T||!form)return;
for(const [id,values] of [['payerType',T.payerTypes],['auditType',T.auditTypes],['issue',T.issues]])for(const v of values){const option=document.createElement('option');option.value=v;option.textContent=v;$(id).append(option);}
let result=null;
const money=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',minimumFractionDigits:2}).format(n);
function inputs(){return {payerType:$('payerType').value,auditType:$('auditType').value,issue:$('issue').value,exposure:$('exposure').value,claimCount:$('claimCount').value,deadline:$('deadline').value,multiplePayers:$('multiplePayers').checked,unstructuredData:$('unstructuredData').checked};}
function list(root,rows,render){root.replaceChildren();for(const row of rows){const li=document.createElement('li');render(li,row);root.append(li);}}
form.addEventListener('submit',e=>{
 e.preventDefault();$('formStatus').textContent='';
 try{
  result=T.calculate(inputs());$('urgency').textContent=result.urgency;$('recommendation').textContent=result.recommendation;$('payerNote').textContent=result.payerNote;
  $('assertedTotal').textContent=result.input.exposure===null?'Not yet known':money(result.input.exposure);
  $('caseFee').textContent=result.scope.amount===null?'Exposure needed':window.HeaudePricing.money(result.scope.amount);
  $('scopeNote').textContent=result.scope.scopeReview?'Scope review needed: '+result.scope.scopeReasons.join('; ')+'. Not a final quote.':result.scopeUnknown?'Claim count still needs confirmation. Standard fee, before scope confirmation.':'Standard single-case fee; scope and eligibility confirmed before billing. Counsel fees separate.';
  list($('calendar'),result.calendar,(li,row)=>{const label=document.createElement('strong');label.textContent=T.formatDate(row.date);const detail=document.createElement('span');detail.textContent=row.label;li.append(label,detail);});
  list($('checklist'),result.checklist,(li,row)=>{li.textContent=row;});
  $('downloadCalendar').disabled=!result.input.deadline;
  form.hidden=true;$('triageIntro').hidden=true;$('triageResults').hidden=false;$('resultHeading').focus({preventScroll:true});$('triageResults').scrollIntoView({block:'start',behavior:'smooth'});
 }catch(err){result=null;form.hidden=false;$('triageResults').hidden=true;$('triageIntro').hidden=false;$('formStatus').textContent=err.message;}
});
$('editTriage').addEventListener('click',()=>{form.hidden=false;$('triageIntro').hidden=false;$('triageResults').hidden=true;form.scrollIntoView({block:'start'});$('payerType').focus();});
form.addEventListener('input',()=>{if(result){result=null;$('triageResults').hidden=true;$('triageIntro').hidden=false;}});
$('continueCase').addEventListener('click',()=>{
 if(!result)return;
 try{sessionStorage.setItem(T.HANDOFF_KEY,JSON.stringify({at:Date.now(),input:result.input}));}catch(_){}
 location.href='/provider-onboarding.html';
});
$('downloadCalendar').addEventListener('click',()=>{if(!result||!result.input.deadline)return;const url=URL.createObjectURL(new Blob([T.calendarFile(result)],{type:'text/calendar;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='heaude-action-calendar.ics';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
$('printTriage').addEventListener('click',()=>{if(result)window.print();});
})();
