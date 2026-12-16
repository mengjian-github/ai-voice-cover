importScripts('stretch.js');
self.onmessage=async ({data:{voice,back,rate,pitch,form,level,vocal,delay}})=>{
 try {
 const channels=Math.max(voice.length,back.length), n=voice[0].length;
 const offset=back.length?Math.round(delay*rate/1000):0;
 const start=Math.max(offset,0), music=Math.max(-offset,0);
 const length=Math.max(n+start,(back[0]?.length||0)+music);
 const m=await SignalsmithStretch(); m._main(); m._presetDefault(voice.length,rate);
 const lag=m._inputLatency()+m._outputLatency(), block=1024;
 const ptr=m._setBuffers(voice.length,block);
 m._setTransposeSemitones(pitch,0); m._setFormantSemitones(form,true); m._setFormantBase(180/rate);
 const plane=c=>new Float32Array(m.exports?.memory.buffer||m.HEAP8.buffer,ptr+4*c*block,block);
 const shifted=voice.map(()=>new Float32Array(n));
 let sent=0;
 for(let i=0;i<n+lag;i+=block){
   const progress=Math.floor(i/(n+lag)*85);
   if(progress>sent)postMessage({progress:sent=progress});
   voice.forEach((a,c)=>{const v=plane(c); v.fill(0); v.set(a.subarray(i,i+block))});
   m._process(block,block);
   const dst=i-lag;
   if(dst+block>0) shifted.forEach((a,c)=>a.set(plane(c+voice.length).subarray(Math.max(0,-dst),Math.min(block,n-dst)),Math.max(0,dst)));
 }
 // Match the level of the processed take before mixing. Keep the same
 // gain across channels, limit compensation for unusually weak material.
 if(pitch||form){
   let dryEnergy=0,wetEnergy=0;
   for(let c=0;c<voice.length;c++) for(let i=0;i<n;i++){
     dryEnergy+=voice[c][i]**2; wetEnergy+=shifted[c][i]**2;
   }
   if(!wetEnergy)throw Error('silence');
   const gain=Math.min(6,Math.sqrt(dryEnergy/wetEnergy));
   for(const samples of shifted)for(let i=0;i<n;i++)samples[i]*=gain;
 }
 const result=[];let peak=0;
 for(let c=0;c<channels;c++){
   const original=voice[c%voice.length], wet=pitch||form?shifted[c%voice.length]:original, bed=back[c%back.length];
   const a=new Float32Array(length), b=new Float32Array(length);
   for(let i=0;i<length;i++){
     const bg=bed&&i>=music&&i<music+bed.length?bed[i-music]*level/100:0;
     const j=i-start, on=j>=0&&j<n;
     a[i]=bg+(on?original[j]*vocal/100:0); b[i]=bg+(on?wet[j]*vocal/100:0);
     peak=Math.max(peak,Math.abs(a[i]),Math.abs(b[i]));
   }
   result.push(a,b);
 }
 postMessage({progress:94});
 if(!Number.isFinite(peak)||!peak) throw Error('silence');
 if(peak>.97) for(const a of result) for(let i=0;i<length;i++) a[i]*=.97/peak;
 postMessage({result},result.map(x=>x.buffer));
 }catch(e){postMessage({error:e.message})}
};
