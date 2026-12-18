import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {dirname} from 'node:path';
import {emoji} from '../public/emoji.js';

// Publish only the public client. Keep relative module and font URLs in one hashed release.
const files = [
  'index.html','app.js','art.js','share.js','screens.js','api.js','storage.js','sync.js','dialogs.js',
  'reactions.js','effects.js','emoji.js','style.css','assets/soft-ui.woff2','assets/FONT-LICENSE.txt',
  'assets/icon.png','assets/brand.png','assets/writing-notes.webp','assets/emoji/LICENSE-2.0.txt',
  'assets/emoji/NOTICE.txt',
  ...emoji.flatMap(({code}) => ['svg','webp'].map(ext => 'assets/emoji/'+code+'.'+ext))
];
const hash = createHash('sha256');
const assets = new Map();
for (const file of files) {
  const bytes = readFileSync('public/' + file);
  assets.set(file, bytes);
  hash.update('/' + file).update(bytes);
}
const base = '/build/' + hash.digest('hex').slice(0,16);
const dest = 'output/site';
rmSync(dest, {recursive:true, force:true});
for (const [file, bytes] of assets) {
  if (file === 'index.html') continue;
  const path = dest + base + '/' + file;
  mkdirSync(dirname(path), {recursive:true});
  writeFileSync(path, bytes);
}
writeFileSync(dest + '/index.html', assets.get('index.html').toString().replaceAll('__ASSET_BASE__', base));
writeFileSync(dest + '/_headers', `/*
  Content-Security-Policy: default-src 'self'; img-src 'self' data: blob:; connect-src 'self' wss://ohugotme.red-pandas.com; script-src 'self'; style-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
/
  Cache-Control: no-store, no-transform
/build/*
  Cache-Control: public, max-age=31536000, immutable
`);
