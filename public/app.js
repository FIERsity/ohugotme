import {openShare, formatTime} from './share.js';
import {art, escape, frame, invitePanel, navigation, people, primary, rematch,
  roundStatus, rules, scene, secondary, settingsForm, voteButton} from './screens.js';
import {chooseReaction, closeReactions, receiveReaction, transition} from './effects.js';
const app = document.querySelector('#app');
const feedback = document.querySelector('#message');
const roomId = location.pathname.match(/^\/r\/([A-Za-z0-9_-]{16})\/?$/)?.[1];
const endpoint = '/api/rooms/' + roomId;
document.body.classList.toggle('playing',Boolean(roomId));
const nav=document.querySelector('#nav');
const inviteUrl=()=>`${state.inviteOrigin || location.origin}/r/${roomId}`;
let state, stream, busy = false, noticeTimer, rematchRequest;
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
  input.classList.toggle('lengthy',input.value.length>6 || input.value.includes('\n'));
  if(!CSS.supports('field-sizing','content')){
    input.style.height='auto';
    input.style.height=input.scrollHeight+'px';
  }
}
const endDialog = document.querySelector('#end-dialog');
const livePhases = new Set(['lobby','write','wait','reveal']);
const lastRoomKey = 'paper.lastRoom';
let pendingEnd, presenceTimer, retryTimer, offline=[], reconnecting = false;
let polling=false, pollInFlight=false, pollTimer, inviteName;
function clearNotice(){
  clearTimeout(noticeTimer);
  feedback.textContent='';
}
function notice(text) {
  clearNotice();
  feedback.textContent = text;
  noticeTimer = setTimeout(clearNotice,2800);
}
async function api(url, body) {
  const options = body ? {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)} : {};
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),12000);
  try{
    const response=await fetch(url,{...options,signal:controller.signal});
    const data=await response.json();
    if(!response.ok)throw Object.assign(new Error(data.error || '连接失败，请重试'),{status:response.status});
    return data;
  }finally{clearTimeout(timeout)}
}
const toolsDialog=document.querySelector('#room-tools');
const toolsContent=document.querySelector('#tools-content');
document.querySelector('#tools-close').onclick=()=>toolsDialog.close();
function showTools(title,content){
  document.querySelector('#tools-title').textContent=title;
  toolsContent.innerHTML=content;
  toolsDialog.showModal();
}
function storedName(){
  try{return localStorage.getItem('paper.nickname')||''}catch{return ''}
}
function storeName(name){
  try{localStorage.setItem('paper.nickname',name)}catch{}
}
function home() {
  app.innerHTML=`<section class="home"><div class="homecopy">
    <h1>想到一块了！</h1>
    <p class="about"><span>2–4 人一起玩，各自写下一个词。</span><span>看看第几轮能想到一块！</span></p>
    <div class="home-actions">${primary('create','和朋友玩')}${secondary('enter-code','输入房间码')}</div>
    </div>${art}</section>${rules()}`;
  offerResume();
}
async function offerResume() {
  try {
    const id = localStorage.getItem(lastRoomKey);
    if (!/^[A-Za-z0-9_-]{16}$/.test(id || '')) return;
    const previous = await api('/api/rooms/'+id);
    const ongoing=livePhases.has(previous.phase);
    if (ongoing || previous.phase==='done' || previous.phase==='stopped') {
      const link = document.createElement('a');
      link.href='/r/'+id;
      const actions=app.querySelector('.home-actions');
      if(ongoing){
        link.textContent=previous.phase==='lobby'?'继续邀请朋友':'继续这局';
        link.className='primary';
        const create=actions.querySelector('button');
        create.textContent='另开房间';
        create.className='secondary';
        actions.prepend(link);
      }else{
        link.textContent='查看上一局';link.className='quiet';actions.append(link);
      }
    }
  } catch { /* The normal entry point remains available when a room expires. */ }
}
function rememberRoom(s) {
  try {
    if(livePhases.has(s.phase) || s.phase==='done' || s.phase==='stopped') localStorage.setItem(lastRoomKey,roomId);
    else if(localStorage.getItem(lastRoomKey)===roomId) localStorage.removeItem(lastRoomKey);
  } catch {}
}
function draftKey(s){return 'paper:'+roomId+':'+s.game+':'+s.round}
function draft(op,s,value) {
  try { const key=draftKey(s); if(op==='get')return sessionStorage.getItem(key)||''; if(op==='set')sessionStorage.setItem(key,value);else sessionStorage.removeItem(key); } catch {}
  return '';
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
    for(const event of reactions)receiveReaction(event,state,!old || old.game!==s.game);
  });
  delete s.reactions;
  if(old?.version && old.version===s.version){showPresence();return}
  if(old && old.phase!==s.phase)clearNotice();
  if(old?.phase==='invite')inviteName=document.querySelector('#join-name')?.value;
  state=s;
  if(s.elapsedMs!=null)clockStart=performance.now()-s.elapsedMs;
  const sameScene=old?.game===s.game && old?.round===s.round && old?.phase===s.phase;
  if(!sameScene){
    closeReactions();
    nav.innerHTML=navigation(s);
  }
  if(toolsDialog.open && (old?.phase!==s.phase || (s.members?.length===4 && toolsContent.querySelector('.invite-line'))))toolsDialog.close();
  if(old?.game && s.game!==old.game && document.querySelector('#share-dialog').open)document.querySelector('#share-dialog').close();
  rememberRoom(s);
  if(endDialog.open && !validEnd(s))endDialog.close();
  if(sameScene && s.phase==='write'){
    document.querySelector('#other-ready').innerHTML=people(s);
    document.querySelector('#round-status').textContent=roundStatus(s);
  }else if(sameScene && s.phase==='reveal'){
    document.querySelector('#round-status').textContent=roundStatus(s);
    document.querySelector('.reveal-actions .secondary').outerHTML=voteButton(s);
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
      input.value=draft('get',s);syncInput();
      input.addEventListener('input',()=>{
        clearNotice();
        draft('set',s,input.value);
        syncInput();
        if(document.body.classList.contains('typing'))fitKeyboard();
      });
    }
    if(old?.phase==='write')fitKeyboard();
    if(old?.phase==='write' && s.phase!=='write')draft('clear',old);
    const restored = anchor && app.querySelector('[data-round="'+anchor.dataset.round+'"]');
    if(resetScroll)window.scrollTo(0,0);
    else if(restored) window.scrollBy(0,restored.getBoundingClientRect().top-offset);
    else if(old?.round===s.round && y>0)window.scrollTo(0,y);
    transition(old,s,from);
  }
  if(busy)setBusy(true);
  tick();
  showPresence();
  if((stream && s.seat===undefined) || (polling && !needsPolling(s)))closeStream();
  connect();
}
function showPresence() {
  const el=document.querySelector('#presence');
  if(!el)return;
  const names=offline.filter(i=>i!==state.seat).map(i=>state.members?.[i]?.name).filter(Boolean);
  const away=names.length && ['write','wait','reveal'].includes(state.phase);
  el.hidden=!reconnecting && !away;
  el.textContent=reconnecting?'连接中，正在恢复房间…':away?names.join('、')+'暂时离开了，回来后可以继续。':'';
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
function closeStream() {
  clearTimeout(presenceTimer);
  clearTimeout(retryTimer);
  stream?.close();
  stream=null;
  polling=false;
  clearTimeout(pollTimer);
}
async function pollRoom() {
  if(!polling || pollInFlight)return;
  clearTimeout(pollTimer);
  pollInFlight=true;
  try {
    const latest=await api(endpoint);
    if(!polling)return;
    reconnecting=false;
    update(latest);
    showPresence();
  } catch(err) {
    if(!polling)return;
    if(err.status===404){expired(err.message);return}
    reconnecting=true;
    showPresence();
  } finally {
    pollInFlight=false;
    if(polling)pollTimer=setTimeout(pollRoom,reconnecting || document.hidden || state.seat===undefined ? 3000 : 1500);
  }
}
function needsPolling(s){return s.sync==='poll' || s.phase==='invite' || s.phase==='full'}
function connect(){
  if(stream || polling || !state)return;
  if(needsPolling(state)){
    polling=true;
    pollTimer=setTimeout(pollRoom,500);
    return;
  }
  if(state.seat===undefined)return;
  const source=new EventSource(endpoint+'/events');
  stream=source;
  source.addEventListener('reaction',e=>receiveReaction(JSON.parse(e.data),state));
  source.addEventListener('offline',e=>{
    clearTimeout(presenceTimer);
    const absent=JSON.parse(e.data);
    if(!absent.length){offline=[];showPresence()}
    else presenceTimer=setTimeout(()=>{offline=absent;showPresence()},3500);
  });
  source.onmessage=e=>{
    reconnecting=false;
    update(JSON.parse(e.data));
    showPresence();
  };
  source.onerror=()=>{
    if(stream!==source)return;
    closeStream();
    reconnecting=true;
    showPresence();
    retryTimer=setTimeout(recoverRoom,2000);
  };
  source.addEventListener('expired',()=>expired('房间已过期'));
}
async function recoverRoom() {
  clearTimeout(retryTimer);
  if(!reconnecting || stream || polling)return;
  try {
    const latest=await api(endpoint);
    update(latest);
    reconnecting=false;showPresence();connect();
  } catch(err) {
    if(err.status===404)expired(err.message);
    else retryTimer=setTimeout(recoverRoom,3000);
  }
}
function resumeRoom(){
  if(polling)pollRoom();
  else recoverRoom();
}
window.addEventListener('online',resumeRoom);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)resumeRoom()});
function expired(message){
  state={phase:'expired'};
  reconnecting=false;
  closeStream();
  for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();
  rememberRoom(state);
  clearNotice();
  nav.innerHTML='';
  app.innerHTML=frame('<a class="back" href="/">返回首页</a>',state,message);
  fitKeyboard();
}
async function act(action,button){
  if(busy)return;
  if(action==='end-dialog'){askEnd();return}
  if(action==='share'){await openShare(state);return}
  if(action==='credits'){
    const file=path=>new URL('./assets/'+path,import.meta.url).href;
    showTools('字体与表情授权',`<div class="credits">
      <p>界面使用 <a href="${file('FONT-LICENSE.txt')}">资源圆体</a>。</p>
      <p>静态表情来自 Google <a href="${file('emoji/NOTICE.txt')}">Noto Emoji</a>，采用 <a href="${file('emoji/LICENSE-2.0.txt')}">Apache 2.0</a> 授权。</p>
      <p>动画使用 Google <a href="https://googlefonts.github.io/noto-emoji-files/">Animated Noto Emoji</a> 原版素材，采用 <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a> 授权。</p></div>`);
    return;
  }
  if(action==='settings'){showTools('玩法设置',settingsForm(state));return}
  if(action==='react'){
    const {game,round}=state;
    const target=Number(button.dataset.target);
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
  if(action==='enter-code'){
    showTools('用房间码加入','<form id="code-form"><label class="field">房间码<input id="code" maxlength="16" autocapitalize="characters" autocomplete="off" required placeholder="输入 8 位房间码"></label><button class="primary">查找房间</button><p class="status" role="status"></p></form>');
    document.querySelector('#code').focus();return;
  }
  if(action==='invite'){
    if(navigator.share){
      try{
        await navigator.share({title:'想到一块了！',text:'朋友邀请你玩《想到一块了！》',url:inviteUrl()});
        return;
      }catch(error){if(error.name==='AbortError')return}
    }
    if(state.phase==='lobby')showTools('邀请朋友',invitePanel(state)+'<p role="status"></p>');
    return;
  }
  if(action==='rename'){
    showTools('你的昵称','<form id="name-form"><label class="field">昵称<input id="new-name" maxlength="32" value="'+escape(state.members[state.seat].name)+'"></label><button class="primary">保存昵称</button><p class="status" role="status"></p></form>');
    document.querySelector('#new-name').select();return;
  }
  if(action==='copy'||action==='copy-code'){
    const panel=toolsDialog.open?toolsContent:app;
    const value=action==='copy-code'?state.code:inviteUrl();
    const status=panel===toolsContent?panel.querySelector('[role="status"]'):null;
    function report(message){
      if(status?.isConnected && toolsDialog.open)status.textContent=message;
      else notice(message);
    }
    try {await navigator.clipboard.writeText(value);report(action==='copy-code'?'房间码已复制':'邀请链接已复制')}
    catch {
      const input=document.createElement('input');
      input.className='url';
      input.readOnly=true;
      input.value=value;
      input.setAttribute('aria-label',action==='copy-code'?'房间码':'邀请链接');
      panel.querySelector('.invite-line')?.after(input);
      input.focus();input.select();
      let copied=false;try{copied=document.execCommand('copy')}catch{}
      if(copied)input.remove();
      else input.addEventListener('blur',()=>input.remove(),{once:true});
      report(copied?'已复制':'已选中，可以手动复制');
    }
    return;
  }
  setBusy(true);
  let openInput=false;
  try{
    if(action==='create'){const {id}=await api('/api/rooms',{name:storedName()});location.assign('/r/'+id);return}
    const body={game:state.game,round:state.round};
    if(action==='join')body.name=document.querySelector('#join-name').value;
    if(action==='submit'){body.word=document.querySelector('#word').value;if(!body.word.trim()){notice('先写下你想到的词');return}}
    const request=api(endpoint+'/'+action,body);
    if(action==='again' || action==='unready')rematchRequest=request;
    const s=await request;update(s);
    if(action==='leave'){location.assign('/');return}
    if(action==='join')storeName(body.name);
    openInput=state?.phase==='write' && (action==='join' || action==='next' || action==='again');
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
    await api(endpoint+'/unready',{game:state.game,round:state.round});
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
toolsContent.addEventListener('submit',async e=>{
  e.preventDefault();
  const form=e.target, button=form.querySelector('button');
  button.disabled=true;
  try{
    if(form.id==='code-form'){
      const {id}=await api('/api/rooms/lookup',{code:form.querySelector('input').value});
      if(toolsDialog.open && form.isConnected)location.assign('/r/'+id);
    }else if(form.id==='settings-form'){
      const topic=form.querySelector('#topic').value;
      const noRepeat=form.querySelector('#no-repeat').checked;
      update(await api(endpoint+'/settings',{game:state.game,topic,noRepeat}));
      toolsDialog.close();
    }else{
      const name=form.querySelector('input').value;
      const s=await api(endpoint+'/name',{game:state.game,name});
      storeName(name);update(s);toolsDialog.close();
    }
  }catch(err){form.querySelector('.status').textContent=err.status?err.message:'连接失败，请重试'}
  finally{button.disabled=false}
});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
window.render_game_to_text=()=>JSON.stringify(state || {phase:roomId?'loading':'home'});
window.advanceTime=()=>Promise.resolve();
if(roomId){
  try{update(await api(endpoint))}catch(e){if(e.status===404)expired(e.message);else{app.innerHTML=frame('<a class="back" href="">重新连接</a>',{},'暂时无法打开房间')}}
}else home();
