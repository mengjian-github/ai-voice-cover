'use client';
import {track as trackEvent} from '../../lib/shipsite-events';
import {useState,useRef,useEffect,type MouseEvent as ReactMouseEvent} from 'react';
import {ToolFrame,Dropzone,PrimaryAction} from '../Layout';
import type {uiStringsFor} from '../../lib/ui-strings';
import {rate,time,decode,mixResult,release,type Mix} from './sound';
type UiStrings=ReturnType<typeof uiStringsFor>['studio'];
const defaults={pitch:0,form:-2,vocal:100,level:60,delay:0};
const presets={velvet:[0,-2],lift:[2,1],neutral:[0,0]};
function Listen({mix,u}:{mix:Mix;u:UiStrings}){
 const [side,setSide]=useState(1),[pos,position]=useState(0),[playing,play]=useState(false),[error,fail]=useState(false);
 const audio=useRef<(HTMLAudioElement|null)[]>([]),box=useRef<HTMLDivElement>(null);
 const active=()=>audio.current[side]!;
 const percent=100*pos/mix.duration;
 function start(el:HTMLAudioElement){fail(false);el.play().catch(e=>{if(e.name!=='AbortError'){play(false);fail(true)}})}
 function change(next:number){const el=active(),run=!el.paused;el.pause();const target=audio.current[next]!;target.currentTime=el.currentTime;position(target.currentTime);setSide(next);if(run)start(target)}
 useEffect(()=>{box.current?.scrollIntoView({block:'nearest'})},[]);
 useEffect(()=>{const id=setInterval(()=>{if(playing)position(audio.current[side]?.currentTime||0)},50);return ()=>clearInterval(id)},[side,playing]);
 return <div className="listen" data-tool-output="" data-state="result" ref={box}>
 <div className="transport"><strong>{u.mix}</strong><select id="mode" data-tool-input="mode" aria-label={u.mode} value={side?'processed':'original'} onChange={e=>change(+(e.target.value==='processed'))}><option value="processed">{u.processed}</option><option value="original">{u.original}</option></select>
 <button className="play" data-playing={playing} onClick={()=>playing?active().pause():start(active())}>{playing?u.pause:u.play}</button>
 <a data-shipsite-export="wav" className="ss-primary export" download="vocal-mix.wav" href={mix.urls[1]} onClick={()=>trackEvent("export",{format:"wav"})}>{u.download}</a></div>
 {error&&<p role="alert">{u.audioFail}</p>}
 <div className="waves">{mix.paths.map((d,i)=><div key={i} data-listening={i===side}>
 <audio ref={el=>{audio.current[i]=el}} preload="auto" src={mix.urls[i]} onPlay={()=>play(true)} onPause={e=>{if(e.currentTarget===active()){play(false);position(e.currentTarget.currentTime)}}} onEnded={()=>{position(0);active().currentTime=0;play(false)}}/>
 <span>{i?u.processed:u.original}</span><svg viewBox="0 0 960 92" preserveAspectRatio="none" aria-hidden="true"><path d={d} stroke="currentColor" strokeWidth="2"/></svg></div>)}<i style={{left:`${percent}%`}}/></div>
 <label className="scrub" htmlFor="seek">{u.seek} <output>{time(pos)} / {time(mix.duration)}</output></label>
 <input type="range" id="seek" data-tool-input="seek" value={Math.min(pos,mix.duration)} min={0} max={mix.duration} step={0.01} aria-valuetext={time(pos)} onChange={e=>{position(active().currentTime=+e.target.value)}}/>
 <p>How did the same note sound? <a href="/contact/" target="_blank" rel="noopener">Send optional feedback (new tab)</a>. Your message does not grant permission to publish it.</p>
 </div>
}
export default function Editor({u,editVocal}:{u:UiStrings;editVocal?:string}){
 const [voice,setVoice]=useState<File>(),[back,setBack]=useState<File>(),[over,drag]=useState(false);
 const [settings,set]=useState(defaults),[effect,preset]=useState<keyof typeof presets>('velvet');
 const [busy,progress]=useState<number|null>(null),[mix,result]=useState<Mix>(),[error,fail]=useState('');
 const [mic,record]=useState<number|null>(null),rec=useRef<MediaRecorder|null>(null);
 const worker=useRef<Worker|null>(null),runId=useRef(0),options=useRef<HTMLDetailsElement>(null);
 const fileInput=useRef<HTMLInputElement>(null);
 const working=busy!==null,locked=working||mic!==null;
 // A click anywhere on the empty upload area opens the vocal picker; the area's own controls keep their own clicks.
 const openArea=(e:ReactMouseEvent<HTMLDivElement>)=>{
  if(voice||locked)return;
  if((e.target as Element).closest('a,button,label,input,select,textarea'))return;
  fileInput.current?.click();
 };
 // The first screen's "Edit your vocal" link: go to the editor and open the same picker, instead of only jumping.
 useEffect(()=>{
  const label=editVocal?.trim();if(!label)return;
  const links=[...document.querySelectorAll<HTMLAnchorElement>('a[href="#editor"]')].filter(a=>a.textContent?.trim()===label);
  const go=(e:Event)=>{e.preventDefault();document.getElementById('editor')?.scrollIntoView({block:'start'});if(!locked)fileInput.current?.click()};
  links.forEach(a=>a.addEventListener('click',go));
  return ()=>links.forEach(a=>a.removeEventListener('click',go));
 },[editVocal,locked]);
 const state=working?'working':error?'error':mix?'result':'idle';
 useEffect(()=>()=>release(mix),[mix]);
 useEffect(()=>()=>{runId.current++;worker.current?.terminate();rec.current?.stream.getTracks().forEach(t=>t.stop())},[]);
 const clear=()=>{result(undefined);fail('')};
 function choose(files:FileList|null,bed=false){
  if(!files?.length||locked)return;clear();
  if(files.length>(bed?1:2)){fail(u.tooMany);return}
  if(bed)setBack(files[0]);else {setVoice(files[0]);if(files[1])setBack(files[1])}
 }
 async function capture(){
  if(rec.current){rec.current.stop();return}
  clear();record(-1);let stream:MediaStream|undefined;
  try{
   stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
   const recorder=new MediaRecorder(stream),chunks:Blob[]=[];
   recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
   const started=Date.now();const clock=setInterval(()=>record(Math.floor((Date.now()-started)/1000)),500);
   recorder.onstop=()=>{clearInterval(clock);stream?.getTracks().forEach(t=>t.stop());record(null);rec.current=null;if(chunks.length)setVoice(new File(chunks,u.take,{type:recorder.mimeType}));else fail(u.micFail)};
   rec.current=recorder;recorder.start();record(0);
  }catch{stream?.getTracks().forEach(t=>t.stop());rec.current=null;record(null);fail(u.micFail)}
 }
 function cancel(){runId.current++;worker.current?.terminate();progress(null)}
 async function apply(){
  if(!voice||locked)return;
  document.getElementById("editor")?.setAttribute("data-shipsite-manual-tasks", "");
  clear();if(options.current)options.current.open=false;progress(0);
  const id=++runId.current;
  function abort(message:string){if(id===runId.current){cancel();trackEvent("task_error",{tool:"vocal-edit"});fail(message)}}
  let track:string=u.file;
  try{
   trackEvent("task_start",{tool:"vocal-edit"});
   const a=await decode(voice);track=u.back;const b=back?await decode(back):[];
   if(id!==runId.current)return;
   progress(4);track='';const w=new Worker('/dsp/render.js');worker.current=w;
   w.onerror=()=>abort(u.badRender);
   w.onmessage=({data})=>{
    if(id!==runId.current)return;
    if(data.error)return abort(data.error==='silence'?u.silent:u.badRender);
    if(!data.result)return progress(4+data.progress);
    try{result(mixResult(data.result));cancel();trackEvent("task_complete",{tool:"vocal-edit"})}catch{abort(u.badRender)}
   };
   w.postMessage({voice:a,back:b,rate,...settings},[...a,...b].map(x=>x.buffer));
  }catch{abort(track?`${track}: ${u.badFile}`:u.badRender)}
 }
 const picker=(bed=false)=><input type="file" accept="audio/*,.wav,.mp3" multiple={!bed} id={bed?'back':'file'} data-tool-input={bed?'back':'file'} ref={bed?undefined:fileInput} aria-label={bed?u.back:u.file} disabled={locked} onChange={e=>{choose(e.target.files,bed);e.target.value=''}}/>;
 function slider(key:keyof typeof defaults,min:number,max:number,unit:string){return <label className="fader" key={key}>{u[key]} <output>{settings[key]>0&&min<0?'+':''}{settings[key]} {unit}</output><input id={key} data-tool-input={key} type="range" min={min} max={max} step={1} value={settings[key]} onChange={e=>{clear();set({...settings,[key]:+e.target.value})}}/></label>}
 const stage=busy===0?u.decode:busy!<89?u.shift:busy!<98?u.mixing:u.encoding;
 return <div data-shipsite-manual-tasks="" data-capability="vocal-edit" data-operation="vocal-edit" data-state={state} data-error={error?'audio_error':undefined}>
 <ToolFrame id="editor" label={u.editor} className={voice?'loaded':'empty'} state={state} error={error?'audio_error':undefined}>
 <div onClick={openArea} onDragOver={e=>{e.preventDefault();if(!locked)drag(true)}} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))drag(false)}} onDrop={e=>{e.preventDefault();drag(false);choose(e.dataTransfer.files)}}>
 {!voice?<Dropzone className={over?'drag-over':''} over={over}>
 <svg width="52" height="52" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" aria-hidden="true"><path d="M24 31V6m-10 10L24 6l10 10M6 30v7q0 5 5 5h26q5 0 5-5v-7"/></svg>
 <strong>{u.drop}</strong><span>{u.hint}</span>
 {mic===null&&<label className="ss-file ss-primary" data-primary-upload="">{u.choose}{picker()}</label>}
 <button type="button" className="quiet" disabled={mic===-1} onClick={capture}>{mic===null?u.record:mic<0?u.perm:`${u.stop} ${time(mic)}`}</button>
 </Dropzone>:<div className={'tracks'+(over?' drag-over':'')}>
 <div><b>{u.file}</b><span>{voice.name}</span><label className="ss-file quiet">{u.replace}{picker()}</label></div>
 <div><b>{u.back}</b>{back&&<span>{back.name}</span>}<label className="ss-file quiet">{back?u.replace:u.addBack}{picker(true)}</label></div>
 <div className="utilities">{back&&<><button className="quiet" disabled={locked} onClick={()=>{clear();setBack(voice);setVoice(back)}}>{u.swap}</button><button className="quiet" disabled={locked} onClick={()=>{clear();setBack(undefined)}}>{u.remove}</button></>}<button className="quiet" disabled={locked} onClick={()=>{clear();setBack(undefined);setVoice(undefined);set(defaults);preset('velvet')}}>{u.reset}</button></div>
 </div>}
 </div>
 {error&&<p role="alert">{error}</p>}
 {voice?<><fieldset disabled={working} className="controls">
 <label className="pick">{u.effect}<select id="effect" data-tool-input="effect" value={effect} onChange={e=>{const key=e.target.value as keyof typeof presets;const [pitch,form]=presets[key];clear();preset(key);set({...settings,pitch,form})}}>{Object.keys(presets).map(k=><option key={k} value={k}>{u[k as keyof typeof presets]}</option>)}</select></label>
 <details ref={options} className="ss-tool-more"><summary>{u.more}</summary><div className="sliders">{slider('pitch',-12,12,u.unit)}{slider('form',-12,12,u.unit)}{slider('vocal',0,150,'%')}{back&&<>{slider('level',0,150,'%')}{slider('delay',-5000,5000,u.ms)}</>}</div></details>
 <PrimaryAction data-tool-primary="" aria-disabled={working} onClick={apply}>{working?`${stage} ${busy}%`:u.apply}</PrimaryAction>
 </fieldset>
 {working&&<div className="progress"><progress aria-label={stage} value={busy} max={100}/><button className="quiet" onClick={cancel}>{u.cancel}</button></div>}
 {mix&&<Listen u={u} mix={mix}/>}</>:<small>{u.privacy}</small>}
 </ToolFrame></div>
}
