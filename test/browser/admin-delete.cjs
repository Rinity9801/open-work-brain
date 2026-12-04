// Local-only mobile checks. All API responses are synthetic.
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const pw=require(process.env.PLAYWRIGHT_CORE||'playwright-core'),base='http://127.0.0.1',dir=path.resolve(__dirname,'../../public');
const id='01234567-89ab-4cde-8123-123456789abc',job={id,kind:'marketplace',title:'Example task',state:'in_progress',canRemove:true,fundedSats:50,fundedSlots:1,withdrawnSats:0,creditedSats:0,review:0,submitted:0,approved:0,participants:1,rejected:0};
(async()=>{for(const [engine,locale] of [['webkit','es-VE'],['chromium','en-US']]){
 const browser=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
 try{
  const es=locale.startsWith('es'),ctx=await browser.newContext({locale,viewport:{width:es?320:390,height:760},reducedMotion:'reduce'});
  let removed=false,writes=0;const p=await ctx.newPage();p.setDefaultTimeout(5000);
  await p.route('**/*',async r=>{
   const u=new URL(r.request().url());if(u.origin!==base)return r.abort();
   if(u.pathname==='/api/nostr/status')return r.fulfill({json:{signedIn:true,taskMap:true,campaignMap:false}});
   if(u.pathname==='/api/admin/jobs')return r.fulfill({json:{job:{...job,removed,canRemove:!removed}}});
   if(u.pathname==='/api/admin/jobs/remove'){assert.equal(r.request().method(),'POST');assert.deepEqual(r.request().postDataJSON(),{job:id});writes++;removed=true;return r.fulfill({json:{removed:true}})}
   if(u.pathname.startsWith('/api/'))return r.fulfill({status:404,json:{}});
   const file=path.resolve(dir,'.'+(u.pathname==='/'?'/market.html':u.pathname));if(!file.startsWith(dir+path.sep))return r.abort();
   try{const buf=await fs.readFile(file);return r.fulfill({body:buf,contentType:({js:'text/javascript',html:'text/html',css:'text/css'})[file.split('.').pop()]||'application/octet-stream'})}catch{return r.fulfill({status:404,body:''})}
  });
  await p.goto(base+'/#admin/'+id);const remove=p.getByRole('button',{name:es?'Eliminar tarea':'Delete task',exact:true});
  await remove.click();
  const dialog=p.getByRole('dialog',{name:es?'¿Eliminar esta tarea?':'Delete this task?'});await dialog.waitFor();
  const cancel=dialog.getByRole('button',{name:es?'Conservar tarea':'Keep task'});assert.ok(await cancel.evaluate(e=>e===document.activeElement));
  assert((await dialog.innerText()).includes(es?'El dinero prepagado seguirá reservado':'Prepaid funds stay reserved'));
  const box=await dialog.boundingBox();assert(box.x>=0&&box.x+box.width<=await p.evaluate(()=>innerWidth+1));
  if(process.env.REVIEWER_SHOTS){await fs.mkdir(process.env.REVIEWER_SHOTS,{recursive:true});await p.screenshot({path:path.join(process.env.REVIEWER_SHOTS,engine+'-admin-delete.png')});}
  await cancel.click();assert.equal(writes,0);await remove.click();await dialog.getByRole('button',{name:es?'Eliminar tarea':'Delete task',exact:true}).click();
  await p.getByText(es?'Se retiró la tarea del tablero.':'Task removed from the board.',{exact:true}).waitFor();assert.equal(writes,1);assert.equal(await remove.count(),0);
  console.log(engine,locale,'PASS accessible confirmation, safe default, cancel, single deletion, retained status');
 }finally{await browser.close()}
}})().catch(e=>{console.error(e);process.exitCode=1});
