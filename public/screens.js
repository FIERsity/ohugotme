import {resultText, seatOrder, formatTime} from './share.js';

export const colors=['yellow','blue','green','pink'];
export const escape = text => String(text ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const primary = (action,label) => `<button class="primary" data-action="${action}">${label}</button>`;
export const secondary = (action,label) => `<button class="secondary" data-action="${action}">${label}</button>`;
const illustration=new URL('./assets/writing-notes.webp',import.meta.url);
export const art=`<img class="art" width="1200" height="800" src="${illustration.href}" alt="铅笔在淡黄纸条上写字，钢笔在淡蓝纸条上写字">`;
const titles={
  invite:'朋友邀请你玩《想到一块了！》',closed:'房间已取消',full:'四个座位都坐满了',
  locked:'这局已经开始了',finished:'这局已经结束了',stopped:'这局结束了'
};

export function rules(){
  return `<details class="rules"><summary>怎么玩</summary>
    <p>2–4 人入座后，由房主开始。</p>
    <p>大家各自写一个心里想着的词，都写好后一起揭晓。直到大家想到一块了！</p>
    <p>写法不同但意思相近时，大家都点「我觉得我们想到一块了」也能结束这局。</p>
    <p>揭晓后点纸条，可以给朋友发个表情。</p>
    <button class="link" data-action="credits">字体与表情授权</button>
  </details>`;
}

export function navigation(s){
  if(s.phase==='lobby')return `<button class="room-action" data-action="end-dialog">${s.seat===0?'取消房间':'离开房间'}</button>`;
  if(['write','wait','reveal'].includes(s.phase))return '<button class="room-action" data-action="end-dialog">结束游戏</button>';
  return '<a class="room-action" href="/">返回首页</a>';
}

function label(member,own=false){
  return `<span class="label ${colors[member.color]}"><i class="dot"></i><bdi>${escape(member.name)}${own?'（你）':''}</bdi></span>`;
}

export function invitePanel(s){
  const code=s.code.slice(0,4)+' '+s.code.slice(4);
  return `<div class="invite-line">
    <button data-action="copy-code" class="code" aria-label="复制房间码" title="复制房间码">
      <span>房间码</span><b>${code}</b><i aria-hidden="true"></i>
    </button>
    ${secondary('copy','复制邀请链接')}
  </div>`;
}

function ruleSummary(s){
  const items=[];
  if(s.rules?.topic)items.push('主题「'+escape(s.rules.topic)+'」');
  if(s.rules?.noRepeat)items.push('每轮换新词');
  return items.join(' · ');
}

function lobby(s){
  const seats=colors.map((color,c)=>{
    const i=s.members.findIndex(m=>m.color===c);
    if(i<0)return `<button class="seat vacant ${color}" data-action="invite" aria-label="邀请朋友到空位"><span aria-hidden="true">＋</span>邀请朋友</button>`;
    const own=i===s.seat;
    const tag=own?'button':'div';
    const status=i===0?'房主':own?'你':'';
    return `<${tag} class="seat paper ${color}" ${own?'data-action="rename"':''}>
      ${status?`<span class="seat-tag">${status}${own && i===0?' · 你':''}</span>`:''}
      <strong dir="auto">${escape(s.members[i].name)}</strong>
      ${own?'<small>改昵称</small>':''}</${tag}>`;
  }).join('');
  const summary=ruleSummary(s);
  const settings=s.seat===0?`<button class="link settings" data-action="settings">${summary||'玩法设置'} <span aria-hidden="true">›</span></button>`
    :summary?`<p class="status">${summary}</p>`:'';
  const start=s.seat===0?`<button class="primary start" data-action="start" ${s.members.length<2?'disabled':''}>开始游戏</button>`
    :'<p class="status">等房主开始游戏…</p>';
  return `<div class="seats">${seats}</div>${s.members.length<4?invitePanel(s):''}${start}${settings}`;
}

export function settingsForm(s){
  return `<form id="settings-form">
    <label class="field">主题（选填）<input id="topic" maxlength="32" placeholder="比如，小时候的夏天" value="${escape(s.rules?.topic)}"></label>
    <label class="switch"><input type="checkbox" id="no-repeat" ${s.rules?.noRepeat?'checked':''}>每轮换新词</label>
    <p class="hint">开启后，所有人都要避开前几轮已经揭晓的词。</p>
    <button class="primary">保存设置</button><p class="status" role="status"></p>
  </form>`;
}

export function people(s){
  return seatOrder(s.members).filter(i=>i!==s.seat).map(i=>{
    const text=s.ready[i]?'写好了':s.positions[i]<s.round-1?'在看上一轮':'还在想…';
    return `<div>${label(s.members[i])}<span class="thinking ${s.ready[i]?'ready':''}">${text}</span></div>`;
  }).join('');
}

function matched(s,i){
  return s.words[i]!==null && s.words.some((word,j)=>j!==i && word?.trim()===s.words[i].trim());
}

export function roundStatus(s){
  if(s.phase==='lobby')return `${s.members.length} / 4 人入座`;
  if(s.phase==='write'||s.phase==='wait')return `${s.ready.filter(Boolean).length} / ${s.members.length} 人写好了`;
  if(s.phase!=='reveal')return '';
  if(s.positions.some(p=>p>=s.round))return '已经有人进入下一轮';
  const votes=s.votes.filter(Boolean).length;
  if(votes)return `${votes} / ${s.members.length} 人觉得想到一块了`;
  const alike=s.members.filter((_,i)=>i!==s.seat && s.words[i].trim()===s.words[s.seat].trim());
  if(alike.length===1 && alike[0].name.length<=6 && s.words[s.seat].length<=5)
    return `你和${alike[0].name}都写了「${s.words[s.seat].trim()}」`;
  if(alike.length)return `你们 ${alike.length+1} 个人想到了同一个词`;
  return '点纸条发表情';
}

export function voteButton(s){
  const label='我觉得我们想到一块了';
  if(s.positions.some(p=>p>=s.round))return `<button class="secondary" disabled>${label}</button>`;
  if(s.votes[s.seat])return secondary('unvote','撤回认可');
  return secondary('agree',s.votes.some(Boolean)?'我也觉得':label);
}

const face='<i class="face" aria-hidden="true"></i>';
function wordSize(word){
  const n=Array.from(word).length;
  return n>8 || word.includes('\n')?'long':n>3?'medium':'';
}

export function notes(s,interactive=false){
  const cards=seatOrder(s.members).map(i=>{
    const word=s.words[i], member=s.members[i];
    const show=s.phase!=='wait';
    const mark=show && matched(s,i);
    const content=word===null ? `<span class="hidden-word ${s.ready[i]?'ready':''}">${s.ready[i]?'已写好':s.positions[i]<s.round-1?'在看上一轮':'还在想…'}</span>`
      :`<span class="word ${wordSize(word)}" dir="auto"><span class="${mark?'mark':''}">${escape(word)}</span></span>`;
    const tag=interactive?'button':'div';
    const action=interactive?`data-action="react" data-target="${i}" aria-haspopup="dialog"`:'';
    return `<div class="slip ${colors[member.color]}" data-seat="${i}">
      <${tag} class="note paper" ${action}>
        <span class="note-top">${label(member,i===s.seat)}${interactive?face:''}</span>
        ${content}${interactive?'<span class="sr-only">给这张纸条发表情</span>':''}
      </${tag}>
    </div>`;
  }).join('');
  return `<div class="notes count-${s.members.length}">${cards}</div>`;
}

function historyList(s){
  if(!s.history.length)return '';
  const finished=s.phase==='done'||s.phase==='stopped';
  const rounds=finished?[...s.history].reverse():s.history;
  const order=seatOrder(s.members);
  const names=order.map(i=>label(s.members[i])).join('');
  const rows=rounds.map(r=>{
    const last=finished && r===rounds.at(-1);
    const wide=r.words.some(word=>word.includes('\n')||Array.from(word).length>(order.length===2?8:4));
    const entries=order.map(i=>`<div class="record-entry" data-author="${i}">${wide?label(s.members[i]):''}<span class="usertext" dir="auto">${escape(r.words[i])}</span></div>`).join('');
    return `<div class="row record-round ${last?'last':''} ${wide?'wide':''}" data-round="${r.round}">
      <small>第${r.round}轮${last?'<span class="sr-only"> · 最后一轮</span>':''}</small>
      <div class="record-words">${entries}</div>
    </div>`;
  }).join('');
  return `<section class="past count-${order.length}"><h3>${finished?'这局写过的词':'前几轮写了什么'}</h3>
    <div class="row legend"><div class="record-words">${names}</div></div>${rows}</section>`;
}

export function rematch(s){
  const n=s.rematchVotes.filter(Boolean).length;
  return `<div class="choices">${s.again?primary('unready','取消等待'):primary('again','再玩一局')}${secondary('share','分享这局')}</div>
    <p class="status" role="status">${n?`想再玩一局的有 ${n} / ${s.members.length} 人，确认有效期 2 分钟`:''}</p>`;
}

function result(s){
  const summary=resultText(s);
  const time=s.elapsedMs==null?'':`<span class="duration">用时 ${formatTime(s.elapsedMs)}</span>`;
  if(s.phase==='stopped')return `<section class="result"><h2>${escape(summary.title)}</h2><p>${summary.detail}</p>${time}</section>`;
  const answer=summary.answer;
  const stack=seatOrder(s.members).reverse().map(i=>`<span class="paper ${colors[s.members[i].color]}"></span>`).join('');
  return `<section class="result win">
    <h1>${escape(summary.title)}</h1>${time}
    <div class="stack ${wordSize(answer)}" data-seat="-1">
      <button class="answer" data-action="react" data-target="-1" aria-haspopup="dialog">
        ${stack}<span class="word" dir="auto"><span class="mark">${escape(answer)}</span></span>
        ${face}<span class="sr-only">给这局发表情</span>
      </button><i class="spark"></i><i class="spark left"></i>
    </div>
  </section>`;
}

export function scene(s,name){
  if(s.phase==='lobby')return lobby(s);
  if(s.phase==='invite')return `<p class="hint">2–4 人一起玩</p><div class="lobbyart">${art}</div>
    <form id="join-form"><label class="field">你的昵称（选填）<input id="join-name" maxlength="32" placeholder="怎么称呼你？" value="${escape(name)}"></label>
    ${primary('join','加入游戏')}</form>${rules()}`;
  if(s.phase==='full')return '<p class="status">有空位时，这里会自动显示加入按钮。</p>';
  if(['closed','finished','locked'].includes(s.phase))return '<a class="back" href="/">返回首页</a>';
  if(s.phase==='done'||s.phase==='stopped')return `${result(s)}<div class="rematch">${rematch(s)}</div>${historyList(s)}`;
  let content;
  if(s.phase==='write'){
    const mine=s.members[s.seat];
    content=`<form id="compose">
      <label class="composer paper ${colors[mine.color]}" for="word">${label(mine,true)}
        <textarea id="word" dir="auto" rows="1" aria-label="写下你想到的词" placeholder="写下你想到的词" required></textarea>
      </label>
      <div id="other-ready" class="people" aria-live="polite">${people(s)}</div>
      <button class="primary submit" type="submit" disabled>写好了</button>
    </form>`;
  }else if(s.phase==='wait'){
    const waiting=s.members.length===2?'等对方写好…':'等大家写好…';
    content=notes(s)+`<p class="waiting" role="status">${waiting}</p>`;
  }else{
    content=notes(s,true)+`<div class="choices reveal-actions">${primary('next','写下一轮')}${voteButton(s)}</div>`;
  }
  const summary=ruleSummary(s);
  return `${summary?`<p class="topic">${summary}</p>`:''}${content}${historyList(s)}`;
}

export function frame(content,s={},heading){
  let title=heading || titles[s.phase] || `第 ${s.round} 轮`;
  if(s.phase==='lobby')title=s.members.length===4?'大家到齐了':'等朋友来';
  const clock=s.elapsedMs==null || s.phase==='stopped'?'':'<time id="clock" aria-label="本局用时"></time>';
  const top=s.phase==='done'?'':`<header class="roomhead"><h1>${escape(title)}</h1>${clock}<span id="round-status" role="status">${escape(roundStatus(s))}</span></header>`;
  return `<article class="room ${s.phase}">${top}<p id="presence" class="presence" role="status" hidden></p>${content}</article>`;
}
