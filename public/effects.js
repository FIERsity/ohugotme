import {emoji} from './emoji.js';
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
let enabled=true;
let audio;
try{enabled=localStorage.getItem('paper.sound')!=='off'}catch{}

function soundPreference(){
  soundButton.setAttribute('aria-pressed',String(enabled));
  soundButton.title=enabled?'关闭音效':'开启音效';
}
function unlock(){
  if(!enabled || !window.AudioContext)return;
  try{
    audio??=new AudioContext();
    if(audio.state==='suspended')audio.resume().catch(()=>{});
  }catch{soundButton.hidden=true}
}
soundPreference();
soundButton.onclick=()=>{
  enabled=!enabled;
  soundPreference();
  try{localStorage.setItem('paper.sound',enabled?'on':'off')}catch{}
  if(enabled){unlock();chime([660,880])}
  else audio?.suspend().catch(()=>{});
};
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
  if(!old || document.hidden)return;
  const room=document.querySelector('.room');
  if(s.phase==='lobby' && s.members.length>old.members?.length){
    const seat=room.querySelector(`.seat.${colors[s.members.at(-1).color]}`);
    seat?.classList.add('arrived');
    chime([660]);
  }
  if(old.phase==='write' && s.phase==='wait'){
    rustle();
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
      chime([523,659,784,1046]);
    },380);
  },flip?1250:460);
}

const menu=document.querySelector('#reaction-menu');
const grid=menu.querySelector('.reaction-grid');
const asset=(code,ext)=>new URL(`./assets/emoji/${code}.${ext}`,import.meta.url).href;
let anchor,send;
let lastSent=0;

// Give each playback an independent timeline, even when two friends send the same emoji.
async function play(image,item){
  if(reduced.matches || image.dataset.playing)return;
  image.dataset.playing='true';
  const still=image.src;
  let url;
  try{
    const response=await fetch(asset(item.code,'webp'));
    if(!response.ok)return;
    const blob=await response.blob();
    if(!image.isConnected)return;
    url=URL.createObjectURL(blob);
    image.src=url;
    await image.decode();
    await new Promise(resolve=>setTimeout(resolve,item.duration));
  }catch{ /* The still image works on slow connections too. */ }
  finally{
    if(url){
      image.src=still;
      URL.revokeObjectURL(url);
    }
    delete image.dataset.playing;
  }
}

function positionMenu(){
  if(!menu.open || !anchor?.isConnected)return;
  const rect=anchor.getBoundingClientRect();
  const center=rect.left+rect.width/2;
  const desired=(innerWidth<500?innerWidth/2:center)-menu.offsetWidth/2;
  const left=Math.max(8,Math.min(desired,innerWidth-menu.offsetWidth-8));
  const above=rect.top>menu.offsetHeight+22;
  const top=above?rect.top-menu.offsetHeight-14:rect.bottom+14;
  menu.classList.toggle('above',above);
  menu.style.setProperty('--pointer',Math.min(menu.offsetWidth-28,Math.max(28,center-left))+'px');
  menu.style.left=left+'px';
  menu.style.top=Math.max(8,Math.min(top,innerHeight-menu.offsetHeight-8))+'px';
}
window.addEventListener('resize',positionMenu);
window.addEventListener('scroll',positionMenu,{passive:true});
menu.addEventListener('click',event=>{if(event.target===menu)menu.close()});
menu.addEventListener('close',()=>{
  if(menu.open)return;
  anchor?.removeAttribute('aria-expanded');
  anchor=null;
  send=null;
});
export function closeReactions(){menu.close()}

export function chooseReaction(button,callback){
  if(!grid.children.length){
    for(const item of emoji){
      const choice=document.createElement('button');
      const icon=new Image(36,36);
      icon.alt=item.name;
      icon.src=asset(item.code,'svg');
      choice.title=item.name;
      choice.append(icon);
      choice.onpointerenter=event=>{if(event.pointerType==='mouse')play(icon,item)};
      choice.onclick=()=>{
        if(Date.now()-lastSent<600)return;
        lastSent=Date.now();
        send(item.code);
        menu.close();
      };
      grid.append(choice);
    }
  }
  send=callback;
  anchor=button;
  anchor.setAttribute('aria-expanded','true');
  const keyboard=button.matches(':focus-visible');
  menu.showModal();
  if(keyboard)grid.firstElementChild.focus({preventScroll:true});
  positionMenu();
}

const seen=new Set();
export function receiveReaction(event,s,silent=false){
  if(seen.has(event.id))return;
  seen.add(event.id);
  if(seen.size>100)seen.delete(seen.values().next().value);
  if(silent || document.hidden || event.game!==s.game || event.round>s.round || s.phase==='stopped')return;
  const item=emoji.find(entry=>entry.code===event.code);
  const sender=s.members[event.sender];
  let holder;
  if(event.round===s.round){
    holder=document.querySelector(`[data-seat="${event.target}"]`);
  }else{
    holder=document.querySelector(`.row[data-round="${event.round}"] [data-author="${event.target}"]`);
  }
  if(!item || !holder || !sender)return;
  const burst=document.createElement('span');
  burst.className=`burst ${colors[sender.color]}`;
  const icon=new Image(48,48);
  icon.alt=item.name;
  icon.src=asset(item.code,'svg');
  const name=document.createElement('span');
  name.textContent=event.sender===s.seat?'你':sender.name;
  burst.append(icon,name);
  document.querySelector('#announcer').textContent=name.textContent+'发了一个'+item.name+'表情';
  const previous=holder.querySelectorAll('.burst');
  if(previous.length>=2)previous[0].remove();
  if(previous.length)previous[previous.length-1].classList.add('aside');
  holder.append(burst);
  const remove=()=>{burst.classList.add('fade');setTimeout(()=>burst.remove(),230)};
  const timeout=setTimeout(remove,5000);
  const until=performance.now()+1400;
  play(icon,item).finally(()=>{
    clearTimeout(timeout);
    setTimeout(remove,Math.max(0,until-performance.now()));
  });
}
