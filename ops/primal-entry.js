import {BunkerSigner,createNostrConnectURI} from 'nostr-tools/nip46'
import {generateSecretKey,getPublicKey} from 'nostr-tools/pure'
export function connect(){const sk=generateSecretKey(),uri=createNostrConnectURI({clientPubkey:getPublicKey(sk),relays:['wss://relay.primal.net'],secret:crypto.randomUUID(),perms:['sign_event:27235'],name:'OpenWork',url:location.origin});return {uri,start:()=>BunkerSigner.fromURI(sk,uri,{},120000)}}
