import http from 'node:http';
import { randomBytes, randomInt, createHash } from 'node:crypto';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { createRoom, restoreRoom, change, view, expireVotes, reaction, GameError } from './game.js';
import {cursor, LiveRoom} from './live.js';
import {limit, stats, monitor, reportError, scheduleBackups} from './operations.js';
import { emoji } from './public/emoji.js';

const root = dirname(fileURLToPath(import.meta.url));
const dbPath = process.env.DB_PATH || resolve(root, 'data/rooms.sqlite');
if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });
const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS rooms(id TEXT PRIMARY KEY, modified INTEGER NOT NULL, state TEXT NOT NULL); CREATE INDEX IF NOT EXISTS room_age ON rooms(modified)');
if(!db.prepare('PRAGMA table_info(rooms)').all().some(c=>c.name==='code'))db.exec('ALTER TABLE rooms ADD COLUMN code TEXT');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS room_code ON rooms(code)');
const byCode=db.prepare('SELECT id,modified FROM rooms WHERE code=?');
function availableCode(){
  const alphabet='23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code;
  do {code=Array.from({length:8},()=>alphabet[randomInt(alphabet.length)]).join('')} while(byCode.get(code));
  return code;
}
const assignCode=db.prepare('UPDATE rooms SET code=? WHERE id=?');
for(const row of db.prepare('SELECT id FROM rooms WHERE code IS NULL').all())assignCode.run(availableCode(),row.id);
const find = db.prepare('SELECT state, code, modified FROM rooms WHERE id=? AND modified>?');
const save = db.prepare('UPDATE rooms SET state=?, modified=? WHERE id=?');
const insert = db.prepare('INSERT INTO rooms(id,modified,state,code) VALUES(?,?,?,?)');
const purge = db.prepare('DELETE FROM rooms WHERE modified<=?');
const day = 86_400_000;
const active = new Map();
monitor(active);
if (dbPath !== ':memory:' && process.env.BACKUP_DIR) scheduleBackups(db, process.env.BACKUP_DIR);
const types = { html:'text/html', js:'text/javascript', css:'text/css', woff2:'font/woff2', png:'image/png', webp:'image/webp', svg:'image/svg+xml', txt:'text/plain' };
const files = [
  '/index.html','/app.js','/art.js','/share.js','/screens.js','/api.js','/storage.js','/sync.js','/dialogs.js','/reactions.js','/effects.js','/emoji.js','/style.css',
  '/assets/soft-ui.woff2','/assets/FONT-LICENSE.txt','/assets/icon.png','/assets/brand.png','/assets/writing-notes.webp',
  '/assets/emoji/LICENSE-2.0.txt','/assets/emoji/NOTICE.txt',
  ...emoji.flatMap(({code})=>['svg','webp'].map(ext=>`/assets/emoji/${code}.${ext}`))
];
const assets = new Map(files.map(path => [path, readFileSync(resolve(root, 'public' + path))]));
// A shared release directory keeps the entry module, its relative imports and CSS fonts together.
const releaseHash = createHash('sha256');
for (const [path, bytes] of assets) releaseHash.update(path).update(bytes);
const assetBase = '/build/' + releaseHash.digest('hex').slice(0,16);
assets.set('/index.html', assets.get('/index.html').toString().replaceAll('__ASSET_BASE__', assetBase));
function identity(req, res) {
  let token = /(?:^|;\s*)rp_session=([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
  if (!token) {
    token = randomBytes(32).toString('base64url');
    const secure = req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https';
    res.setHeader('Set-Cookie', 'rp_session=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000' + (secure ? '; Secure' : ''));
  }
  return createHash('sha256').update(token).digest('hex');
}
function getRoom(id) {
  const row = find.get(id, Date.now() - day);
  if (!row) throw new GameError(404, '房间已过期或链接有误');
  return {room:restoreRoom({...JSON.parse(row.state),code:row.code}), size:Buffer.byteLength(row.state), modified:row.modified};
}
function json(res, status, value) {
  res.writeHead(status, { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store' });
  res.end(JSON.stringify(value));
}
async function readBody(req) {
  if (!(req.headers['content-type'] || '').startsWith('application/json')) throw new GameError(415,'请求格式有误');
  let bytes = 0;
  const chunks = [];
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 65536) throw new GameError(413, '这张纸条太长了，请缩短后重试');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString());
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {}
  throw new GameError(400, '请求格式有误');
}
// Keep only the small membership/version snapshot for unchanged polls.
// The database is authoritative for every mutation and full response.
function remember(live, room, modified) {
  const {players, version, game, closed, readyUntil, again} = room;
  live.snapshot = {players, version, game, closed, readyUntil, again, modified};
}
function commit(id, live, room, modified = Date.now()) {
  room.version++;
  save.run(JSON.stringify(room), modified, id);
  stats.writes++;
  remember(live, room, modified);
  live.broadcast(room);
}
function needExpiry(live, room) {
  const now = Date.now();
  return room.again?.some((vote, i) => vote && (room.readyUntil[i] <= now || live.absent(room,true).includes(i)));
}
function refreshVotes(id, live, room, modified) {
  if (expireVotes(room, live.absent(room,true))) commit(id, live, room, modified);
}
setInterval(() => {
  const now = Date.now();
  for (const [id, live] of active) {
    try {
      live.maintain(now);
      const snapshot = live.snapshot;
      if (snapshot.modified <= now - day) {
        for (const stream of live.streams) stream.res.end('event: expired\ndata: {}\n\n');
        active.delete(id);
        continue;
      }
      if (needExpiry(live, snapshot)) {
        const {room, modified} = getRoom(id);
        refreshVotes(id, live, room, modified);
      }
      if (!live.streams.size && !live.seen.size) active.delete(id);
      else live.presence(live.snapshot);
    } catch (error) {
      reportError('room_maintenance', error);
    }
  }
}, 2000).unref();
setInterval(() => {
  try { purge.run(Date.now() - day); }
  catch (error) { reportError('room_cleanup', error); }
}, 60_000).unref();

function handleRoom(req, res, url, id, action, player, body) {
  const known = cursor(url.searchParams);
  const reading = req.method === 'GET' && !action;
  let live = active.get(id);
  const current = live?.snapshot;
  if (reading && known && current && current.modified > Date.now() - day &&
      known.version === current.version && known.game === current.game &&
      !current.closed && current.players.includes(player) && !needExpiry(live, current)) {
    live.touch(player);
    live.presence(current);
    stats.unchanged++;
    return json(res, 200, live.state(current, player, known));
  }
  const {room, size, modified} = getRoom(id);
  if (reading && url.searchParams.has('preview')) {
    return json(res, 200, {phase:view(room, player).phase});
  }
  if (!live) {
    live = new LiveRoom();
    remember(live, room, modified);
  }
  if (room.players.includes(player) && !room.closed) {
    active.set(id, live);
    refreshVotes(id, live, room, modified);
    live.touch(player);
  }
  if (req.method === 'GET' && action === 'events') return live.subscribe(room, player, res, known);
  if (reading) {
    live.presence(room);
    return json(res, 200, live.state(room, player, known));
  }
  if (!body || !action || action === 'events') throw new GameError(405,'请求方式有误');
  if (action === 'react') return json(res, 200, live.react(room, reaction(room, player, body)));
  // Reserve space for all players to finish an existing round, even at the soft limit.
  if (action === 'next' && size >= 1024 * 1024 && body.round === room.rounds.length) {
    throw new GameError(409, '这局记录已满，可以结束这局，保存记录后再玩一局');
  }
  // No asynchronous work between read, transition and commit.
  const changed = change(room, player, action, body, live.absent(room));
  if (action === 'join') {
    live.touch(player);
    active.set(id, live);
  }
  if (changed !== false) commit(id, live, room);
  return json(res, 200, live.state(room, player, known));
}
const server = http.createServer(async (req,res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname;
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    if (path.startsWith('/api/')) {
      stats.requests++;
      const player = identity(req,res);
      if (req.method === 'POST' && (path === '/api/rooms' || path === '/api/rooms/lookup')) {
        const create = path === '/api/rooms';
        // A coarser ceiling for shared networks and clients without persistent cookies.
        limit(path + ':' + req.socket.remoteAddress, create ? 180 : 600);
        limit(path + ':' + player, create ? 12 : 45);
      }
      const body = req.method === 'POST' ? await readBody(req) : null;
      if (path === '/api/rooms' && body) {
        const id = randomBytes(12).toString('base64url');
        const room = createRoom(player,body.name);
        insert.run(id, Date.now(), JSON.stringify(room),availableCode());
        return json(res,201,{id});
      }
      if(path==='/api/rooms/lookup' && body){
        const code=String(body.code??'').normalize('NFKC').replace(/[\s-]/g,'').toUpperCase();
        const found=code.length===8 && byCode.get(code);
        if(!found || found.modified<=Date.now()-day)throw new GameError(404,'找不到房间，请检查房间码');
        return json(res,200,{id:found.id});
      }
      const route = /^\/api\/rooms\/([a-zA-Z0-9_-]{16})(?:\/(events|join|start|name|settings|react|leave|submit|next|agree|unvote|again|unready|stop|cancel))?$/.exec(path);
      if (!route) throw new GameError(404,'房间链接无效');
      const [,id,action] = route;
      return handleRoom(req, res, url, id, action, player, body);
    }
    const page = path === '/' || path === '/games/mind-meld' || /^\/r\/[A-Za-z0-9_-]{16}\/?$/.test(path);
    const versioned = path.startsWith(assetBase + '/');
    const file = page ? '/index.html' : versioned ? path.slice(assetBase.length) : path;
    if (!assets.has(file) || (versioned && file === '/index.html') || !['GET','HEAD'].includes(req.method)) throw new GameError(404,'页面不存在');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob:; script-src 'self'; style-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'");
    const mime=types[file.split('.').pop()];
    res.writeHead(200,{'Content-Type':mime + (mime.startsWith('text/') ? '; charset=utf-8' : ''), 'Cache-Control':versioned ? 'public, max-age=31536000, immutable' : 'no-store'});
    res.end(req.method === 'HEAD' ? undefined : assets.get(file));
  } catch (err) {
    if (!(err instanceof GameError)) reportError('request_error', err);
    if (err.retryAfter) res.setHeader('Retry-After', err.retryAfter);
    if (!res.headersSent) json(res,err.status || 500,{error:err.status ? err.message : '暂时无法连接房间，请重试'});
    else res.end();
  }
});
const host = process.env.HOST || '127.0.0.1';
server.listen(Number(process.env.PORT || 4173),host,()=>console.log('Game listening on http://' + host + ':' + server.address().port));
