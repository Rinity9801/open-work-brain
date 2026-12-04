// Both entry points resolve the same $60 invoice. No standalone demo payment is offered.
import {campaignCheckout,fundingState} from './campaign-pay.js'
export async function demoFundingState(env){
 const {status,unitSats}=await fundingState(env)
 const row=await env.DB.prepare('SELECT EXISTS(SELECT 1 FROM demo_credit) AS credited').first()
 return {status,unitSats,credited:!!row?.credited}
}
export async function demoCheckout(env,options={}){
 const b=await campaignCheckout(env,options)
 return {...b,credited:!!(await env.DB.prepare('SELECT 1 AS n FROM demo_credit LIMIT 1').first())}
}
// Put this in the same transaction that accepts the server-verified venue winner.
// Retrying an existing credit is a no-op. Any different winner fails the singleton constraint.
export function demoCredit(db,captureId){
 return db.prepare("INSERT INTO demo_credit(id,capture,worker,at) SELECT 1,w.id,w.worker,unixepoch()*1000 FROM caracas_demo_winner w WHERE w.id=? AND NOT EXISTS(SELECT 1 FROM demo_credit d WHERE d.capture=w.id AND d.worker=w.worker)").bind(captureId)
}
