import test from 'node:test'
import assert from 'node:assert/strict'
import {Fake} from './helpers/cashu.mjs'
import {dbFixture,exchange} from './helpers/campaign-ledger.mjs'
import {lockedDeposit} from '../src/market-pay.js'
import {activateWalletLimit} from '../src/campaign-pay.js'
test('one prepaid testimonial invoice opens five spots and converts each approval into one dollar of earnings',async()=>{
 const w=new Fake(),{d,db}=await dbFixture(w),env={DB:db,WALLET_KEY:'f3'.repeat(32),CAMPAIGN_ENABLED:'1'},o={create:true,unitSats:1925,now:()=>w.now,walletFactory:()=>w,fetcher:exchange(w.now)}
 await activateWalletLimit(env,o);d.exec('INSERT INTO impression_price VALUES(1,1925,1)')
 for(let n=0;n<6;n++)d.prepare('INSERT INTO workers(id,token_hash,created) VALUES(?,?,1)').run('w'+n,'w'+n)
 const attempt=n=>d.prepare("INSERT INTO impression_answers(id,worker,at,answer) VALUES(?,?,1,'Honest first impression.')").run('r'+n,'w'+n)
 const sync=()=>lockedDeposit(env,'leo-impressions-v1',9625,o)
 assert.throws(()=>attempt(0),/no funded spots/)
 const invoice=(await sync()).invoice;assert.ok(invoice);assert.equal((await sync()).invoice,invoice)
 w.quotes.get('q1').state='PAID';assert.equal((await sync()).status,'funded')
 for(let n=0;n<5;n++)attempt(n)
 assert.throws(()=>attempt(5),/no funded spots/);d.exec("UPDATE impression_answers SET state='declined' WHERE id='r0'");attempt(5)
 const before=d.prepare('SELECT sats FROM lifetime_committed').get().sats
 d.exec("UPDATE impression_answers SET state='accepted' WHERE state='pending'")
 assert.equal(d.prepare("SELECT SUM(amount) AS n FROM submissions WHERE mission='leo:impressions' AND state='accepted'").get().n,9625)
 assert.equal(d.prepare('SELECT sats FROM lifetime_committed').get().sats,before);assert.throws(()=>d.exec("UPDATE impression_answers SET state='accepted' WHERE id='r1'"),/invalid decision/)
})
