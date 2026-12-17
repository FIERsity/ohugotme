import {api, withCursor} from './api.js';

export function roomSync(endpoint, {read, update, expired, status, reaction}) {
  let source, watchdog, pollTimer, retryTimer, polling = false, inFlight = false;
  let retryDelay = 15000;

  function closeStream() {
    clearTimeout(watchdog);
    source?.close();
    source = null;
  }

  function stop() {
    closeStream();
    polling = false;
    clearTimeout(pollTimer);
    clearTimeout(retryTimer);
    retryTimer = null;
  }

  function canStream(s) {
    return s.seat !== undefined && s.sync !== 'poll' && typeof EventSource === 'function';
  }

  function fallback() {
    closeStream();
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      if (canStream(read()) && !document.hidden) subscribe();
      else retryTimer = null;
    }, retryDelay);
    retryDelay = Math.min(120000, retryDelay * 2);
    polling = true;
    poll();
  }

  function subscribe() {
    if (source) return;
    clearTimeout(retryTimer);
    retryTimer = null;
    const stream = new EventSource(withCursor(endpoint + '/events', read()));
    source = stream;
    // Some proxies open the connection but buffer all events. Wait for actual data.
    watchdog = setTimeout(fallback, 5000);
    function alive() {
      clearTimeout(watchdog);
      watchdog = setTimeout(fallback, 25000);
    }
    stream.onmessage = event => {
      if (source !== stream) return;
      alive();
      retryDelay = 15000;
      polling = false;
      clearTimeout(pollTimer);
      status(false);
      update(JSON.parse(event.data));
    };
    stream.addEventListener('ping', () => {
      if (source === stream) alive();
    });
    stream.addEventListener('offline', event => {
      if (source === stream) status(false, JSON.parse(event.data));
    });
    stream.addEventListener('reaction', event => {
      if (source === stream) reaction(JSON.parse(event.data), read());
    });
    stream.addEventListener('expired', () => {
      if (source === stream) expired('房间已过期');
    });
    stream.onerror = () => {
      if (source === stream) fallback();
    };
  }

  async function poll() {
    if (!polling || inFlight) return;
    clearTimeout(pollTimer);
    inFlight = true;
    let failed = false;
    try {
      const next = await api(withCursor(endpoint, read()));
      if (!polling) return;
      status(false);
      update(next);
    } catch (error) {
      if (!polling) return;
      if (error.status === 404) return expired(error.message);
      failed = true;
      status(true);
    } finally {
      inFlight = false;
      if (polling) {
        const s = read();
        const idle = document.hidden || ['done','stopped'].includes(s.phase);
        const interval = failed || s.seat === undefined ? 3000 : idle ? 4000 : 1500;
        pollTimer = setTimeout(poll, interval);
      }
    }
  }

  function connect() {
    const s = read();
    if (canStream(s)) {
      if (!source && !retryTimer) subscribe();
    } else if (s.seat !== undefined || s.phase === 'invite' || s.phase === 'full') {
      closeStream();
      clearTimeout(retryTimer);
      retryTimer = null;
      if (!polling) {
        polling = true;
        pollTimer = setTimeout(poll, 500);
      }
    } else stop();
  }

  function resume() {
    if (!read() || document.hidden) return;
    if (polling) poll();
    connect();
  }
  window.addEventListener('online', resume);
  window.addEventListener('offline', () => {
    if (read()?.seat === undefined) return;
    status(true);
    if (source) fallback();
  });
  window.addEventListener('pagehide', stop);
  document.addEventListener('visibilitychange', resume);
  return {connect, stop};
}
