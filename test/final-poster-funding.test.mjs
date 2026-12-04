import test from 'node:test'
import assert from 'node:assert/strict'
import {Fake} from './helpers/cashu.mjs'
import {exchange,dbFixture} from './helpers/campaign-ledger.mjs'
import {activateWalletLimit,campaignCheckout,fundingState,finalPosterFunding} from '../src/campaign-pay.js'
test('one additional invoice funds exactly 100 posters only after spendable ecash is verified',async()=>{
 const w=new Fake(),{db,d}=await dbFixture(w),env={DB:db,WALLET_KEY:'f3'.repeat(32),CAMPAIGN_ENABLED:'1'},o={now:()=>w.now,fetcher:exchange(w.now),walletFactory:()=>w}
 await activateWalletLimit(env,o);await campaignCheckout(env,{...o,create:true});w.quotes.get('q1').state='PAID';await campaignCheckout(env,o)
 const committed=()=>d.prepare('SELECT sats FROM lifetime_committed').get().sats,base=committed(),unit=(await fundingState(env)).unitSats
 const q=await finalPosterFunding(env,{...o,create:true});assert.equal(q.status,'unpaid');assert.equal((await finalPosterFunding(env,{...o,create:true})).invoice,q.invoice);assert.equal(w.n,2);assert.equal(w.quotes.get('q2').amount,unit*100);assert.equal(committed(),base+unit*100);assert.equal((await fundingState(env)).totalSats,unit*50)
 w.quotes.get('q2').state='PAID';await finalPosterFunding(env,o);assert.equal((await fundingState(env)).totalSats,unit*150);assert.equal(d.prepare("SELECT budget FROM missions WHERE id='campaign:caracas-50-v1'").get().budget,150*unit);assert.equal(committed(),base+unit*100);assert.equal((await finalPosterFunding(env,{...o,create:true})).status,'funded')
})
