// Both the marketplace and its Lightning provider are local fixtures. No wallet is opened.
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path')
const {chromium,webkit}=require(process.env.PLAYWRIGHT_CORE||'playwright-core')
const pub=path.resolve(__dirname,'../../public'),taskId='11111111-1111-4111-8111-111111111111'
const server=http.createServer((req,res)=>{
 const {pathname}=new URL(req.url,'http://localhost')
 const file=path.resolve(pub,'.'+(pathname==='/'?'/market.html':pathname))
 if(!file.startsWith(pub+'/')||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end()}
 res.setHeader('content-type',({'.js':'text/javascript','.html':'text/html','.css':'text/css'})[path.extname(file)]||'application/octet-stream')
 fs.createReadStream(file).pipe(res)
})
async function run(browser,base,{es,mobile},invoice){
 const p=await browser.newPage({locale:es?'es-VE':'en-US',viewport:mobile?{width:375,height:667}:{width:1280,height:810},isMobile:mobile,hasTouch:mobile})
 const tr=(en,spanish)=>es?spanish:en
 const button=(en,spanish)=>p.getByRole('button',{name:tr(en,spanish),exact:true})
 const link=(en,spanish)=>p.getByRole('link',{name:tr(en,spanish),exact:true})
 const heading=(en,spanish)=>p.getByRole('heading',{name:tr(en,spanish),exact:true})
 const text=(en,spanish)=>p.getByText(tr(en,spanish),{exact:true})
 let open=false,providerStatus=422,paid=false,task=null,creates=0,checkouts=0
 const errors=[],outside=[]
 const title='Check the library hours',amount=12501
 p.setDefaultTimeout(6500);p.on('pageerror',e=>errors.push(e.message))
 await p.route('**/*',async route=>{
  const req=route.request(),{origin,pathname}=new URL(req.url())
  if(origin!==base){outside.push(req.url());return route.abort()}
  if(!pathname.startsWith('/api/'))return route.continue()
  const post=req.method()==='POST'
  const json=(value,status=200)=>route.fulfill({json:value,status})
  if(pathname==='/api/nostr/status'||pathname==='/api/session')return json({})
  if(pathname==='/api/market'){
   if(!post)return json({paidOpen:open,mine:task?[task]:[],tasks:paid?[task]:[],assigned:[]})
   const {title,details,reward}=req.postDataJSON();creates++;task={id:taskId,title,details,reward,state:'draft'};return json({id:taskId},201)
  }
  if(pathname==='/api/market/'+taskId)return json({task})
  if(pathname==='/api/market/'+taskId+'/work')return json({state:task.state,role:'requester'})
  if(post&&pathname==='/api/market/'+taskId+'/checkout'){
   checkouts++;if(providerStatus===422)return json({error:'Your Lightning provider currently accepts invoices up to 10000 sats.'},422)
   if(providerStatus===503)return json({error:'Lightning invoices are temporarily unavailable. Your task is saved.'},503)
   return json({status:'unpaid',invoice,expiry:Math.floor(Date.now()/1000)+3600})
  }
  if(post&&pathname==='/api/market/'+taskId+'/sync'){if(paid){task.state='published';return json({status:'funded'})}return json({status:'unpaid',invoice})}
  return json({},404)
 })
 try{
  // Save a tab draft with checkout closed, then reload and find its entry under Post.
  await p.goto(base+'/#post/custom')
  const reward=p.getByLabel(tr('Reward in sats','Recompensa en sats'),{exact:true})
  await text('Enter a positive whole number of sats.','Ingresa una cantidad entera de sats mayor que cero.').waitFor()
  await p.locator('#field-title').fill(title);await p.locator('#field-details').fill('Check the public opening hours.')
  assert.equal(await reward.getAttribute('max'),null)
  for(const invalid of ['0','-1','0.5','9007199254740992']){
   await reward.fill(invalid);await button('Save draft','Guardar borrador').click()
   assert.equal(creates,0);assert.equal(checkouts,0)
  }
  await p.getByRole('alert').filter({hasText:tr('too large','demasiado grande')}).waitFor()
  await reward.fill(String(amount));await button('Save draft','Guardar borrador').click()
  await text('Draft saved in this tab. Public checkout is not open yet.','El borrador está guardado en esta pestaña. El pago público aún no está disponible.').waitFor()
  assert.equal(creates,0)
  await p.goto(base+'/#post');await p.reload()
  await p.getByRole('link',{name:new RegExp(tr('Continue your draft','Continúa tu borrador'))}).click()
  assert.equal(await reward.inputValue(),String(amount))
  // A stale Save action can refresh the gate, but only Continue to payment may create a task.
  await button('Save draft','Guardar borrador').waitFor();open=true
  await button('Save draft','Guardar borrador').click();await button('Continue to payment','Continuar al pago').waitFor()
  assert.equal(creates,0)
  // Recheck that invalid amounts cannot submit even after checkout opens.
  for(const invalid of ['0','-1','0.5','9007199254740992']){
   await reward.fill(invalid);await button('Continue to payment','Continuar al pago').click()
   assert.equal(creates,0);assert.equal(checkouts,0)
  }
  await reward.fill(String(amount));await text('The worker gets 12,501 sats','La persona recibe 12.501 sats').waitFor()
  await button('Continue to payment','Continuar al pago').click()
  await heading('Checkout unavailable','Pago no disponible').waitFor()
  await text('Your Lightning provider currently accepts invoices up to 10000 sats.','Tu proveedor de Lightning acepta actualmente facturas de hasta 10000 sats.').waitFor()
  assert.equal(task.reward,amount);assert.equal(task.state,'draft');assert.equal(creates,1)
  assert.equal(await link('Open wallet','Abrir billetera').count(),0)
  providerStatus=503;await button('Try again','Volver a intentar').click()
  await text('Lightning invoices are temporarily unavailable. Your task is saved.','Las facturas Lightning no están disponibles por el momento. Tu tarea está guardada.').waitFor()
  assert.equal(await link('Open wallet','Abrir billetera').count(),0)
  // Resume the saved server task after the provider can issue the invoice.
  await link('Your posts','Tus publicaciones').click()
  await text('Awaiting prepayment','Pendiente de prepago').waitFor()
  providerStatus=200;await link('Resume checkout','Continuar con el pago').click()
  await text('Awaiting payment.','Pendiente de pago.').waitFor()
  await text('Invoice expires at','La factura vence a las').waitFor();await text('12,501 sats','12.501 sats').waitFor()
  assert.equal(await link('Open wallet','Abrir billetera').getAttribute('href'),'lightning:'+invoice)
  await p.waitForFunction(()=>{const c=document.querySelector('canvas.qr');return c?.width===360&&c.getContext('2d').getImageData(0,0,1,1).data[3]===255})
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
  assert.equal(await heading('Task published','Tarea publicada').count(),0)
  const check=button('Check payment','Comprobar pago')
  await Promise.all([p.waitForResponse(r=>r.url().endsWith('/sync')),check.click()])
  assert.equal(task.state,'draft');paid=true
  await check.click();await heading('Task published','Tarea publicada').waitFor()
  await text('Payment confirmed. Workers can now open your task.','Pago confirmado. Los participantes ya pueden abrir la tarea.').waitFor()
  await text('12,501 sats reward','Recompensa de 12.501 sats').waitFor()
  await link('See published task','Ver tarea publicada').click()
  await p.getByRole('heading',{name:title,exact:true}).waitFor()
  assert.equal(creates,1);assert.equal(checkouts,3);assert.deepEqual(errors,[]);assert.deepEqual(outside,[])
 }finally{await p.close()}
}
;(async()=>{
 const {bech32}=await import('@scure/base'),ts=BigInt(Math.floor(Date.now()/1000))
 const words=Array.from({length:7},(_,i)=>Number(ts>>BigInt(5*(6-i))&31n)).concat([1,1,20],Array(52).fill(0),Array(104).fill(0))
 // Deliberately unsigned fixture, with an amount of 12,501 sats in the BOLT11 prefix.
 const invoice=bech32.encode('lnbc125010n',words,2000)
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 try{for(const [name,engine] of Object.entries({chromium,webkit})){
  const browser=await engine.launch({executablePath:process.env[name.toUpperCase()+'_BIN']})
  try{for(const mobile of [true,false])for(const es of [false,true]){
   await run(browser,'http://127.0.0.1:'+server.address().port,{es,mobile},invoice)
   console.log('PASS',name,mobile?'phone':'desktop',es?'ES':'EN','saved drafts, provider refusal, 12,501-sat invoice, payment-confirmed publication')
  }}finally{await browser.close()}
 }}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
})().catch(e=>{console.error(e);process.exitCode=1})
