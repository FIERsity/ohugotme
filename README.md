# 想到一块了！

《想到一块了！》是一款 2–4 人联机文字游戏。每个人写下一个词，全员写好后一起揭晓，看看第几轮能想到一块。

[在线试玩](https://ohugotme.red-pandas.com/)

## 怎么玩

1. 一个人创建房间，把邀请链接或 8 位房间码发给朋友。玩家可以在大厅设置昵称。房主可以选填联想主题，或开启「每轮换新词」，让大家避开本局前几轮已揭晓的词。默认自由联想，两人入座就可以开始。
2. 每轮各自写词。所有人提交前，其他玩家看不到你的词。
3. 揭晓后，点纸条可以给朋友发表情。如果全员写出同一个词，这局自动结束。词不同但大家都觉得已经想到一块，也可以由全员确认结束。否则进入下一轮。
4. 结算页会列出所有已揭晓的回合，包括最后一轮。点「分享这局」可把昵称和纸条保存成 JPEG 长图。超长记录会分成多张，支持的设备也可以通过系统菜单分享。

游戏从房主开始时正向计时，可在右上角开关音效。任何玩家都可以提前结束这局，结算只保留已经揭晓的纸条。全员选择「再玩一局」后会沿用本房间的玩法设置，重新计时。

## 本地运行

需要 Node.js 24 或更新版本。项目使用 Node 内置的 HTTP 和 SQLite 模块，启动无需安装第三方依赖。

```sh
npm start
```

打开 [http://127.0.0.1:4173](http://127.0.0.1:4173)。同一浏览器的普通标签页共享玩家身份，本机测试多人时请使用独立浏览器会话。

同一局域网内联机时，可运行 `HOST=0.0.0.0 npm start`，通过运行机器的局域网地址访问游戏。如果房主从本机地址进入，可以把 `INVITE_ORIGIN` 设为其他设备能访问的站点地址，生成的邀请链接会使用这个地址。

运行 `npm test` 检查房间和回合规则。

## 部署

使用 Docker 时，运行 `docker compose up -d --build`。宿主机默认监听 `127.0.0.1:4196`，房间数据保存在 Docker 命名卷中。需要公网访问时，可将自己的 HTTPS 入口反向代理到该端口。

直接运行 Node 时，`HOST` 默认是 `127.0.0.1`，`PORT` 默认是 `4173`，`DB_PATH` 默认是 `data/rooms.sqlite`。请运行单个服务进程，并将数据库放在可持久写入的目录。

默认使用 Server-Sent Events（SSE）同步房间状态。如果反向代理不支持 SSE，可在启动时设置 `ROOM_SYNC=poll`。浏览器 Cookie 用于刷新后恢复座位，房间在最后一次游戏操作 24 小时后过期。

## 反馈与素材

可以在 [GitHub Issues](https://github.com/FIERsity/ohugotme/issues) 查看待办或反馈问题。

界面圆体使用 Resource Han Rounded 的本地字形子集，纸条和输入内容使用设备字体。详见[字体授权](public/assets/FONT-LICENSE.txt)。

静态表情使用 Google Noto Emoji 的 2D SVG，按 [Apache 2.0](public/assets/emoji/LICENSE-2.0.txt) 授权。动画使用 Google [Animated Noto Emoji](https://googlefonts.github.io/noto-emoji-files/) 原版 WebP，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 授权。详见[表情素材说明](public/assets/emoji/NOTICE.txt)。
