import assert from 'node:assert/strict'
import {bech32} from '@scure/base'
import {createNewMintKeys,serializeMintKeys,createBlindSignature,createDLEQProof,pointFromHex,getPubKeyFromPrivKey} from '@cashu/cashu-ts'
import {yOf} from '../../src/funding.js'
const hex=b=>Buffer.from(b).toString('hex')
const int5=(n,len)=>Array.from({length:len},(_,i)=>Math.floor(n/32**(len-1-i))%32)
export function invoice(sats,time,salt){
 return bech32.encode('lnbc'+(sats*10)+'n',[...int5(Math.floor(time/1000),7),1,1,20,...bech32.toWords(Buffer.alloc(32,salt)),...Array(104).fill(0)],2000)
}
export class Fake{
 constructor(){this.n=0;this.quotes=new Map();this.saved=new Map();this.issues=0;this.now=Date.now();this.ks=createNewMintKeys(16,undefined,{versionByte:0,unit:'sat'});const id=this.ks.keysetId,keys=serializeMintKeys(this.ks.pubKeys);this.k={id,keys,toMintKeyset:()=>({id,unit:'sat',input_fee_ppk:0}),toMintKeys:()=>({id,keys})};this.mint={restore:async({outputs})=>({outputs,signatures:outputs.map(o=>this.saved.get(o.B_))})}}
 getMintInfo(){return {isSupported:()=>({disabled:false,params:[{method:"bolt11",unit:"sat",min_amount:1,max_amount:10000000}]}),maxArrayLength:1000}}
 async loadMint(){}
 async createLockedMintQuote(amount,pubkey){const quote='q'+ ++this.n,q={amount,unit:'sat',pubkey,quote,state:'UNPAID',expiry:Math.floor(this.now/1000)+3600,request:invoice(amount+(this.badEncoded?1:0),this.now,this.n)};this.quotes.set(quote,q);return {...q}}
 async checkMintQuoteBolt11(q){return {...this.quotes.get(q),...this.override}}
 getKeyset(){return this.k}
 async prepareMint(_,amount,q,auth,ot){assert.equal(hex(getPubKeyFromPrivKey(Buffer.from(auth.privkey,'hex'))),q.pubkey);return {q,outputData:ot.data}}
 async completeMint({q,outputData}){
  const actual=this.quotes.get(q.quote);if(actual.state==='ISSUED')throw Error('already issued')
  this.issues++;actual.state='ISSUED'
  const proofs=outputData.map(o=>{const {amount,id,B_}=o.blindedMessage,priv=this.ks.privKeys[Number(amount.toString())],B=pointFromHex(B_),sig=createBlindSignature(B,priv,id),d=createDLEQProof(B,priv);const wire={id,amount,C_:sig.C_.toHex(true),dleq:{e:hex(d.e),s:hex(d.s)}};this.saved.set(B_,wire);return o.toProof(wire,this.k)})
  if(this.drop)throw Error('Response lost')
  if(this.noDleq)delete proofs[0].dleq
  return proofs
 }
 async checkProofsStates(ps){return ps.map(p=>({Y:yOf(p),state:this.spent?'SPENT':'UNSPENT'}))}
}
