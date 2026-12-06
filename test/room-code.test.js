import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes } from 'node:crypto';

test('旧房间补发房间码，重启后仍可凭原码加入，过期码无法查找', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mind-meld-test-'));
  const path = join(dir, 'rooms.sqlite');
  const token = randomBytes(32).toString('base64url');
  const owner = createHash('sha256').update(token).digest('hex');
  const id = 'legacyRoom000001';
  let server;
  async function start() {
    server = spawn(process.execPath, ['server.js'], {
      cwd: new URL('../', import.meta.url),
      env: {...process.env, HOST:'127.0.0.1', PORT:'0', DB_PATH:path},
      stdio:['ignore','pipe','inherit']
    });
    const [line] = await once(server.stdout,'data');
    return new URL(line.toString().trim().split(' ').at(-1)).origin;
  }
  async function stop() {
    if (!server || server.exitCode!==null || server.signalCode) return;
    const closed = once(server,'exit');
    server.kill();
    await closed;
  }
  async function lookup(origin,code) {
    return fetch(origin+'/api/rooms/lookup', {
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code})
    });
  }
  try {
    const db = new DatabaseSync(path);
    db.exec('CREATE TABLE rooms(id TEXT PRIMARY KEY, modified INTEGER NOT NULL, state TEXT NOT NULL)');
    db.prepare('INSERT INTO rooms VALUES(?,?,?)').run(id, Date.now(), JSON.stringify({players:[owner],version:1,game:'old-game'}));
    db.close();
    const origin = await start();
    const room = await (await fetch(origin+'/api/rooms/'+id,{headers:{Cookie:'rp_session='+token}})).json();
    assert.equal(room.phase,'lobby');
    assert.match(room.code,/^[A-HJ-NP-Z2-9]{8}$/);
    const guest = await (await fetch(origin+'/api/rooms/'+id)).json();
    assert.equal(guest.code,undefined);
    await stop();
    const nextOrigin = await start();
    const formatted = room.code.slice(0,4)+' '+room.code.slice(4).toLowerCase();
    assert.deepEqual(await (await lookup(nextOrigin,formatted)).json(),{id});
    await stop();
    const aged = new DatabaseSync(path);
    aged.prepare('UPDATE rooms SET modified=0 WHERE id=?').run(id);
    aged.close();
    assert.equal((await lookup(await start(),room.code)).status,404);
  } finally {
    await stop();
    await rm(dir,{recursive:true,force:true});
  }
});
