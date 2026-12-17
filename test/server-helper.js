import {spawn} from 'node:child_process';
import {once} from 'node:events';

export async function startServer(t, mode = 'sse') {
  const server = spawn(process.execPath, ['server.js'], {
    cwd:new URL('../',import.meta.url),
    env:{...process.env, HOST:'127.0.0.1', PORT:'0', DB_PATH:':memory:', ROOM_SYNC:mode, INVITE_ORIGIN:''},
    stdio:['ignore','pipe','inherit']
  });
  t.after(async () => {
    if (server.exitCode !== null || server.signalCode) return;
    const closed = once(server,'exit');
    server.kill();
    await closed;
  });
  const [message] = await once(server.stdout,'data');
  return new URL(message.toString().trim().split(' ').at(-1)).origin;
}
