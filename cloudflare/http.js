import {GameError} from '../game.js';

export function json(data, status = 200) {
  return Response.json(data, {status, headers:{
    'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer'
  }});
}

export function failure(error) {
  if (error instanceof GameError) return json({error:error.message}, error.status);
  // Never log URLs, player data, cookies or the contents of a database error.
  console.error('request_error', error.name);
  return json({error:'暂时无法连接房间，请重试'}, 500);
}

export async function readBody(request) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
    throw new GameError(415, '请求格式有误');
  const reader = request.body?.getReader();
  const data = new Uint8Array(65536);
  let size = 0;
  while (reader) {
    const {done, value} = await reader.read();
    if (done) break;
    if (size + value.length > data.length) {
      reader.cancel().catch(() => {});
      throw new GameError(413, '这张纸条太长了，请缩短后重试');
    }
    data.set(value, size);
    size += value.length;
  }
  try {
    const result = JSON.parse(new TextDecoder().decode(data.subarray(0, size)));
    if (result && typeof result === 'object' && !Array.isArray(result)) return result;
  } catch {}
  throw new GameError(400, '请求格式有误');
}
