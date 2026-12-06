import test from 'node:test';
import assert from 'node:assert/strict';
import { change, createRoom, view } from '../game.js';

function pair() {
  const room = createRoom('a');
  change(room,'b','join',{});
  function act(who,action,word) {
    const s=view(room,who);
    change(room,who,action,{game:s.game,round:s.round,word});
  }
  return {room,act};
}
test('未揭晓的词只对作者可见，重试不能换词',()=>{
  const {room,act}=pair();
  act('a','submit','晚风𠮷🍊');
  act('a','submit','晚风𠮷🍊');
  assert.throws(()=>act('a','submit','另一张'));
  assert(!JSON.stringify(view(room,'b')).includes('晚风'));
  assert.equal(view(room,'b').otherReady,true);
  assert.deepEqual(view(room,'c'),{phase:'full'});
  assert.throws(()=>change(room,'c','join',{}));
  act('b','submit','微风');
  assert.equal(view(room,'b').other,'晚风𠮷🍊');
});
test('分别推进，旧回合不能回写或越过另一位玩家结束游戏',()=>{
  const {room,act}=pair();
  act('a','submit','一');act('b','submit','二');
  act('a','agree');act('b','next');act('b','submit','三');
  assert.equal(view(room,'a').phase,'reveal');
  assert.equal(view(room,'a').voted,false);
  assert(!JSON.stringify(view(room,'a')).includes('三'));
  assert.throws(()=>act('a','agree'));
  act('a','next');
  assert.throws(()=>change(room,'a','submit',{game:room.game,round:1,word:'旧'}));
  act('a','submit',' 三 ');
  assert.equal(view(room,'b').phase,'done');
  assert.equal(view(room,'b').history.length,1);
});
test('双方认可后才能结束，双方同意后才能开始一局新游戏',()=>{
  const {room,act}=pair();
  assert.throws(()=>act('a','submit','  '));
  act('a','submit','下班');act('b','submit','放工');act('a','agree');
  assert.equal(view(room,'b').otherVoted,true);
  act('a','agree');assert.equal(view(room,'a').phase,'reveal');
  act('b','agree');assert.equal(view(room,'a').phase,'done');
  const last=room.game;
  act('b','again');assert.equal(view(room,'a').phase,'done');
  act('a','again');assert.notEqual(last,room.game);
  assert.equal(view(room,'b').round,1);assert.equal(view(room,'a').phase,'write');
  assert.throws(()=>change(room,'a','submit',{game:last,round:1,word:'旧'}));
});

test('各自停在不同轮次时结束，双方只看到已经共同揭晓的回合',()=>{
  const {room,act}=pair();
  act('a','submit','黄昏');act('b','submit','散步');
  act('a','next');act('a','submit','这张没有揭晓');
  assert.throws(()=>change(room,'c','stop',{game:room.game,round:1}));
  act('b','stop');
  for (const who of ['a','b']) {
    const s=view(room,who);
    assert.equal(s.phase,'stopped');assert.equal(s.byYou,who==='b');
    assert.equal(s.history.length,1);assert.equal(s.history[0].round,1);
    assert(!JSON.stringify(s).includes('这张没有揭晓'));
  }
  assert(!JSON.stringify(room).includes('这张没有揭晓'));
  assert.throws(()=>act('a','submit','补交'));
  act('a','again');act('a','unready');act('b','again');
  assert.equal(view(room,'a').again,false);act('a','again');
  assert.equal(view(room,'a').phase,'write');
});
test('取消空房使旧邀请失效，同时加入的朋友不会被误踢',()=>{
  const room=createRoom('host'), body={game:room.game};
  assert.throws(()=>change(room,'guest','cancel',body));
  change(room,'host','cancel',body);
  assert.equal(view(room,'host').phase,'closed');assert.equal(view(room,'guest').phase,'closed');
  assert.throws(()=>change(room,'guest','join',{}));
  const {room:active,act}=pair();
  assert.throws(()=>act('a','cancel'));
  act('a','stop');assert.equal(view(active,'b').history.length,0);
});
test('结束与揭晓以先到的操作为准，已有房间支持新增操作',()=>{
  const {room,act}=pair();
  delete room.stoppedBy;
  act('a','submit','一样');act('b','submit','一样');
  assert.throws(()=>act('a','stop'));assert.equal(view(room,'a').phase,'done');
  act('a','again');act('b','again');
  act('a','submit','近');act('b','submit','远');act('a','agree');act('a','unvote');
  assert.equal(view(room,'b').otherVoted,false);
  act('a','stop');assert.equal(view(room,'a').history[0].own,'近');
});
