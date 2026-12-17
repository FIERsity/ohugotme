import {DurableObject} from 'cloudflare:workers';
import {randomBytes, createHash} from 'node:crypto';
import {createRoom, GameError} from '../game.js';
import {json, failure, readBody} from './http.js';
export {Room} from './room.js';

const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const roomPath = /^\/api\/rooms\/([a-zA-Z0-9_-]{16})(?:\/(events|join|start|name|settings|react|leave|submit|next|agree|unvote|again|unready|stop|cancel))?$/;

// Only short codes go through this directory. Game actions go directly to the room.
export class Codes extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS codes (code TEXT PRIMARY KEY, id TEXT UNIQUE NOT NULL)');
  }

  lookup(code) {
    return this.sql.exec('SELECT id FROM codes WHERE code=?', code).toArray()[0]?.id;
  }

  reserve(code, id) {
    return this.sql.exec('INSERT OR IGNORE INTO codes VALUES (?,?)', code, id).rowsWritten > 0;
  }

  release(code, id) {
    this.sql.exec('DELETE FROM codes WHERE code=? AND id=?', code, id);
  }
}

async function directory(request, env, player, create) {
  const address = request.headers.get('CF-Connecting-IP') || 'local';
  const ipLimit = create ? env.CREATE_IP : env.LOOKUP_IP;
  const sessionLimit = create ? env.CREATE : env.LOOKUP;
  if (!(await ipLimit.limit({key:address})).success || !(await sessionLimit.limit({key:player})).success) {
    const response = json({error:'操作太频繁，请稍后再试'}, 429);
    response.headers.set('Retry-After', '60');
    return response;
  }
  const body = await readBody(request);
  const codes = env.CODES.getByName('directory');
  if (create) {
    const room = createRoom(player, body.name);
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = Array.from(randomBytes(8), byte => alphabet[byte & 31]).join('');
      const id = randomBytes(12).toString('base64url');
      if (!await codes.reserve(code, id)) continue;
      try {
        if (await env.ROOMS.getByName(id).initialize(id, {...room, code}, Date.now())) return json({id}, 201);
      } catch (error) {
        await codes.release(code, id);
        throw error;
      }
      await codes.release(code, id);
    }
    throw new GameError(503, '暂时无法创建房间，请重试');
  }
  const code = String(body.code ?? '').normalize('NFKC').replace(/[\s-]/g,'').toUpperCase();
  const id = /^[2-9A-HJ-NP-Z]{8}$/.test(code) && await codes.lookup(code);
  if (!id || !await env.ROOMS.getByName(id).active(code)) throw new GameError(404,'找不到房间，请检查房间码');
  return json({id});
}

async function api(request, url, env, player) {
  const path = url.pathname;
  const post = request.method === 'POST';
  const websocket = request.headers.get('Upgrade')?.toLowerCase() === 'websocket';
  const origin = request.headers.get('Origin');
  if ((websocket || (post && origin)) && origin !== url.origin) throw new GameError(403, '请求来源有误');
  if (post && (path === '/api/rooms' || path === '/api/rooms/lookup'))
    return directory(request, env, player, path === '/api/rooms');
  const match = roomPath.exec(path);
  if (!match) throw new GameError(404, '房间链接无效');
  const [, id, action] = match;
  if (websocket !== (action === 'events') || request.method !== (action && !websocket ? 'POST' : 'GET'))
    throw new GameError(405, '请求方式有误');
  const forwarded = new Request(request);
  forwarded.headers.delete('Cookie');
  forwarded.headers.set('X-Game-Player', player);
  return env.ROOMS.getByName(id).fetch(forwarded);
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      if (!url.pathname.startsWith('/api/')) {
        if (['GET','HEAD'].includes(request.method) &&
            (url.pathname === '/games/mind-meld' || /^\/r\/[A-Za-z0-9_-]{16}\/?$/.test(url.pathname))) {
          return env.ASSETS.fetch(new Request(new URL('/',url), request));
        }
        return json({error:'页面不存在'}, 404);
      }
      const cookie = /(?:^|;\s*)rp_session=([A-Za-z0-9_-]{43})(?:;|$)/.exec(request.headers.get('Cookie') || '')?.[1];
      const token = cookie || randomBytes(32).toString('base64url');
      const player = createHash('sha256').update(token).digest('hex');
      const response = await api(request, url, env, player);
      if (cookie || response.status === 101) return response;
      const result = new Response(response.body, response);
      result.headers.set('Set-Cookie', 'rp_session=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000' +
        (url.protocol === 'https:' ? '; Secure' : ''));
      return result;
    } catch (error) {
      return failure(error);
    }
  }
};
