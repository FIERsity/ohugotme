import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium, webkit} from 'playwright';
import {startServer} from './server-helper.js';

const action = (p, name) => p.locator('[data-action="' + name + '"]').first().click();
const phase = (p, name) => p.locator('.room.' + name).waitFor();
const read = p => p.evaluate(() => JSON.parse(window.render_game_to_text()));
async function submit(p, word) {
  await p.locator('#word').fill(word);
  await p.locator('.submit').click();
}

async function table(t, engine, count, mode) {
  const origin = await startServer(t, mode);
  const browser = await engine.launch();
  t.after(() => browser.close());
  const errors = [];
  const players = [];
  for (let i = 0; i < count; i++) {
    const page = await browser.newPage({
      viewport:{width:i === 1 ? 320 : 390, height:780}, reducedMotion:'no-preference',
      isMobile:i !== 0, hasTouch:i !== 0
    });
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(error.message));
    players.push(page);
  }
  t.after(() => assert.deepEqual(errors, []));
  const [a, b] = players;
  if (mode === 'fallback') {
    await b.route('**/events?*', route => route.abort());
  }
  await a.goto(origin);
  await action(a, 'create');
  await phase(a, 'lobby');
  for (const [i, guest] of players.slice(1).entries()) {
    if (i === 0) {
      await guest.goto(origin);
      await action(guest, 'enter-code');
      await guest.locator('#code').fill(await a.locator('.code b').innerText());
      await guest.locator('#code-form button').click();
    } else await guest.goto(a.url());
    await phase(guest, 'invite');
    await action(guest, 'join');
    await phase(guest, 'lobby');
  }
  await a.locator('.seat.paper').nth(count - 1).waitFor();
  return players;
}

async function checkPoster(page, mobile) {
  await action(page, 'share');
  await page.getByRole('link', {name:'保存图片'}).waitFor();
  const info = await page.locator('#poster-image').evaluate(async img => {
    await img.decode();
    return [img.src.startsWith('data:image/jpeg;'), img.naturalWidth, img.naturalHeight];
  });
  assert.equal(info[0], mobile);
  assert.equal(info[1], 720);
  assert(info[2] > 500);
  const download = page.waitForEvent('download');
  await page.getByRole('link', {name:'保存图片'}).click();
  const file = await download;
  assert.match(file.suggestedFilename(), /\.jpg$/);
  assert.equal(await file.failure(), null);
  await page.locator('#share-close').click();
}

for (const [engine, mode, count] of [[chromium,'sse',4], [webkit,'poll',2], [chromium,'fallback',2]]) {
  test(engine.name() + ' ' + mode + ' 多人同步、草稿、表情、结算与分享', {timeout:90000}, async t => {
    const players = await table(t, engine, count, mode);
    const [a,b] = players;
    const everyone = name => Promise.all(players.map(p => phase(p, name)));
    await action(a, 'start');
    await everyone('write');
    await b.locator('#word').fill('海风');
    await b.context().setOffline(true);
    await b.locator('.submit').click();
    await b.getByText('连接失败，请再试一次').waitFor();
    await b.context().setOffline(false);
    await b.reload();
    await phase(b,'write');
    assert.equal(await b.locator('#word').inputValue(), '海风');
    await submit(a,'西瓜');
    await b.waitForFunction(() => JSON.parse(render_game_to_text()).ready[0]);
    assert.equal((await read(b)).words[0], null);
    await Promise.all(players.slice(1).map((p,i) => submit(p,['海风','汽水','树荫'][i])));
    await everyone('reveal');
    await a.locator('[data-target="1"]').click();
    assert.equal(await a.locator('#reaction-menu button').count(),12);
    await a.getByRole('button',{name:'融化',exact:true}).click();
    await b.waitForFunction(() => {
      const img = document.querySelector('.burst img[alt="融化"]');
      return img?.src.startsWith('blob:') && img.naturalWidth === 128;
    });
    await Promise.all(players.map(p => action(p,'next')));
    await everyone('write');
    await Promise.all(players.map(p => submit(p,'夏天')));
    await everyone('done');
    await a.locator('.answer .word').waitFor();
    for (const p of players) {
      assert.deepEqual((await read(p)).history.map(item => item.round), [2,1]);
      assert.equal(await p.locator('.record-round').count(), 2);
      assert(await p.evaluate(() => document.documentElement.scrollWidth === innerWidth));
    }
    await checkPoster(a,false);
    await checkPoster(b,true);
    await Promise.all(players.map(p => action(p,'again')));
    await everyone('write');
    assert.equal((await read(a)).history.length, 0);
  });
}

