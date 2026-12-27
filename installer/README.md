# 彩虹市网页安装程序

给服主用的一键安装器：双击、选游戏服务端根目录、勾要装的东西，剩下它自己办。

- **成品**（在仓库根目录 `dist/`，直接下载就能用）：
  | 文件 | 平台 |
  | --- | --- |
  | `CaihongCityWebSetup-windows-amd64.exe` | Windows 10/11 x64（GUI 程序，双击不会弹黑窗） |
  | `CaihongCityWebSetup-linux-amd64` | Linux x64（`chmod +x` 后运行） |
  | `CaihongCityWebSetup-darwin-arm64` / `-amd64` | macOS（Apple Silicon / Intel） |
- **源码**：本目录，Go 1.21+，零第三方依赖，`go build` 或 `./build.sh` 都能出锅。

## 它会做什么

1. 起一个只监听 `127.0.0.1` 的小服务，用默认浏览器打开安装向导（页面标题「欢迎安装彩虹市网页服务端」）。
2. 让你选**游戏服务端根目录**（就是有 `mods` 文件夹的那一层）。Windows 点是「选择…」会弹系统文件夹选择框；Linux 用 zenity / kdialog；都没有时页面提示手填路径。
3. 勾选要装的内容：
   - **网页服务端** → 下载本仓库压缩包，解到 `<根目录>/caihongcity-web/`；
   - **网页接口模组** → 下载 `caihongcity-portal` 的 jar，放进 `<根目录>/mods/`。
4. 在根目录生成启动脚本：
   - `启动彩虹市网页.cmd`（Windows），双击即 `node server.mjs --port 3000 --backend http://127.0.0.1:8890`；
   - `start-caihong-web.sh`（Linux / macOS），同样的命令。
   只想跑纯网页（不要登录、聊天）就把命令里的 `--backend …` 删掉。
5. 装完显示落地路径，点「关闭安装程序」退出。

重复运行是安全的：旧的 `caihongcity-web/` 会先改名成 `caihongcity-web.bak-<日期时间>` 再装新的，服主改过的样式不会被直接删掉。

## 命令行参数

| 参数 | 作用 |
| --- | --- |
| `--port N` | 指定向导端口，默认自动挑一个空闲端口 |
| `--dir PATH` | 预填游戏服务端根目录 |
| `--web-url URL` | 网页服务端压缩包地址；可以写**本地 zip 路径**（离线安装 / 内网分发） |
| `--mod-url URL` | 模组 jar 地址；留空时自动取 GitHub 上 `caihongcity-portal/build/libs` 里最新的 jar，接口被限流则退回仓库里的兜底地址 |
| `--no-browser` | 不自动打开浏览器（调试用） |
| `-v` | 把向导日志同时打到标准输出 |

## 自己编译

```bash
cd installer
./build.sh            # 一次编译四个平台，输出到 ../dist/
# 或者只编当前平台
go build -o setup .
```

Windows 那份用 `-H windowsgui` 编成 GUI 子系统（双击无控制台窗口）。**想改成带控制台的调试版**，去掉这个 ldflag 即可。

## 想做 MSI

MSI 需要 Windows 上的 WiX Toolset，Linux 上打不了，所以仓库里没有现成 msi。要做的话在 Windows 上：

1. 装 WiX v3（`candle` / `light` 进 PATH）；
2. 写一个 `Product.wxs`，把一个 `<File Source="dist\CaihongCityWebSetup-windows-amd64.exe" />` 装到 `[ProgramMenuFolder]` 或 `[LocalAppDataFolder]`，加个开始菜单快捷方式；
3. `candle Product.wxs && light -ext WixUIExtension Product.wxs -o CaihongCityWebSetup.msi`。

安装器的安装位置不敏感（它只是启动向导），所以 MSI 里把它当普通 exe 摆进去就行。

## 已知限制

- Windows 版 exe 由 Linux 交叉编译产出，**尚未在 Windows 真机上双击验证**；界面与安装流程是用同一份代码编出的 Linux 成品在无头浏览器里端到端跑通的（见下）。第一次在 Windows 上跑请留意：浏览器是否自动打开、文件夹选择框是否正常。
- 需要系统里有 Node.js 18+ 才能**启动**网页服务端；装模组不需要。向导检测不到 Node.js 时会在页面顶部提示。
- 只负责「装下来 + 生成启动脚本」，不注册开机自启、不改防火墙。
