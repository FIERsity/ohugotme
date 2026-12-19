import {soundEnabled, storeSound} from './storage.js';
import {colors, notes} from './screens.js';

const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const soundButton=document.querySelector('#sound');
// One small, reusable paper texture. Text and user input stay native.
function paperGrain(){
  const tile=document.createElement('canvas');
  tile.width=tile.height=96;
  const context=tile.getContext('2d');
  if(!context)return;
  const pixels=context.createImageData(96,96);
  for(let i=0;i<pixels.data.length;i+=4){
    const value=Math.floor(Math.random()*256);
    pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=value;
    pixels.data[i+3]=255;
  }
  context.putImageData(pixels,0,0);
  document.documentElement.style.setProperty('--grain',`url(${tile.toDataURL()})`);
}
if(location.pathname.startsWith('/r/'))paperGrain();
let enabled=soundEnabled();
let audio;

export function soundPreference(){
  soundButton.setAttribute('aria-pressed',String(enabled));
  soundButton.title=enabled?'关闭音效':'开启音效';
  const audioState=document.querySelector('#audio-state');
  if(audioState){
    audioState.textContent=enabled?'开':'关';
    audioState.closest('button').setAttribute('aria-pressed',String(enabled));
  }
}
function unlock(){
  if(!enabled || !window.AudioContext)return;
  try{
    audio??=new AudioContext();
    if(audio.state==='suspended')audio.resume().catch(()=>{});
  }catch{soundButton.hidden=true}
}
soundPreference();
soundButton.onclick=toggleSound;
export function toggleSound(){
  enabled=!enabled;
  soundPreference();
  storeSound(enabled);
  if(enabled){unlock();chime([660,880])}
  else audio?.suspend().catch(()=>{});
}
document.addEventListener('pointerdown',unlock);
document.addEventListener('keydown',unlock);

function chime(tones){
  if(!enabled || audio?.state!=='running' || document.hidden)return;
  const start=audio.currentTime;
  tones.forEach((hz,i)=>{
    const at=start+i*.09;
    const tone=audio.createOscillator(),volume=audio.createGain();
    tone.frequency.value=hz;
    volume.gain.setValueAtTime(0,at);
    volume.gain.linearRampToValueAtTime(.042,at+.012);
    volume.gain.exponentialRampToValueAtTime(.0001,at+.42);
    tone.connect(volume).connect(audio.destination);
    tone.start(at);
    tone.stop(at+.44);
  });
}

function tap(pattern){
  if(!reduced.matches && !document.hidden && navigator.userActivation?.hasBeenActive){
    try{navigator.vibrate?.(pattern)}catch{}
  }
}

function jot(){
  if(!enabled || audio?.state!=='running' || document.hidden)return;
  const start=audio.currentTime;
  const noise=audio.createBuffer(1,Math.round(audio.sampleRate*.13),audio.sampleRate);
  const data=noise.getChannelData(0);
  for(let i=0;i<data.length;i++){
    const t=i/data.length;
    data[i]=(Math.random()-.5)*Math.sin(t*Math.PI*2)**2*.09;
  }
  const stroke=audio.createBufferSource(),filter=audio.createBiquadFilter();
  stroke.buffer=noise;filter.type='bandpass';
  filter.frequency.setValueAtTime(1400,start);filter.frequency.linearRampToValueAtTime(4200,start+.12);
  stroke.connect(filter).connect(audio.destination);stroke.start();
}

function rustle(){
  if(!enabled || audio?.state!=='running' || document.hidden)return;
  const buffer=audio.createBuffer(1,Math.round(audio.sampleRate*.16),audio.sampleRate);
  const data=buffer.getChannelData(0);
  for(let i=0;i<data.length;i++)data[i]=(Math.random()-.5)*Math.sin(Math.PI*i/data.length)*.055;
  const source=audio.createBufferSource(),filter=audio.createBiquadFilter();
  source.buffer=buffer;
  filter.type='bandpass';
  filter.frequency.setValueAtTime(2700,audio.currentTime);
  filter.frequency.linearRampToValueAtTime(750,audio.currentTime+.16);
  source.connect(filter).connect(audio.destination);
  source.start();
}

export function transition(old,s,from){
  if(document.hidden)return;
  const room=document.querySelector('.room');
  if(!old){
    room.classList.add('entering');
    return;
  }
  if(s.phase==='lobby' && s.members.length>old.members?.length){
    const seat=room.querySelector(`.seat.paper.${colors[s.members.at(-1).animal]}`);
    seat?.classList.add('arrived');
    chime([554,740]);
  }
  if(old.phase==='write' && ['wait','reveal','done'].includes(s.phase)){
    jot();tap(9);
  }
  if(old.phase==='write' && s.phase==='wait'){
    const slip=room.querySelector(`[data-seat="${s.seat}"]`);
    if(from && slip && !reduced.matches){
      const to=slip.getBoundingClientRect();
      const dx=from.left-to.left+(from.width-to.width)/2;
      slip.animate([{transform:`translate(${dx}px,${from.top-to.top}px) scale(1.12)`,opacity:.7},{transform:'none',opacity:1}],{duration:320,easing:'ease-out'});
    }
  }
  if(s.phase==='wait'){
    s.ready.forEach((ready,i)=>{
      if(ready && i!==s.seat && !old.ready?.[i])room.querySelector(`[data-seat="${i}"]`)?.classList.add('arrived');
    });
  }
  if(!['done','reveal'].includes(s.phase) || old.phase===s.phase || old.game!==s.game)return;
  const win=s.phase==='done';
  const flip=old.phase!=='reveal';
  if(reduced.matches){
    if(win)chime([523,659,784,1046]);
    else rustle();
    return;
  }
  if(win){
    const cover=document.createElement('section');
    cover.className='victory-reveal';
    cover.setAttribute('aria-hidden','true');
    cover.innerHTML=`<h2>第 ${s.round} 轮</h2>${notes(s)}`;
    room.append(cover);
    room.querySelector('.result').classList.add('gathering');
  }
  const cards=room.querySelector('.notes');
  if(flip){
    cards.classList.add('flipping');
    room.classList.add('dealing');
  }
  const controls=room.querySelector('.reveal-actions') || room.querySelector('.rematch');
  controls.inert=true;
  cards.inert=true;
  setTimeout(()=>{
    if(!cards.isConnected)return;
    room.classList.remove('dealing');
    if(flip)tap(13);
    rustle();
    if(!win){
      cards.inert=false;
      controls.inert=false;
    }
  },flip?570:0);
  if(!win)return;
  setTimeout(()=>{
    if(!cards.isConnected)return;
    const dest=room.querySelector('.stack').getBoundingClientRect();
    for(const card of cards.children){
      const src=card.getBoundingClientRect();
      const x=dest.left-src.left+(dest.width-src.width)/2;
      const y=dest.top-src.top+(dest.height-src.height)/2;
      card.animate([{transform:'none'},{transform:`translate(${x}px,${y}px) scale(.78)`}],
        {duration:400,easing:'cubic-bezier(.52,0,.26,1)',fill:'forwards'});
    }
    cards.parentElement.classList.add('gather');
    setTimeout(()=>{
      if(!cards.isConnected)return;
      cards.parentElement.remove();
      room.querySelector('.result').classList.remove('gathering');
      room.querySelector('.stack').classList.add('arrived');
      controls.inert=false;
      tap([12,45,18]);
      chime([523,659,784,1046]);
    },380);
  },flip?1250:460);
}
