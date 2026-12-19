import {openShare, formatTime} from './share.js';
import {cover, titleArt, writeCover, icon} from './art.js';
import {frame, navigation, people, primary, rematch,
  roundStatus, scene, secondary, voteButton} from './screens.js';
import {transition, toggleSound} from './effects.js';
import {chooseReaction, closeReactions, receiveReaction, preloadReactions} from './reactions.js';
import {api, withCursor} from './api.js';
import {roomSync} from './sync.js';
import {rememberRoom, storedName, storeName, draft, lastRoom, livePhases} from './storage.js';
import {bindForms, roomTool, toolsDialog, toolsContent, syncRoles} from './dialogs.js';
import {characters, wordLimit, bindLimit} from './text.js';
const app = document.querySelector('#app');
const feedback = document.querySelector('#message');
const roomId = location.pathname.match(/^\/r\/([A-Za-z0-9_-]{16})\/?$/)?.[1];
const endpoint = '/api/rooms/' + roomId;
document.body.classList.toggle('playing',Boolean(roomId));
const nav=document.querySelector('#nav');
const roomReactions=document.querySelector('#room-reactions');
const inviteUrl=()=>`${state.inviteOrigin || location.origin}/r/${roomId}`;
let state, busy = false, noticeTimer, rematchRequest;
function setBusy(value) {
  busy=value;
  for(const button of document.querySelectorAll('#app button[data-action],#nav button'))button.disabled=value;
  const start=app.querySelector('[data-action="start"]');
  if(start)start.disabled=value || state.members.length<2;
  syncInput();
}
function syncInput() {
  const input=app.querySelector('#word');
  if(!input)return;
  input.readOnly=busy;
  app.querySelector('#compose button').disabled=busy || !input.value.trim();
  input.classList.toggle('lengthy',characters(input.value).length>6);
  if(!CSS.supports('field-sizing','content')){
    input.style.height='auto';
    input.style.height=input.scrollHeight+'px';
  }
}
const endDialog = document.querySelector('#end-dialog');
let pendingEnd, offline=[], reconnecting = false;
let inviteName;
const read=()=>state;
const saved=bindForms(endpoint,read,update);
const sync=roomSync(endpoint,{
  read,update,expired,reaction:receiveReaction,
  status(lost,absent){
    reconnecting=lost;
    if(absent){
      offline=absent;
      if(state)state.offline=absent;
    }
    showPresence();
  }
});
function clearNotice(){
  clearTimeout(noticeTimer);
  feedback.textContent='';
}
function notice(text) {
  clearNotice();
  feedback.textContent = text;
  noticeTimer = setTimeout(clearNotice,2800);
}
function home() {
  app.innerHTML=`<section class="home">
    <h1><span class="sr-only">想到一块了！</span>${titleArt}</h1>
    ${cover()}
    <div class="about"><h2>看看第几轮能想到一块！</h2>
      <p>2–4 人<i></i>每人写一个词<i></i>可选主题</p></div>
    <div class="home-actions">${primary('create',icon('edit')+'开一桌')}${secondary('enter-code',icon('friends')+'加入房间')}</div>
    <nav class="links"><a href="https://play.red-pandas.com/">${icon('back')}回游戏屋</a>
      <button data-action="rules" aria-haspopup="dialog">${icon('help')}怎么玩</button></nav>
  </section>`;
  const sound=document.querySelector('#sound');
  sound.append('音效');
  app.querySelector('.links').append(sound);
  writeCover();
  offerResume();
}
async function offerResume() {
  try {
    const id = lastRoom();
    if (!/^[A-Za-z0-9_-]{16}$/.test(id || '')) return;
    const previous = await api('/api/rooms/'+id+'?preview=1');
    const ongoing=livePhases.has(previous.phase);
    if (ongoing || previous.phase==='done' || previous.phase==='stopped') {
      const link = document.createElement('a');
      link.href='/r/'+id;
      const actions=app.querySelector('.home-actions');
      if(ongoing){
        link.textContent=previous.phase==='lobby'?'回到房间':'继续这局';
        link.className='primary';
        const create=actions.querySelector('button');
        create.textContent='另开一桌';
        create.className='secondary';
        actions.prepend(link);
      }else{
        link.textContent='查看上一局';link.className='quiet';actions.append(link);
      }
    }
  } catch { /* The normal entry point remains available when a room expires. */ }
}
let clockStart;
function tick(){
  const clock=document.querySelector('#clock');
  if(clock)clock.textContent=formatTime(Math.max(0,performance.now()-clockStart));
}
setInterval(tick,500);
function update(s) {
  const old=state;
  if(old?.version && s.version && old.version>s.version)return;
  if(s.offline)offline=s.offline;
  const reactions=s.reactions;
  if(reactions?.length)queueMicrotask(()=>{
    for(const event of reactions)receiveReaction(event,state,!old || old.game!==event.game);
  });
  delete s.reactions;
  if(s.unchanged || (old?.version===s.version && old?.seat===s.seat && old?.phase===s.phase)){
    if(old && s.offline)old.offline=s.offline;
    showPresence();
    return;
  }
  if(s.historyFrom){
    // Responses and pushes can arrive in either order. Keep only the shared prefix.
    if(old?.game!==s.game || old.history.length<s.historyFrom){
      api(endpoint).then(update).catch(()=>notice('正在重新同步记录…'));
      return;
    }
    s.history=s.history.concat(old.history.slice(-s.historyFrom));
    delete s.historyFrom;
  }
  if(old && old.phase!==s.phase)clearNotice();
  if(old?.phase==='invite')inviteName=document.querySelector('#join-name')?.value;
  state=s;
  if(s.elapsedMs!=null)clockStart=performance.now()-s.elapsedMs;
  const sameScene=old?.game===s.game && old?.round===s.round && old?.phase===s.phase;
  if(!sameScene){
    if(old?.game!==s.game){
      document.querySelector('#room-bursts').replaceChildren();
      roomReactions.hidden=!s.members;
    }
    if(old?.game!==s.game || !roomReactions.querySelector('[aria-expanded]'))closeReactions();
    nav.innerHTML=navigation(s);
  }
  if(toolsDialog.open && (old?.phase!==s.phase || (s.members?.length===4 && toolsContent.querySelector('.invite-line'))))toolsDialog.close();
  if(toolsDialog.open && s.phase==='lobby')syncRoles(s);
  if(old?.game && s.game!==old.game && document.querySelector('#share-dialog').open)document.querySelector('#share-dialog').close();
  rememberRoom(s,roomId);
  if(endDialog.open && !validEnd(s))endDialog.close();
  if(sameScene && s.phase==='write'){
    document.querySelector('#other-ready').innerHTML=people(s);
    document.querySelector('#round-status').textContent=roundStatus(s);
  }else if(sameScene && s.phase==='reveal'){
    document.querySelector('#round-status').textContent=roundStatus(s);
    const vote=app.querySelector('.reveal-actions .secondary');
    const focused=vote===document.activeElement;
    vote.outerHTML=voteButton(s);
    if(focused){
      const nextFocus=app.querySelector('.reveal-actions .secondary:enabled') || app.querySelector('.reveal-actions .primary');
      nextFocus.focus({preventScroll:true});
    }
    for(const card of app.querySelectorAll('.slip')){
      card.querySelector('.voted').hidden=!s.votes[Number(card.dataset.seat)];
    }
    const hint=app.querySelector('.vote-help');
    if(hint)hint.hidden=s.positions.some(p=>p>=s.round);
  }else if(sameScene && ['done','stopped'].includes(s.phase)){
    document.querySelector('.rematch').innerHTML=rematch(s);
  }else if(!sameScene || !['invite','full'].includes(s.phase)){
    const from=app.querySelector('.composer')?.getBoundingClientRect();
    const y=window.scrollY;
    const resetScroll=old && (s.game!==old.game || s.round!==old.round || (old.phase!==s.phase && ['done','stopped'].includes(s.phase)));
    const anchor = y > 0 && !resetScroll && old?.game === s.game
      ? [...app.querySelectorAll('.row[data-round]')].find(row => row.getBoundingClientRect().bottom > 0 && row.getBoundingClientRect().top < innerHeight)
      : null;
    const offset = anchor?.getBoundingClientRect().top;
    app.innerHTML=frame(scene(s,inviteName??storedName()),s);
    const input=document.querySelector('#word');
    if(input){
      input.value=draft(roomId,'get',s);
      bindLimit(input,wordLimit,()=>{
        clearNotice();
        draft(roomId,'set',s,input.value);
        syncInput();
        if(document.body.classList.contains('typing'))fitKeyboard();
      });
    }
    if(old?.phase==='write')fitKeyboard();
    if(old?.phase==='write' && s.phase!=='write')draft(roomId,'clear',old);
    const restored = anchor && app.querySelector('[data-round="'+anchor.dataset.round+'"]');
    if(resetScroll)window.scrollTo(0,0);
    else if(restored) window.scrollBy(0,restored.getBoundingClientRect().top-offset);
    else if(old?.round===s.round && y>0)window.scrollTo(0,y);
    transition(old,s,from);
    showReturn();
  }
  if(busy)setBusy(true);
  tick();
  showPresence();
  if(s.phase==='wait')preloadReactions();
  sync.connect();
}
function showReturn(){
  const back=app.querySelector('.to-top');
  if(back)back.hidden=window.scrollY<Math.min(300,window.innerHeight*.42);
}
window.addEventListener('scroll',showReturn,{passive:true});
function showPresence() {
  const el=document.querySelector('#presence');
  if(!el)return;
  const awayPets=new Set(offline.map(i=>state.members?.[i]?.animal));
  for(const pet of app.querySelectorAll('.seats .pet,.people .pet,.notes .pet')){
    pet.classList.toggle('away',awayPets.has(Number(pet.dataset.pet)));
  }
  const names=offline.filter(i=>i!==state.seat).map(i=>state.members?.[i]?.name).filter(Boolean);
  const away=names.length && ['lobby','write','wait','reveal','done','stopped'].includes(state.phase);
  el.hidden=!reconnecting && !away;
  const waiting=state.phase==='done' || state.phase==='stopped';
  const reason=waiting?'暂时离开了，等大家回来再开一局。':'暂时离开了，回来后可以继续。';
  el.textContent=reconnecting?'连接中，正在恢复房间…':away?names.join('、')+reason:'';
}
function validEnd(s) {
  return pendingEnd && livePhases.has(s.phase) && s.game===pendingEnd.game &&
    s.round===pendingEnd.round && (s.phase==='lobby')===(pendingEnd.action!=='stop');
}
function askEnd() {
  const lobby=state.phase==='lobby';
  const leaving=lobby && state.seat!==0;
  pendingEnd={action:lobby?(leaving?'leave':'cancel'):'stop',game:state.game,round:state.round};
  document.querySelector('#end-title').textContent=leaving?'离开这个房间？':lobby?'取消这个房间？':'结束这一局？';
  document.querySelector('#end-detail').textContent=leaving?'你的座位会空出来，可以通过房间码重新加入。':lobby?'取消后，朋友的邀请链接会失效。':'所有人的这局游戏都会结束。已经揭晓的纸条可以回看，还没揭晓的词会收起。';
  document.querySelector('#dismiss').textContent=lobby?'继续等朋友':'继续玩';
  document.querySelector('#confirm-end').textContent=leaving?'确认离开':lobby?'确认取消':'确认结束';
  endDialog.showModal();
}
document.querySelector('#dismiss').onclick=()=>endDialog.close();
document.querySelector('#confirm-end').onclick=()=>{
  const action=pendingEnd?.action;
  const valid=validEnd(state);
  endDialog.close();
  if(valid)act(action);
};
endDialog.addEventListener('close',()=>{if(!endDialog.open)pendingEnd=null});
function expired(message){
  state={phase:'expired'};
  reconnecting=false;
  sync.stop();
  for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();
  rememberRoom(state,roomId);
  clearNotice();
  nav.innerHTML='';
  roomReactions.hidden=true;
  app.innerHTML=frame('<a class="back" href="/">回到首页</a>',state,message);
  fitKeyboard();
}
async function act(action,button){
  if(busy)return;
  if(action==='to-top'){
    const target=app.querySelector('h1');
    if(target){target.tabIndex=-1;target.focus({preventScroll:true})}
    window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'});
    return;
  }
  if(action==='dismiss'){toolsDialog.close();return}
  if(action==='audio'){toggleSound();return}
  if(action==='end-dialog'){toolsDialog.close();askEnd();return}
  if(action==='share'){await openShare(state);return}
  if(['rules','menu','credits','settings','enter-code','rename','invite','copy','copy-code','send-invite'].includes(action)){
    return roomTool(action,{read,inviteUrl,notice,button});
  }
  if(action==='react'){
    const {game,round}=state;
    const target=button.dataset.target==='room'?'room':Number(button.dataset.target);
    chooseReaction(button,async code=>{
      try{
        const event=await api(endpoint+'/react',{game,round,target,code});
        receiveReaction(event,state);
      }catch(error){
        if(state.game===game && state.round===round)notice(error.status?error.message:'表情发送失败，请重试');
      }
    });
    return;
  }
  setBusy(true);
  let openInput=false;
  try{
    if(action==='create'){
      const {id}=await api('/api/rooms',{name:storedName()});
      location.assign('/r/'+id);return;
    }
    const body={game:state.game,round:state.round};
    if(action==='join')body.name=document.querySelector('#join-name').value;
    if(action==='submit'){body.word=document.querySelector('#word').value;if(!body.word.trim()){notice('先写下你想到的词');return}}
    if(action==='start')await saved();
    const request=api(withCursor(endpoint+'/'+action,state),body);
    if(action==='again' || action==='unready')rematchRequest=request;
    const s=await request;update(s);
    if(action==='leave'||action==='cancel'){location.assign('/');return}
    if(action==='join')storeName(body.name);
    openInput=state?.phase==='write' && (action==='join' || action==='next');
  }catch(e){
    if(e.status===404)expired(e.message);
    else{notice(e.status?e.message:'连接失败，请再试一次');if(e.status===409)try{update(await api(endpoint))}catch{}}
  }finally{
    if(action==='again' || action==='unready')rematchRequest=null;
    setBusy(false);
    if(openInput && !endDialog.open)app.querySelector('#word')?.focus({preventScroll:true});
  }
}
document.addEventListener('click',e=>{
  const button=e.target.closest('[data-action]');
  if(button && button.dataset.action!=='join')act(button.dataset.action,button);
});
document.addEventListener('click',async e=>{
  const link=e.target.closest('a[href="/"]');
  const pending=rematchRequest;
  if(!link || (!state?.again && !pending) || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)return;
  e.preventDefault();
  const game=state.game;
  if(pending){
    try{await pending}catch{}
    if(state.game!==game){location.assign('/');return}
  }
  if(busy)return;
  setBusy(true);
  try {
    await api(withCursor(endpoint+'/unready',state),{game:state.game,round:state.round});
    location.assign('/');
  } catch(err) {
    if(err.status===404){location.assign('/');return}
    notice(err.status?err.message:'连接失败，请再试一次');
    if(err.status===409)try{update(await api(endpoint))}catch{}
  } finally {setBusy(false)}
});
app.addEventListener('submit',e=>{
  e.preventDefault();
  if(e.target.id==='compose')act('submit');
  if(e.target.id==='join-form')act('join');
});
function fitKeyboard(){
  const input=app.querySelector('#word');
  const viewport=window.visualViewport;
  const typing=input && document.activeElement===input && viewport?.scale===1;
  const covered=typing?Math.max(0,innerHeight-viewport.height):0;
  document.body.style.setProperty('--keyboard',covered+'px');
  document.body.classList.toggle('typing',covered>110);
  if(!typing || !covered)return;
  const submit=app.querySelector('.submit').getBoundingClientRect();
  const bottom=viewport.height+viewport.offsetTop;
  const shift=Math.min(submit.bottom-bottom+12,input.getBoundingClientRect().top-viewport.offsetTop-12);
  if(shift>0)window.scrollBy(0,shift);
}
window.visualViewport?.addEventListener('resize',fitKeyboard);
// Keep the keyboard open until the native click submits the form. Blurring on
// mouse down can move the button out from under a finger before the click.
app.addEventListener('mousedown',event=>{
  if(event.target.closest('.submit') && document.activeElement?.id==='word' && document.body.classList.contains('typing')){
    event.preventDefault();
  }
});
app.addEventListener('focusin',fitKeyboard);
app.addEventListener('focusout',()=>requestAnimationFrame(fitKeyboard));
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
window.render_game_to_text=()=>JSON.stringify(state || {phase:roomId?'loading':'home'});
window.advanceTime=()=>Promise.resolve();
if(roomId){
  try{update(await api(endpoint))}catch(e){if(e.status===404)expired(e.message);else{app.innerHTML=frame('<a class="back" href="">重新连接</a>',{},'暂时无法打开房间')}}
}else home();
