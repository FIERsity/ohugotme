import test from 'node:test';
import assert from 'node:assert/strict';
import {change, createRoom, reaction, restoreRoom, view} from '../game.js';

function table(count=4){
  const room=createRoom('a','阿青'), people=['a','b','c','d'].slice(0,count);
  function act(who,action,word){
    const {game,round}=view(room,who);change(room,who,action,{game,round,word});
  }
  for(const who of people.slice(1))change(room,who,'join',{name:who.toUpperCase()});
  act('a','start');
  return {room,act,people};
}
test('四个座位、昵称和房主开局；离开大厅后其他人的颜色不变',()=>{
  const room=createRoom('a');
  const body={game:room.game};
  assert.throws(()=>change(room,'a','start',body));
  for(const id of ['b','c','d'])change(room,id,'join',{name:id});
  assert.deepEqual(view(room,'z').phase,'full');
  assert.throws(()=>change(room,'z','join',{}));assert.throws(()=>change(room,'b','cancel',body));
  assert.throws(()=>change(room,'b','start',body));
  change(room,'c','name',{...body,name:' 三三 '});change(room,'b','leave',body);
  assert.deepEqual(view(room,'c').members[1],{name:'三三',color:2,animal:2});
  change(room,'e','join',{});assert.equal(view(room,'e').members.at(-1).color,1);
  change(room,'a','start',body);assert.throws(()=>change(room,'z','join',{}));
  assert.throws(()=>change(room,'c','name',{game:room.game,name:'new'}));
});
test('选角和改昵称一起生效，不能抢走别人选好的角色',()=>{
  const room=createRoom('a','阿青');
  const body={game:room.game};
  change(room,'b','join',{name:'小花'});
  change(room,'a','name',{...body,color:3,name:'兔兔'});
  for(const color of [3,-1,4,1.5,null,'1']){
    assert.throws(()=>change(room,'b','name',{...body,color,name:'抢先'}));
  }
  assert.deepEqual(view(room,'b').members,[{color:3,animal:3,name:'兔兔'},{color:1,animal:1,name:'小花'}]);
  change(room,'c','join',{});
  assert.deepEqual(room.colors,[3,1,0]);
  change(room,'a','name',{...body,name:'小白'});
  assert.equal(room.colors[0],3);
  change(room,'a','start',body);
  assert.throws(()=>change(room,'a','name',{game:room.game,round:1,color:2,name:'小灰'}));
});
test('八只动物共用四个座位，旧房可换角色，离席后释放角色，重开保留选择',()=>{
  const room=createRoom('a');
  const ids=['a','b','c','d'];
  const game=room.game;
  for(const id of ids.slice(1))change(room,id,'join',{});
  delete room.animals;
  restoreRoom(room);
  assert.deepEqual(room.animals,[0,1,2,3]);
  for(const [i,id] of ids.entries())change(room,id,'name',{game,animal:i+4});
  assert.deepEqual(room.colors,[0,1,2,3]);
  assert.deepEqual(view(room,'a').members.map(m=>m.name),['汪汪','芋圆','咩咩','乔治']);
  assert.equal(view(room,'e').phase,'full');
  assert.throws(()=>change(room,'e','join',{}));
  for(const animal of [4,7,8,-1,5.3,'6',null]){
    assert.throws(()=>change(room,'b','name',{game,animal,name:'阿蓝'}));
  }
  assert.equal(room.names[1],'');
  change(room,'b','leave',{game});
  change(room,'c','name',{game,animal:5});
  change(room,'b','join',{});
  change(room,'b','name',{game,animal:6});
  assert.deepEqual(room.animals,[4,5,7,6]);
  change(room,'a','start',{game});
  for(const id of ids)change(room,id,'submit',{game:room.game,round:1,word:'晴天'});
  for(const id of ids)change(room,id,'again',{game:room.game,round:1});
  assert.equal(view(room,'a').phase,'lobby');
  assert.deepEqual(view(room,'a').members.map(m=>m.animal),[4,5,7,6]);
});
for(const n of [2,3,4]){
  test(n+' 人每轮收齐后再揭晓，最后一轮也进入记录',()=>{
    const {room,act,people}=table(n);
    for(const id of people.slice(0,-1))act(id,'submit',' 唯一的秘密🍊 ');
    const last=people.at(-1);
    assert(!JSON.stringify(view(room,last)).includes('秘密'));
    assert(!JSON.stringify(view(room,'访客')).includes('秘密'));
    act(people[0],'submit',' 唯一的秘密🍊 ');
    assert.throws(()=>act(people[0],'submit','换词'));
    act(last,'submit','不一样');
    assert.equal(view(room,last).phase,'reveal');
    for(const id of people)act(id,'next');
    for(const id of people)act(id,'submit',id==='a'?' 晚风 ':'晚风');
    for(const id of people){
      const s=view(room,id);
      assert.equal(s.phase,'done');assert.deepEqual(s.history.map(r=>r.round),[2,1]);
      assert.equal(s.history[0].words.length,n);assert.equal(s.history[1].words.at(-1),'不一样');
    }
  });
}
test('认可和重开必须全票，可以撤回，旧局提交不能污染新局',()=>{
  const {room,act,people}=table();
  people.forEach(id=>act(id,'submit',id));
  act('a','agree');act('a','unvote');['b','c','d'].forEach(id=>act(id,'agree'));
  assert.equal(view(room,'a').phase,'reveal');act('a','agree');
  assert.deepEqual(view(room,'a').history[0].words,people);
  const last=room.game;
  act('a','again');act('a','unready');['b','c','d'].forEach(id=>act(id,'again'));
  assert.equal(view(room,'b').phase,'done');act('a','again');
  assert.equal(view(room,'a').phase,'lobby');assert.notEqual(room.game,last);
  assert.throws(()=>change(room,'b','submit',{game:last,round:1,word:'旧'}));
});
test('各自进入下一轮；提前结束只导出已揭晓内容',()=>{
  const {room,act,people}=table();
  people.forEach(id=>act(id,'submit',id));act('a','agree');act('b','next');
  act('b','submit','私人纸条');assert.throws(()=>act('a','agree'));
  const s=view(room,'c');assert(!s.votes.some(Boolean));assert.equal(s.phase,'reveal');
  assert(!JSON.stringify(s).includes('私人纸条'));act('c','stop');
  assert.equal(view(room,'b').history.length,1);assert(!JSON.stringify(room).includes('私人纸条'));
});
test('旧双人存档按原进度恢复；旧单人房可邀请四人',()=>{
  const old={players:['a','b'],version:3,game:'old',positions:[0,0],rounds:[{words:['秘密',null],votes:[false,false]}],ended:false,again:[false,false]};
  restoreRoom(old);assert.equal(view(old,'b').phase,'write');assert(!JSON.stringify(view(old,'b')).includes('秘密'));
  change(old,'b','submit',{game:'old',round:1,word:'秘密'});assert.equal(view(old,'b').history.length,1);
  const lobby=restoreRoom({players:['a'],version:1,game:'old'});assert.equal(view(lobby,'a').phase,'lobby');
  change(lobby,'b','join',{});change(lobby,'a','start',{game:'old'});assert.equal(view(lobby,'a').phase,'write');
});
test('取消大厅及过期的开局操作',()=>{
  const room=createRoom('a'), game=room.game;change(room,'b','join',{});
  change(room,'a','cancel',{game});assert.equal(view(room,'b').phase,'closed');assert.throws(()=>change(room,'c','join',{}));
  const t=table(2);assert.throws(()=>change(t.room,'a','cancel',{game}));assert.throws(()=>t.act('b','submit','   '));
});

