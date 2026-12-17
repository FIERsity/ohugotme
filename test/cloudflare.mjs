import test from 'node:test';
import assert from 'node:assert/strict';

const origin = process.env.TEST_WORKER_ORIGIN;
async function request(path, cookie, body, headers={}) {
  return fetch(origin + '/api/rooms' + path, {
    method:body?'POST':'GET',
    headers:{'Content-Type':'application/json', Cookie:cookie || '', ...headers},
    body:body && JSON.stringify(body)
  });
}

test('Worker 校验身份和来源，隐藏未揭晓的词，允许同时提交', async () => {
  const create = await request('', null, {name:'小满'});
  assert.equal(create.status, 201);
  assert.match(create.headers.get('set-cookie'), /HttpOnly; SameSite=Lax/);
  const a = create.headers.get('set-cookie').split(';')[0];
  const path = '/' + (await create.json()).id;
  const invitation = await request(path);
  assert.equal((await invitation.json()).phase,'invite');
  const b = invitation.headers.get('set-cookie').split(';')[0];
  assert.equal((await request(path+'/join',b,{}, {Origin:'https://example.org'})).status,403);
  assert.equal((await request(path+'/join',b,{name:'雨水'})).status,200);
  const lobby = await (await request(path, a)).json();
  const start = await request(path+'/start',a,{game:lobby.game});
  const {game} = await start.json();
  const paper = {game, round:1, word:'柠檬'};
  const first = await request(path+'/submit', a, paper);
  assert.equal((await first.json()).phase,'wait');
  const hidden = await (await request(path,b)).json();
  assert.deepEqual(hidden.words, [null,null]);
  const guest = await request(path,null,null,{'X-Game-Player':'forged'});
  assert.deepEqual(Object.keys(await guest.json()).sort(), ['phase','version']);
  const answers = await Promise.all([a,b].map(cookie => request(path+'/submit',cookie,paper)));
  assert(answers.every(r => r.status===200));
  const done = await (await request(path,a)).json();
  assert.equal(done.phase,'done');
  assert.deepEqual(done.history,[{round:1,words:['柠檬','柠檬']}]);
  assert.equal((await request(path+'/submit',a,{...paper,word:'x'.repeat(65536)})).status,413);
  assert.equal((await request(path+'/events',a)).status,405);
  assert.equal((await fetch(origin + '/progress.md')).status,404);
});
