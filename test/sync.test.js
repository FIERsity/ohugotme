import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {change, createRoom, expireVotes, view} from '../game.js';
import {limit, snapshot} from '../operations.js';
import {startServer} from './server-helper.js';

test('离线和超时的重开票不能清空上局记录，返回后可以再次确认', () => {
  const room = createRoom('a');
  change(room, 'b', 'join', {});
  change(room, 'a', 'start', {game:room.game});
  const body = {game:room.game, round:1, word:'雪'};
  for (const player of room.players) change(room, player, 'submit', body);
  change(room, 'a', 'again', body);
  assert.equal(expireVotes(room, [], room.readyUntil[0] - 1), false);
  assert.equal(expireVotes(room, [], room.readyUntil[0]), true);
  change(room, 'a', 'again', body);
  change(room, 'b', 'again', body, [0]);
  assert.deepEqual(room.again, [false, true]);
  assert.equal(view(room,'b').history.length, 1);
  change(room, 'a', 'again', body);
  assert.notEqual(room.game, body.game);
  assert.equal(view(room,'a').phase, 'lobby');
});

test('增量同步支持重试、遗漏轮次、表情和完整恢复', async t => {
  const origin = await startServer(t, 'poll');
  async function request(who, path, body) {
    const response = await fetch(origin + path, {
      headers:{'Content-Type':'application/json', Cookie:'rp_session=' + who.repeat(43)},
      method:body?'POST':'GET', body:body && JSON.stringify(body)
    });
    assert.equal(response.status, path==='/api/rooms' ? 201 : 200);
    return response.json();
  }
  const {id} = await request('a','/api/rooms',{});
  const path = '/api/rooms/' + id;
  const lobby = await request('b',path+'/join',{});
  const {game} = await request('a',path+'/start',{game:lobby.game});
  const query = s => '?game='+s.game+'&version='+s.version+'&history='+s.history.length;
  const act = (who,action,round,word) => request(who, path+'/'+action, {game,round,word});
  for (let round=1; round<=5; round++) {
    const first = await act('a','submit',round,'晴');
    const retry = await act('a','submit',round,'晴');
    assert.equal(first.version,retry.version);
    const last = await act('b','submit',round,'阴');
    assert.equal((await act('b','submit',round,'阴')).version,last.version);
    const delta = await request('a', path + query(last));
    assert.equal(delta.unchanged,true);
    assert.equal(delta.history,undefined);
    if(round===1) {
      await request('b',path+'/react',{game,round,code:'1faf6',target:0});
      const withEmoji = await request('a',path+query(last));
      assert.equal(withEmoji.reactions[0].sender,1);
      assert.equal(withEmoji.unchanged,true);
    }
    await act('a','next',round);
    await act('b','next',round);
  }
  const full = await request('a',path);
  const partial = await request('a',path+'?game='+game+'&version=1&history=3');
  assert.equal(partial.historyFrom,3);
  assert.deepEqual(partial.history,full.history.slice(0,2));
  assert.deepEqual(partial.history.map(row=>row.round),[5,4]);
  const visitor = await request('c',path+query(full));
  assert.equal(visitor.phase,'locked');
  assert.equal(visitor.history,undefined);
  await act('a','submit',6,'雪');
  const done = await act('b','submit',6,'雪');
  assert.equal((await act('b','submit',6,'雪')).version,done.version);
  assert.equal(done.history.length,6);
  await act('a','again',6);
  await act('b','again',6);
  const reset = await request('a',path+query(done));
  assert.equal(reset.phase,'lobby');
  assert.equal(reset.code,lobby.code);
  assert.equal(reset.history,undefined);
  const restarted = await request('a',path+'/start',{game:reset.game});
  assert.deepEqual(restarted.history,[]);
  assert.equal(reset.historyFrom,undefined);
});

test('请求频率窗口会恢复，房间查找与创建独立计数', () => {
  limit('create',1,0);
  assert.throws(()=>limit('create',1,1),{status:429,retryAfter:60});
  limit('lookup',1,1);
  limit('create',1,60000);
});

test('SQLite 快照可读取，按天去重并保留最近三份', async t => {
  const dir = await mkdtemp(join(tmpdir(),'room-backup-'));
  const db = new DatabaseSync(join(dir,'active.sqlite'));
  const backups = join(dir,'snapshots');
  t.after(async()=>{db.close();await rm(dir,{recursive:true,force:true})});
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE rooms(id INTEGER)');
  for (const day of [1,2,3,4,4]) {
    db.prepare('INSERT INTO rooms VALUES(?)').run(day);
    await snapshot(db,backups,new Date(Date.UTC(2026,0,day)));
  }
  const names=(await readdir(backups)).sort();
  assert.deepEqual(names,['rooms-2026-01-02.sqlite','rooms-2026-01-03.sqlite','rooms-2026-01-04.sqlite']);
  const copy=new DatabaseSync(join(backups,names.at(-1)),{readOnly:true});
  try {assert.equal(copy.prepare('SELECT count(*) AS count FROM rooms').get().count,4)}
  finally {copy.close()}
});
