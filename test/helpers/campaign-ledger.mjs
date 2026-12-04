import {DatabaseSync} from 'node:sqlite'
import fs from 'node:fs'
import {hashToCurve} from '@cashu/cashu-ts'
import {proofSeal} from '../../src/funding.js'
export function exchange(time,{coin='78125.00',kraken='78125.00000',coinAt=time,krakenAt=time,code=200}={}){
 return async url=>new Response(JSON.stringify(url.includes('coinbase')?{price:coin,time:new Date(coinAt).toISOString()}:{error:[],result:{XXBTZUSD:[[kraken,'0.3',krakenAt/1000]]}}),{status:code})
}
export async function dbFixture(w,{through="9999.sql"}={}){
 const d=new DatabaseSync(':memory:')
 for(const f of fs.readdirSync(new URL('../../migrations/',import.meta.url)).filter(f=>f.endsWith('.sql')&&f<=through).sort())d.exec(fs.readFileSync(new URL('../../migrations/'+f,import.meta.url),'utf8'))
 const db={prepare(sql){const s=d.prepare(sql);const b=(...v)=>({bind:b,all:async()=>({results:s.all(...v)}),first:async(k)=>{const row=s.get(...v);return k?row?.[k]:row},run:()=>s.run(...v)});return b()},async batch(items){d.exec('BEGIN');try{const result=[];for(const i of items)result.push(i.run());d.exec('COMMIT');return result}catch(e){d.exec('ROLLBACK');throw e}}}
 // Bootstrap using the normal guards. Only the separate test mint creates real blind signatures.
 d.exec("INSERT INTO wallet_funding VALUES('boot',1,'open',1000,'old','invoice','bootstrap',9999999999,NULL,1,1);UPDATE wallet_funding SET status='minting',outputs_enc='old' WHERE id='boot'")
 d.prepare("INSERT INTO wallet_keysets VALUES(?,'sat',0,?,1)").run(w.k.id,JSON.stringify(w.k.keys))
 for(const n of [512,256,128,64,32,8]){
  const secret=crypto.randomUUID(),point=hashToCurve(new TextEncoder().encode(secret)),y=point.toHex(true),
   C=point.multiply(BigInt('0x'+Buffer.from(w.ks.privKeys[n]).toString('hex'))).toHex(true)
  const note={id:w.k.id,secret,C,amount:n},enc=await proofSeal({WALLET_KEY:'f3'.repeat(32)},y,note)
  d.prepare("INSERT INTO wallet_proofs(y,keyset,amount,enc,origin) VALUES(?,?,?,?,'boot')").run(y,note.id,n,enc)
 }
 d.exec("UPDATE wallet_funding SET status='funded' WHERE id='boot'; INSERT INTO workers(id,token_hash,created) VALUES('a','a',1),('b','b',1);INSERT INTO caracas_members VALUES('a',1),('b',1);INSERT INTO network_fee_reserves VALUES('earlier',45);")
 return {d,db}
}
