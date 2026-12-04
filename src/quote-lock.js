import {getPubKeyFromPrivKey} from '@cashu/cashu-ts'
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('')
export async function quoteLock(secret){
 if(!/^[a-f0-9]{64}$/.test(secret))throw Error('Wallet key unavailable')
 const raw=Uint8Array.from(secret.match(/../g),x=>parseInt(x,16))
 const key=await crypto.subtle.importKey('raw',raw,{name:'HMAC',hash:'SHA-256'},false,['sign'])
 const bytes=new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode('open-work-brain:forge:nut20:funding:v1')))
 return {pubkey:hex(getPubKeyFromPrivKey(bytes)),privkey:hex(bytes)}
}

// The one operator-issued invoice is configured once. Never generate an invoice on read or refill.
export async function bootstrapQuote(env,wallet){
 const seed=JSON.parse(env.FORGE_BOOTSTRAP||'null')
 if(!seed||seed.unit!=='sat'||seed.amount!==1000||!/^lnbc10u1[0-9a-z]+$/i.test(seed.request))throw Error('Funding has not been configured')
 const lock=await quoteLock(env.WALLET_KEY)
 const live=await wallet.checkMintQuoteBolt11(seed.quote)
 if(live.quote!==seed.quote||live.request!==seed.request||live.unit!=='sat'||Number(live.amount?.toString())!==1000||live.pubkey!==lock.pubkey||seed.pubkey!==lock.pubkey)throw Error('Funding quote binding mismatch')
 return live
}