test('邀请页能区分空位、满房、进行中和已结束，仅向成员显示纸条',()=>{
  const room=createRoom('a');
  const status=()=>view(room,'visitor');
  for(const id of ['b','c','d'])change(room,id,'join',{});
  assert.equal(status().phase,'full');
  change(room,'d','leave',{game:room.game});
  assert.equal(status().phase,'invite');
  change(room,'e','join',{});
  change(room,'a','start',{game:room.game});
  assert.equal(status().phase,'locked');
  for(const id of room.players)change(room,id,'submit',{game:room.game,round:1,word:'月光'});
  assert.deepEqual(status(),{phase:'finished',version:room.version});
});

test('表情只对应当前回合已揭晓的纸条，结算只回应本局',()=>{
  const {room,act}=table(2);
  const event={game:room.game,round:1,target:1,code:'1fae0'};
  act('a','submit','草地');
  assert.throws(()=>reaction(room,'a',event));
  act('b','submit','汽水');
  assert.throws(()=>reaction(room,'visitor',event));
  assert.throws(()=>reaction(room,'a',{...event,target:2}));
  assert.throws(()=>reaction(room,'a',{...event,code:'invalid'}));
  assert.deepEqual(reaction(room,'a',{...event,sender:1}),{...event,sender:0});
  act('a','next');
  assert.throws(()=>reaction(room,'a',event));
  assert.equal(reaction(room,'b',event).round,1);
  act('b','next');
  act('a','submit','春天');act('b','submit','春天');
  const final={...event,round:2,target:-1};
  assert.equal(reaction(room,'a',final).target,-1);
  assert.throws(()=>reaction(room,'b',{...final,target:0}));
  act('a','again');act('b','again');
  assert.throws(()=>reaction(room,'a',final));
});

