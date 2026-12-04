import {account,signIn} from './account.js';

const states = {
 open:'Open', in_progress:'In progress', in_review:'Awaiting review',
 completed:'Completed', awaiting_funding:'Awaiting funding'
};
const kinds = {
 marketplace:'Marketplace job', poster_job:'Poster job',
 campaign:'Poster campaign', testimonials:'Video testimonials'
};
const format = new Intl.NumberFormat('en-US');
const sats = amount => format.format(amount)+' sats';

function el(tag, text, className) {
 const node = document.createElement(tag);
 if (text !== undefined) node.textContent = text;
 if (className) node.className = className;
 return node;
}

function link(label, href, style = 'action secondary') {
 return Object.assign(el('a',label,style),{href});
}

function button(label, onClick, style = 'action secondary') {
 return Object.assign(el('button',label,style),{type:'button',onclick:onClick});
}

function metric(label, value) {
 const card = el('div',undefined,'campaign-metric');
 card.append(el('span',label),el('strong',value));
 return card;
}

function title(job, tag) {
 const heading = el(tag,job.title);
 if (job.kind === 'marketplace' || job.kind === 'poster_job') heading.setAttribute('translate','no');
 return heading;
}

function jobLink(job) {
 if (job.id === 'caracas-posters' || job.id === 'first-impressions') return '#'+job.id;
 return '#task/'+encodeURIComponent(job.id);
}

function ledger(data) {
 const row = el('div',undefined,'campaign-stats campaign-wallet job-admin-money');
 row.append(
  metric('Prepaid rewards',sats(data.fundedSats)),
  metric('Credited to Earnings',sats(data.creditedSats)),
  metric('Withdrawn over Lightning',sats(data.withdrawnSats))
 );
 return row;
}

function cardForJob(job) {
 const row = el('article',undefined,'job-admin-row');
 const info = el('div'), kind = el('p',kinds[job.kind],'state');
 const heading = title(job,'h2'), open = link(job.title,'#admin/'+job.id,'job-admin-title');
 if (heading.hasAttribute('translate')) open.setAttribute('translate','no');
 heading.replaceChildren(open);
 info.append(kind,heading);
 const stage = el('span',states[job.state],'job-admin-stage');
 const stats = el('dl',undefined,'job-admin-counts');
 for (const [label,value] of [
  ['Participants',job.participants],['Submitted',job.submitted],['To review',job.review],['Approved',job.approved]
 ]) {
  const pair = el('div');pair.append(el('dt',label),el('dd',format.format(value)));stats.append(pair);
 }
 row.append(info,stage,stats);
 return row;
}

export async function showJobAdmin(root, id, {api,active}) {
 const heading = el('h1','Jobs admin');
 document.title = 'Jobs admin · OpenWork';
 const body = el('div',undefined,'job-admin stack');
 const notice = el('p',undefined,'notice');
 notice.setAttribute('role','status');
 root.replaceChildren(heading,notice,body);
 let page = 1, filter = 'all', loading = false;
 const back = () => link('← All jobs','#admin','back');

 async function load(focus) {
  if (loading || !active()) return;
  loading = true;
  notice.textContent = 'Loading jobs…';
  try {
   const query = new URLSearchParams(id ? {job:id} : {filter,page});
   const data = await api('admin/jobs?'+query);
   if (!active()) return;
   notice.textContent = '';
   body.replaceChildren();
   if (id) describe(data.job);
   else overview(data);
   focus && body.querySelector(focus)?.focus();
  } catch (error) {
   if (!active()) return;
   notice.textContent = error.message;
   body.replaceChildren();
   if (error.status === 401 || error.status === 403) {
    const signer = el('div'), status = el('p');
    status.setAttribute('role','status');
    const login = button('Sign in with Nostr',async()=>{
     login.disabled = true;
     try {
      await signIn(signer,status,async()=>{
       if (!active()) return;
       await load();
       await account().catch(()=>{});
      });
     }
     finally {login.disabled = false;}
    },'action');
    body.append(login,signer,status);
   } else {
    body.append(button('Try again',()=>load()));
    if (id) body.append(back());
   }
  } finally {
   loading = false;
  }
 }

 function overview({summary,jobs,pageSize}) {
  const totals = el('div',undefined,'campaign-stats jobs-overview');
  totals.append(
   metric('Open jobs',summary.open),metric('Jobs in progress',summary.inProgress),
   metric('Submissions to review',summary.toReview),metric('Completed jobs',summary.completed),
   metric('Awaiting funding',summary.awaitingFunding),metric('Private drafts',summary.drafts)
  );
  const tools = el('div',undefined,'campaign-tools job-admin-tools');
  const label = el('label','Filter jobs');
  const select = Object.assign(el('select'),{id:'job-admin-filter'});
  label.htmlFor = select.id;
  for (const [value,text] of Object.entries({all:'All jobs',...states})) select.append(Object.assign(el('option',text),{value}));
  select.value = filter;
  select.onchange = () => {filter = select.value;page = 1;select.disabled = true;void load('#job-admin-filter');};
  tools.append(label,select,button('Refresh',()=>load(),'action'));
  const pages = Math.ceil(summary.filteredCount / pageSize);
  body.append(totals,ledger(summary),tools);
  if (jobs.length) body.append(...jobs.map(cardForJob));
  else body.append(el('p','No jobs in this view.'));
  if (pages > 1) {
   const navigation = el('div',undefined,'actions campaign-pagination');
   const before = button('Previous',()=>{page--;void load('.campaign-pagination button:first-child');});
   const after = button('Next',()=>{page++;void load('.campaign-pagination button:last-child');});
   before.disabled = page === 1;after.disabled = page >= pages;
   navigation.append(before,el('span',page+' of '+pages),after);
   body.append(navigation);
  }
 }

 function describe(job) {
  const header = el('section',undefined,'card job-admin-detail');
  const row = el('div',undefined,'row');
  row.append(el('p',kinds[job.kind],'state'),el('span',states[job.state],'job-admin-stage'));
  header.append(row,title(job,'h2'));
  const counts = el('div',undefined,'campaign-stats jobs-overview');
  for (const [label,value] of [
   ['Funded rewards',job.fundedSlots],['Participants',job.participants],['Submitted',job.submitted],
   ['To review',job.review],['Approved',job.approved],['Rejected',job.rejected]
  ]) counts.append(metric(label,value));
  const actions = el('div',undefined,'actions');
  actions.append(link('View job',jobLink(job),'action'));
  if (job.kind === 'campaign') actions.append(link('Campaign reviewer dashboard','#poster-dashboard'));
  body.append(back(),header,counts,ledger(job),actions);
 }

 await load();
}
