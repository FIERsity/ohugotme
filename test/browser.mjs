import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium, webkit} from 'playwright';
import {startServer} from './server-helper.js';

const worker = process.env.TEST_WORKER_ORIGIN;
const action = (p, name) => p.locator('[data-action="' + name + '"]').first().click();
const phase = (p, name) => p.locator('.room.' + name).waitFor();
const read = p => p.evaluate(() => JSON.parse(window.render_game_to_text()));
async function submit(p, word) {
  await p.locator('#word').fill(word);
  await p.locator('.submit').click();
}

async function table(t, engine, count, mode) {
  const origin = worker || await startServer(t, mode);
  const browser = await engine.launch();
  t.after(() => browser.close());
  const errors = [];
  const players = [];
  const connected = new Set();
  for (let i = 0; i < count; i++) {
    const page = await browser.newPage({
      viewport:{width:i === 1 ? 320 : 390, height:780}, reducedMotion:'no-preference',
      isMobile:i !== 0, hasTouch:i !== 0
    });
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(error.message));
    if (worker) page.on('websocket', ws => {
      ws.on('framereceived', ({payload}) => {
        if (typeof payload === 'string' && payload.includes('"sync":"ws"')) connected.add(i);
      });
    });
    players.push(page);
  }
  t.after(() => assert.deepEqual(errors, []));
  const [a, b] = players;
  if (mode === 'fallback') {
    if (worker) await b.addInitScript(() => { window.WebSocket = undefined; });
    else await b.route('**/events?*', route => route.abort());
  }
  await a.goto(origin);
  const title = await a.locator('.home .lettering').evaluate(async img => {
    await img.decode();
    return img.src;
  });
  await action(a, 'create');
  await phase(a, 'lobby');
  const wordmark = a.locator('.brand .wordmark');
  assert(await wordmark.isVisible());
  assert.equal(await wordmark.evaluate(img => img.src), title);
  assert.equal(await a.locator('.seat.vacant').count(),3);
  assert(await a.locator('.invite-line [data-action=invite]').isVisible());
  assert(await a.locator('[data-action=start]').isDisabled());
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
  assert(await a.locator('.lobby-actions [data-action=start]').isVisible());
  assert.deepEqual(await a.locator('.seat .pet').evaluateAll(pets => pets.map(p => Number(p.dataset.pet))),
    Array.from({length:count},(_,i) => i));
  if (worker) {
    const expected = mode === 'fallback' ? count - 1 : count;
    for (let i=0; i<120 && connected.size < expected; i++) await a.waitForTimeout(100);
    assert.equal(connected.size, expected, '每位支持 WebSocket 的玩家都应收到实时状态');
  }
  return players;
}

