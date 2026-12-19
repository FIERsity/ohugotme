import {animal} from './art.js';
import {pets} from './animals.js';

export function matched(words,i){
  return words[i]!=null && words.some((word,j)=>j!==i && word?.trim()===words[i].trim());
}

// The poster uses the same revealed records as the results page.
export function seatOrder(members){
  return members.map((_,i)=>i).sort((a,b)=>members[a].color-members[b].color);
}
export function formatTime(ms){
  const seconds=Math.floor(ms/1000);
  const fields=[Math.floor(seconds/60)%60,seconds%60];
  if(seconds>=3600)fields.unshift(Math.floor(seconds/3600));
  return fields.map(n=>String(n).padStart(2,'0')).join(':');
}

export function resultText(s){
  if(s.phase==='stopped'){
    return {title:s.members[s.stoppedBy].name+'结束了这局',detail:'共揭晓了 '+s.history.length+' 轮纸条'};
  }
  const final=s.history[0], words=[...new Set(final.words.map(word=>word.trim()))];
  const agreed=words.length>1;
  const title=agreed?'虽然写得不一样，但我们想到一块了！':'经过 '+final.round+' 轮，我们想到一块了！';
  const answer=words.join('、');
  const detail=words.length===1?`想到的是「${answer}」`:`大家认同的词：${answer}`;
  return {title,answer,detail,agreed};
}

const papers=pets.map(pet=>pet.paper);
const portraits=new Map();
function portrait(color, happy=false) {
  const key=color+'-'+happy;
  if(!portraits.has(key)){
    const img=new Image();
    img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(animal(color,happy?'happy':'idle',happy));
    portraits.set(key,img.decode().then(()=>img));
  }
  return portraits.get(key);
}
const width=720, margin=44, maxHeight=8192;
const font='system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'grapheme'}):null;
const cardWidth=(width-2*margin-16)/2;
const topicSize=30, topicIndent=98, topicLineHeight=40;
const bottom=maxHeight-80;

function wrap(context,text,size,maxWidth,weight=500){
  context.font=`${weight} ${size}px ${font}`;
  const lines=[];
  let row='',length=0;
  for(const item of segmenter?segmenter.segment(text):text){
    const ch=typeof item==='string'?item:item.segment;
    const newline=/[\n\r]/.test(ch);
    const w=context.measureText(ch).width;
    if(newline || (row && length+w>maxWidth)){
      lines.push(row);row='';length=0;
      if(newline)continue;
    }
    row+=ch;
    length+=w;
  }
  lines.push(row);
  return lines;
}

// Paginate before drawing so even very long notes fit mobile canvas limits.
function layout(s,topic){
  const measure=document.createElement('canvas').getContext('2d');
  const topicLines=topic?wrap(measure,topic,topicSize,width-2*margin-topicIndent,600):[];
  const top=132+(topicLines.length?20+topicLines.length*topicLineHeight:0);
  const newPage=()=>({blocks:[],topicLines,top,y:top});
  const pages=[newPage()];
  const order=seatOrder(s.members);
  function place(block){
    if(pages.at(-1).y+block.height>bottom)pages.push(newPage());
    const page=pages.at(-1);
    page.blocks.push({...block,y:page.y});
    page.y+=block.height;
  }
  const history=[...s.history].reverse();
  for(const round of history){
    const last=round===history.at(-1);
    const title=`第 ${round.round} 轮${last?'  ·  最后一轮':''}`;
    const cards=order.map(i=>({
      color:s.members[i].animal,
      echo:matched(round.words,i),
      names:wrap(measure,s.members[i].name,21,cardWidth-83),
      words:wrap(measure,round.words[i],33,cardWidth-42)
    }));
    for(let i=0;i<cards.length;i+=2){
      const pair=cards.slice(i,i+2);
      const count=Math.max(...pair.map(card=>card.words.length));
      const nameHeight=Math.max(...pair.map(card=>card.names.length))*30;
      for(let offset=0;offset<count;offset+=151){
        const lines=Math.min(151,count-offset);
        const height=80+nameHeight+lines*46;
        const showTitle=i===0 || offset>0 || pages.at(-1).y+height>bottom;
        const heading=showTitle?title+(i || offset?'（续）':''):'';
        const cells=pair.filter(card=>offset<card.words.length).map(card=>({...card,words:card.words.slice(offset,offset+lines)}));
        place({heading,cells,nameHeight,height:height+(heading?54:0)});
      }
    }
    pages.at(-1).y+=18;
  }
  const summary=resultText(s);
  const title=summary.title;
  const answer=summary.answer??summary.detail;
  const titleLines=wrap(measure,title,32,width-2*margin-30);
  const answerLines=wrap(measure,answer,43,width-2*margin-110);
  for(let i=0;i<answerLines.length;i+=112){
    const lines=answerLines.slice(i,i+112);
    place({titleLines,lines,height:208+titleLines.length*48+lines.length*62});
  }
  return pages;
}