test('跨轮去重由房主选择，同轮仍可撞词，重开后重新计时并清空旧词',()=>{
  const room=createRoom('a');
  change(room,'b','join',{});
  const options={game:room.game,topic:' 夏天 ',noRepeat:true};
  assert.equal(view(room,'b').rules.noRepeat,false);
  assert.throws(()=>change(room,'b','settings',options));
  change(room,'a','settings',options);
  change(room,'a','start',options);
  assert.equal(view(room,'b').rules.topic,'夏天');
  function act(player,action,word){
    const {game,round}=view(room,player);
    change(room,player,action,{word,game,round});
  }
  act('a','submit','草地');act('b','submit',' 汽水');
  act('a','next');
  assert.throws(()=>act('a','submit','汽水 '),/已经写过/);
  assert.equal(view(room,'a').phase,'write');
  act('a','submit','西瓜');act('b','next');act('b','submit','西瓜');
  assert.equal(view(room,'b').phase,'done');
  assert.equal(view(room,'a').elapsedMs,room.endedAt-room.startedAt);
  act('a','again');act('b','again');
  assert.equal(room.endedAt,null);
  assert.equal(view(room,'b').phase,'lobby');
  assert.equal(room.startedAt,null);
  assert.deepEqual(view(room,'b').rules,{topic:'',noRepeat:false});
  assert.throws(()=>act('b','start'),/房主/);
  change(room,'a','settings',{game:room.game,topic:'水果',noRepeat:true});
  act('a','start');
  assert.equal(view(room,'b').rules.topic,'水果');
  act('a','submit','西瓜');act('b','stop');
  assert.throws(()=>reaction(room,'a',{game:room.game,round:1,code:'1f602',target:-1}));
});

test('全桌表情各阶段可用，不能伪造身份或跨局发送',()=>{
  const room=createRoom('a');
  change(room,'b','join',{});
  const send=(who='a',game=room.game,code='1f602')=>reaction(room,who,{game,code,target:'room',sender:1});
  assert.equal(send().sender,0);
  assert.throws(()=>send('visitor'),{status:403});
  assert.throws(()=>send('a',room.game,'invalid'),{status:400});
  const lobby=room.game;
  change(room,'a','start',{game:lobby});
  assert.throws(()=>send('b',lobby),{status:409});
  assert.equal(send().target,'room');
  const game=room.game;
  change(room,'a','submit',{game,round:1,word:'秘密'});
  assert.equal(send().sender,0);
  change(room,'b','stop',{game,round:1});
  assert.equal(send('b').sender,1);
  for(const id of room.players)change(room,id,'again',{game,round:1});
  assert.equal(view(room,'b').phase,'lobby');
  assert.throws(()=>send('a',game),{status:409});
  assert.equal(send().sender,0);
  change(room,'a','cancel',{game:room.game});
  assert.throws(()=>send(),{status:409});
});

test('主题和纸条按可见字符计数，拒绝超限和换行，不截断组合表情',()=>{
  const room=createRoom('a');
  change(room,'b','join',{});
  const settings=topic=>change(room,'a','settings',{game:room.game,topic});
  assert.throws(()=>settings('字'.repeat(17)),/16/);
  settings('🍉'.repeat(16));
  change(room,'a','start',{game:room.game});
  const submit=word=>change(room,'a','submit',{game:room.game,round:1,word});
  for(const text of ['字'.repeat(9),'🍉'.repeat(9),'换\n行','换\u2028行'])assert.throws(()=>submit(text),/8/);
  assert.equal(view(room,'a').phase,'write');
  const word='字'.repeat(7)+'👩‍👧‍👦';
  submit(word);
  assert.equal(view(room,'a').words[0],word);
});