test('慢网返回时保留新弹窗和输入，离线玩家不能触发重开', {timeout:60000}, async t => {
  const [a,b] = await table(t, chromium, 2, 'sse');
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  await a.route('**/settings', async route => {
    const response = await route.fetch();
    entered.resolve();
    await release.promise;
    await route.fulfill({response});
  }, {times:1});
  await action(a,'settings');
  await a.locator('#topic').fill('春天');
  await a.locator('#settings-form button').click();
  await entered.promise;
  await a.locator('#tools-close').click();
  await action(a,'settings');
  await a.locator('#topic').fill('冬天');
  const firstReply = a.waitForResponse(r => r.url().endsWith('/settings'));
  release.resolve();
  await firstReply;
  await a.waitForTimeout(150);
  assert(await a.locator('#topic').isVisible());
  assert.equal(await a.locator('#topic').inputValue(),'冬天');
  await a.locator('#settings-form button').click();
  await a.locator('#room-tools').waitFor({state:'hidden'});
  await action(a,'start');
  await phase(b,'write');
  assert.equal((await read(b)).rules.topic,'冬天');
  await Promise.all([submit(a,'雪'),submit(b,'雪')]);
  await action(a,'again');
  await b.waitForFunction(() => JSON.parse(render_game_to_text()).rematchVotes[0]);
  await a.close();
  await b.locator('#presence').waitFor();
  await action(b,'again');
  await b.locator('[data-action=unready]').waitFor();
  const result = await read(b);
  assert.equal(result.phase, 'done');
  assert.equal(result.history.length, 1);
  assert.deepEqual(result.rematchVotes, [false,true]);
});

test('超长对局逐页导出并释放预览图片', {timeout:60000}, async t => {
  const origin = await startServer(t);
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      const p = await browser.newPage({hasTouch:engine === webkit});
      await p.goto(origin);
      await p.evaluate(async () => {
        const {openShare} = await import('/share.js');
        const members = ['小满','青禾','珍珠','蜜桃'].map((name,color) => ({name,color}));
        const history = Array.from({length:24}, (_,i) => ({
          round:24-i,
          words:i ? ['夏天'.repeat(21),'🍉'.repeat(20),'Hello. '.repeat(6),'蓝天\n白云'] : members.map(() => '秋天')
        }));
        window.released = 0;
        const revoke = URL.revokeObjectURL.bind(URL);
        URL.revokeObjectURL = url => { window.released++; revoke(url); };
        await openShare({phase:'done', members, history});
      });
      const image = p.locator('#poster-image');
      const next = p.getByRole('button',{name:'下一张'});
      let pages = 0;
      do {
        await p.getByRole('link',{name:'保存图片'}).waitFor();
        const height = await image.evaluate(img => img.naturalHeight);
        assert(height > 0 && height <= 8192);
        pages++;
        if (await next.isDisabled()) break;
        await next.click();
      } while (pages < 10);
      assert(pages > 1 && pages < 10);
      await p.locator('#share-close').click();
      await p.locator('#poster-image[src]').waitFor({state:'detached'});
      if (engine === chromium) assert.equal(await p.evaluate(() => window.released), pages);
    } finally {
      await browser.close();
    }
  }
});
