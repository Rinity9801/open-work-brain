// Start an isolated local workerd with D1 and R2. Never contacts a mint or uses a Cloudflare account.
// node test/helpers/testimonial-preview.mjs <new local state directory> <loopback port>
import {DatabaseSync} from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {dbFixture,exchange} from './campaign-ledger.mjs'
import {Fake} from './cashu.mjs'
import {lockedDeposit} from '../../src/market-pay.js'
import {activateWalletLimit} from '../../src/campaign-pay.js'
import {reviewerKey} from '../../src/reviewer.js'

const root=fileURLToPath(new URL('../../',import.meta.url))
const state=process.argv[2],port=Number(process.argv[3])
if(!state||!Number.isInteger(port)||port<1024||port>65535)throw Error('Supply a private local state directory and a port (1024–65535)')
const dir=path.resolve(state),config=path.join(dir,'preview-wrangler.json'),wrangler=path.join(root,'node_modules/.bin/wrangler')
fs.mkdirSync(dir,{recursive:true,mode:0o700})
if(!fs.existsSync(config)&&fs.readdirSync(dir).length)throw Error('Use a fresh directory for this fixture')
const npub='npub1yxd53jkacz02yxfskkcmuwpscnfgzxx4mfpem6fs96a0jze8dfasgx3ylt'
const vars={CARACAS_REVIEWER_NPUB:npub,CAMPAIGN_ENABLED:'0',LIVE_PAYMENTS:'off'}
const options={name:'openwork-testimonial-local',main:path.join(root,'src/worker.js'),compatibility_date:'2026-09-23',assets:{directory:path.join(root,'public'),binding:'ASSETS',run_worker_first:['/api/*']},r2_buckets:[{binding:'IMPRESSION_VIDEOS',bucket_name:'openwork-testimonial-test-fixtures'}],d1_databases:[{binding:'DB',database_name:'openwork-qa',database_id:'10000000-0000-0000-0000-000000000001'}],vars}
fs.writeFileSync(config,JSON.stringify(options),{mode:0o600})
const baseArgs=['--local','--config',config,'--persist-to',path.join(dir,'state')]
function run(args){const r=spawnSync(wrangler,args,{stdio:'inherit',env:{...process.env,WRANGLER_SEND_METRICS:'false'}});if(r.status!==0)process.exit(r.status||1)}
run(['d1','execute','DB',...baseArgs,'--command','SELECT 1'])
const d1=path.join(dir,'state/v3/d1/miniflare-D1DatabaseObject'), file=fs.readdirSync(d1).find(f=>/^[a-f0-9]{64}\.sqlite$/.test(f))
const d=new DatabaseSync(path.join(d1,file))
if(!d.prepare("SELECT 1 FROM sqlite_master WHERE name='impression_answers'").get()){
 const w=new Fake(),{db}=await dbFixture(w,{d})
 const env={DB:db,WALLET_KEY:'f3'.repeat(32),CAMPAIGN_ENABLED:'1'},o={create:true,unitSats:1925,now:()=>w.now,walletFactory:()=>w,fetcher:exchange(w.now)}
 await activateWalletLimit(env,o);d.exec('INSERT INTO impression_price VALUES(1,1925,1)')
 await lockedDeposit(env,'leo-impressions-v1',9625,o);w.quotes.get('q1').state='PAID';await lockedDeposit(env,'leo-impressions-v1',9625,o)
 // Only this disposable fixture knows the reviewer session. Never reuse it outside loopback.
 const token=crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','')
 d.prepare("UPDATE workers SET token_hash=? WHERE id='b'").run(createHash('sha256').update(token).digest('hex'))
 d.prepare("INSERT INTO reviewer_login(worker,pubkey,until_ms,deadline) VALUES('b',?,?,0)").run(reviewerKey(npub),Date.now()+7*86400000)
 fs.writeFileSync(path.join(dir,'reviewer-session'),token,{mode:0o600})
}
d.close()
const protocol=process.env.LOCAL_HTTPS==='1'?'https':'http'
console.log('Local fixture: '+protocol+'://127.0.0.1:'+port+'/market#first-impressions')
run(['dev',...baseArgs,'--ip','127.0.0.1','--port',String(port),'--local-protocol',protocol])
