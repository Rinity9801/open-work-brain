// Only the original file stays on the phone. Store a small receipt for each
// acknowledged part so a reselected file can resume safely after a reload.
const prefix='/api/market/upload-';
const retry='Your video is still selected. Tap Retry upload to continue where you left off.';
const changed='This video has changed. Try again to upload it from the beginning.';
const verifiedFiles=new WeakMap();

function send(endpoint,body,signal,onProgress){
 return new Promise((resolve,reject)=>{
  signal.throwIfAborted();
  const xhr=new XMLHttpRequest(),abort=()=>xhr.abort(),binary=body instanceof Blob;
  xhr.open('POST',prefix+endpoint);xhr.responseType='json';xhr.timeout=15*60*1000;
  xhr.setRequestHeader('Content-Type',binary?'application/octet-stream':'application/json');
  xhr.upload.onprogress=e=>{if(e.lengthComputable)onProgress?.(e.loaded)};
  signal.addEventListener('abort',abort,{once:true});
  xhr.onloadend=()=>signal.removeEventListener('abort',abort);
  xhr.onerror=xhr.ontimeout=xhr.onabort=()=>reject(Error(retry));
  xhr.onload=()=>{
   if(xhr.status>=200&&xhr.status<300&&xhr.response)return resolve(xhr.response);
   let message=xhr.response?.error||retry;
   if(xhr.status===404||xhr.status===410)message='Your upload expired. Tap Retry upload to restart with this video.';
   if(xhr.status===429)message='Uploads are busy. Keep your video selected and retry in a few minutes.';
   if(xhr.status>=500)message=retry;
   reject(Object.assign(Error(message),{status:xhr.status}));
  };
  xhr.send(binary?body:JSON.stringify(body));
 });
}
async function digest(blob){
 let bytes;
 try{bytes=await blob.arrayBuffer()}catch{throw Error('Your phone could not read this file. Save it to your phone and choose it again.')}
 const hash=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
}
export async function sendTaskVideo(payload,file,mime,{signal,state,remember,reset,progress,partStarted,saving}){
 const partBlob=(i,bytes)=>file.slice(i*bytes,Math.min((i+1)*bytes,file.size));
 if(state&&verifiedFiles.get(file)!==state){
  // A new selection can share the name, size and timestamp of another
  // clip. Verify saved bytes even if the previous finish already succeeded.
  const known=state.pendingHash?[...state.hashes,state.pendingHash]:state.hashes;
  for(let i=0;i<known.length;i++){
   signal.throwIfAborted();
   if(await digest(partBlob(i,state.chunkBytes))!==known[i]){reset();throw Error(changed)}
  }
 }
 const start=await send('start',{...payload,file:{name:file.name,mime,size:file.size}},signal);
 if(start.id)return start; // A successful finish may have lost its reply.
 const {uploadId,chunkBytes}=start;
 if(typeof uploadId!=='string'||!uploadId||!Number.isSafeInteger(chunkBytes)||chunkBytes<1024*1024||chunkBytes>64*1024*1024)throw Error(retry);
 if(state?.uploadId!==uploadId||state.chunkBytes!==chunkBytes){
  state={uploadId,chunkBytes,hashes:[]};remember(state);
 }
 verifiedFiles.set(file,state);
 const n=Math.ceil(file.size/chunkBytes);
 progress(Math.min(file.size,state.hashes.length*chunkBytes)/file.size);
 try{
  for(let i=state.hashes.length;i<n;i++){
   signal.throwIfAborted();
   partStarted(i+1,n);
   const slice=partBlob(i,chunkBytes),hash=await digest(slice);
   // The server may accept a part whose reply is lost. Also verify those
   // bytes before reusing the receipt with another File object.
   state.pendingHash=hash;remember(state);
   const ack=await send('part?uploadId='+encodeURIComponent(uploadId)+'&part='+(i+1),slice,signal,sent=>progress((i*chunkBytes+sent)/file.size));
   if(ack.ok!==true)throw Error(retry);
   state.hashes.push(hash);delete state.pendingHash;remember(state);progress(Math.min((i+1)*chunkBytes,file.size)/file.size);
  }
  saving();return await send('finish',{uploadId},signal);
 }catch(e){
  // If storage lost a previously acknowledged part, replay the parts on the
  // next attempt. Existing identical bytes can be safely acknowledged again.
  if(e.status===404||e.status===410||e.message==='One or more video parts are missing. Retry the upload.')remember(null);
  if(e.message==='This part belongs to a different recording. Choose the video again.'){reset();throw Error(changed)}
  throw e;
 }
}
