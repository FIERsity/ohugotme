import {backup, DatabaseSync} from 'node:sqlite';
import {mkdir, readdir, rename, rm, chmod} from 'node:fs/promises';
import {join} from 'node:path';
import {GameError} from './game.js';

export const stats = {requests:0, writes:0, unchanged:0, limited:0, errors:0};
const windows = new Map();

export function limit(key, maximum, now = Date.now()) {
  let bucket = windows.get(key);
  if (!bucket || bucket.until <= now) {
    bucket = {until:now + 60_000, count:0};
    windows.set(key, bucket);
  }
  if (++bucket.count > maximum) {
    stats.limited++;
    const error = new GameError(429, '操作太频繁，请稍后再试');
    error.retryAfter = Math.ceil((bucket.until - now) / 1000);
    throw error;
  }
}

export function monitor(active) {
  setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of windows) if (bucket.until <= now) windows.delete(key);
  }, 60_000).unref();
  setInterval(() => {
    const streams = [...active.values()].reduce((count, room) => count + room.streams.size, 0);
    console.log(JSON.stringify({event:'game_stats', ...stats, activeRooms:active.size, streams,
      memoryMiB: Math.round(process.memoryUsage().rss / 1048576)}));
  }, 300_000).unref();
}

export function reportError(event, error) {
  stats.errors++;
  // Request URLs, player inputs and database contents are private.
  console.error(JSON.stringify({event, code:error.code || error.name}));
}

export async function snapshot(db, dir, date = new Date()) {
  const day = date.toISOString().slice(0, 10);
  const filename = 'rooms-' + day + '.sqlite';
  await mkdir(dir, {recursive:true, mode:0o700});
  const files = await readdir(dir);
  if (files.includes(filename)) return;
  const temp = join(dir, filename + '.tmp');
  try {
    await backup(db, temp);
    await chmod(temp, 0o600);
    const copy = new DatabaseSync(temp);
    try {
      // Publish a standalone file, even when the source database uses WAL.
      copy.exec('PRAGMA journal_mode=DELETE');
      if (copy.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw new Error('backup check failed');
    } finally {
      copy.close();
    }
    await rename(temp, join(dir, filename));
    const older = files.filter(file => /^rooms-\d{4}-\d{2}-\d{2}\.sqlite$/.test(file)).sort().slice(0, -2);
    for (const name of older) await rm(join(dir, name));
    console.log(JSON.stringify({event:'backup_verified',day}));
  } finally {
    await rm(temp, {force:true});
  }
}

export function scheduleBackups(db, dir) {
  async function run() {
    try { await snapshot(db, dir); }
    catch (error) { reportError('backup_error', error); }
    setTimeout(run, 3600_000).unref();
  }
  run();
}
