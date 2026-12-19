import {resultText, seatOrder, matched, formatTime} from './share.js';
import {animal, icon, cover} from './art.js';
import {pets} from './animals.js';
import {characters, wordLimit} from './text.js';

export const colors=pets.map(pet=>pet.color);
export const escape = text => String(text ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const primary = (action,label) => `<button class="primary" data-action="${action}">${label}</button>`;
export const secondary = (action,label) => `<button class="secondary" data-action="${action}">${label}</button>`;
const titles={
  invite:'朋友邀请你玩《想到一块了！》',closed:'房间已取消',full:'四个座位都坐满了',
  locked:'这局已经开始了',finished:'这局已经结束了',stopped:'这局结束了'
};

export function rules(s){
  return `<div class="rules">
    <p class="rule-intro">2–4 人，偷偷写一个词，最多 ${wordLimit} 个字。<br>所有人都写好，纸条一起翻开。</p>
    <div class="example" aria-label="第一轮，小鸡写了太阳，企鹅写了下雨">
      <div class="paper yellow">${animal(0,'happy')}太阳</div>
      <div class="paper blue">${animal(1,'happy')}下雨</div>
    </div>
    <section><h3>没想到一块？</h3><p>看看大家的词，下一轮再写一个。<br>「太阳」加「下雨」，你想到了什么？</p></section>
    <div class="example" aria-label="下一轮都写了彩虹">
      <div class="paper yellow">${animal(0,'happy')}彩虹</div>
      <div class="paper blue">${animal(1,'happy')}彩虹</div>
    </div>
    <section><h3>写得一样就赢啦！</h3><p>意思一样，写法不同？点「我觉得算！」<br>大家都同意，也算赢。<br>有人进入下一轮，投票就结束了。</p></section>
    <div class="rule-tip">点右上角的笑脸，随时给全桌发表情。<br>揭晓后，也可以点纸条回应朋友。</div>
    ${s?.rules?`<p class="rule-choice">本局玩法 · ${ruleSummary(s)||'自由联想'}</p>`:'<p class="rule-choice">开局前，房主可以定主题，或开启「每轮换新词」。</p>'}
    ${primary('dismiss','知道了')}
    <button class="link" data-action="credits">字体与表情授权</button>
  </div>`;
}

export function navigation(s){
  if(['write','wait','reveal','lobby'].includes(s.phase))
    return `<button class="room-action help" aria-label="怎么玩" aria-haspopup="dialog" data-action="rules">${icon('help')}</button><button class="room-action more" aria-label="房间菜单" aria-haspopup="dialog" data-action="menu">•••</button>`;
  return '<a class="room-action" href="/">回到首页</a>';
}

function ruleSummary(s){
  const items=[];
  if(s.rules?.topic)items.push('主题「'+escape(s.rules.topic)+'」');
  if(s.rules?.noRepeat)items.push('每轮换新词');
  return items.join(' · ');
}

function topicHeading(s){
  const topic=s.rules?.topic;
  if(!topic)return '';
  const tag=s.phase==='lobby'?'h1':'h2';
  return `<div class="topic">
    <div class="topic-caption">本局主题${s.rules.noRepeat?'<span>每轮换新词</span>':''}</div>
    <${tag}><bdi>${escape(topic)}</bdi></${tag}>
  </div>`;
}

export function roomMenu(s){
  const lobby=s.phase==='lobby';
  const text=lobby?(s.seat===0?'取消房间':'离开房间'):'结束游戏';
  return `<div class="room-menu">
    <p>本局玩法</p><strong>${ruleSummary(s)||'自由联想'}</strong>
    <button data-action="rules">${icon('help')}怎么玩</button>
    <button data-action="audio"><span class="speaker"></span>音效<span id="audio-state"></span></button>
    <button data-action="end-dialog">${icon('close')}${text}</button>
  </div>`;
}

function label(member,own=false,mood='idle'){
  return `<span class="label ${colors[member.animal]}">${animal(member.animal,mood)}<bdi title="${escape(member.name)}">${escape(member.name)}</bdi>${own?'<span class="you">（你）</span>':''}</span>`;
}

export function invitePanel(s,dialog=false){
  const code=s.code.slice(0,4)+' '+s.code.slice(4);
  return `<div class="invite-line">
    <button data-action="copy-code" class="code" aria-label="复制房间码 ${code}" title="复制房间码">
      <span>房间码</span><b>${code}</b>${icon('copy')}
    </button>
    ${dialog?primary('copy',icon('copy')+'<span>复制邀请链接</span>')+
      (navigator.share?secondary('send-invite',icon('send')+'分享给朋友'):''):
      `<button class="invite-friend" data-action="invite">${icon('friends')}邀请朋友</button>`}
  </div>`;
}

export function roleForm(s){
  const mine=s.members[s.seat];
  return `<form id="name-form">
    <label class="field">怎么称呼你？<input id="new-name" maxlength="32" autocomplete="off" placeholder="不填就用小动物的名字" value="${escape(s.ownName)}"></label>
    <div class="role-grid" role="radiogroup" aria-label="选择小动物">${pets.map((pet,i)=>`
      <label class="${colors[i]}"><input type="radio" name="animal" aria-label="${pet.species}" value="${i}" ${mine.animal===i?'checked':''}>
        ${animal(i,'happy')}<span>${pet.species}</span><small>已选</small></label>`).join('')}</div>
    <button class="primary" type="submit">坐好了！</button><p class="status" role="status"></p>
  </form>`;
}

function lobby(s){
  const count=s.members.length;
  const seats=colors.slice(0,4).map((emptyColor,c)=>{
    const i=s.members.findIndex(m=>m.color===c);
    if(i<0)return `<button class="seat vacant ${emptyColor}" data-action="invite" aria-label="邀请朋友到空位">${icon('plus')}</button>`;
    const pet=s.members[i].animal;
    const own=i===s.seat;
    const tag=own?'button':'div';
    const status=i===0?(own?'房主 · 你':'房主'):own?'你':'';
    return `<${tag} class="seat paper ${colors[pet]}" ${own?'data-action="rename" title="选择角色或改昵称"':''}>
      ${animal(pet)}
      <strong><bdi title="${escape(s.members[i].name)}">${escape(s.members[i].name)}</bdi>${own?icon('edit')+'<span class="sr-only">选择角色或改昵称</span>':''}</strong>
      ${status?`<span class="seat-tag">${status}</span>`:''}</${tag}>`;
  }).join('');
  const settings=s.seat===0?`<button class="settings" data-action="settings">${icon('settings')}玩法设置</button>`:'';
  const start=s.seat===0?`<button class="primary" data-action="start" ${count<2?'disabled':''}>${icon('edit')}开始游戏</button>`:'';
  const hint=count<2?'再来一人就能开始。':s.seat?'选好角色，等房主开始。':'点自己的纸条，换角色或改昵称。';
  return `${count<4?invitePanel(s):''}
    <div class="table-head"><span>${s.rules.topic?roundStatus(s):ruleSummary(s)||'自由联想'}</span>${settings}</div>
    <div class="seats">${seats}</div>
    <div class="lobby-actions"><p class="status">${hint}</p>${start||secondary('rules',icon('help')+'怎么玩')}</div>`;
}

export function settingsForm(s){
  return `<form id="settings-form">
    <label class="field"><span class="field-head">本局主题（选填）<span class="char-count" id="topic-count"></span></span>
      <input id="topic" aria-describedby="topic-count" placeholder="比如，只写水果" value="${escape(s.rules?.topic)}"></label>
    <p class="hint">不填就自由联想。定了主题，大家一起判断写的词算不算。</p>
    <label class="switch"><input type="checkbox" id="no-repeat" ${s.rules?.noRepeat?'checked':''}>每轮换新词</label>
    <p class="hint">开启后，所有人都要避开前几轮已经揭晓的词。</p>
    <button class="primary">保存设置</button><p class="status" role="status"></p>
  </form>`;
}

export function people(s){
  return seatOrder(s.members).filter(i=>i!==s.seat).map(i=>{
    const text=s.ready[i]?'写好了':s.positions[i]<s.round-1?'在看上一轮':'还在想…';
    return `<div>${label(s.members[i],false,s.ready[i]?'happy':'thinks')}<span class="thinking ${s.ready[i]?'ready':''}">${text}</span></div>`;
  }).join('');
}

export function roundStatus(s){
  if(s.phase==='lobby')return `${s.members.length} / 4 人入座`;
  if(s.phase==='write'||s.phase==='wait')return `${s.ready.filter(Boolean).length} / ${s.members.length} 已写好`;
  if(s.phase!=='reveal')return '';
  if(s.positions.some(p=>p>=s.round))return '有人进入下一轮了';
  const votes=s.votes.filter(Boolean).length;
  if(votes)return `${votes} / ${s.members.length} 人觉得算`;
  const alike=s.members.filter((_,i)=>i!==s.seat && s.words[i].trim()===s.words[s.seat].trim());
  if(alike.length===1 && alike[0].name.length<=6 && s.words[s.seat].length<=5)
    return `你和${alike[0].name}都写了「${s.words[s.seat].trim()}」`;
  if(alike.length)return `你们 ${alike.length+1} 个人想到了同一个词`;
  return '点纸条发表情';
}

export function voteButton(s){
  if(s.positions.some(p=>p>=s.round))return '<button class="secondary" disabled>我觉得算！</button>';
  if(s.votes[s.seat])return secondary('unvote','撤回认可');
  return secondary('agree',s.votes.some(Boolean)?'我也觉得！':'我觉得算！');
}

const face='<i class="face" aria-hidden="true"></i>';
function wordSize(word){
  const n=characters(word).length;
  return n>8 || word.includes('\n')?'long':n>3?'medium':'';
}

export function notes(s,interactive=false){
  const cards=seatOrder(s.members).map(i=>{
    const word=s.words[i], member=s.members[i];
    const show=s.phase!=='wait';
    const mark=show && matched(s.words,i);
    const mood=show?'reveal-eye':s.ready[i]?'happy':'thinks';
    const content=word===null ? `<span class="hidden-word ${s.ready[i]?'ready':''}">${s.ready[i]?'已写好':s.positions[i]<s.round-1?'在看上一轮':'还在想…'}</span>`
      :`<span class="word ${wordSize(word)}" dir="auto"><span class="${mark?'mark':''}">${escape(word)}</span></span>`;
    const tag=interactive?'button':'div';
    const action=interactive?`data-action="react" data-target="${i}" aria-haspopup="dialog"`:'';
    return `<div class="slip ${colors[member.animal]}" data-seat="${i}">
      <${tag} class="note paper" ${action}>
        <span class="note-top">${label(member,i===s.seat,mood)}${interactive?face:''}</span>
        ${content}${interactive?'<span class="sr-only">给这张纸条发表情</span>':''}
      </${tag}>
      ${interactive?`<span class="voted" ${s.votes[i]?'':'hidden'}>${icon('check')}<span class="sr-only">${escape(member.name)}觉得算</span></span>`:''}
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
    const wide=r.words.some(word=>word.includes('\n')||characters(word).length>(order.length===2?8:4));
    const entries=order.map(i=>`<div class="record-entry ${colors[s.members[i].animal]}" data-author="${i}">${wide?label(s.members[i]):''}<span class="usertext" dir="auto"><span class="${matched(r.words,i)?'echo':''}">${escape(r.words[i])}</span></span></div>`).join('');
    return `<div class="row record-round ${last?'last':''} ${wide?'wide':''}" data-round="${r.round}">
      <small>第${r.round}轮${last?'<span class="sr-only"> · 最后一轮</span>':''}</small>
      <div class="record-words">${entries}</div>
    </div>`;
  }).join('');
  return `<section class="past count-${order.length}"><h3>${finished?'这局写过的词':'前几轮写了什么'}</h3>
    <div class="row legend"><div class="record-words">${names}</div></div>${rows}</section>
    <button class="to-top" hidden data-action="to-top">${icon('up')}${finished?'回到结果':'回到本轮'}</button>`;
}

export function rematch(s){
  const n=s.rematchVotes.filter(Boolean).length;
  return `<div class="choices">${s.again?primary('unready','取消等待'):primary('again',icon('again')+'再来一局')}${secondary('share',icon('share')+'分享这局')}</div>
    <p class="status" role="status">${n?`已确认 ${n} / ${s.members.length} 人，2 分钟内全员确认就回到房间。`:'大家确认后一起回到房间，重新选玩法。'}</p>`;
}

function result(s){
  const summary=resultText(s);
  const time=s.elapsedMs==null?'':`<span class="duration">用时 ${formatTime(s.elapsedMs)}</span>`;
  if(s.phase==='stopped')return `<section class="result"><h2>${escape(summary.title)}</h2><p>${summary.detail}</p>${time}</section>`;
  const answer=summary.answer;
  const stack=seatOrder(s.members).map((i,layer)=>`<span class="paper layer-${layer} ${colors[s.members[i].animal]}"></span>`).reverse().join('');
  const friends=seatOrder(s.members).map(i=>animal(s.members[i].animal,'happy',true)).join('');
  return `<section class="result win">
    <h1>${summary.agreed?'虽然写得不一样，<br>但我们想到一块了！':'想到一块了！'}</h1>
    <p class="timing">经过 ${s.history.length} 轮${time}</p>
    <div class="stack ${wordSize(answer)}" data-seat="-1">
      <div class="winners">${friends}</div>
      <button class="answer" data-action="react" data-target="-1" aria-haspopup="dialog">
        ${stack}<span class="word" dir="auto"><span class="mark">${escape(answer)}</span></span>
        ${face}<span class="sr-only">给这局发表情</span>
      </button><i class="spark"></i><i class="spark left"></i>
    </div>
  </section>`;
}

export function scene(s,name){
  if(s.phase==='lobby')return lobby(s);
  if(s.phase==='invite')return `<div class="lobbyart">${cover()}</div>
    <form id="join-form"><label class="field">你的昵称（选填）<input id="join-name" maxlength="32" placeholder="不填就用小动物的名字" value="${escape(name)}"></label>
    ${primary('join','加入房间')}</form><button class="quiet how" data-action="rules">怎么玩</button>`;
  if(s.phase==='full')return '<p class="status">有空位时，这里会自动显示加入按钮。</p>';
  if(['closed','finished','locked'].includes(s.phase))return '<a class="back" href="/">回到首页</a>';
  if(s.phase==='done'||s.phase==='stopped')return `${result(s)}<div class="rematch">${rematch(s)}</div>${historyList(s)}`;
  let content;
  if(s.phase==='write'){
    const mine=s.members[s.seat];
    content=`<form id="compose">
      <label class="composer paper ${colors[mine.animal]}" for="word">
        <span class="field-head">${label(mine,true,'thinks')}<span class="char-count" id="word-count"></span></span>
        <textarea id="word" dir="auto" rows="1" aria-label="写下你想到的词" aria-describedby="word-count" placeholder="写下你想到的词" required></textarea>
      </label>
      <div id="other-ready" class="people" aria-live="polite">${people(s)}</div>
      <button class="primary submit" type="submit" disabled>写好了</button>
    </form>`;
  }else if(s.phase==='wait'){
    const waiting=s.members.length===2?'等对方写好…':'等大家写好…';
    content=notes(s)+`<p class="waiting" role="status">${waiting}</p>`;
  }else{
    const hint=s.round===1 && !s.positions.some(p=>p>=s.round)
      ? '<p class="vote-help">写得不一样，意思却相同？<br>大家都觉得算，也能想到一块！</p>':'';
    content=notes(s,true)+`<div class="choices reveal-actions">${primary('next','写下一轮')}${voteButton(s)}</div>${hint}`;
  }
  const reminder=!s.rules.topic && s.rules.noRepeat?'<p class="repeat-rule">每轮换新词</p>':'';
  return `${reminder}${content}${historyList(s)}`;
}

export function frame(content,s={},heading){
  let title=heading || titles[s.phase] || `第 ${s.round} 轮`;
  if(s.phase==='lobby')title=s.members.length===4?'大家到齐了':s.members.length>1?'可以开始啦！':'等朋友来';
  const clock=s.elapsedMs==null || s.phase==='stopped'?'':`<span class="timer" title="本局用时">${icon('time')}<time id="clock" aria-label="本局用时"></time></span>`;
  const top=s.phase==='done' || (s.phase==='lobby' && s.rules.topic)?'':`<header class="roomhead"><h1>${escape(title)}</h1>${clock}<span id="round-status" role="status">${escape(roundStatus(s))}</span></header>`;
  return `<article class="room ${s.phase}">${topicHeading(s)}${top}<p id="presence" class="presence" role="status" hidden></p>${content}</article>`;
}
