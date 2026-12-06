// The poster uses the same revealed records as the results page.
export function seatOrder(members){
  return members.map((_,i)=>i).sort((a,b)=>members[a].color-members[b].color);
}

export function resultText(s){
  if(s.phase==='stopped'){
    return {title:s.members[s.stoppedBy].name+'结束了这局',detail:'共揭晓了 '+s.history.length+' 轮纸条'};
  }
  const final=s.history[0], words=[...new Set(final.words.map(word=>word.trim()))];
  const title='经过 '+final.round+' 轮，我们想到一块了！';
  const detail=words.length===1?'想到的是「'+words[0]+'」':'大家认同的词：'+words.join('、');
  return {title,detail};
}

const palette=['#a87b2a','#557f94','#537d61','#ab667d'];
const width=720, margin=46, maxHeight=8192;
const font='system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'grapheme'}):null;

function layout(s){
  const measure=document.createElement('canvas').getContext('2d');
  const pages=[[]];
  let y=125;
  function ensure(space){
    if(y+space>maxHeight-70){pages.push([]);y=125}
  }
  function line(text,size,options={}){
    const {indent=0,color='#413931',bold=false,dot=null}=options;
    measure.font=(bold?'600 ':'400 ')+size+'px '+font;
    const max=width-2*margin-indent, step=Math.ceil(size*1.5);
    let row='', rowWidth=0;
    function flush(){
      ensure(step);
      pages.at(-1).push({text:row,x:margin+indent,y,size,color,bold,dot});
      y+=step;row='';rowWidth=0;
    }
    const chars=segmenter?segmenter.segment(text):text;
    for(const item of chars){
      const ch=typeof item==='string'?item:item.segment;
      if(ch.includes('\n')||ch==='\r'){flush();continue}
      const w=measure.measureText(ch).width;
      if(row && rowWidth+w>max)flush();
      row+=ch;rowWidth+=w;
    }
    flush();
  }
  const history=[...s.history].reverse(), order=seatOrder(s.members);
  for(const [index,r] of history.entries()){
    ensure(153);
    pages.at(-1).push({rule:true,y});y+=18;
    line('第'+r.round+'轮'+(index===history.length-1?'  ·  最后一轮':''),23,{color:'#82513d',bold:true});
    y+=8;
    order.forEach(i=>{
      ensure(78);
      const ink=palette[s.members[i].color];
      line(s.members[i].name,19,{indent:19,color:ink,dot:ink,bold:true});
      line(r.words[i],28,{indent:19});y+=10;
    });
    y+=12;
  }
  ensure(135);
  pages.at(-1).push({rule:true,y});y+=22;
  const summary=resultText(s);
  line(summary.title,30,{bold:true,color:'#884e35'});
  line(summary.detail,26);
  return pages;
}
async function makeImage(pages,index){
  const lines=pages[index], last=lines.at(-1);
  const canvas=document.createElement('canvas');
  canvas.width=width; canvas.height=Math.max(350,last.y+Math.ceil(last.size*1.5)+73);
  const g=canvas.getContext('2d',{alpha:false});
  g.fillStyle='#fcf8ec';g.fillRect(0,0,width,canvas.height);
  g.fillStyle='#874f39';g.textBaseline='top';g.font='600 36px '+font;
  g.fillText('想到一块了！',margin,38);
  function paper(x,y,tilt,fill){
    g.save();g.translate(x,y);g.rotate(tilt);g.fillStyle=fill;
    if(typeof g.roundRect==='function'){g.beginPath();g.roundRect(-19,-19,38,38,8);g.fill()}
    else g.fillRect(-19,-19,38,38);
    g.restore();
  }
  paper(width-margin-37,51,-.13,'#edd390');
  paper(width-margin-18,64,.12,'#aac8d1');
  for(const item of lines){
    if(item.rule){g.fillStyle='#d9cfbc';g.fillRect(margin,item.y,width-2*margin,1);continue}
    if(item.dot){g.fillStyle=item.dot;g.beginPath();g.arc(margin+5,item.y+11,5,0,2*Math.PI);g.fill()}
    g.font=(item.bold?'600 ':'400 ')+item.size+'px '+font;g.fillStyle=item.color;
    g.fillText(item.text,item.x,item.y);
  }
  if(pages.length>1){
    g.font='18px '+font;g.fillStyle='#776c5f';g.textAlign='right';
    g.fillText((index+1)+' / '+pages.length,width-margin,canvas.height-41);
  }
  try {
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.94));
    if(blob?.type!=='image/jpeg' || !blob.size)throw new Error('无法生成 JPEG');
    return blob;
  } finally {
    canvas.width=canvas.height=0;
  }
}

function asDataURL(blob){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
export async function openShare(s){
  const dialog=document.querySelector('#share-dialog'), img=document.querySelector('#poster-image');
  if(dialog.open)return;
  const actions=document.querySelector('#poster-actions'), nav=document.querySelector('#poster-pages');
  const message=document.querySelector('#poster-status');
  const pages=layout(s);
  let generation=0, page=0;
  function button(text,handler,style='secondary'){
    const b=document.createElement('button');b.className=style;b.textContent=text;b.onclick=handler;return b;
  }
  async function render(){
    const pass=++generation;
    const current=()=>dialog.open && pass===generation;
    img.removeAttribute('src');
    message.textContent='';
    actions.textContent='正在生成…';nav.replaceChildren();
    try{
      const blob=await makeImage(pages,page);
      const dataURL=await asDataURL(blob);
      if(!current())return;
      img.parentElement.scrollTop=0;
      img.src=dataURL;
      await img.decode();
      if(!current())return;
      const filename='想到一块了-'+s.history.length+'轮'+(pages.length>1?'-'+(page+1):'')+'.jpg';
      const download=document.createElement('a');
      download.className='primary';download.textContent='保存图片';
      download.href=dataURL;download.download=filename;
      actions.replaceChildren(download);
      if(typeof File==='function' && typeof navigator.canShare==='function'){
        const file=new File([blob],filename,{type:blob.type});
        let supported=false;
        try{supported=navigator.canShare({files:[file]})}catch{}
        if(supported)actions.append(button('系统分享',async()=>{
          try{await navigator.share({files:[file],title:'想到一块了！'})}
          catch(err){if(err.name!=='AbortError')message.textContent='可以先保存图片，再发给朋友'}
        }));
      }
      if(pages.length>1){
        const prev=button('上一张',()=>{page--;render()}),next=button('下一张',()=>{page++;render()});
        prev.disabled=page===0;next.disabled=page===pages.length-1;
        nav.append(prev,document.createTextNode(' '+(page+1)+' / '+pages.length+' '),next);
      }
    }catch{if(dialog.open && pass===generation)actions.textContent='图片生成失败，请关闭后再试'}
  }
  dialog.addEventListener('close',()=>{generation++;img.removeAttribute('src');actions.replaceChildren();nav.replaceChildren()},{once:true});
  document.querySelector('#share-close').onclick=()=>dialog.close();
  dialog.showModal();await render();
}
