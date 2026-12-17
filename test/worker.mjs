import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {unstable_dev} from 'wrangler';

// The same browser scenarios run against workerd with isolated, local bindings.
const worker = await unstable_dev('cloudflare/worker.js', {
  config:'wrangler.jsonc', local:true, persist:false, ip:'127.0.0.1', port:0,
  logLevel:'error', experimental:{
    disableExperimentalWarning:true, disableDevRegistry:true, watch:false, forceLocal:true
  }
});
try {
  const child = spawn(process.execPath, ['--test','test/browser.mjs','test/cloudflare.mjs'], {
    env:{...process.env, TEST_WORKER_ORIGIN:'http://127.0.0.1:' + worker.port}, stdio:'inherit'
  });
  const [code] = await once(child,'exit');
  process.exitCode = code ?? 1;
} finally {
  await worker.stop();
}