async function makeImage(pages,index,s){
  const page=pages[index];
  const avatars=[],happy=[];
  await Promise.all(s.members.map(async ({animal:id})=>{
    avatars[id]=await portrait(id);
    if(s.phase==='done')happy[id]=await portrait(id,true);
  }));
  const canvas=document.createElement('canvas');
  canvas.width=width;
  canvas.height=Math.min(maxHeight,Math.ceil(page.y+66));
  const g=canvas.getContext('2d',{alpha:false});
  g.fillStyle='#fffcf5';g.fillRect(0,0,width,canvas.height);
  g.textBaseline='middle';
  function text(value,x,y,size,color,align='left',weight=500){
    g.fillStyle=color;g.textAlign=align;g.font=`${weight} ${size}px ${font}`;
    g.fillText(value,x,y);
  }
  function sheet(x,y,w,h,color){
    g.fillStyle=color;
    g.beginPath();
    if(g.roundRect)g.roundRect(x,y,w,h,23);
    else g.rect(x,y,w,h);
    g.fill();
  }
  const brand=document.querySelector('.brand .wordmark');
  if(brand?.naturalWidth)g.drawImage(brand,margin,33,263,60);
  else text('想到一块了！',margin,62,36,'#874f39','left',600);
  const elapsed=`  ·  ${s.history.length} 轮`+(s.elapsedMs==null?'':`  ·  ${formatTime(s.elapsedMs)}`);
  text(s.members.length+' 人'+elapsed,width-margin,63,22,'#766654','right');
  if(page.topicLines.length){
    sheet(margin,111,80,40,'#ffedb8');
    text('主题',margin+40,131,22,'#805139','center',600);
    page.topicLines.forEach((line,i)=>
      text(line,margin+topicIndent,131+i*topicLineHeight,topicSize,'#503c30','left',600));
  }
  g.fillStyle='#e9dece';g.fillRect(margin,page.top-19,width-2*margin,2);
  for(const block of page.blocks){
    if(block.cells){
      if(block.heading){
        if(block.heading.includes('最后一轮'))sheet(margin-4,block.y+9,253,26,'#f8e5ac');
        text(block.heading,margin,block.y+21,24,'#805139');
      }
      const y=block.y+(block.heading?54:0);
      const h=block.y+block.height-y-16;
      for(const [j,card] of block.cells.entries()){
        const x=block.cells.length===1?(width-cardWidth)/2:margin+j*(cardWidth+16);
        sheet(x,y,cardWidth,h,papers[card.color]);
        g.drawImage(avatars[card.color],x+12,y+8,43,43);
        g.beginPath();g.moveTo(x+cardWidth-27,y+h);g.lineTo(x+cardWidth,y+h-27);
        g.quadraticCurveTo(x+cardWidth-32,y+h-33,x+cardWidth-27,y+h);
        g.fillStyle='#90663925';g.fill();
        card.names.forEach((name,k)=>text(name,x+61,y+30+k*30,21,'#625245'));
        const mid=y+(h+block.nameHeight)/2;
        card.words.forEach((word,k)=>{
          const cx=x+cardWidth/2, cy=mid+(k-(card.words.length-1)/2)*46;
          text(word,cx,cy,33,'#45382c','center');
          if(card.echo && word){
            const half=g.measureText(word).width/2+4;
            g.beginPath();g.moveTo(cx-half,cy+20);
            g.quadraticCurveTo(cx,cy+15,cx+half,cy+19);
            g.strokeStyle='#b17b4f';g.lineWidth=3;g.stroke();
          }
        });
      }
    }else{
      const center=width/2;
      block.titleLines.forEach((line,k)=>text(line,center,block.y+34+k*48,32,'#884e35','center',600));
      const y=block.y+block.titleLines.length*48+122;
      const h=block.lines.length*62+61;
      const order=seatOrder(s.members).reverse();
      for(const [i,seat] of order.entries()){
        const layer=order.length-i-1;
        g.save();g.translate(center,y+h/2);
        g.rotate((layer%2===0?-1:1)*layer*Math.min(.032,10/h));
        sheet(-282,-h/2,564,h,papers[s.members[seat].animal]);
        g.restore();
      }
      if(s.phase==='done'){
        seatOrder(s.members).forEach((seat,i)=>{
          const x=center+(i-(order.length-1)/2)*78;
          g.drawImage(happy[s.members[seat].animal],x-44,y-78,88,88);
        });
      }
      block.lines.forEach((line,k)=>text(line,center,y+60+k*62,43,'#4d3725','center',550));
    }
  }
  text('ohugotme.red-pandas.com',margin,canvas.height-36,19,'#867461');
  if(pages.length>1)text(`${index+1} / ${pages.length}`,width-margin,canvas.height-36,19,'#786552','right');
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
let closePreview;
export async function openShare(s){
  const dialog=document.querySelector('#share-dialog'), img=document.querySelector('#poster-image');
  if(dialog.open)return;
  closePreview?.();
  const actions=document.querySelector('#poster-actions'), nav=document.querySelector('#poster-pages');
  const message=document.querySelector('#poster-status');
  const topic=s.rules?.topic?.trim();
  const pages=layout(s,topic);
  img.alt=topic?`本局纸条分享图，主题「${topic}」`:'本局纸条分享图';
  let generation=0, page=0, objectURL;
  function release(){
    img.removeAttribute('src');
    if(objectURL)URL.revokeObjectURL(objectURL);
    objectURL=null;
    actions.replaceChildren();
    nav.replaceChildren();
  }
  function button(text,handler,style='secondary'){
    const b=document.createElement('button');b.className=style;b.textContent=text;b.onclick=handler;return b;
  }
  async function render(){
    const pass=++generation;
    const current=()=>dialog.open && pass===generation;
    release();
    message.textContent='';
    actions.textContent='正在生成…';nav.replaceChildren();
    try{
      const blob=await makeImage(pages,page,s);
      if(!current())return;
      // Keep self-contained images for long-press saving on mobile.
      const mobile=navigator.maxTouchPoints>0 || matchMedia('(pointer:coarse)').matches;
      if(!mobile)objectURL=URL.createObjectURL(blob);
      const url=objectURL || await asDataURL(blob);
      if(!current())return;
      img.parentElement.scrollTop=0;
      img.src=url;
      await img.decode();
      if(!current())return;
      const filename='想到一块了-'+s.history.length+'轮'+(pages.length>1?'-'+(page+1):'')+'.jpg';
      const download=document.createElement('a');
      download.className='primary';download.textContent='保存图片';
      download.href=url;download.download=filename;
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
    }catch{
      if(current()){
        release();
        actions.textContent='图片生成失败，请关闭后再试';
      }
    }
  }
  closePreview=()=>{
    generation++;
    release();
    closePreview=null;
  };
  dialog.onclose=()=>{if(!dialog.open)closePreview?.()};
  document.querySelector('#share-close').onclick=()=>dialog.close();
  dialog.showModal();await render();
}
