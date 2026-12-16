export const rate=44100;
export type Mix={urls:string[]; paths:string[]; duration:number};
export function release(mix?:Mix){mix?.urls.forEach(url=>URL.revokeObjectURL(url))}
export async function decode(file:File){
 const audio=await new OfflineAudioContext(2,1,rate).decodeAudioData(await file.arrayBuffer());
 return Array.from({length:Math.min(2,audio.numberOfChannels)},(_,i)=>audio.getChannelData(i));
}
function encode(ch:Float32Array[]){
 const bytes=ch.length*2, n=ch[0].length, length=bytes*n;
 const data=new DataView(new ArrayBuffer(44+length));
 const tag=(pos:number,s:string)=>[...s].forEach((c,i)=>data.setUint8(pos+i,c.charCodeAt(0)));
 const long=(pos:number,v:number)=>data.setUint32(pos,v,true);
 const short=(pos:number,v:number)=>data.setInt16(pos,v,true);
 tag(0,'RIFF');long(4,36+length);tag(8,'WAVEfmt ');long(16,16);short(20,1);short(22,ch.length);long(24,rate);long(28,rate*bytes);short(32,bytes);short(34,16);tag(36,'data');long(40,length);
 let k=44,peak=0,bin=0,path='';
 for(let i=0;i<n;i++){
  for(let j=0;j<ch.length;j++){
   const sample=ch[j][i];short(k,Math.round(sample*32767));k+=2;peak=Math.max(peak,Math.abs(sample));
  }
  if((i+1)*320>=(bin+1)*n){const h=Math.round(peak*46);path+=`M${bin*3+1} ${46-h}v${2*h}`;peak=0;bin++}
 }
 return {url:URL.createObjectURL(new Blob([data.buffer],{type:'audio/wav'})),path};
}
export function mixResult(data:Float32Array[]):Mix{
 const pair=[0,1].map(side=>encode(data.filter((_,i)=>i%2===side)));
 return {urls:pair.map(x=>x.url),paths:pair.map(x=>x.path),duration:data[0].length/rate};
}
export const time=(s:number)=>`${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}`;
