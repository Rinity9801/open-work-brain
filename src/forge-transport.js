// Workers accepts manual redirects. Reject them here before any bearer proof can leave Forge.
import {Mint,JSONInt,MintOperationError} from '@cashu/cashu-ts'
const origin='https://forge.flashapp.me'
export function forgeMint(){return new Mint(origin,{customRequest:forgeRequest})}
export async function forgeRequest({endpoint,method,requestBody},sender=fetch){
 const url=new URL(endpoint)
 if(url.origin!==origin||url.username||url.password||!url.pathname.startsWith('/v1/'))throw Error('Invalid mint endpoint')
 const hasBody=requestBody!==undefined
 const res=await sender(url,{method:method||(hasBody?'POST':'GET'),redirect:'manual',headers:{accept:'application/json',...(hasBody?{'content-type':'application/json'}:{})},body:hasBody?JSONInt.stringify(requestBody):undefined,signal:AbortSignal.timeout(20000)})
 if(res.status>=300&&res.status<400)throw Error('Unexpected mint redirect')
 if(res.ok)return JSONInt.parse(await res.text(),undefined,{strict:true})
 let code;try{code=(await res.json()).code}catch{}
 if(Number.isSafeInteger(code))throw new MintOperationError(code,'Forge rejected the request')
 throw Error('Mint HTTP '+res.status)
}
