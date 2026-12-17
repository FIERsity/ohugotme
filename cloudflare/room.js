import {DurableObject} from 'cloudflare:workers';
import {Buffer} from 'node:buffer';
import {change, expireVotes, GameError, reaction, restoreRoom, view} from '../game.js';
import {cursor, maxStreamsPerPlayer, presenceWindow, RoomSession} from '../session.js';
import {failure, json, readBody} from './http.js';

const lifetime = 86_400_000;

class Connections extends RoomSession {
  constructor(ctx) {
    super();
    this.ctx = ctx;
  }
  sockets(player) {
    return this.ctx.getWebSockets(player).filter(ws => ws.readyState === WebSocket.OPEN);
  }
  connected(player) {
    return this.sockets(player).length > 0;
  }
  state(room, player, known) {
    const state = super.state(room, player, known);
    if (state.offline) state.sync = 'ws';
    return state;
  }
}

// A single SQLite-backed object serializes each room's transitions. Only the
// server receives player hashes. Every socket gets its own filtered view.
export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.live = new Connections(ctx);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.exists = !!this.sql.exec("SELECT name FROM sqlite_master WHERE name='room'").toArray().length;
    if (this.exists) {
      for (const {player, seen, left} of this.sql.exec('SELECT * FROM visits')) {
        this.live.seen.set(player, seen);
        if (left) this.live.disconnected.add(player);
      }
    }
  }

  async initialize(id, room, modified) {
    if (this.exists) return false;
    this.sql.exec('CREATE TABLE room(id TEXT PRIMARY KEY, state TEXT NOT NULL, modified INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE visits(player TEXT PRIMARY KEY, seen INTEGER, "left" INTEGER)');
    this.sql.exec('INSERT INTO room VALUES(?,?,?)', id, JSON.stringify(room), modified);
    this.exists = true;
    await this.schedule(room, modified);
    return true;
  }

  active(code) {
    const row = this.exists && this.sql.exec('SELECT modified, json_extract(state, ?) AS code FROM room', '$.code').toArray()[0];
    return !!row && row.modified > Date.now() - lifetime && row.code === code;
  }

  load() {
    const row = this.exists && this.sql.exec('SELECT * FROM room').toArray()[0];
    if (!row || row.modified <= Date.now() - lifetime) return null;
    return {room:restoreRoom(JSON.parse(row.state)), modified:row.modified, size:Buffer.byteLength(row.state)};
  }

  // Socket tags survive hibernation. Persist only the short fallback / reconnect
  // window, separately from game data so reads never extend the 24-hour clock.
  visit(player, left = false) {
    if (this.live.connected(player)) return;
    this.live.touch(player);
    if (left) this.live.disconnected.add(player);
    this.sql.exec('INSERT OR REPLACE INTO visits VALUES(?,?,?)', player, this.live.seen.get(player), Number(left));
  }

  forget(player) {
    if (this.live.seen.delete(player)) {
      this.live.disconnected.delete(player);
      this.sql.exec('DELETE FROM visits WHERE player=?', player);
    }
  }

  schedule(room, modified) {
    const now = Date.now();
    let next = modified + lifetime;
    for (const [player, seen] of this.live.seen) {
      if (!room.players.includes(player) || seen + presenceWindow <= now || this.live.connected(player))
        this.forget(player);
      else next = Math.min(next, seen + presenceWindow);
    }
    for (const deadline of room.readyUntil) if (deadline) next = Math.min(next, deadline);
    if (this.nextAlarm === next) return;
    this.nextAlarm = next;
    return this.ctx.storage.setAlarm(next);
  }

  save(room, modified) {
    room.version++;
    this.sql.exec('UPDATE room SET state=?, modified=?', JSON.stringify(room), modified);
    this.live.prune(room);
    this.broadcast(room);
  }

  send(ws, room) {
    try {
      const {player, known} = ws.deserializeAttachment();
      const state = this.live.state(room, player, known);
      ws.send(JSON.stringify(state));
      if (state.unchanged) return;
      if (state.seat === undefined) return ws.close(1000, 'left');
      ws.serializeAttachment({player, known:{
        game:state.game, version:state.version, history:(state.historyFrom || 0) + (state.history?.length || 0)
      }});
    } catch {
      try { ws.close(1011, 'reconnect'); } catch {}
    }
  }

  broadcast(room) {
    for (const ws of this.live.sockets()) this.send(ws, room);
  }

  presence(room) {
    const offline = JSON.stringify(this.live.absent(room));
    if (offline === this.lastPresence) return;
    this.lastPresence = offline;
    this.broadcast(room);
  }

  subscribe(room, player, known) {
    if (room.closed || !room.players.includes(player)) throw new GameError(403, '请先加入房间');
    if (this.live.sockets(player).length >= maxStreamsPerPlayer)
      throw new GameError(429, '打开的游戏页面太多了');
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [player]);
    server.serializeAttachment({player, known});
    this.forget(player);
    this.send(server, room);
    return new Response(null, {status:101, webSocket:client});
  }

  async fetch(request) {
    try {
      const url = new URL(request.url);
      const player = request.headers.get('X-Game-Player');
      const action = url.pathname.split('/')[4];
      const known = cursor(url.searchParams);
      const body = request.method === 'POST' ? await readBody(request) : null;
      // Finish reading the request before loading state. No await between load,
      // validation and synchronous SQL writes, even on simultaneous submissions.
      const current = this.load();
      if (!current) throw new GameError(404, '房间已过期或链接有误');
      const {room, size} = current;
      let {modified} = current;
      if (!action && url.searchParams.has('preview')) return json({phase:view(room, player).phase});
      if (!room.players.includes(player) && action !== 'join') {
        if (action) throw new GameError(403, '请先加入房间');
        return json(view(room, player));
      }
      if (expireVotes(room, this.live.absent(room,true))) this.save(room, modified);
      if (action === 'events') {
        const response = this.subscribe(room, player, known);
        this.presence(room);
        await this.schedule(room, modified);
        return response;
      }
      if (action === 'react') {
        const event = this.live.recordReaction(room, reaction(room, player, body));
        this.broadcast(room);
        return json(event);
      }
      if (action === 'next' && size >= 1024 * 1024 && body.round === room.rounds.length)
        throw new GameError(409, '这局记录已满，可以结束这局，保存记录后再玩一局');
      const away = this.live.absent(room).filter(seat => room.players[seat] !== player);
      const changed = action && change(room, player, action, body, away) !== false;
      if (room.players.includes(player) && !room.closed) this.visit(player);
      else this.forget(player);
      if (changed) {
        modified = Date.now();
        this.save(room, modified);
      } else this.presence(room);
      const response = json(this.live.state(room, player, known));
      await this.schedule(room, modified);
      return response;
    } catch (error) {
      return failure(error);
    }
  }

  webSocketMessage(ws) {
    // Pings are answered by the runtime. All game mutations use the HTTP API.
    ws.close(1008, 'unexpected message');
  }

  async webSocketClose(ws, code, reason) {
    try { ws.close(code, reason); } catch {}
    const player = ws.deserializeAttachment()?.player;
    const current = this.load();
    if (!current || !current.room.players.includes(player) || this.live.connected(player)) return;
    this.visit(player, true);
    this.presence(current.room);
    await this.schedule(current.room, current.modified);
  }

  webSocketError(ws) {
    return this.webSocketClose(ws, 1011, 'reconnect');
  }

  async alarm() {
    this.nextAlarm = null;
    const current = this.load();
    if (!current) {
      if (!this.exists) return;
      const {id, code} = this.sql.exec("SELECT id, json_extract(state,'$.code') AS code FROM room").one();
      for (const ws of this.live.sockets()) ws.close(4004, 'expired');
      await this.env.CODES.getByName('directory').release(code, id);
      this.exists = false;
      await this.ctx.storage.deleteAll();
      return;
    }
    const {room, modified} = current;
    if (expireVotes(room, this.live.absent(room,true))) this.save(room, modified);
    else this.presence(room);
    await this.schedule(room, modified);
  }
}
