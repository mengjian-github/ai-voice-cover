import vm from 'node:vm'; import fs from 'node:fs';
let answer;
const context=vm.createContext({console,importScripts:run,postMessage:x=>{if(!x.progress) answer=x},setTimeout,clearTimeout,TextDecoder,TextEncoder,atob});context.self=context;
function run(name){vm.runInContext(fs.readFileSync('public/dsp/'+name,'utf8'),context)}run('render.js');
function check(name,value,unit,lo,hi){
 const ok=value>=lo&&value<=hi;
 console.log('MEASURE '+JSON.stringify({name,ok,value,unit,detail:`bounds ${lo}..${hi}`}));
 if(!ok)process.exitCode=1;
}
for(const [label,pitch,form] of [['velvet',0,-2],['lift',2,1],['neutral',0,0],['lower',-6,-2],['octave',12,-2]]){
 const rate=44100; const voice=[Float32Array.from({length:rate*3},(_,i)=>.5*Math.sin(i*2*Math.PI*220/rate))];
 await context.onmessage({data:{voice,back:[],rate,pitch,form,level:60,vocal:100,delay:0}}); if(answer.error)throw Error(answer.error);
 const [dry,a]=answer.result; let hz=0,peak=0,rms=0,difference=0;
 for(let i=0;i<a.length;i++){
  if(i>=rate&&i<2*rate&&a[i]>0&&a[i-1]<=0)hz++;
  peak=Math.max(peak,Math.abs(a[i]));rms+=a[i]*a[i];difference+=Math.abs(a[i]-dry[i]);
 }
 const expected=Math.round(220*2**(pitch/12));
 check(label+' pitch',hz,'Hz',expected-3,expected+3);
 check(label+' length',a.length/rate,'s',3,3);
 check(label+' peak',20*Math.log10(peak),'dBFS',-12,-.2);
 check(label+' level',10*Math.log10(rms/a.length),'dBFS',-15,-5);
 check(label+' average change',difference/a.length,'amplitude',(pitch||form) ? .00001 : 0,pitch||form?1:0);
}
