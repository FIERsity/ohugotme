import {openShare, resultText, seatOrder} from './share.js';
const app = document.querySelector('#app');
const feedback = document.querySelector('#message');
const roomId = location.pathname.match(/^\/r\/([A-Za-z0-9_-]{16})\/?$/)?.[1];
const endpoint = '/api/rooms/' + roomId;
let state, stream, busy = false, noticeTimer, rematchRequest;
function setBusy(value) {
  busy=value;
  for(const button of app.querySelectorAll('button'))button.disabled=value;
  const start=app.querySelector('[data-action="start"]');
  if(start)start.disabled=value || state.members.length<2;
  syncInput();
}
function syncInput() {
  const input=app.querySelector('#word');
  if(!input)return;
  input.readOnly=busy;
  app.querySelector('#compose button').disabled=busy || !input.value.trim();
}
const endDialog = document.querySelector('#end-dialog');
const livePhases = new Set(['lobby','write','wait','reveal']);
const lastRoomKey = 'paper.lastRoom';
let pendingEnd, presenceTimer, retryTimer, partnerOffline = false, reconnecting = false;
let polling=false, pollInFlight=false, pollTimer, inviteName;
const escape = text => String(text ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function notice(text) {
  clearTimeout(noticeTimer);
  feedback.textContent = text;
  noticeTimer = setTimeout(() => { feedback.textContent=''; }, 5000);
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
const primary = (action,label) => '<button class="primary" data-action="'+action+'">'+label+'</button>';
const secondary = (action,label) => '<button class="secondary" data-action="'+action+'">'+label+'</button>';
const colors=['yellow','blue','green','pink'];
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
const art = '<canvas class="art" width="780" height="446" role="img" aria-label="黄、蓝、绿、粉四张纸条，都写着晚风"></canvas>';
function drawNotes() {
  const canvas = app.querySelector('canvas');
  if (!canvas) return;
  const g = canvas.getContext('2d');
  g.setTransform(2,0,0,2,0,0);
  g.clearRect(0,0,390,223);
  function note(x,y,rotation,color,ink,word) {
    g.save(); g.translate(x,y); g.rotate(rotation);
    g.shadowColor='#59452c22';g.shadowBlur=8;g.shadowOffsetY=4;
    g.fillStyle=color;
    if(g.roundRect){g.beginPath();g.roundRect(-67,-39,134,78,15);g.fill()}
    else g.fillRect(-67,-39,134,78);
    g.shadowColor='transparent';
    g.strokeStyle=ink+'20';g.lineWidth=1;g.beginPath();g.moveTo(-45,20);g.lineTo(45,20);g.stroke();
    g.fillStyle=ink;g.textAlign='center';g.textBaseline='middle';g.font='400 32px system-ui, sans-serif';g.fillText(word,0,-4);
    g.restore();
  }
  note(112,60,-.08,'#f8e8ba','#574735','晚风');
  note(255,62,.065,'#dcebf0','#405255','晚风');
  note(123,147,.055,'#dfeedd','#445746','晚风');
  note(267,151,-.06,'#f3dfe4','#614953','晚风');
}
function home() {
  app.innerHTML='<section class="home"><div class="homecopy"><h1>想到一块了！</h1><p class="about"><span>2–4 人一起玩，各自写下一个词。</span><span>看看第几轮能想到一块！</span></p><div class="home-actions">'+primary('create','和朋友玩')+secondary('enter-code','输入房间码')+'</div></div>'+art+'</section>'+rules();
  drawNotes();
  offerResume();
}
function rules() {
  return '<details class="rules"><summary>怎么玩</summary><p>2–4 人入座后，由房主开始。</p><p>大家各自写一个心里想着的词，都写好后一起揭晓。</p><p>直到大家想到一块了！</p></details>';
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
function frame(content, s={}, heading) {
  const titles={lobby:'等朋友来',invite:'朋友邀请你玩《想到一块了！》',closed:'房间已取消',full:'四个座位都坐满了',locked:'这局已经开始了',finished:'这局已经结束了',done:'本局结果',stopped:'这局结束了'};
  const title=heading || (s.phase==='lobby' && s.members.length===4?'大家到齐了':titles[s.phase]) || ('第'+s.round+'轮');
  const control = livePhases.has(s.phase)
    ? '<button class="room-action" data-action="end-dialog">'+(s.phase==='lobby'?(s.seat===0?'取消房间':'离开房间'):'结束游戏')+'</button>'
    : '';
  return '<article class="room"><header class="roomhead"><h1>'+escape(title)+'</h1>'+control+'</header><p id="presence" class="presence" role="status" hidden></p>'+content+'</article>';
}
function draftKey(s){return 'paper:'+roomId+':'+s.game+':'+s.round}
function draft(op,s,value) {
  try { const key=draftKey(s); if(op==='get')return sessionStorage.getItem(key)||''; if(op==='set')sessionStorage.setItem(key,value);else sessionStorage.removeItem(key); } catch {}
  return '';
}
function label(color,who) {
  return '<span class="label '+color+'"><i class="dot"></i>'+escape(who)+'</span>';
}
function memberName(s,i){
  return s.members[i].name+(i===s.seat?'（你）':'');
}
function note(s,i){
  const word=s.words[i], color=colors[s.members[i].color];
  const hidden=word===null;
  const content=hidden ? '<span class="hidden-word">'+(s.ready[i]?'已写好':'还在想')+'</span>'
    : '<div dir="auto" class="word '+(Array.from(word).length>8?'long':'')+'">'+escape(word)+'</div>';
  return '<div class="note '+color+'">'+label(color,memberName(s,i))+content+'</div>';
}
function historyList(s){
  if(!s.history.length)return '';
  const finished=s.phase==='done'||s.phase==='stopped';
  const rows=finished?[...s.history].reverse():s.history;
  const order=seatOrder(s.members);
  const title=finished?'这局写过的词':'前几轮写了什么';
  return '<section class="past"><h3>'+title+'</h3>'+rows.map(r=>{
    const last=finished && r===rows.at(-1);
    const entries=order.map(i=>'<div class="record-entry">'+label(colors[s.members[i].color],s.members[i].name)+'<span dir="auto" class="usertext">'+escape(r.words[i])+'</span></div>').join('');
    return '<div class="record-round row" data-round="'+r.round+'"><small>第'+r.round+'轮'+(last?' · 最后一轮':'')+'</small><div class="record-words">'+entries+'</div></div>';
  }).join('')+'</section>';
}
function rematch(s){
  const n=s.rematchVotes.filter(Boolean).length;
  const message=n?'想再玩一局：'+n+' / '+s.members.length+' 人':'';
  return (message?'<p class="status">'+message+'</p>':'')+'<div class="choices">'+
    primary('share','分享这局')+(s.again?secondary('unready','取消等待'):secondary('again','再玩一局'))+
    '<a class="quiet" href="/">返回首页</a></div>';
}
function formattedCode(code){return code.slice(0,4)+' '+code.slice(4)}
function invitePanel(s){
  const url=(s.inviteOrigin || location.origin)+'/r/'+roomId;
  return '<div class="invite-line"><span>房间码</span><b>'+escape(formattedCode(s.code))+'</b>'+secondary('copy-code','复制房间码')+'</div>'+
    '<input class="url" aria-label="邀请链接" readonly value="'+escape(url)+'"><div class="choices">'+secondary('copy','复制邀请链接')+'</div>';
}
function lobby(s){
  const seats=colors.map((color,c)=>{
    const i=s.members.findIndex(m=>m.color===c);
    if(i<0)return '<button class="seat vacant '+color+'" data-action="invite" aria-label="邀请朋友到空位"><span aria-hidden="true">＋</span>邀请朋友</button>';
    const own=i===s.seat;
    const content='<span class="seat-tag">'+(i===0?'房主':'玩家')+(own?' · 你':'')+'</span><strong>'+escape(s.members[i].name)+'</strong>'+(own?'<small>改昵称</small>':'');
    return own?'<button class="seat '+color+'" data-action="rename">'+content+'</button>':'<div class="seat '+color+'">'+content+'</div>';
  }).join('');
  return '<p class="lobby-count">'+s.members.length+' / 4 人入座</p><div class="seats">'+seats+'</div>'+(s.members.length<4?invitePanel(s):'')+
    (s.seat===0?'<button class="primary" data-action="start" '+(s.members.length<2?'disabled':'')+'>开始游戏</button>':'<p class="status">等房主开始游戏…</p>');
}
function writeStatus(s){
  const names=s.members.filter((m,i)=>i!==s.seat && s.ready[i]).map(m=>m.name);
  if(names.length)return names.join('、')+'已经写好了……';
  return s.positions.some(p=>p<s.round-1)?'还有人在看上一轮的纸条':'';
}
function scene(s){
  if(s.phase==='lobby')return lobby(s);
  if(s.phase==='invite')return '<p class="lobby-count">2–4 人一起玩</p><div class="lobbyart">'+art+'</div><label class="field">你的昵称（选填）<input id="join-name" maxlength="32" placeholder="怎么称呼你？" value="'+escape(inviteName??storedName())+'"></label><div class="lobbyactions">'+primary('join','加入游戏')+'</div>'+rules();
  if(s.phase==='full')return '<p class="status">有空位时，这里会自动显示加入按钮。</p><a class="back" href="/">返回首页</a>';
  if(['closed','finished','locked'].includes(s.phase))return '<a class="back" href="/">返回首页</a>';
  if(s.phase==='done'||s.phase==='stopped'){
    const summary=resultText(s);
    return '<section class="result"><h2>'+escape(summary.title)+'</h2><p class="result-word">'+escape(summary.detail)+'</p></section>'+rematch(s)+historyList(s);
  }
  const mine=colors[s.members[s.seat].color];
  let content='';
  if(s.phase==='write'){
    content='<form id="compose"><label class="composer '+mine+'" for="word">'+label(mine,memberName(s,s.seat))+'<textarea id="word" rows="1" aria-label="写下你想到的词" placeholder="写下你想到的词" required></textarea></label><div class="choices"><button class="primary" type="submit">写好了</button></div></form><p class="status" aria-live="polite" id="other-ready">'+escape(writeStatus(s))+'</p>';
  }else{
    content='<div class="notes">'+seatOrder(s.members).map(i=>note(s,i)).join('')+'</div>';
    if(s.phase==='wait')content+='<p class="status" role="status">等大家写好…（'+s.ready.filter(Boolean).length+' / '+s.members.length+'）</p>';
    if(s.phase==='reveal'){
      const ahead=s.positions.some(p=>p>s.round-1), votes=s.votes.filter(Boolean).length;
      if(ahead)content+='<p class="status">已经有人进入下一轮</p>';
      else if(votes)content+='<p class="status">觉得想到一块了：'+votes+' / '+s.members.length+' 人</p>';
      const agree=s.votes[s.seat]?secondary('unvote','撤回认可'):votes?primary('agree','我也觉得'):secondary('agree','我觉得我们想到一块了');
      content+='<div class="choices">'+(votes && !s.votes[s.seat]?agree+secondary('next','写下一轮'):primary('next','写下一轮')+(ahead?'':agree))+'</div>';
    }
  }
  return content+historyList(s);
}
function update(s) {
  const old=state;
  if(old?.version && s.version && old.version>=s.version)return;
  if(old && old.phase!==s.phase){clearTimeout(noticeTimer);feedback.textContent=''}
  if(old?.phase==='invite')inviteName=document.querySelector('#join-name')?.value;
  state=s;
  if(toolsDialog.open && (old?.phase!==s.phase || (s.members?.length===4 && toolsContent.querySelector('.invite-line'))))toolsDialog.close();
  if(old?.game && s.game!==old.game && document.querySelector('#share-dialog').open)document.querySelector('#share-dialog').close();
  rememberRoom(s);
  if(endDialog.open && !validEnd(s))endDialog.close();
  if(s.phase==='write' && old?.phase==='write' && old.game===s.game && old.round===s.round){
    document.querySelector('#other-ready').textContent=writeStatus(s);
  }else if(old?.phase!=='invite' || s.phase!=='invite'){
    const y=window.scrollY;
    const resetScroll=old && (s.game!==old.game || s.round!==old.round || (old.phase!==s.phase && ['done','stopped'].includes(s.phase)));
    const anchor = y > 0 && !resetScroll && old?.game === s.game
      ? [...app.querySelectorAll('.row[data-round]')].find(row => row.getBoundingClientRect().bottom > 0 && row.getBoundingClientRect().top < innerHeight)
      : null;
    const offset = anchor?.getBoundingClientRect().top;
    app.innerHTML=frame(scene(s),s);
    if(busy)setBusy(true);
    const input=document.querySelector('#word');
    if(input){
      input.value=draft('get',s);syncInput();
      input.addEventListener('input',()=>{draft('set',s,input.value);syncInput()});
    }
    if(old?.phase==='write' && s.phase!=='write')draft('clear',old);
    if(s.phase==='reveal' && old?.phase!=='reveal')app.querySelector('.notes')?.classList.add('fresh');
    const restored = anchor && app.querySelector('[data-round="'+anchor.dataset.round+'"]');
    if(resetScroll)window.scrollTo(0,0);
    else if(restored) window.scrollBy(0,restored.getBoundingClientRect().top-offset);
    else if(old?.round===s.round && y>0)window.scrollTo(0,y);
    drawNotes();
  }
  showPresence();
  if((stream && s.seat===undefined) || (polling && !needsPolling(s)))closeStream();
  connect();
}
function showPresence() {
  const el=document.querySelector('#presence');
  if(!el)return;
  const away=partnerOffline && state.seat!==undefined && ['write','wait','reveal'].includes(state.phase);
  el.hidden=!reconnecting && !away;
  el.textContent=reconnecting?'连接中，正在恢复房间…':away?'有玩家暂时离开了，回来后可以继续。':'';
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
    partnerOffline=latest.partnerOnline===false;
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
  source.addEventListener('presence',e=>{
    clearTimeout(presenceTimer);
    if(e.data==='true'){partnerOffline=false;showPresence()}
    else presenceTimer=setTimeout(()=>{partnerOffline=true;showPresence()},3500);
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
  feedback.textContent='';
  app.innerHTML=frame('<a class="back" href="/">返回首页</a>',state,message);
}
async function act(action){
  if(busy)return;
  if(action==='end-dialog'){askEnd();return}
  if(action==='share'){await openShare(state);return}
  if(action==='enter-code'){
    showTools('用房间码加入','<form id="code-form"><label class="field">房间码<input id="code" maxlength="16" autocapitalize="characters" autocomplete="off" required placeholder="输入 8 位房间码"></label><button class="primary">查找房间</button><p class="status" role="status"></p></form>');
    document.querySelector('#code').focus();return;
  }
  if(action==='invite'){showTools('邀请朋友',invitePanel(state)+'<p role="status"></p>');return}
  if(action==='rename'){
    showTools('你的昵称','<form id="name-form"><label class="field">昵称<input id="new-name" maxlength="32" value="'+escape(state.members[state.seat].name)+'"></label><button class="primary">保存昵称</button><p class="status" role="status"></p></form>');
    document.querySelector('#new-name').select();return;
  }
  if(action==='copy'||action==='copy-code'){
    const panel=toolsDialog.open?toolsContent:app;
    const input=panel.querySelector('.url');
    const value=action==='copy-code'?state.code:input.defaultValue;
    const status=panel===toolsContent?panel.querySelector('[role="status"]'):null;
    function report(message){
      if(status?.isConnected && toolsDialog.open)status.textContent=message;
      else notice(message);
    }
    try {await navigator.clipboard.writeText(value);report(action==='copy-code'?'房间码已复制':'邀请链接已复制')}
    catch {
      input.value=value;input.focus();input.select();
      let copied=false;try{copied=document.execCommand('copy')}catch{}
      if(copied)input.value=input.defaultValue;
      else input.addEventListener('blur',()=>{input.value=input.defaultValue},{once:true});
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
toolsContent.addEventListener('click',e=>{const b=e.target.closest('[data-action]');if(b)act(b.dataset.action)});
app.addEventListener('click',e=>{const b=e.target.closest('[data-action]');if(b)act(b.dataset.action)});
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
app.addEventListener('submit',e=>{if(e.target.id==='compose'){e.preventDefault();act('submit')}});
toolsContent.addEventListener('submit',async e=>{
  e.preventDefault();
  const form=e.target, button=form.querySelector('button');
  button.disabled=true;
  try{
    if(form.id==='code-form'){
      const {id}=await api('/api/rooms/lookup',{code:form.querySelector('input').value});
      if(toolsDialog.open && form.isConnected)location.assign('/r/'+id);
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
