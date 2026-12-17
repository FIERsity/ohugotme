import {randomBytes} from 'node:crypto';
import {GameError, view} from './game.js';

const presenceWindow = 15_000;
const reactionLifetime = 6000;
const maxStreamsPerPlayer = 6;
const pollOnly = process.env.ROOM_SYNC === 'poll';
const inviteOrigin = process.env.INVITE_ORIGIN ? new URL(process.env.INVITE_ORIGIN).origin : null;

export function cursor(params) {
  if (!params.has('version')) return null;
  return {
    version: Number(params.get('version')),
    game: params.get('game'),
    history: Number(params.get('history'))
  };
}

function write(stream, packet) {
  // Disconnect a stalled reader instead of accumulating queued room snapshots.
  if (stream.res.writableLength > 1024 * 1024) stream.res.destroy();
  else stream.res.write(packet);
}

export class LiveRoom {
  streams = new Set();
  seen = new Map();
  disconnected = new Set();
  reactions = [];
  lastPresence = '';
  lastPing = 0;

  connected(player) {
    for (const stream of this.streams) if (stream.player === player) return true;
    return false;
  }

  touch(player) {
    this.seen.set(player, Date.now());
    this.disconnected.delete(player);
  }

  absent(room, grace = false) {
    const now = Date.now();
    return room.players.flatMap((player, i) => {
      if (this.connected(player)) return [];
      const elapsed = now - (this.seen.get(player) || 0);
      if (elapsed >= presenceWindow || (!grace && this.disconnected.has(player))) return [i];
      return [];
    });
  }

  presence(room) {
    const offline = this.absent(room);
    const key = JSON.stringify(offline);
    if (key === this.lastPresence) return;
    this.lastPresence = key;
    for (const stream of this.streams) {
      write(stream, 'event: presence\ndata: ' + !offline.length + '\n\nevent: offline\ndata: ' + key + '\n\n');
    }
  }

  prune(room) {
    this.reactions = this.reactions.filter(event =>
      event.game === room.game && Date.now() - event.time < reactionLifetime);
    for (const player of this.seen.keys()) {
      if (!room.players.includes(player)) {
        this.seen.delete(player);
        this.disconnected.delete(player);
      }
    }
  }

  react(room, event) {
    this.prune(room);
    const now = Date.now();
    if (this.reactions.some(item => item.sender === event.sender && now - item.time < 600)) {
      throw new GameError(429, '慢一点，等表情发出去吧');
    }
    event.time = now;
    event.id = randomBytes(9).toString('base64url');
    this.reactions.push(event);
    for (const stream of this.streams) {
      write(stream, 'event: reaction\ndata: ' + JSON.stringify(event) + '\n\n');
    }
    return event;
  }

  state(room, player, known) {
    if (room.closed || !room.players.includes(player)) return view(room, player);
    const offline = this.absent(room);
    const transient = {offline};
    if (pollOnly) {
      transient.sync = 'poll';
      transient.partnerOnline = !offline.length;
    }
    const events = this.reactions.filter(r => r.game === room.game && Date.now() - r.time < reactionLifetime);
    if (events.length) transient.reactions = events;
    const sameGame = known?.game === room.game;
    if (sameGame && known.version === room.version) {
      return {version: room.version, unchanged: true, ...transient};
    }
    const from = sameGame && Number.isSafeInteger(known.history) && known.history > 0 &&
      known.history <= room.rounds.length ? known.history : 0;
    const state = view(room, player, from);
    if (from) state.historyFrom = from;
    if (state.phase === 'lobby' && inviteOrigin) state.inviteOrigin = inviteOrigin;
    return Object.assign(state, transient);
  }

  send(stream, room) {
    const state = this.state(room, stream.player, stream.known);
    write(stream, 'data: ' + JSON.stringify(state) + '\n\n');
    if (stream.known && !state.unchanged) {
      stream.known = {
        version: state.version, game: state.game,
        history: (state.historyFrom || 0) + (state.history?.length || 0)
      };
    }
    if (state.seat === undefined && !state.unchanged) {
      this.streams.delete(stream);
      stream.res.end();
    }
  }

  broadcast(room) {
    this.prune(room);
    for (const stream of this.streams) this.send(stream, room);
    this.presence(room);
  }

  subscribe(room, player, res, known) {
    if (!room.players.includes(player)) throw new GameError(403, '请先加入房间');
    const count = [...this.streams].filter(stream => stream.player === player).length;
    if (count >= maxStreamsPerPlayer) throw new GameError(429, '打开的游戏页面太多了');
    res.writeHead(200, {
      'Content-Type':'text/event-stream', 'Cache-Control':'no-store, no-transform', 'X-Accel-Buffering':'no'
    });
    const stream = {res, player, known};
    this.streams.add(stream);
    res.on('close', () => {
      if (!this.streams.delete(stream) || this.connected(player)) return;
      this.seen.set(player, Date.now());
      this.disconnected.add(player);
    });
    this.send(stream, room);
    this.presence(room);
  }

  maintain(now) {
    if (now - this.lastPing >= 10_000) {
      this.lastPing = now;
      for (const stream of this.streams) write(stream, 'event: ping\ndata: 1\n\n');
    }
    for (const [player, time] of this.seen) {
      if (!this.connected(player) && now - time >= presenceWindow) {
        this.seen.delete(player);
        this.disconnected.delete(player);
      }
    }
  }
}
