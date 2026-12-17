import {GameError} from './game.js';
import {RoomSession, presenceWindow, maxStreamsPerPlayer} from './session.js';
export {cursor} from './session.js';

const pollOnly = process.env.ROOM_SYNC === 'poll';
const inviteOrigin = process.env.INVITE_ORIGIN ? new URL(process.env.INVITE_ORIGIN).origin : null;

function write(stream, packet) {
  // Disconnect a stalled reader instead of accumulating queued room snapshots.
  if (stream.res.writableLength > 1024 * 1024) stream.res.destroy();
  else stream.res.write(packet);
}

export class LiveRoom extends RoomSession {
  streams = new Set();
  lastPresence = '';
  lastPing = 0;

  connected(player) {
    for (const stream of this.streams) if (stream.player === player) return true;
    return false;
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

  react(room, event) {
    this.recordReaction(room, event);
    for (const stream of this.streams) {
      write(stream, 'event: reaction\ndata: ' + JSON.stringify(event) + '\n\n');
    }
    return event;
  }

  state(room, player, known) {
    const state = super.state(room, player, known);
    if (state.offline && pollOnly) {
      state.sync = 'poll';
      state.partnerOnline = !state.offline.length;
    }
    if (state.phase === 'lobby' && inviteOrigin) state.inviteOrigin = inviteOrigin;
    return state;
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
