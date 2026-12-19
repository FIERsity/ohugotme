# 想到一块了！

《想到一块了！》是一款 2–4 人联机文字游戏。每个人写下一个词，全员写好后一起揭晓，看看第几轮能想到一块。

[在线试玩](https://ohugotme.red-pandas.com/)

## 怎么玩

1. 点「开一桌」创建房间。点房间码复制 8 位号码，或点「邀请朋友」复制链接，在支持的设备上也能直接调出分享菜单。朋友可从首页点「加入房间」输入号码，或打开链接加入。两人入座后房主就能开始，最多四人。
2. 点自己的纸条可以改昵称或从八只动物中选一只。同桌不能选相同的动物，换动物时座位不变。没填昵称就用小动物的名字。房主可以在「玩法设置」里选填最多 16 个字的主题。主题会显示在房间、对局和结算页顶部，大家一起判断答案是否符合约定。开启「每轮换新词」后，系统会拦住前几轮所有人已揭晓的词，同一轮仍然可以写出相同的词。
3. 每轮各自写词，每张纸条最多 8 个字，输入时会显示字数。小鸡、企鹅、青蛙、兔子、小狗、小象、绵羊和小恐龙各有自己的纸条颜色。头像会显示谁还在想、谁写好了。入座后随时可以点右上角的笑脸给全桌发表情。所有人写好后一起揭晓，也可以点纸条单独回应。往下翻能回看之前的答案。
4. 全员写出同一个词时自动结束。写法不同也可以点「我觉得算！」，其他人都点「我也觉得！」就算成功。可以撤回认可，有人进入下一轮后本轮投票结束。
5. 结算页列出所有已揭晓的回合，包括最后一轮。点「分享这局」可把昵称、角色和纸条保存成 JPEG 长图。设了主题时，每张图顶部都会显示本局主题。超长记录会分成多张，支持的设备也可以通过系统菜单分享。

游戏从房主点「开始游戏」时正向计时，结算显示整局用时。首页底部和房间右上角可以看玩法、开关音效。使用同一浏览器再次打开首页，可以回到房间、继续这局或查看上一局。界面会跟随系统的「减少动态效果」设置。任何玩家都可以在右上角的房间菜单里提前结束这局，结算只保留已经揭晓的纸条。全员在线并确认「再来一局」后会一起回到原房间，保留房间码、昵称、座位和角色。主题清空，「每轮换新词」关闭。房主可以重新设置玩法，点「开始游戏」后才重新计时。每次确认有效期为 2 分钟，长时间离线后需要重新确认。

## 本地运行

需要 Node.js 24 或更新版本。项目使用 Node 内置的 HTTP 和 SQLite 模块，启动无需安装第三方依赖。

```sh
npm start
```

打开 [http://127.0.0.1:4173](http://127.0.0.1:4173)。同一浏览器的普通标签页共享玩家身份，本机测试多人时请使用独立浏览器会话。

同一局域网内联机时，可运行 `HOST=0.0.0.0 npm start`，通过运行机器的局域网地址访问游戏。如果房主从本机地址进入，可以把 `INVITE_ORIGIN` 设为其他设备能访问的站点地址，生成的邀请链接会使用这个地址。

运行 `npm test` 检查回合规则、同步、限频和备份。浏览器测试使用独立的本地内存数据库，覆盖多人对局、断线、慢网、表情和分享图片。

```sh
npm ci
npx playwright install chromium webkit
npm run test:browser
```

## Cloudflare 部署

正式站使用 Workers 自定义域名。网页和素材由 Static Assets 提供，房间码由独立的 Durable Object 分配。每个房间由一个 SQLite Durable Object 保存，玩家通过支持休眠的 WebSocket 接收各自可见的内容。网络异常时自动切换到增量轮询，并重试实时连接。

房间在最后一次游戏操作 24 小时后过期。刷新、心跳和表情不会延长房间寿命。浏览器通过 HttpOnly Cookie 恢复座位。房间使用 Alarm 清理过期记录和重开投票，不依赖常驻进程。云端恢复使用 Durable Objects 的时间点恢复功能，和自托管的每日快照相互独立。

本地模拟和测试使用隔离的 Cloudflare 环境，无需线上凭据。

```sh
npm ci
npx playwright install chromium webkit
npm run test:worker
npm run dev:worker
```

部署自己的副本时，先在 `wrangler.jsonc` 中替换 Worker 名称和自定义域名，同步更新 `cloudflare/build.js` 中允许连接的 WebSocket 域名。确认目标子域名没有冲突的 DNS 记录，再用 `npx wrangler login` 登录并执行 `npm run deploy:worker`。部署只上传构建后的网页资源和 Worker 脚本，本地 SQLite 数据不会随部署上传。

## Node.js 自托管

使用 Docker 时，运行 `docker compose up -d --build`。宿主机默认监听 `127.0.0.1:4196`，房间数据保存在 Docker 命名卷中。需要公网访问时，可将自己的 HTTPS 入口反向代理到该端口。

直接运行 Node 时，`HOST` 默认是 `127.0.0.1`，`PORT` 默认是 `4173`，`DB_PATH` 默认是 `data/rooms.sqlite`。请运行单个服务进程，并将数据库放在可持久写入的目录。

默认使用 Server-Sent Events（SSE）同步房间，连接异常时自动转为增量轮询并定期重试。设置 `ROOM_SYNC=poll` 可以固定为轮询。浏览器 Cookie 用于刷新后恢复座位，房间在最后一次游戏操作 24 小时后过期。

Docker Compose 在数据卷内每天为 SQLite 创建并检查快照，保留最近三份。直接启动 Node 时可以设置 `BACKUP_DIR` 指向私有目录启用备份。服务每五分钟输出请求、写入、连接和内存等汇总统计。

## 反馈与素材

可以在 [GitHub Issues](https://github.com/FIERsity/ohugotme/issues) 查看待办或反馈问题。

界面圆体使用 Resource Han Rounded 的本地字形子集，纸条和输入内容使用设备字体。详见[字体授权](public/assets/FONT-LICENSE.txt)。

静态表情使用 Google Noto Emoji 的 2D SVG，按 [Apache 2.0](public/assets/emoji/LICENSE-2.0.txt) 授权。动画来自 Google [Animated Noto Emoji](https://googlefonts.github.io/noto-emoji-files/)，缩放至 128 × 128 像素并重新压缩为 WebP，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 授权。详见[表情素材说明](public/assets/emoji/NOTICE.txt)。
