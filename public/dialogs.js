import {api} from './api.js';
import {escape, invitePanel, settingsForm, rules, roomMenu, roleForm} from './screens.js';
import {storeName} from './storage.js';
import {soundPreference} from './effects.js';
import {bindLimit, topicLimit} from './text.js';

export const toolsDialog=document.querySelector('#room-tools');
export const toolsContent=document.querySelector('#tools-content');
document.querySelector('#tools-close').onclick=()=>toolsDialog.close();
toolsDialog.addEventListener('click',e=>{
  if(e.target!==toolsDialog)return;
  const r=toolsDialog.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)toolsDialog.close();
});
export function syncRoles(s){
  const form=toolsContent.querySelector('#name-form');
  if(!form)return;
  let selected;
  for(const input of form.querySelectorAll('[name=animal]')){
    input.disabled=s.members.some((m,i)=>i!==s.seat&&m.animal===Number(input.value));
    if(input.checked)selected=input;
  }
  if(selected?.disabled){
    form.querySelector('[value="'+s.members[s.seat].animal+'"][name=animal]').checked=true;
    form.querySelector('.status').textContent='这只小动物刚被选走，换一只吧。';
  }
}
function showTools(title,content){
  document.querySelector('#tools-title').textContent=title;
  toolsContent.innerHTML=content;
  toolsDialog.scrollTop=0;
  if(!toolsDialog.open)toolsDialog.showModal();
  else document.querySelector('#tools-title').focus();
}

export async function roomTool(action, {read, inviteUrl, notice, button}){
  const state=read();
  if(action==='rules'){showTools('怎么玩',rules(state));return true}
  if(action==='menu'){
    showTools('房间菜单',roomMenu(state));
    soundPreference();
    return true;
  }
  if(action==='credits'){
    const file=path=>new URL('./assets/'+path,import.meta.url).href;
    showTools('字体与表情授权',`<div class="credits">
      <p>界面使用 <a href="${file('FONT-LICENSE.txt')}">资源圆体</a>。</p>
      <p>静态表情来自 Google <a href="${file('emoji/NOTICE.txt')}">Noto Emoji</a>，采用 <a href="${file('emoji/LICENSE-2.0.txt')}">Apache 2.0</a> 授权。</p>
      <p>动画使用 Google <a href="https://googlefonts.github.io/noto-emoji-files/">Animated Noto Emoji</a> 缩放版素材，采用 <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a> 授权。</p></div>`);
    return true;
  }
  if(action==='settings'){
    showTools('玩法设置',settingsForm(state));
    bindLimit(toolsContent.querySelector('#topic'),topicLimit);
    return true;
  }
  if(action==='enter-code'){
    showTools('加入房间','<form id="code-form"><label class="field">房间码<input id="code" maxlength="16" autocapitalize="characters" autocomplete="off" required placeholder="8 位房间码" spellcheck="false"></label><button class="primary">下一步</button><p class="status" role="status"></p></form>');
    document.querySelector('#code').focus();return true;
  }
  if(action==='invite'){
    showTools('邀请朋友',invitePanel(state,true)+'<p role="status"></p>');
    return true;
  }
  if(action==='send-invite'){
    try{await navigator.share({title:'想到一块了！',text:'朋友邀请你玩《想到一块了！》',url:inviteUrl()})}
    catch(error){
      if(error.name!=='AbortError'&&button.isConnected&&toolsDialog.open)
        toolsContent.querySelector('[role=status]').textContent='分享失败，可以复制链接。';
    }
    return true;
  }
  if(action==='rename'){
    showTools('选择角色',roleForm(state));
    syncRoles(state);
    return true;
  }
  if(action==='copy'||action==='copy-code'){
    const panel=toolsDialog.open?toolsContent:document.querySelector('#app');
    const original=panel.querySelector('.invite-line');
    panel.querySelector('.url')?.remove();
    const value=action==='copy-code'?state.code:inviteUrl();
    const status=panel===toolsContent?panel.querySelector('[role="status"]'):null;
    function report(message){
      if(message.endsWith('已复制') && button?.isConnected){
        const text=button.querySelector('span')||button;
        const original=text.dataset.original??text.textContent;
        text.dataset.original=original;
        text.textContent='已复制 ✓';
        button.classList.add('copied');
        document.querySelector('#announcer').textContent=message;
        clearTimeout(button.restoreTimer);
        button.restoreTimer=setTimeout(()=>{
          text.textContent=original;
          button.classList.remove('copied');
          delete text.dataset.original;
        },1800);
      }else if(status?.isConnected && toolsDialog.open)status.textContent=message;
      else notice(message);
    }
    try {await navigator.clipboard.writeText(value);report(action==='copy-code'?'房间码已复制':'邀请链接已复制')}
    catch {
      if(!original?.isConnected || panel===toolsContent && !toolsDialog.open)return true;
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
    return true;
  }
  return false;
}

export function bindForms(endpoint, read, update){
  // Serialize saves so a slow earlier request cannot overwrite a later edit.
  let saving = Promise.resolve();
  toolsContent.addEventListener('submit',async event=>{
    event.preventDefault();
    const form=event.target;
    const button=form.querySelector('button.primary');
    if(button.disabled)return;
    const current=()=>toolsDialog.open && form.isConnected;
    button.disabled=true;
    try{
      if(form.id==='code-form'){
        const {id}=await api('/api/rooms/lookup',{code:form.querySelector('input').value});
        if(current())location.assign('/r/'+id);
        return;
      }
      const {game}=read();
      const settings=form.id==='settings-form';
      const body=settings
        ? {game,topic:form.querySelector('#topic').value,noRepeat:form.querySelector('#no-repeat').checked}
        : {game,name:form.querySelector('#new-name').value,animal:Number(form.elements.animal.value)};
      const url=endpoint+(settings?'/settings':'/name');
      const task=saving.then(()=>api(url,body));
      saving=task.catch(()=>{});
      const result=await task;
      if(!settings && read().game===game)storeName(body.name);
      update(result);
      if(current())toolsDialog.close();
    }catch(error){
      if(error.status===409)try{update(await api(endpoint))}catch{}
      if(current())form.querySelector('.status').textContent=error.status?error.message:'连接失败，请重试';
    }finally{button.disabled=false}
  });
  return () => saving;
}
