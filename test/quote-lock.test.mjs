import test from 'node:test'
import assert from 'node:assert/strict'
import {bootstrapQuote,quoteLock} from '../src/quote-lock.js'
test('only the configured Forge invoice and its signing key are accepted',async()=>{
 const key='1'.repeat(64);const a=await quoteLock(key);assert.notEqual(a.privkey,key)
 const seed={unit:'sat',amount:1000,request:'lnbc10u1xxxx',pubkey:a.pubkey,quote:'fixture'}
 const env={WALLET_KEY:key,FORGE_BOOTSTRAP:JSON.stringify(seed)}
 assert.deepEqual(await bootstrapQuote(env,{checkMintQuoteBolt11:async()=>seed}),seed)
 for(const patch of [{pubkey:'wrong'},{amount:1001},{quote:'else'},{unit:'usd'},{request:'unexpected'}]){
  await assert.rejects(bootstrapQuote(env,{checkMintQuoteBolt11:async()=>({...seed,...patch})}))
 }
})
