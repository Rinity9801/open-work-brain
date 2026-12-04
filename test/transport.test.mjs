import test from 'node:test';import assert from 'node:assert/strict';import {forgeRequest} from '../src/forge-transport.js'
test('Forge transport never follows redirects, sends no browser credentials, and never retries POSTs',async()=>{
 let seen=0;const req={endpoint:'https://forge.flashapp.me/v1/checkstate',method:'POST',requestBody:{Ys:['test']}}
 await assert.rejects(forgeRequest(req,async(_url,init)=>{seen++;assert.equal(init.redirect,'manual');assert.equal(init.headers.authorization,undefined);assert.deepEqual(JSON.parse(init.body),{Ys:['test']});return new Response(null,{status:307,headers:{location:'https://other.invalid'}})}),/redirect/)
 assert.equal(seen,1);await assert.rejects(forgeRequest({...req,endpoint:'https://other.invalid/v1/checkstate'},()=>{throw Error('unexpected call')}),/Invalid mint endpoint/)
})
