import test from 'node:test'
import assert from 'node:assert/strict'
import {createNewMintKeys,serializeMintKeys,OutputData,createBlindSignature,pointFromHex,hashToCurve} from '@cashu/cashu-ts'
test('a restored blinded Cashu output unblinds to the same spendable proof following a lost response',()=>{
 const keys=createNewMintKeys(8,undefined,{versionByte:0,unit:'sat'}),id=keys.keysetId,denom=8,pub={id,keys:serializeMintKeys(keys.pubKeys)}
 const out=OutputData.createSingleRandomData(denom,id),stored=JSON.stringify(OutputData.serialize(out))
 const sig=createBlindSignature(pointFromHex(out.blindedMessage.B_),keys.privKeys[denom],id)
 const wire={id,amount:denom,C_:sig.C_.toHex(true)}
 const proof=OutputData.deserialize(JSON.parse(stored)).toProof(wire,pub)
 assert.equal(proof.C,out.toProof(wire,pub).C)
 const expected=hashToCurve(new TextEncoder().encode(proof.secret)).multiply(BigInt('0x'+Buffer.from(keys.privKeys[denom]).toString('hex'))).toHex(true)
 assert.equal(proof.C,expected);assert.equal(Number(proof.amount.toString()),denom)
})
