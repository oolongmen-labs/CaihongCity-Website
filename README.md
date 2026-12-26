# 彩虹市：服务端官网（CaihongCity Website）

彩虹市专用服务端的**网页源文件仓库**：这里不放 Minecraft 模组代码，只放门户与聊天室对外呈现的 HTML / CSS / JS / 图片。
模组的 Java 代码仍然在 [CaihongCity](https://github.com/oolongmen-labs/CaihongCity) 里，两边的对应关系见下面「文件地图」。

- 许可：MIT
- 默认分支：`main`（直接提交，不走 PR）
- 当前状态：**镜像阶段**——本仓库先收下网页源文件；模组 jar 里暂时仍带同一份副本，互不删除，等集中实施那一步再决定模组怎么从本仓库取页面

## 文件地图

| 本仓库 | 来源（模组内路径） | 服务器落点（改这里就生效，不用重发 jar） |
| --- | --- | --- |
| `portal/lobby.html` | `caihongcity-portal/src/main/resources/caihongcity_portal/web/lobby.html` | `config/caihongcity-portal/pages/lobby.html` |
| `portal/login.html` | 同上目录 `login.html` | `config/caihongcity-portal/pages/login.html` |
| `portal/verify.html` | 同上目录 `verify.html` | `config/caihongcity-portal/pages/verify.html` |
| `portal/custom.css` | 同上目录 `custom.css` | `config/caihongcity-portal/pages/custom.css`（管门户自己的页面） |
| `portal/maps.css` | 同上目录 `maps.css` | `config/caihongcity-portal/pages/maps.css`（管反代来的地图页，与上一份互不共用） |
| `portal/hero.jpg` | 同上目录 `hero.jpg` | `config/caihongcity-portal/pages/hero.jpg` |
| `portal/portal-api.js` | 同上目录 `portal-api.js` | 无落点，由门户以 `/portal-api.js` 提供 |
| `chatroom/index.html` | `caihongcity-portal/src/main/resources/caihongcity_chatroom/web/index.html`（聊天室已并入门户模组） | 无落点：聊天室页面固定读 jar 内这一份（只有样式可覆盖） |
| `chatroom/custom.css` | 同上目录 `custom.css` | `config/caihongcity-chatroom/custom.css` |

规则：

- 门户页面（`lobby` / `login` / `verify`）与两份样式、头图都能被服务器上的同名文件整页替换，**每次请求重读**，改完刷新即生效；
- 聊天室只有 `custom.css` 可外部覆盖，页面本体目前必须进 jar；
- 两份 `custom.css` 不共用：`portal/custom.css` 只作用于 `cc-page-*` 的门户页，`chatroom/custom.css` 只作用于聊天室。

## 页面对后端的依赖

页面里的路径一律写成相对**门户根**的绝对路径，所以只能由门户（默认 `8890`）或聊天室自己的端口来托管，浏览器直接打开文件会全是 404：

| 前缀 | 用途 |
| --- | --- |
| `/api/state`、`/api/login`、`/api/logout` | 门户：模块状态、登录、登出 |
| `/api/pending`、`/api/verify`、`/api/device/poll`、`/api/browser/*` | 门户：注册/改密的一次性验证与 LittleSkin、微软登录 |
| `/hero.jpg`、`/custom.css`、`/maps.css`、`/portal-api.js` | 门户静态资源 |
| `/chat/api/*` | 聊天室（门户模式下带 `/chat` 前缀，独立模式下是 `/api/*`） |

聊天室的 `index.html` 自己拼前缀（`/chat` 或空），所以同一份文件在两种部署方式下都能用。

## 改网页的约定

1. 只改本仓库，别直接改模组里的同名文件——两边暂时各有一份，集中实施时会以本仓库为唯一源头；
2. 样式优先改 `custom.css` 里的 CSS 变量（`--accent`、`--card-w`、`--hero-h`、`--radius` 等），不要去动页面里那段基础样式；
3. 改完把对应文件复制到服务器落点（见上表），刷新浏览器验证；
4. 提交信息写清改了哪个页面、改了哪一块，例如 `portal: 大厅按钮卡片改为两列`。

## English

This repository holds the **web front-end sources** for a CaihongCity dedicated server: the portal pages
(`portal/`) and the chatroom page and stylesheet (`chatroom/`). No Minecraft mod code lives here — the Fabric mods
stay in [CaihongCity](https://github.com/oolongmen-labs/CaihongCity), and the table above maps every file to its
in-jar location and to the folder where a server owner can override it.

While the mod still bundles a copy of these files, this repo is the place to edit pages: portal pages
(`lobby` / `login` / `verify`), both stylesheets and the hero image are re-read on every request from
`config/caihongcity-portal/pages/`, so dropping a file over the bundled one takes effect on refresh; the chatroom
only allows its `custom.css` to be overridden (it lives in `config/caihongcity-chatroom/custom.css`).

Every URL in the pages is absolute from the portal root (`/api/...`, `/hero.jpg`, and `/chat/api/...` for the
chatroom), so the pages only behave correctly when served by the portal — the chatroom is built into the portal mod
and shares its single port (default 8890): the standalone chatroom port is gone.

MIT licensed. Default branch `main`, direct commits, no pull requests.
