import http from 'node:http';
import { randomBytes, randomInt, createHash } from 'node:crypto';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { createRoom, restoreRoom, change, view, reaction, GameError } from './game.js';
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
const find = db.prepare('SELECT state, code FROM rooms WHERE id=? AND modified>?');
const save = db.prepare('UPDATE rooms SET state=?, modified=? WHERE id=?');
const insert = db.prepare('INSERT INTO rooms(id,modified,state,code) VALUES(?,?,?,?)');
const purge = db.prepare('DELETE FROM rooms WHERE modified<=?');
const day = 86_400_000;
const listeners = new Map();
const usePolling = process.env.ROOM_SYNC === 'poll';
const lastSeen = new Map();
const presenceWindow = 15_000;
const recentReactions = new Map();
const reactionLifetime = 6000;
const types = { html:'text/html', js:'text/javascript', css:'text/css', woff2:'font/woff2', png:'image/png', webp:'image/webp', svg:'image/svg+xml', txt:'text/plain' };
const files = [
  '/index.html','/app.js','/share.js','/screens.js','/effects.js','/emoji.js','/style.css',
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
  return restoreRoom({...JSON.parse(row.state),code:row.code});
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
const inviteOrigin = process.env.INVITE_ORIGIN ? new URL(process.env.INVITE_ORIGIN).origin : null;
function publishReaction(id, room, event) {
  const now=Date.now();
  const events=(recentReactions.get(event.game)||[]).filter(item=>now-item.time<reactionLifetime);
  if(events.some(item=>item.sender===event.sender && now-item.time<600))
    throw new GameError(429,'慢一点，等表情发出去吧');
  event.time=now;
  event.id=randomBytes(9).toString('base64url');
  events.push(event);
  recentReactions.set(event.game,events);
  for(const {res,player} of listeners.get(id)||[]){
    if(room.players.includes(player))res.write('event: reaction\ndata: '+JSON.stringify(event)+'\n\n');
  }
  return event;
}
function clientState(room, player) {
  const state=view(room,player);
  if(state.phase==='lobby' && inviteOrigin)state.inviteOrigin=inviteOrigin;
  if(usePolling && state.seat!==undefined){
    const times=lastSeen.get(room.code) || new Map();
    const now=Date.now();
    times.set(player,now);
    lastSeen.set(room.code,times);
    state.sync='poll';
    state.offline=room.players.flatMap((id,i)=>now-(times.get(id)||0)<presenceWindow?[]:[i]);
    state.partnerOnline=!state.offline.length;
    state.reactions=(recentReactions.get(room.game)||[]).filter(event=>now-event.time<reactionLifetime);
  }
  return state;
}
function sendState(stream, room) {
  stream.res.write('data: ' + JSON.stringify(clientState(room,stream.player)) + '\n\n');
}
function sendPresence(group,room) {
  const connected = new Set([...group].map(stream => stream.player));
  const offline=room.players.flatMap((player,i)=>connected.has(player)?[]:[i]);
  const message='event: presence\ndata: '+!offline.length+'\n\nevent: offline\ndata: '+JSON.stringify(offline)+'\n\n';
  for (const {res} of group) res.write(message);
}
function subscribe(id, player, room, res) {
  if (!room.players.includes(player)) throw new GameError(403,'请先加入房间');
  res.writeHead(200, { 'Content-Type':'text/event-stream', 'Cache-Control':'no-cache, no-transform', 'X-Accel-Buffering':'no' });
  const group = listeners.get(id) || new Set();
  listeners.set(id,group);
  const stream = {res, player};
  group.add(stream);
  res.on('close', () => {
    group.delete(stream);
    if (group.size) {
      const stored=find.get(id,Date.now()-day);
      if(stored)sendPresence(group,JSON.parse(stored.state));
    }
    else listeners.delete(id);
  });
  sendState(stream,room);
  sendPresence(group,room);
}
setInterval(() => {
  purge.run(Date.now() - day);
  for(const [game,events] of recentReactions){
    if(Date.now()-events.at(-1).time>=reactionLifetime)recentReactions.delete(game);
  }
  for(const [game,times] of lastSeen){
    for(const [id,seen] of times)if(seen<Date.now()-presenceWindow)times.delete(id);
    if(!times.size)lastSeen.delete(game);
  }
  for (const [id, group] of listeners) {
    const alive = find.get(id, Date.now() - day);
    for (const {res} of group) {
      if (alive) res.write(': ping\n\n');
      else res.end('event: expired\ndata: {}\n\n');
    }
  }
}, 25000).unref();
const server = http.createServer(async (req,res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    if (path.startsWith('/api/')) {
      const player = identity(req,res);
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
      const room = getRoom(id);
      if (req.method === 'GET' && action === 'events') return subscribe(id,player,room,res);
      if (req.method === 'GET' && !action) return json(res,200,clientState(room,player));
      if (body && action==='react') return json(res,200,publishReaction(id,room,reaction(room,player,body)));
      if (body && action && action !== 'events') {
        // No asynchronous work between load, transition and commit in this single process.
        change(room, player, action, body);
        room.version += 1;
        save.run(JSON.stringify(room),Date.now(),id);
        const group=listeners.get(id);
        if(group){
          for (const stream of group) sendState(stream,room);
          if(action==='leave'||action==='start')sendPresence(group,room);
        }
        return json(res,200,clientState(room,player));
      }
      throw new GameError(405,'请求方式有误');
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
    if (!(err instanceof GameError)) console.error(err);
    if (!res.headersSent) json(res,err.status || 500,{error:err.status ? err.message : '暂时无法连接房间，请重试'});
    else res.end();
  }
});
const host = process.env.HOST || '127.0.0.1';
server.listen(Number(process.env.PORT || 4173),host,()=>console.log('Game listening on http://' + host + ':' + server.address().port));
