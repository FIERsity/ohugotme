import {emoji} from './emoji.js';
import {colors} from './screens.js';
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const menu=document.querySelector('#reaction-menu');
const grid=menu.querySelector('.reaction-grid');
const asset=(code,ext)=>new URL(`./assets/emoji/${code}.${ext}`,import.meta.url).href;
let anchor,send;
let lastSent=0;

// The twelve compressed files fit in a small, bounded cache. Each playback
// still gets its own object URL so identical reactions can start independently.
const animations=new Map();
function animation(code){
  if(!animations.has(code)){
    const request=fetch(asset(code,'webp'), {priority:'low'}).then(response=>{
      if(!response.ok)throw new Error('表情加载失败');
      return response.blob();
    }).catch(error=>{
      animations.delete(code);
      throw error;
    });
    animations.set(code,request);
  }
  return animations.get(code);
}

export function preloadReactions(){
  if(reduced.matches || document.hidden || navigator.connection?.saveData)return;
  for(const code of ['1f602','1faf6','1f389'])animation(code).catch(()=>{});
}

// Give each playback an independent timeline, even when two friends send the same emoji.
async function play(image,item){
  if(reduced.matches || image.dataset.playing)return;
  image.dataset.playing='true';
  const still=image.src;
  let url;
  try{
    const blob=await animation(item.code);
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
  const viewport=window.visualViewport;
  const x=viewport?.offsetLeft??0, y=viewport?.offsetTop??0;
  const width=viewport?.width??innerWidth, height=viewport?.height??innerHeight;
  menu.style.maxWidth=Math.max(0,width-16)+'px';
  grid.style.maxHeight=Math.max(0,height-16)+'px';
  const center=rect.left+rect.width/2;
  const desired=(width<500?x+width/2:center)-menu.offsetWidth/2;
  const left=Math.max(x+8,Math.min(desired,x+width-menu.offsetWidth-8));
  const before=rect.top-y, after=y+height-rect.bottom;
  const above=before>=menu.offsetHeight+22 || before>after;
  const top=above?rect.top-menu.offsetHeight-14:rect.bottom+14;
  menu.classList.toggle('above',above);
  menu.style.setProperty('--pointer',Math.min(menu.offsetWidth-28,Math.max(28,center-left))+'px');
  menu.style.left=left+'px';
  menu.style.top=Math.max(y+8,Math.min(top,y+height-menu.offsetHeight-8))+'px';
}
window.addEventListener('resize',positionMenu);
window.addEventListener('scroll',positionMenu,{passive:true});
window.visualViewport?.addEventListener('resize',positionMenu);
window.visualViewport?.addEventListener('scroll',positionMenu);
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
  anchor?.removeAttribute('aria-expanded');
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
  if(silent || document.hidden || event.game!==s.game || !s.members)return;
  const item=emoji.find(entry=>entry.code===event.code);
  const sender=s.members[event.sender];
  let holder;
  if(event.target==='room'){
    if(event.lobbyVersion!==undefined && event.lobbyVersion!==s.version)return;
    holder=document.querySelector('#room-bursts');
  }else if(s.phase==='stopped' || event.round>s.round)return;
  else if(event.round===s.round){
    holder=document.querySelector(`[data-seat="${event.target}"]`);
  }else{
    holder=document.querySelector(`.row[data-round="${event.round}"] [data-author="${event.target}"]`);
  }
  if(!item || !holder || !sender)return;
  const burst=document.createElement('span');
  burst.className=`burst ${colors[sender.animal]}`;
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