async function checkPoster(page, mobile) {
  await action(page, 'share');
  await page.getByRole('link', {name:'保存图片'}).waitFor();
  assert.equal(await page.locator('#poster-image').getAttribute('alt'),'本局纸条分享图');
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

for (const [engine, mode, count] of [[chromium,worker?'ws':'sse',4], [webkit,worker?'ws':'poll',2], [chromium,'fallback',2]]) {
  test(engine.name() + ' ' + mode + ' 多人同步、草稿、表情、结算与分享', {timeout:90000}, async t => {
    const players = await table(t, engine, count, mode);
    const [a,b] = players;
    const everyone = name => Promise.all(players.map(p => phase(p, name)));
    if(count===4){
      await Promise.all(players.map(async(p,i)=>{
        await action(p,'rename');
        assert.equal(await p.locator('.role-grid input').count(),8);
        await p.locator('[name=animal][value="'+(4+i)+'"]').check();
        await p.locator('#name-form button').click();
        await p.locator('#room-tools').waitFor({state:'hidden'});
      }));
      for(const p of players){
        await p.waitForFunction(()=>JSON.parse(render_game_to_text()).members.every((m,i)=>m.animal===i+4));
        assert.equal(await p.locator('.seat').count(),4);
        assert.deepEqual(await p.locator('.seat .pet').evaluateAll(els=>els.map(e=>Number(e.dataset.pet))),[4,5,6,7]);
      }
    }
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
    if(count===4){
      assert.deepEqual(await b.locator('.note .pet').evaluateAll(els=>els.map(e=>Number(e.dataset.pet))),[4,5,6,7]);
      assert.equal(await b.locator('.slip.lilac .word').innerText(),'海风');
    }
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
    if(count===4)assert.deepEqual(await a.locator('.winners .pet').evaluateAll(els=>els.map(e=>Number(e.dataset.pet))),[4,5,6,7]);
    for (const p of players) {
      assert.deepEqual((await read(p)).history.map(item => item.round), [2,1]);
      assert.equal(await p.locator('.record-round').count(), 2);
      assert(await p.evaluate(() => document.documentElement.scrollWidth === innerWidth));
    }
    await checkPoster(a,false);
    await checkPoster(b,true);
    await Promise.all(players.map(p => action(p,'again')));
    await everyone('lobby');
    assert.equal((await read(a)).members.length,count);
    await action(a,'start');
    await everyone('write');
    assert.equal((await read(a)).history.length, 0);
  });
}

test('三人对局的菜单、回看、投票与撤回，减少动态时也能完整结算', {timeout:60000}, async t => {
  const players = await table(t, chromium, 3, 'sse');
  const [a,b,c] = players;
  const everyone = name => Promise.all(players.map(p => phase(p,name)));
  await b.emulateMedia({reducedMotion:'reduce'});
  await b.setViewportSize({width:320,height:540});
  await action(a,'start');
  await everyone('write');
  await action(a,'menu');
  assert.match(await a.locator('.room-menu').innerText(),/自由联想/);
  await action(a,'audio');
  for (const selector of ['#sound','[data-action=audio]']) {
    assert.equal(await a.locator(selector).getAttribute('aria-pressed'),'false');
  }
  await action(a,'end-dialog');
  await a.locator('#dismiss').click();
  await submit(a,'下雨天的时候出门');
  await b.locator('.people .pet.happy').waitFor();
  await Promise.all([submit(b,'晴天'),submit(c,'晴天')]);
  await everyone('reveal');
  assert.equal(await b.locator('.note .mark').count(),2);
  assert(await b.locator('.vote-help').isVisible());
  await action(b,'next');
  await phase(b,'write');
  await a.locator('.vote-help').waitFor({state:'hidden'});
  assert(await a.locator('.reveal-actions .secondary').isDisabled());
  await b.setViewportSize({width:320,height:360});
  await b.evaluate(() => scrollTo(0,document.body.scrollHeight));
  await action(b,'to-top');
  await b.waitForFunction(() => scrollY===0);
  await b.setViewportSize({width:320,height:540});
  await Promise.all([action(a,'next'),action(c,'next')]);
  await everyone('write');
  await Promise.all([submit(a,'桔子'),submit(b,'橘子'),submit(c,'橘子')]);
  await everyone('reveal');
  await action(a,'agree');
  const mark = b.locator('[data-seat="0"] .voted');
  await mark.waitFor();
  assert.equal(await b.locator('[data-action=agree]').innerText(),'我也觉得！');
  await action(a,'unvote');
  await mark.waitFor({state:'hidden'});
  await Promise.all(players.map(p=>action(p,'agree')));
  await everyone('done');
  await a.locator('.answer .word').waitFor();
  assert.equal(await b.locator('.answer .word').innerText(),'桔子、橘子');
  assert.equal(await b.locator('.winners .pet.happy').count(),3);
  assert.equal(await b.locator('.past .last[data-round="2"]').count(),1);
  assert(await b.evaluate(() => document.documentElement.scrollWidth===innerWidth));
});

test('房间邀请、换角色、主题与旧词限制，计时从开局持续到结算', {timeout:45000}, async t=>{
  const [a,b]=await table(t,chromium,2,'sse');
  await a.locator('.invite-friend').click();
  await a.locator('#room-tools [data-action=copy]').waitFor();
  assert.equal(await a.locator('#room-tools .code b').innerText(),await a.locator('.lobby .code b').innerText());
  await a.locator('#tools-close').click();
  await Promise.all([a,b].map(p=>action(p,'rename')));
  await a.locator('#new-name').fill('小白');
  await b.locator('#new-name').fill('小蓝');
  for(const p of [a,b])await p.locator('[name=animal][value="7"]').check();
  await a.locator('#name-form button').click();
  await b.locator('#name-form .status').getByText(/选走/).waitFor();
  assert.equal(await b.locator('#new-name').inputValue(),'小蓝');
  assert(await b.locator('[name=animal][value="7"]').isDisabled());
  await b.locator('#name-form button').click();
  await a.waitForFunction(()=>JSON.parse(render_game_to_text()).members[1].name==='小蓝');
  assert.deepEqual((await read(a)).members,[{name:'小白',color:0,animal:7},{name:'小蓝',color:1,animal:1}]);
  await action(a,'settings');
  await a.locator('#topic').fill('只写水果');
  await a.locator('#no-repeat').check();
  await a.locator('#settings-form button').click();
  await b.locator('.topic h1').getByText('只写水果').waitFor();
  await action(a,'start');
  await phase(b,'write');
  assert.equal(await b.locator('.topic h2').innerText(),'只写水果');
  assert.match(await b.locator('.topic-caption').innerText(),/每轮换新词/);
  const initial=await b.locator('#clock').innerText();
  await b.waitForFunction(first=>document.querySelector('#clock').innerText!==first,initial);
  await Promise.all([submit(a,'苹果'),submit(b,'香蕉')]);
  await Promise.all([a,b].map(p=>action(p,'next')));
  await submit(b,'苹果');
  await b.getByText(/前几轮已经写过/).waitFor();
  await Promise.all([submit(a,'橘子'),submit(b,'橘子')]);
  await phase(b,'done');
  assert((await read(b)).elapsedMs>=900);
  await b.locator('.result .duration').waitFor();
  assert.match(await b.locator('.result .duration').innerText(),/用时/);
  await action(b,'share');
  await b.getByRole('link',{name:'保存图片'}).waitFor();
  assert.equal(await b.locator('#poster-image').getAttribute('alt'),'本局纸条分享图，主题「只写水果」');
});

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

test('超长对局逐页导出，每页完整绘制长主题并释放预览图片', {timeout:60000}, async t => {
  const origin = worker || await startServer(t);
  const topic = '春夏秋冬'.repeat(8);
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      const p = await browser.newPage({hasTouch:engine === webkit});
      await p.goto(origin);
      await p.evaluate(async topic => {
        const {openShare} = await import(new URL('share.js', document.querySelector('script[type=module]').src));
        const members = ['小满','青禾','珍珠','蜜桃'].map((name,color) => ({name,color,animal:color+4}));
        const history = Array.from({length:24}, (_,i) => ({
          round:24-i,
          words:i ? ['夏天'.repeat(21),'🍉'.repeat(20),'Hello. '.repeat(6),'蓝天\n白云'] : members.map(() => '秋天')
        }));
        window.released = 0;
        const revoke = URL.revokeObjectURL.bind(URL);
        URL.revokeObjectURL = url => { window.released++; revoke(url); };
        window.drawn = [];
        const fillText = CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText = function(value,...args) {
          window.drawn.push(value);
          return fillText.call(this,value,...args);
        };
        await openShare({phase:'done', members, history, rules:{topic}});
      },topic);
      const image = p.locator('#poster-image');
      const next = p.getByRole('button',{name:'下一张'});
      let pages = 0;
      do {
        await p.getByRole('link',{name:'保存图片'}).waitFor();
        const height = await image.evaluate(img => img.naturalHeight);
        assert(height > 0 && height <= 8192);
        const drawn = await p.evaluate(() => window.drawn.splice(0));
        assert(drawn.includes('主题'));
        const lines = drawn.filter(value => /^[春夏秋冬]+$/.test(value));
        assert(lines.length > 1);
        assert.equal(lines.join(''),topic);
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

if (worker) test('WebSocket 首次握手失败后，自动从轮询恢复实时推送', {timeout:30000}, async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addInitScript(() => {
    window.WebSocket = class extends WebSocket {
      constructor(...args) {
        if (!window.firstAttempt) {
          window.firstAttempt = true;
          throw new Error('模拟暂时不可用的连接');
        }
        super(...args);
      }
    };
  });
  let polls = 0;
  page.on('request', req => {
    if (req.method() === 'GET' && req.url().includes('/api/rooms/') && req.url().includes('?version=')) polls++;
  });
  const restored = page.waitForEvent('websocket', {timeout:20000})
    .then(ws => ws.waitForEvent('framereceived', {timeout:5000}));
  await page.goto(worker);
  await action(page,'create');
  await phase(page,'lobby');
  assert.equal(JSON.parse((await restored).payload).sync, 'ws');
  assert(polls > 0);
});

test('全桌表情跨回合可见，字数限制、提前结束和重新设置', {timeout:60000}, async t=>{
  const [a,b]=await table(t,chromium,2,'sse');
  const code=(await read(a)).code;
  const send=async (from,to,emoji)=>{
    await from.locator('[data-target=room]').click();
    await from.getByRole('button',{name:emoji,exact:true}).click();
    await to.locator('#room-bursts img[alt="'+emoji+'"]').waitFor();
    await from.waitForTimeout(640);
  };
  await send(a,b,'鼓掌');
  await action(a,'settings');
  const topic='春夏秋冬'.repeat(4);
  await a.locator('#topic').fill(topic+'多');
  assert.equal(await a.locator('#topic').inputValue(),topic);
  await a.locator('#no-repeat').check();
  await a.locator('#settings-form button').click();
  await b.locator('.topic h1').waitFor();
  await action(a,'start');
  await phase(b,'write');
  const word='秋天的第一个🍋👩‍👧‍👦';
  await b.locator('#word').fill(word+'多');
  assert.equal(await b.locator('#word').inputValue(),word);
  assert.equal(await b.locator('#word-count').innerText(),'8 / 8');
  await send(b,a,'思考');
  assert.equal(await b.locator('#word').inputValue(),word);
  await b.locator('.submit').click();
  await phase(b,'wait');
  await send(b,a,'比心');
  assert.equal((await read(a)).words[1],null);
  await submit(a,'测试');
  await phase(b,'reveal');
  await action(b,'next');
  await phase(b,'write');
  await send(a,b,'融化');
  await send(b,a,'笑哭');
  await action(a,'menu');
  await action(a,'end-dialog');
  await a.locator('#confirm-end').click();
  await phase(b,'stopped');
  await send(b,a,'大哭');
  for(const p of [a,b]){
    assert.equal(await p.locator('.topic h2').innerText(),topic);
    assert(await p.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
    await action(p,'again');
  }
  await Promise.all([phase(a,'lobby'),phase(b,'lobby')]);
  assert.equal((await read(a)).code,code);
  assert.deepEqual((await read(b)).rules,{topic:'',noRepeat:false});
  assert.equal(await a.locator('.topic').count(),0);
  await action(a,'settings');
  await a.locator('#topic').fill('新主题');
  await a.locator('#settings-form button').click();
  await action(a,'start');
  await phase(b,'write');
  assert.equal(await b.locator('.topic h2').innerText(),'新主题');
  await Promise.all([submit(a,'太阳'),submit(b,'太阳')]);
  await phase(b,'done');
  await send(a,b,'庆祝');
});
