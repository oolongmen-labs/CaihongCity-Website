# 彩虹市：服务端官网（CaihongCity Website）

彩虹市专用服务端的**网页端**：门户与聊天室对外呈现的页面，加上一个能把它们真正跑起来的 Node.js 宿主。

- 这里不放 Minecraft 模组代码；模组（门户/聊天室）仍在 [CaihongCity](https://github.com/oolongmen-labs/CaihongCity) 里
- 分工：**模组是数据后端**（账号、会话、聊天记录、游戏内镜像），**本仓库是表现层 + 网页入口**
- 许可：MIT；默认分支 `main`（直接提交，不走 PR）

## 一键安装（Windows / Linux / macOS）

不想手动建目录、解压、写脚本的话，用仓库里的安装程序：双击 `dist/CaihongCityWebSetup-windows-amd64.exe`（其它平台见 `installer/README.md`），在向导里选**游戏服务端根目录**、勾选「网页服务端 / 网页接口模组」，它会下载对应文件并在根目录生成可双击的 `启动彩虹市网页.cmd`。源代码与四个平台的成品都在 `installer/` 与 `dist/` 下。

## 跑起来

零依赖，只需要 Node.js ≥ 18（不用 `npm install`）：

```bash
npm start                    # 默认 0.0.0.0:3000，反代到 http://127.0.0.1:8890
npm start -- --port 8080     # 换端口
npm start -- --backend http://10.0.0.5:8890
```

启动后打开 <http://127.0.0.1:3000/>：大厅、登录、验证、聊天室四个页面都在，`/api/*` 与 `/chat/api/*` 原样转给门户模组（含 SSE 实时推送），登录、发消息、撤回都能直接在浏览器里跑通。

配置项（命令行参数优先，其次环境变量）：

| 命令行 | 环境变量 | 默认 | 说明 |
| --- | --- | --- | --- |
| `--port` | `PORT` | `3000` | 本服务监听端口 |
| `--host` | `HOST` | `0.0.0.0` | 监听地址，只给本机用可设 `127.0.0.1` |
| `--backend` | `BACKEND_URL` | `http://127.0.0.1:8890` | 门户模组地址；`/api/*`、`/chat/api/*` 全部转给它。填 `off`/`none`/`false`/`disabled`/`no` 表示**只有网页端**（见下） |
| `--portal-dir` | `PORTAL_DIR` | `./portal` | 门户页面与静态文件所在目录 |
| `--chatroom-dir` | `CHATROOM_DIR` | `./chatroom` | 聊天室页面与样式所在目录 |
| `--guest-send` | `GUEST_SEND` | `off` | **仅「只有网页端」时有用**：声称「允许访客发言」。网页这时问不到模组的 `allow_guest_send`，只能由服主自己声明，聊天页据此在两句提示之间切换 |

`npm run dev` 用 `node --watch` 起，改完文件自动重启（页面本身每次请求重读，无需重启）。

### 健康检查

`GET /healthz` 会顺手探一次后端的 `/api/state`：

```json
{"ok": true, "host": "caihongcity-website", "port": 3000,
 "backend": "http://127.0.0.1:8890", "backendStatus": 200,
 "portalDir": ".../portal", "chatroomDir": ".../chatroom"}
```

后端没起来时返回 `503` 且 `ok: false`，但**页面照常能开**——这时接口回 `503 backend_unreachable`，页面显示「登录服务没有启动」，不会白屏。

## 三种部署形态

| 形态 | 怎么起 | 页面 | 登录 / 聊天 |
| --- | --- | --- | --- |
| 只有网页端 | `npm start -- --backend off` | 大厅、登录、聊天室照常打开，样式与布局随便改 | 所有 `/api/*`、`/chat/api/*` 回 `503 no_backend`「**没有配置登录功能**」；登录页留着一张说明卡，**按下登录会弹「服务器未配置游戏接口，请联系服务器管理员解决」**；聊天页顶部按 `--guest-send` 写「只能以访客身份发言」或「无法发言，只能查看历史信息」；地图等需要模组的子页面回 404 文本「网页端独立运行：… 需要模组端才有」 |
| 双端齐全（推荐） | 模组跑在 `8890` + `npm start` | 页面 + 全部功能 | 正常登录、发消息、看地图 |
| 只装了模组 | 只起 Minecraft 服务端 | 无形（模组不出页面，`/`、`/login`、`/chat/` 404） | `/api/*`、`/chat/api/*` 正常；`/account code` 照样能发码，但没人能提交，**不报错也没有实际效果** |

页面靠 `code` 字段区分这两种「没有登录能力」：`no_backend`（网页端没配后端）→「没有配置登录功能」；`backend_unreachable`（配了后端但模组没跑）→「登录服务没有启动」。两者都会带上 `hint` 说明缺哪一半。

## 路由表

| 路径 | 谁响应 | 说明 |
| --- | --- | --- |
| `/`、`/lobby` | 本服务 | `portal/lobby.html`，自动注入 `/custom.css` |
| `/login`、`/verify` | 本服务 | `portal/login.html`、`portal/verify.html`；登录页含「用游戏内登录码」表单（`/api/state` 的 `pairing.enabled` 为真时显示，提交到 `/api/pair`），以及「忘记密码？」折叠区（恢复码 → `/api/recover`、管理员重置码 → `/api/reset`），任一接口返回 `recoveryCode` 时显示一次性恢复码卡片 |
| `/sessions` | 本服务 | `portal/sessions.html`，登录设备列表（`GET /api/sessions`）与自助踢下线（`/api/sessions/revoke`、`/revoke-others`） |
| `/chat`、`/chat/` | 本服务 | `chatroom/index.html`，自动注入 `/chat/custom.css`（`/chat` 301 到 `/chat/`） |
| `/hero.jpg`、`/custom.css`、`/maps.css`、`/portal-api.js` | 本服务 | 门户静态资源 |
| `/chat/custom.css` | 本服务 | 聊天室样式 |
| `/healthz` | 本服务 | 健康检查（含后端探测） |
| `/api/*`、`/chat/api/*` | 网页接口模组（反代） | 状态、登录、验证、LittleSkin/微软、聊天收发与 SSE |
| 其余一切路径 | 网页接口模组（反代） | **兜底**：`/dynmap/`、`/squaremap/`、`/mtr/` 与模组注册的子页面都靠这条走，不在这里写死 |

反代细节：

- 静态路由（上面列出的页面与资源、`/healthz`、`/favicon.ico`、`/chat`→301）优先命中，**没命中的一律反代**给后端，所以新增地图或子页面不用改 `server.mjs`；
- 方法、请求头（含 `Cookie`）、请求体、查询串原样转发，回包（含 `Set-Cookie`）原样返回，所以**登录态在本服务与模组之间是同一份**；
- `text/event-stream` 不缓冲、不设空闲超时，并补 `X-Accel-Buffering: off` 给 nginx；
- 加上 `X-Forwarded-For` / `X-Forwarded-Host` / `X-Forwarded-Proto`；
- 后端连不上时给 `503` JSON，而不是让浏览器挂住。

## 页面目录可以指向服务器

页面文件每次请求重读，所以可以直接把本服务指向服务器上那一份，改完刷新即生效：

```bash
npm start -- --portal-dir /path/to/server/config/caihongcity-portal/pages \
             --chatroom-dir /path/to/server/config/caihongcity-chatroom
```

两个目录里的文件名和仓库不完全一样（服务器门户目录没有 `portal-api.js`，聊天室目录只有 `custom.css`、没有 `index.html`）。缺哪个就自动回退到仓库自带的那份，两边都没有才 404 并打印实际查找路径——所以把 `--chatroom-dir` 指到 `config/caihongcity-chatroom/` 也能只覆盖样式、页面仍用仓库里的版本。

## 放公网

前面挂一层 nginx / Caddy 即可，SSE 是唯一要注意的点：

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;        # 不关掉，聊天室实时消息会被攒住
    proxy_read_timeout 1d;      # SSE 是长连接
}
```

- 走 HTTPS 时，门户模组配置里的 `public_url` 要填公网地址（Cookie 才会带 `Secure`），否则浏览器可能不认会话；
- 本服务与门户同源反代，不需要额外配 CORS；也请不要单独把 `/api/*` 映射到别的域名。

## Docker

```bash
docker build -t caihongcity-website .
docker run --rm -p 3000:3000 \
  -e BACKEND_URL=http://host.docker.internal:8890 \
  caihongcity-website
```

镜像内置页面，`HEALTHCHECK` 打的就是 `/healthz`。

## 文件地图

| 本仓库 | 谁在用 | 备注 |
| --- | --- | --- |
| `portal/lobby.html` | 大厅 `/`、`/lobby` | 模组端已删掉全部页面，这里就是唯一一份；改完刷新即生效 |
| `portal/login.html` | 登录 `/login` | 含登录码表单、找回入口（恢复码 / 管理员重置码）、恢复码一次性展示卡 |
| `portal/verify.html` | 第三方验证 `/verify` | 设备码流与授权码流页面 |
| `portal/sessions.html` | 登录设备 `/sessions` | 设备列表与自助踢下线 |
| `portal/custom.css` | 门户页样式注入 | 只作用于门户页 |
| `portal/maps.css` | 反代地图页样式 | 与上一份互不共用 |
| `portal/hero.jpg` | 顶部头图 | 三个门户页共用 |
| `portal/portal-api.js` | `window.CaihongPortal` | 页面里调 `addLink`/`addButton`/`state` |
| `chatroom/index.html` | 聊天室 `/chat/` | 本仓库自有，模组端只有 `/chat/api/*` |
| `chatroom/custom.css` | 聊天室样式 | 只作用于 `chatroom/index.html` |
| `ui/cc-ui.js` | 全站自制弹窗与下拉 | 宿主按 `/assets/cc-ui.js` 发给页面；模组端线路图两页内联的是同一份 |
| `installer/` | 安装程序源码（Go） | 向导页就是一份普通 HTML，装完写启动脚本 |
| `dist/` | 安装程序成品 | Windows `.exe` + Linux / macOS 可执行文件 |

规则：两份 `custom.css` 不共用（`portal/custom.css` 只作用于 `cc-page-*` 的门户页，`chatroom/custom.css` 只作用于聊天室）。

## 聊天室页面（`chatroom/index.html`）

页面自己的交互都在这一份文件里，样式走 `chatroom/custom.css`：

| 交互 | 怎么用 |
| --- | --- |
| 引用 | 悬停消息右侧的 **↩** → 输入框上方出现引用条（`#seq 名字：摘要`）→ 发送即带上 `replyTo`；`Esc` 或 × 取消。引用块点一下跳回原消息并高亮；原消息被撤回或已滚出历史时显示「该消息已被撤回」/「不在当前历史里」 |
| @ 提到 | 正文里的 `@某人` 高亮；点消息头部的名字把 `@名字 ` 插到输入框 |
| 撤回 | 管理员在控制台 `/caihong chat delete <seq>`，页面实时把那条换成虚线「该消息已被撤回」，引用它的消息同步变灰，回复按钮隐藏 |
| 未读 | 滚上去看过往消息时新消息不抢滚动条，右下角出现「回到最新 (N)」，点一下回到底并清零 |
| 断线 | SSE 断开时顶部出现红色横幅并把在线点变红，同时开 3 秒轮询兜底补拉；恢复后横幅自动消失并补齐这段时间的消息 |
| 字数 | 输入区右下角 `已输入/上限`，到上限变黄；上限来自 `/api/state` 的 `maxLength` |
| 上滑看更早 | 滚到顶部出现「上滑加载更早的消息」（也可点它），一次往前取 60 条（`api/messages?before=<最小 seq>&limit=60`）插到顶部，并按 `scrollHeight` 差值补偿滚动位置——正在读的人不会被顶走。翻到头显示「已经是最早的消息了（服务端只留最近这些）」 |
| 本地缓存 | 见过的消息按 `seq` 存进 `localStorage` 的 `cc-chat-cache-v1`（最多 2000 条）。服务端只留最近 `history_size` 条并会裁掉旧的，但**本地缓存不跟着删**；下次打开先画本地缓存，再并服务端最新一页，按 `seq` 有序插入、重复的只更新不重排，所以隔很久再登录顺序也不会乱 |
| 游客发言 | 由模组端 `allow_guest_send` 决定：开着时未登录也能以「访客」身份发言（输入框提示「以「访客」身份发言」）；关着时输入框禁用、占位文字变「登录后才能发言」，顶部写「只读模式 · 服主关闭了访客发言」。看历史永远不需要登录 |
| 在线 / 离线 / 游客 | 每条消息头部一个小标签：底色来自服务端给的 `tagColor`（玩家=头像像素平均色，游客=来源 IP 后三段 + `0x22`），文字黑或白按亮度 `0.299R+0.587G+0.114B` 与 `0x88` 比较。在线名单来自 `/api/state` 的 `onlineUuids` 与 SSE 的 `presence` 命名事件，人一上一下线标签就翻面；UI 上的「在线 / 离线」跟着这张名单走，不写死在消息里。地址栏加 `#debug` 会把 `state` / `setPresence` 挂到 `window.__ccChat` 便于排查 |
| 发言去向 | 输入框下方的提示写明「发言会同步给游戏内在线玩家，但不写服务器控制台」——网页发言会进游戏里在线玩家的聊天框，只是日志里看不到 |

所有正文、名字、引用摘要都用 `textContent` / `createTextNode` 渲染，不拼 HTML；`@` 高亮只把匹配片段切成 `span`，不会把消息当富文本执行。

## 改网页的约定

1. 只改本仓库，别直接改模组里的同名文件；
2. 样式优先改 `custom.css` 里的 CSS 变量（`--accent`、`--card-w`、`--hero-h`、`--radius` 等），不要动页面里那段基础样式；
3. 改完把对应文件复制到服务器落点（见上表），或用 `--portal-dir` 直接指向落点，刷新验证；
4. 提交信息写清改了哪个页面、改了哪一块，例如 `portal: 大厅按钮卡片改为两列`。

## English

This repo is the **web front-end** for a CaihongCity dedicated server: the portal pages (`portal/`), the chatroom
page and its stylesheet (`chatroom/`), plus a zero-dependency Node.js host that actually serves them.

`dist/CaihongCityWebSetup-windows-amd64.exe` is a one-click installer (Go, GUI subsystem, no console window): double-click
it, pick the game server root, tick "web server" and/or "portal mod", and it downloads both, drops them in place and
writes a `启动彩虹市网页.cmd` launcher. Same binary is cross-built for Linux and macOS; source lives in `installer/`.

```bash
npm start                      # http://0.0.0.0:3000, proxying to http://127.0.0.1:8890
npm start -- --port 8080 --backend http://10.0.0.5:8890
```

The host serves `/`, `/lobby`, `/login`, `/verify`, `/chat/` and the static assets, and reverse-proxies `/api/*` and
`/chat/api/*` (including SSE) to the portal mod. Methods, headers, cookies, bodies and query strings pass through
untouched, so the login session is shared between the host and the mod. When the mod is down, pages still load and
the APIs answer `503 backend_unreachable`; `/healthz` reports the backend state.

`--backend off` (also `none` / `false` / `disabled` / `no`) runs the **web-only** form: every page still loads, while
`/api/*` and `/chat/api/*` answer `503 no_backend` ("没有配置登录功能") and the login page swaps its form for an
explanatory card. With the backend configured but unreachable the code is `backend_unreachable` instead.

Every page ships `ui/cc-ui.js`: a self-made modal (`ccUI.alert` / `ccUI.confirm`, keyboard accessible, click-outside
to cancel) and a self-made dropdown that keeps the native `<select>` as the data source underneath. Native `alert`,
`confirm` and `<select>` popups are not used anywhere in the CaihongCity pages — new pages must follow the same rule.
Its palette follows the theme the page declares (`data-cc-theme="light"` / `data-theme`), never the page's body text
colour, so a dark page cannot end up with grey-on-dark dialogs.

When only the web side is running, the API answers `503` with `guestSend` taken from `--guest-send` (the web host
cannot know the mod's `allow_guest_send`), so the chat page can say either "you may only speak as a guest" or
"you cannot speak, history only". Pressing log in in that state pops "服务器未配置游戏接口，请联系服务器管理员解决".

The chatroom page carries the chat interactions itself: quoting (↩ on a message, `replyTo` on send, quote blocks that jump back and grey out when the target is recalled), `@name` highlighting, recall rendering, unread counter with a "jump to latest" pill, a disconnect banner with SSE reconnect plus polling fallback, and a character counter — all rendered via `textContent`.

Each message header carries a small status chip — `在线` / `离线` / `游客` — whose background is an identity colour
supplied by the mod (`tagColor`: the average of the player's avatar pixels, or for guests the last three octets of
their IPv4 plus `0x22`), with black or white text picked by brightness (`0.299R+0.587G+0.114B` vs `0x88`). Presence
comes from `/api/state`'s `onlineUuids` plus the `presence` SSE event, so the chip flips as players join and leave.

Chat history is paged from the top: reaching the top of the list (or clicking the sentinel) loads 60 older messages
(`/chat/api/messages?before=<min seq>&limit=60`), inserts them in `seq` order and compensates the scroll offset so
the reader stays put. Messages the browser has already seen are cached in `localStorage` (`cc-chat-cache-v1`, up to
2000 entries) and survive the server trimming its own history, so coming back after a long absence still shows a
correctly ordered log. Messages sent from the web are delivered to players who are online **at that moment** (their
client chat box), but never to the server console; the mod's `allow_guest_send` switch decides whether signed-out
visitors may speak as "访客".

It is **not** a second backend: accounts, sessions and chat history stay in the mod (`caihongcity_portal`), which owns
the single port 8890. Config via flags (`--port`, `--host`, `--backend`, `--portal-dir`, `--chatroom-dir`) or the
matching `PORT` / `HOST` / `BACKEND_URL` / `PORTAL_DIR` / `CHATROOM_DIR` env vars. Behind nginx, disable
`proxy_buffering` and raise `proxy_read_timeout` so the chat stream is not buffered. A `Dockerfile` is included.

MIT licensed. Default branch `main`, direct commits, no pull requests.

## 变更记录

- 2026-12-27：**新增「彩虹市网页安装程序」**（`installer/` 源码 + `dist/` 成品）。Go 单文件程序，交叉编译出 Windows GUI 子系统的 `.exe`（双击不弹黑窗，`-H windowsgui`）与 Linux / macOS 可执行文件；双击后起一个只监听 `127.0.0.1` 的宿主并用默认浏览器打开向导，向导页同样是彩虹市的深色样式、不含任何原生 `alert` / `confirm` / 下拉。向导流程：选游戏服务端根目录（Windows PowerShell `FolderBrowserDialog`、macOS `osascript choose folder`、Linux `zenity`/`kdialog`，都没有则提示手填）→ 勾「网页服务端 / 网页接口模组」→ 点「确定」走 SSE 流式日志：网页服务端从本仓库 `main` 的 zip 解到 `<根>/caihongcity-web/`（自动剥掉 GitHub 的 `<repo>-main/` 顶层、防目录穿越、旧目录先改名成 `caihongcity-web.bak-<时间>` 再装），模组 jar 自动取 GitHub 目录接口里最新的构建产物（限流时退回仓库里的兜底地址）放进 `<根>/mods/`；最后在根目录写 `启动彩虹市网页.cmd`（`node server.mjs --port 3000 --backend http://127.0.0.1:8890`）与 `start-caihong-web.sh`。`--web-url` / `--mod-url` 支持指向本地文件做离线安装，`--dir` 预填目录，页面 30 分钟无人访问自动退出。实测（Linux 成品 + 无头浏览器 CDP，起 3157）：向导页文案与默认目录正确，点「确定」后 12 行日志流式到达、生成 `caihongcity-web/`（17 个文件）+ `mods/caihongcity-portal-0.1.0.jar`（203.9 KB）+ 两个脚本，用生成的 `start-caihong-web.sh` 起服 `/`、`/chat/` 均 200 且与模组端联通（模组没起时正确回 `backend_unreachable`）；重复安装把旧目录改名成 `caihongcity-web.bak-20261227-124926`；不存在的目录正确回 `failed` 一句「这个路径不是一个存在的文件夹」。exe 已校验 PE 为 x86-64 / 子系统 2（GUI）。

- 2026-12-27：**只有网页端时的三条提示语 + 全站禁原生 alert / confirm / 下拉**。`server.mjs` 新增 `--guest-send on|off`（默认 `off`）与 `503` 体里的 `guestSend` 字段——纯网页端问不到模组的 `allow_guest_send`，只能由服主自己声明；新增静态路由 `/assets/cc-ui.js`，并给 `/`、`/lobby`、`/login`、`/verify`、`/sessions`、`/chat/` 注入这份组件。新增 `ui/cc-ui.js`：自制弹窗（`ccUI.alert` / `ccUI.confirm`，Promise、Escape/Enter/Tab、点遮罩取消）与自制下拉（原生 `select` 留在 DOM 里当数据源、叠在按钮下面，按钮宽度照它的自然宽度画，选项在展开时重读，选中写回 `.value` 并派发 `input`+`change`，`MutationObserver` 接住动态插入）。配色只认页面自己声明的主题（`data-cc-theme="light"` / `data-theme`），不继承正文色变量——否则深色页会借到浅色正文色、文字发灰。`login.html`：`no_backend` / `backend_unreachable` 时不再收起表单（收起就没法「试着登录」），四个表单提交一律 `preventDefault` 后弹「服务器未配置游戏接口，请联系服务器管理员解决」，卡片里同步写同一句。`chatroom/index.html`：`api()` 把 `code` 挂到 `Error.data` 上，命中 `no_backend` / `backend_unreachable` 走 `offlineChat()`——按 `guestSend` 显示「服务器未配置游戏接口，您只能通过访客身份发言」或「…您无法发言，只能查看历史信息」，输入框与发送键禁用、登录/退出按钮隐藏、字数计数隐藏。实测（Chromium + CDP，两个纯网页端实例 3143 `--guest-send on` / 3144 `off`）：登录页点「登录」弹出深色自制弹窗且文案逐字一致；3143 聊天页顶部「只有网页端 · 访客可发言」+ 那句访客文案，3144 为「只读」+ 无法发言文案，两态输入框都是 `disabled`。

- 2026-12-27：**消息头部加「在线 / 离线 / 游客」身份色标签**。标签底色用服务端给的 `tagColor`（玩家=头像各像素平均色，游客=来源 IP 后三段各加 `0x22`），文字颜色按亮度 `0.299R+0.587G+0.114B` 与 `0x88` 比较取黑/白（`#EAEAEA` → 黑字，`#7F7F7F` → 白字）；离线标签压到 `opacity .75`。在线状态不写死在消息里：`applyMe` 与 `refreshState` 读 `/api/state` 的 `onlineUuids`，SSE 新增 `addEventListener('presence')`（轮询兜底时也顺带对一次名单），名单一变 `refreshTags()` 把所有节点重画。缓存快照带上 `tagColor`，离线重开页面标签颜色仍在。加了个 `#debug` 钩子（`window.__ccChat`）方便排查名单不翻面的问题。实测（Chromium + CDP）：5 条消息的 `background-color` / `color` 与预期逐一吻合；注入在线名单后 #286 变「在线」、清空后回「离线」。


- 2026-12-27：**聊天页加上本地缓存与上滑分页**（配合模组端「记录只留最近 N 条、网页发言进在线玩家聊天框」的新口径）。新增顶部哨兵 `#earlier`：滚到顶或点它往前翻 60 条，插入后用 `scrollHeight` 差值补偿滚动位置，翻到头显示「已经是最早的消息了（服务端只留最近这些）」；`insertNode` 按 `data-seq` 有序插入，SSE 新消息、历史页、缓存三路合并后都严格升序、不重复。新增 `localStorage` 缓存 `cc-chat-cache-v1`（最多 2000 条，`cacheMap` 与 DOM 解耦，DOM 裁到 1100 条也不影响缓存），服务端裁掉的旧消息在本地仍在。文案改口径：发言「会同步给游戏内在线玩家，但不写服务器控制台」，游客开关关闭时输入框占位改「登录后才能发言」、顶部写「只读模式」。修掉 `loadEarlier` 里用 `anchorSeq` 覆盖 `minSeq` 的 bug——那会让每次「上滑」都问同一个 `before`，翻来翻去都是同一页（实测连翻三次停在 120 条不动）。实测（Chromium + CDP）：空缓存首屏 60 条 → 连翻两页 60→120→155（服务端最早 #130）全程升序无重复；把服务端 `history_size` 收到 30 条并灌 120 条后刷新页面，本地仍显示 155 条已见消息、顺序正确；游客开关两态文案与禁用状态正确。

- 2026-12-27：**新增找回账号与设备管理界面**（配合模组端 P2/P3）。`portal/login.html`：新增「忘记密码？用恢复码或管理员重置码找回」折叠区（两套表单分别打 `/api/recover` 与 `/api/reset`），并新增**恢复码一次性展示卡**——`/api/pair`、`/api/recover`、`/api/reset` 成功都会返回 `recoveryCode`，卡片显示 12 位码 + 「复制」（`navigator.clipboard`，非安全上下文回落到 `execCommand`），点「我已抄好，进入大厅」才继续跳转，避免一闪而过。新增 `portal/sessions.html`（路由 `/sessions`）：登录设备列表按 UA 压成「Chrome · Linux」「浏览器 · iOS」这类人话，显示来源 IP、最近活跃相对时间、到期日期，当前这台带绿色角标且不能踢，其它每台一个「退出这台」，底部「退出其它所有设备」；未登录跳提示、后端不可达显示离线卡。大厅用户卡新增「登录设备」按钮。实测（Chromium + CDP，测试服 8890 + 本服务 3142）：找回 → 恢复码卡 → 「我已抄好」→ 大厅出现按钮 → `/sessions` 两台 → 点「退出这台」后剩 1 台。

- 2026-12-27：**聊天室页面按主流聊天重做交互**（`chatroom/index.html` 基本重写，模组端只补接口）。新增引用（消息右侧 ↩、引用条 `#seq 名字：摘要`、引用块可点回原处并高亮、目标被撤回或不在历史里时降级显示）、`@某人` 高亮（点名字把 `@名字 ` 插进输入框）、撤回样式（虚线 + 「该消息已被撤回」，引用它的消息同步刷新）、未读计数与「回到最新 (N)」、断线横幅 + SSE 自动重连 + 3 秒轮询兜底、字数计数，全部 `textContent` 渲染。顺手删掉早就失效的「填昵称」独立模式弹窗、`api/nick` 与 `sessionStorage` 跳过逻辑，以及会与未读计数打架的 `scroll-behavior:smooth`（程序化 `scrollTop` 变动画后「自动跟随」和「不打扰」会互相顶掉）。实测（Chromium + CDP 真操作，测试服 8890 + 本服务 3142）：引用摘要取的是正文而不是节点、`replyTo:9999` 降级为普通消息、重复与限流两种原因分别命中、撤回后引用块同步、未读 1→2 且点击回底、杀进程后横幅出现且重启后自动恢复。

- 2026-12-27：**三种部署形态明确化**。新增 `--backend off|none|false|disabled|no` 的「只有网页端」模式：页面照常发，`/api/*` 与 `/chat/api/*` 一律 `503 no_backend`「没有配置登录功能」，未命中的静态路径回 404 文本「网页端独立运行：… 需要模组端才有」，`/healthz` 回 200 + `backend: "none"`；反代时的「后端根本没在那儿」（ECONNREFUSED/ENOTFOUND 等）单独归为 `backend_unreachable`「登录服务没有启动」，不再和一般后端错误混在一起。登录页新增离线说明卡（标题按 `code` 切「没有配置登录功能」/「登录服务没有启动」，带缺什么、去哪儿装），大厅顶部同步显示同样的话并把模块区置空，登录/领码提交若回这几个 `code` 也会切卡。实测：`--backend off` 下 `/login`、`/lobby`、`/chat/`、`/hero.jpg` 200 而 `/api/state`、`POST /api/login` 503 `no_backend`、`/dynmap/` 404 文本；配后端但模组停着时 `503 backend_unreachable`；模组起来后同样四个页面 200、`/api/state` 200、`POST /api/pair` 401「登录码无效」、`POST /api/login` 401「账号或密码错误」、`/dynmap/` 200。

- 2026-12-26：登录页加「用游戏内登录码」表单：`/api/state` 返回 `pairing.enabled` 时展开，填游戏内 `/account code` 领到的 8 位码 + 两次密码，提交 `POST /api/pair`；成功按 `mode` 提示「账号已创建」或「密码已重设」并进入 `next` / 大厅。原来那句「用 `/account create` 去浏览器验证」的提示改成「用 `/account code` 领码」。


- 2026-12-26：**未命中静态路由的路径改为兜底反代**。之前只反代 `/api/*` 与 `/chat/api/*`，`/dynmap/`、`/squaremap/`、`/mtr/` 这类由模组接管的地图页会 404；现在静态表（四页、静态资源、`/healthz`、`/favicon.ico`、`/chat`→301）优先，其余全部原样转给网页接口模组。实测 `/dynmap/`、`/nope` 均按后端结果返回（前者 200，后者 404）。


- 2026-12-26：**从"静态源文件镜像"变成可运行的网页**。新增 `server.mjs`（Node.js ≥ 18，零依赖）、`package.json`、`Dockerfile`：按门户路径发 `/`、`/lobby`、`/login`、`/verify`、`/chat/` 及 `/hero.jpg`、`/custom.css`、`/maps.css`、`/portal-api.js`、`/chat/custom.css`，自动注入对应的样式表链接；`/api/*` 与 `/chat/api/*` 反向代理到门户模组（默认 `127.0.0.1:8890`），方法/头/Cookie/请求体/查询串原样透传、SSE 不缓冲不超时，后端不可达时回 `503 backend_unreachable` 而页面照开；新增 `/healthz` 带后端探测。页面目录可用 `--portal-dir` / `--chatroom-dir` 指向服务器上的 `config/caihongcity-portal/pages/` 与 `config/caihongcity-chatroom/` 落点，改完刷新即生效；自定义目录里缺的文件自动回退仓库自带副本。实测：四页与全部静态资源 200、`/chat` 301 到 `/chat/`、`/chat/api/state` 与 `/chat/api/stream` 透传正常、`POST /api/login` 假账号回 401、未登录 `POST /chat/api/send` 回 403、后端指向死端口时页面 200 而接口 503。
