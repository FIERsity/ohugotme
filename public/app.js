const app = document.querySelector('#app');
const feedback = document.querySelector('#message');
const roomId = location.pathname.match(/^\/r\/([A-Za-z0-9_-]{16})\/?$/)?.[1];
const endpoint = '/api/rooms/' + roomId;
let state, stream, busy = false, noticeTimer;
function setBusy(value) {
  busy=value;
  for(const button of app.querySelectorAll('button'))button.disabled=value;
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
let polling=false, pollTimer;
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
const art = '<canvas class="art" width="780" height="446" role="img" aria-label="淡蓝和淡黄的两张纸条，都写着晚风"></canvas>';
function drawNotes() {
  const canvas = app.querySelector('canvas');
  if (!canvas) return;
  const g = canvas.getContext('2d');
  g.setTransform(2,0,0,2,0,0);
  g.clearRect(0,0,390,223);
  function note(x,y,rotation,color,ink,word) {
    g.save(); g.translate(x,y); g.rotate(rotation);
    g.shadowColor='#59452c22';g.shadowBlur=8;g.shadowOffsetY=4;
    g.fillStyle=color;g.beginPath();g.roundRect(-77,-48,154,96,15);g.fill();g.shadowColor='transparent';
    g.strokeStyle=ink+'20';g.lineWidth=1;g.beginPath();g.moveTo(-52,24);g.lineTo(52,24);g.stroke();
    g.fillStyle=ink;g.textAlign='center';g.textBaseline='middle';g.font='400 38px system-ui, sans-serif';g.fillText(word,0,-4);
    g.restore();
  }
  note(137,82,-.15,'#dcebf0','#405255','晚风');
  note(250,135,.105,'#f8e8ba','#574735','晚风');
}
function home() {
  app.innerHTML='<section class="home"><div class="homecopy"><h1>想到一块了！</h1><p class="about"><span>两个人各自写下一个心里的词，</span><span>看看第几轮能想到一块！</span></p><div class="home-actions">'+primary('create','和朋友玩')+'</div></div>'+art+'</section>'+rules();
  drawNotes();
  offerResume();
}
function rules() {
  return '<details class="rules"><summary>怎么玩</summary><p>两个人各自写一个心里想着的词，都写好后一起揭晓。</p><p>直到两人想到一块了！</p></details>';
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
  const titles={lobby:'等朋友来',invite:'朋友邀请你玩《想到一块了！》',closed:'房间已取消',full:'房间已经有两个人了',stopped:'这局结束了'};
  const title=heading || titles[s.phase] || ('第'+s.round+'轮');
  const control = livePhases.has(s.phase)
    ? '<button class="room-action" data-action="end-dialog">'+(s.phase==='lobby'?'取消房间':'结束游戏')+'</button>'
    : '';
  return '<article class="room"><header class="roomhead"><h1>'+escape(title)+'</h1>'+control+'</header><p id="presence" class="presence" role="status" hidden></p>'+content+'</article>';
}
function draftKey(s){return 'paper:'+roomId+':'+s.game+':'+s.round}
function draft(op,s,value) {
  try { const key=draftKey(s); if(op==='get')return sessionStorage.getItem(key)||''; if(op==='set')sessionStorage.setItem(key,value);else sessionStorage.removeItem(key); } catch {}
  return '';
}
function label(color,who) {return '<span class="label '+color+'"><i class="dot"></i>'+who+'</span>'}
function note(color,who,word) {
  const content=word === null ? '<span aria-label="尚未揭晓" class="fold"></span>' : '<div dir="auto" class="word '+(Array.from(word).length>8?'long':'')+'">'+escape(word)+'</div>';
  return '<div class="note '+color+(word === null ? ' unopened':'')+'">'+label(color,who)+content+'</div>';
}
function historyList(s,mine,theirs) {
  if(!s.history.length)return '';
  const entry=(color,word)=>'<span class="entry '+color+'"><i class="dot"></i><span dir="auto" class="usertext">'+escape(word)+'</span></span>';
  const title=s.phase==='stopped'?'这局写过的词':'前几轮写了什么';
  return '<section class="past"><h3>'+title+'</h3><div class="row history-labels"><small>轮次</small>'+label(mine,'你')+label(theirs,'对方')+'</div>'+s.history.map(r=>'<div class="row" data-round="'+r.round+'"><small>第'+r.round+'轮</small>'+entry(mine,r.own)+entry(theirs,r.other)+'</div>').join('')+'</section>';
}
function rematch(s) {
  const message=s.again?'等对方加入下一局…':s.otherAgain?'对方想再玩一局':'';
  return (message?'<p class="status">'+message+'</p>':'')+'<div class="choices">'+
    (s.again?secondary('unready','取消等待'):primary('again','再玩一局'))+
    '<a class="quiet" href="/">返回首页</a></div>';
}
function scene(s) {
  if(s.phase==='lobby')return '<div class="lobbyart">'+art+'</div><input class="url" aria-label="邀请链接" readonly value="'+escape((s.inviteOrigin || location.origin)+'/r/'+roomId)+'"><div class="lobbyactions">'+primary('copy','复制邀请链接')+'</div>';
  if(s.phase==='invite')return '<div class="lobbyart">'+art+'</div><div class="lobbyactions">'+primary('join','加入游戏')+'</div>'+rules();
  if(s.phase==='closed' || s.phase==='full')return '<a class="back" href="/">返回首页</a>';
  const mine=s.seat===0?'yellow':'blue',theirs=s.seat===0?'blue':'yellow';
  if(s.phase==='stopped') {
    const count=s.history.length;
    return '<p class="status">'+(s.byYou?'你':'对方')+'结束了游戏。'+
      (count?'你们一共揭晓了 '+count+' 轮纸条。':'这一局还没有揭晓的纸条。')+'</p>'+
      rematch(s)+historyList(s,mine,theirs);
  }
  let content='';
  if(s.phase==='write'){
    content+='<form id="compose"><label class="composer '+mine+'" for="word">'+label(mine,'你')+'<textarea id="word" rows="1" aria-label="写下你想到的词" placeholder="写下你想到的词" required></textarea></label><div class="choices"><button class="primary" type="submit">写好了</button></div></form><p class="status" aria-live="polite" id="other-ready">'+(s.otherReady?'对方已经写好了……':'')+'</p>';
  }else{
    content+='<div class="notes">'+note(mine,'你',s.own)+note(theirs,'对方',s.other)+'</div>';
    if(s.phase==='wait')content+='<p class="status" role="status">'+(s.otherBehind?'你写好了，等对方进入这一轮…':'等对方写好…')+'</p>';
    if(s.phase==='reveal') {
      if(s.otherAhead)content+='<p class="status" role="status">对方已进入下一轮</p>';
      else if(s.otherVoted)content+='<p class="status" role="status">对方觉得你们想到一块了</p>';
      else if(s.voted)content+='<p class="status" role="status">等对方确认…</p>';
      const choices=s.otherVoted
        ? primary('agree','我也觉得')+secondary('next','写下一轮')
        : primary('next','写下一轮')+(s.voted?secondary('unvote','撤回认可'):!s.otherAhead?secondary('agree','我觉得我们想到一块了'):'');
      content+='<div class="choices">'+choices+'</div>';
    }
    if(s.phase==='done'){
      content+='<p class="victory" role="status">想到一块了</p>';
      content+=rematch(s);
    }
  }
  return content+historyList(s,mine,theirs);
}
function update(s) {
  const old=state;
  if(old?.version && s.version && old.version>=s.version)return;
  if(old && old.phase!==s.phase){clearTimeout(noticeTimer);feedback.textContent=''}
  state=s;
  rememberRoom(s);
  if(endDialog.open && !validEnd(s))endDialog.close();
  if(s.phase==='write' && old?.phase==='write' && old.game===s.game && old.round===s.round){
    document.querySelector('#other-ready').textContent=s.otherReady?'对方已经写好了……':'';
  }else{
    const y=window.scrollY;
    const anchor = y > 0 && old?.game === s.game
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
    if(restored) window.scrollBy(0,restored.getBoundingClientRect().top-offset);
    else if(old?.round===s.round && y>0)window.scrollTo(0,y);
    drawNotes();
  }
  showPresence();
  if(s.phase==='closed'){reconnecting=false;closeStream()}
  if(s.seat!==undefined && !stream)connect();
}
function showPresence() {
  const el=document.querySelector('#presence');
  if(!el)return;
  const away=partnerOffline && state.seat!==undefined && state.phase!=='lobby';
  el.hidden=!reconnecting && !away;
  el.textContent=reconnecting?'连接中，正在恢复房间…':away?'对方暂时离开了，回来后可以继续。':'';
}
function validEnd(s) {
  return pendingEnd && livePhases.has(s.phase) && s.game===pendingEnd.game &&
    s.round===pendingEnd.round && (s.phase==='lobby')===(pendingEnd.action==='cancel');
}
function askEnd() {
  const lobby=state.phase==='lobby';
  pendingEnd={action:lobby?'cancel':'stop',game:state.game,round:state.round};
  document.querySelector('#end-title').textContent=lobby?'取消这个房间？':'结束这一局？';
  document.querySelector('#end-detail').textContent=lobby?'取消后，朋友的邀请链接会失效。':'两个人的游戏都会结束。已经揭晓的纸条可以回看，还没揭晓的词会收起。';
  document.querySelector('#dismiss').textContent=lobby?'继续等朋友':'继续玩';
  document.querySelector('#confirm-end').textContent=lobby?'确认取消':'确认结束';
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
  try {
    const latest=await api(endpoint);
    if(!polling)return;
    reconnecting=false;
    partnerOffline=latest.partnerOnline===false;
    update(latest);
    showPresence();
    if(latest.seat===undefined){closeStream();return}
  } catch(err) {
    if(!polling)return;
    if(err.status===404){expired(err.message);return}
    reconnecting=true;
    showPresence();
  }
  if(polling)pollTimer=setTimeout(pollRoom,reconnecting || document.hidden ? 3000 : 1500);
}
function connect(){
  if(stream || polling || state?.seat===undefined)return;
  if(state.sync==='poll'){
    polling=true;
    pollTimer=setTimeout(pollRoom,500);
    return;
  }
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
    if(latest.seat===undefined){reconnecting=false;showPresence()}
    else connect();
  } catch(err) {
    if(err.status===404)expired(err.message);
    else retryTimer=setTimeout(recoverRoom,3000);
  }
}
window.addEventListener('online',recoverRoom);
function expired(message){
  state={phase:'expired'};
  reconnecting=false;
  closeStream();
  if(endDialog.open)endDialog.close();
  rememberRoom(state);
  feedback.textContent='';
  app.innerHTML=frame('<a class="back" href="/">返回首页</a>',state,message);
}
async function act(action){
  if(busy)return;
  if(action==='end-dialog'){askEnd();return}
  if(action==='copy'){
    const input=app.querySelector('.url');
    const button=app.querySelector('[data-action="copy"]');
    const copied=()=>{
      if(!button.isConnected)return;
      button.setAttribute('aria-live','polite');
      button.textContent='已复制邀请链接';
      setTimeout(()=>{if(button.isConnected)button.textContent='复制邀请链接'},2200);
    };
    try {await navigator.clipboard.writeText(input.value);copied()}
    catch {
      if(!input.isConnected)return;
      input.focus();input.select();
      let success=false;
      try {success=document.execCommand('copy')} catch {}
      if(success)copied();else notice('已选中链接，可以复制了');
    }
    return;
  }
  setBusy(true);
  let openInput=false;
  try{
    if(action==='create'){const {id}=await api('/api/rooms',{});location.assign('/r/'+id);return}
    const body={game:state.game,round:state.round};
    if(action==='submit'){body.word=document.querySelector('#word').value;if(!body.word.trim()){notice('先写下你想到的词');return}}
    const s=await api(endpoint+'/'+action,body);update(s);
    openInput=state?.phase==='write' && (action==='join' || action==='next' || action==='again');
  }catch(e){
    if(e.status===404)expired(e.message);
    else{notice(e.status?e.message:'连接失败，请再试一次');if(e.status===409)try{update(await api(endpoint))}catch{}}
  }finally{
    setBusy(false);
    if(openInput && !endDialog.open)app.querySelector('#word')?.focus({preventScroll:true});
  }
}
app.addEventListener('click',e=>{const b=e.target.closest('[data-action]');if(b)act(b.dataset.action)});
document.addEventListener('click',async e=>{
  const link=e.target.closest('a[href="/"]');
  if(!link || !state?.again || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)return;
  e.preventDefault();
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
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
window.render_game_to_text=()=>JSON.stringify(state || {phase:roomId?'loading':'home'});
window.advanceTime=()=>Promise.resolve();
if(roomId){
  try{update(await api(endpoint))}catch(e){if(e.status===404)expired(e.message);else{app.innerHTML=frame('<a class="back" href="">重新连接</a>',{},'暂时无法打开房间')}}
}else home();
