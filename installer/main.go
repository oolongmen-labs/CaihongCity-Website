// 彩虹市网页安装程序
//
// 双击运行（Windows 上是 .exe）后：起一个只监听 127.0.0.1 的小服务，用默认浏览器打开安装向导。
// 向导负责「选游戏服务端根目录 → 勾选要装的东西 → 下载并落盘 → 生成启动脚本」。
//
// 为什么用本地网页做界面：一份代码交叉编译就能出 Windows / Linux / macOS 三个成品，
// 界面还跟彩虹市其它页面同一套样式，不用为每个系统再写一遍原生窗口。
// 唯一必须落到系统里的操作是「选文件夹」和「打开浏览器」，这两件用各平台自带的命令行工具做。
package main

import (
	"archive/zip"
	"bufio"
	"bytes"
	"embed"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

//go:embed ui.html
var uiFS embed.FS

const (
	// 默认下载源：都指向 GitHub 上的官方仓库，--web-url / --mod-url 可以换成镜像或本地文件
	defaultWebZip = "https://codeload.github.com/oolongmen-labs/CaihongCity-Website/zip/refs/heads/main"
	// 模组 jar 不写死版本号：先问 GitHub 目录接口，取 build/libs 里最新的那个 jar（版本升级不用改代码）
	modJarAPI = "https://api.github.com/repos/oolongmen-labs/CaihongCity/contents/caihongcity-portal/build/libs"
	// 接口被限流时的兜底（仓库里打进去的构建产物）
	defaultModJar = "https://raw.githubusercontent.com/oolongmen-labs/CaihongCity/main/caihongcity-portal/build/libs/caihongcity-portal-0.1.0.jar"
	// 装到游戏服务端根目录下的目录名（脚本和文档都按这个路径写）
	webDirName  = "caihongcity-web"
	modFileName = "caihongcity-portal-0.1.0.jar"
)

var (
	flagPort      = flag.Int("port", 0, "向导监听端口，0 表示自动挑一个空闲端口")
	flagNoBrowser = flag.Bool("no-browser", false, "不自动打开浏览器（调试用）")
	flagDir       = flag.String("dir", "", "预填的游戏服务端根目录")
	flagWebURL    = flag.String("web-url", defaultWebZip, "网页服务端压缩包地址（zip）")
	flagModURL    = flag.String("mod-url", defaultModJar, "网页接口模组 jar 地址")
	flagQuiet     = flag.Bool("v", false, "把向导日志也打到标准输出")
)

// 只在向导里跑一次，装完就退出，所以用一个全局的「已经开始装了」互斥
var installMu sync.Mutex

// 页面被直接关掉时没人点「关闭安装程序」，这里按最后一次请求时间判断闲置
var lastHit atomic.Int64

func main() {
	flag.Parse()

	ln, err := net.Listen("tcp", "127.0.0.1:"+strconv.Itoa(*flagPort))
	if err != nil {
		fatal("起不来本地端口：" + err.Error())
	}
	port := ln.Addr().(*net.TCPAddr).Port
	url := fmt.Sprintf("http://127.0.0.1:%d/", port)

	mux := http.NewServeMux()
	mux.HandleFunc("/", handleIndex)
	mux.HandleFunc("/api/env", handleEnv)
	mux.HandleFunc("/api/pick", handlePick)
	mux.HandleFunc("/api/install", handleInstall)
	mux.HandleFunc("/api/quit", handleQuit)

	srv := &http.Server{Handler: idleGuard(mux)}
	fmt.Printf("彩虹市网页安装程序已启动：%s\n（关掉这个窗口就是取消安装）\n", url)
	if !*flagNoBrowser {
		openBrowser(url)
	}
	if err := srv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
		fatal(err.Error())
	}
}

// idleGuard 顺手记一下「还在有人在用」，30 分钟没人访问就自己退出
func idleGuard(next http.Handler) http.Handler {
	lastHit.Store(time.Now().Unix())
	go func() {
		for range time.Tick(time.Minute) {
			if time.Since(time.Unix(lastHit.Load(), 0)) > 30*time.Minute {
				os.Exit(0)
			}
		}
	}()
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		lastHit.Store(time.Now().Unix())
		next.ServeHTTP(w, r)
	})
}

func fatal(msg string) {
	fmt.Fprintln(os.Stderr, msg)
	if runtime.GOOS == "windows" {
		// 双击运行时没有控制台可看，弹个系统消息框兜底
		_ = exec.Command("mshta",
			`javascript:alert("彩虹市网页安装程序启动失败：`+strings.ReplaceAll(msg, `"`, `'`)+`");close()`).Run()
	}
	os.Exit(1)
}

/* --------------------------------- 页面 --------------------------------- */

func handleIndex(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path != "/" {
		http.NotFound(w, r)
		return
	}
	body, err := uiFS.ReadFile("ui.html")
	if err != nil {
		http.Error(w, err.Error(), 500)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(body)
}

/* --------------------------------- 接口 --------------------------------- */

type envResp struct {
	Platform   string `json:"platform"`
	DefaultDir string `json:"defaultDir"`
	Pickable   bool   `json:"pickable"` // 这个平台能不能弹原生文件夹选择框
	PickHint   string `json:"pickHint"` // 不能弹时告诉用户自己填
	NodeFound  bool   `json:"nodeFound"`
	NodePath   string `json:"nodePath"`
	WebURL     string `json:"webUrl"`
	ModURL     string `json:"modUrl"`
	WebDir     string `json:"webDir"`
	ModFile    string `json:"modFile"`
}

func handleEnv(w http.ResponseWriter, r *http.Request) {
	node, nodeErr := exec.LookPath("node")
	env := envResp{
		Platform:   runtime.GOOS + "/" + runtime.GOARCH,
		DefaultDir: guessServerDir(),
		Pickable:   pickAvailable(),
		PickHint:   "这个平台没找到可用的文件夹选择框，请手动粘贴路径",
		NodeFound:  nodeErr == nil,
		NodePath:   node,
		WebURL:     *flagWebURL,
		ModURL:     modURLForDisplay(),
		WebDir:     webDirName,
		ModFile:    modFileName,
	}
	if *flagDir != "" {
		env.DefaultDir = *flagDir
	}
	writeJSON(w, env)
}

func handlePick(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSONStatus(w, 405, map[string]any{"ok": false, "error": "只接受 POST"})
		return
	}
	path, err := pickFolder()
	if err != nil {
		writeJSONStatus(w, 400, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	if path == "" {
		writeJSON(w, map[string]any{"ok": false, "canceled": true})
		return
	}
	writeJSON(w, map[string]any{"ok": true, "path": path})
}

// handleQuit 让「安装完成」页点一下就能把这个窗口/进程收掉
func handleQuit(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, map[string]any{"ok": true})
	go func() {
		time.Sleep(300 * time.Millisecond)
		os.Exit(0)
	}()
}

type installReq struct {
	Dir string `json:"dir"`
	Web bool   `json:"web"`
	Mod bool   `json:"mod"`
}

// handleInstall 用 SSE 一路把进度推给页面：页面不用轮询，日志到一条显示一条
func handleInstall(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "只接受 POST", 405)
		return
	}
	var req installReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "参数不对："+err.Error(), 400)
		return
	}

	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "当前环境不支持流式输出", 500)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Connection", "keep-alive")

	send := func(event string, payload any) {
		data, _ := json.Marshal(payload)
		fmt.Fprintf(w, "event: %s\ndata: %s\n\n", event, data)
		flusher.Flush()
	}
	logf := func(format string, args ...any) {
		line := fmt.Sprintf(format, args...)
		if *flagQuiet {
			fmt.Println(line)
		}
		send("log", map[string]string{"line": line})
	}

	if !installMu.TryLock() {
		send("failed", map[string]string{"error": "已经有一次安装在跑了"})
		return
	}
	defer installMu.Unlock()

	res, err := runInstall(req, logf)
	if err != nil {
		logf("✗ %s", err.Error())
		send("failed", map[string]string{"error": err.Error()})
		return
	}
	send("done", res)
}

type installResult struct {
	Dir       string   `json:"dir"`
	Installed []string `json:"installed"`
	Scripts   []string `json:"scripts"`
}

func runInstall(req installReq, logf func(string, ...any)) (installResult, error) {
	dir := strings.TrimSpace(req.Dir)
	if dir == "" {
		return installResult{}, errors.New("请先选游戏服务端根目录")
	}
	dir = filepath.Clean(dir)
	st, err := os.Stat(dir)
	if err != nil || !st.IsDir() {
		return installResult{}, fmt.Errorf("这个路径不是一个存在的文件夹：%s", dir)
	}
	if !req.Web && !req.Mod {
		return installResult{}, errors.New("至少勾选一项要安装的内容")
	}

	res := installResult{Dir: dir}

	if req.Web {
		target := filepath.Join(dir, webDirName)
		logf("① 网页服务端 → %s", target)
		if err := installWeb(*flagWebURL, target, logf); err != nil {
			return res, fmt.Errorf("装网页服务端失败：%w", err)
		}
		res.Installed = append(res.Installed, filepath.Join(webDirName, "server.mjs"))
		logf("   网页服务端就位（%s）", humanSize(dirSize(target)))
	}

	if req.Mod {
		mods := filepath.Join(dir, "mods")
		if err := os.MkdirAll(mods, 0o755); err != nil {
			return res, fmt.Errorf("建 mods 目录失败：%w", err)
		}
		dst := filepath.Join(mods, modFileName)
		logf("② 网页接口模组 → %s", dst)
		modURL, err := resolveModURL(logf)
		if err != nil {
			return res, fmt.Errorf("找不到模组下载地址：%w", err)
		}
		if err := downloadTo(modURL, dst, logf); err != nil {
			return res, fmt.Errorf("下载模组失败：%w", err)
		}
		res.Installed = append(res.Installed, filepath.Join("mods", modFileName))
		logf("   模组就位（%s）", humanSize(dirSize(dst)))
	}

	logf("③ 生成启动脚本")
	scripts, err := writeScripts(dir, req.Web, logf)
	if err != nil {
		return res, fmt.Errorf("写启动脚本失败：%w", err)
	}
	res.Scripts = scripts
	for _, s := range scripts {
		logf("   %s", filepath.Base(s))
	}

	logf("✓ 全部完成")
	return res, nil
}

/* ------------------------------ 装网页服务端 ----------------------------- */

// installWeb 下载仓库压缩包并解到 target；GitHub 的 zip 顶层会多一层 <repo>-main/，这里剥掉
func installWeb(url, target string, logf func(string, ...any)) error {
	logf("   下载 %s", url)
	body, err := httpGet(url, logf)
	if err != nil {
		return err
	}
	defer body.Close()

	tmp, err := os.MkdirTemp("", "caihong-web-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmp)

	zipPath := filepath.Join(tmp, "web.zip")
	f, err := os.Create(zipPath)
	if err != nil {
		return err
	}
	if _, err := io.Copy(f, body); err != nil {
		f.Close()
		return err
	}
	f.Close()

	zr, err := zip.OpenReader(zipPath)
	if err != nil {
		return fmt.Errorf("压缩包打不开（下载源可能不是 zip）：%w", err)
	}
	defer zr.Close()

	prefix := commonPrefix(zr.File)
	// 目录已存在（重装/升级）就先改名留一份，别把服主改过的样式直接删掉
	if _, err := os.Stat(target); err == nil {
		bak := target + ".bak-" + time.Now().Format("20060102-150405")
		if err := os.Rename(target, bak); err != nil {
			return fmt.Errorf("旧目录改名失败（是不是还有网页在跑？关掉再试）：%w", err)
		}
		logf("   旧的 %s 已改名成 %s", filepath.Base(target), filepath.Base(bak))
	}
	if err := os.MkdirAll(target, 0o755); err != nil {
		return err
	}
	n := 0
	for _, zf := range zr.File {
		name := strings.TrimPrefix(zf.Name, prefix)
		if name == "" || strings.HasPrefix(name, "__MACOSX/") {
			continue
		}
		dst := filepath.Join(target, filepath.FromSlash(name))
		// 防目录穿越：任何 ../ 都不能跑到 target 外面
		if !strings.HasPrefix(dst+string(os.PathSeparator), target+string(os.PathSeparator)) {
			return fmt.Errorf("压缩包里有越界路径：%s", zf.Name)
		}
		if zf.FileInfo().IsDir() {
			if err := os.MkdirAll(dst, 0o755); err != nil {
				return err
			}
			continue
		}
		if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
			return err
		}
		rc, err := zf.Open()
		if err != nil {
			return err
		}
		out, err := os.OpenFile(dst, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o644)
		if err != nil {
			rc.Close()
			return err
		}
		_, cerr := io.Copy(out, rc)
		rc.Close()
		out.Close()
		if cerr != nil {
			return cerr
		}
		n++
	}
	if n == 0 {
		return errors.New("压缩包是空的")
	}
	logf("   解出 %d 个文件", n)
	return nil
}

// commonPrefix 找 zip 里所有条目共有的顶层目录（GitHub 打包时是 "<仓库>-main/"）
func commonPrefix(files []*zip.File) string {
	prefix := ""
	for _, f := range files {
		i := strings.Index(f.Name, "/")
		if i < 0 {
			return ""
		}
		top := f.Name[:i+1]
		if prefix == "" {
			prefix = top
		} else if prefix != top {
			return ""
		}
	}
	return prefix
}

// modURLForDisplay 只用于页面展示：手工指定就显示，否则说明会自动找
func modURLForDisplay() string {
	if *flagModURL != "" {
		return *flagModURL
	}
	return "（自动取仓库里最新的构建产物）"
}

// resolveModURL 决定这次从哪儿下模组：手工指定 > GitHub 目录接口里最新的 jar > 仓库里的兜底地址
func resolveModURL(logf func(string, ...any)) (string, error) {
	if *flagModURL != "" {
		return *flagModURL, nil
	}
	if u, err := latestModJar(); err == nil && u != "" {
		return u, nil
	} else if err != nil {
		logf("   取不到最新版本清单（%v），改用仓库里的兜底地址", err)
	}
	return defaultModJar, nil
}

// latestModJar 问 GitHub 目录接口，取 caihongcity-portal/build/libs 里版本号最大的那个 jar
func latestModJar() (string, error) {
	body, err := httpGet(modJarAPI, func(string, ...any) {})
	if err != nil {
		return "", err
	}
	defer body.Close()
	var files []struct {
		Name        string `json:"name"`
		DownloadURL string `json:"download_url"`
	}
	if err := json.NewDecoder(body).Decode(&files); err != nil {
		return "", err
	}
	best, bestURL := "", ""
	for _, f := range files {
		if !strings.HasSuffix(f.Name, ".jar") || strings.HasSuffix(f.Name, "-sources.jar") {
			continue
		}
		if f.Name > best { // 名字里带版本号，字典序最大≈最新
			best, bestURL = f.Name, f.DownloadURL
		}
	}
	if bestURL == "" {
		return "", errors.New("那个目录里没有 jar")
	}
	return bestURL, nil
}

/* -------------------------------------------------------------------------- */

func downloadTo(url, dst string, logf func(string, ...any)) error {
	logf("   下载 %s", url)
	body, err := httpGet(url, logf)
	if err != nil {
		return err
	}
	defer body.Close()

	if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		return err
	}
	tmp := dst + ".part"
	f, err := os.Create(tmp)
	if err != nil {
		return err
	}
	if _, err := io.Copy(f, body); err != nil {
		f.Close()
		os.Remove(tmp)
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}
	if st, err := os.Stat(tmp); err != nil || st.Size() < 1024 {
		os.Remove(tmp)
		return fmt.Errorf("下载下来的东西太小，不像是模组 jar（%s）", url)
	}
	return os.Rename(tmp, dst)
}

func httpGet(url string, logf func(string, ...any)) (io.ReadCloser, error) {
	// 不带协议头的地址当成磁盘上的文件：离线安装、内网分发时直接指向本地 zip / jar 就行
	if !strings.Contains(url, "://") {
		f, err := os.Open(url)
		if err != nil {
			return nil, fmt.Errorf("本地文件打不开：%w", err)
		}
		return f, nil
	}
	req, err := http.NewRequest("GET", url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "CaihongCityWebSetup/1.0")
	client := &http.Client{Timeout: 10 * time.Minute}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != 200 {
		resp.Body.Close()
		return nil, fmt.Errorf("下载源返回 %d（%s）", resp.StatusCode, url)
	}
	if resp.ContentLength > 0 {
		logf("   %.1f MB", float64(resp.ContentLength)/1024/1024)
	}
	return resp.Body, nil
}

// writeScripts 在根目录写一份能双击的启动脚本；Windows 给 .cmd，其它系统给 .sh
func writeScripts(dir string, withWeb bool, logf func(string, ...any)) ([]string, error) {
	var out []string
	if withWeb {
		cmdName := "启动彩虹市网页.cmd"
		cmd := "@echo off\r\n" +
			"chcp 65001 >nul\r\n" +
			"title 彩虹市网页服务端\r\n" +
			"cd /d \"%~dp0" + webDirName + "\"\r\n" +
			"echo 正在启动彩虹市网页服务端（浏览器打开 http://127.0.0.1:3000 ）\r\n" +
			"echo 只想跑网页、不要登录和聊天，就把下面命令里的 --backend 那段删掉。\r\n" +
			"node server.mjs --port 3000 --backend http://127.0.0.1:8890\r\n" +
			"echo.\r\n" +
			"echo 服务已停止。按任意键关闭窗口。\r\n" +
			"pause >nul\r\n"
		p := filepath.Join(dir, cmdName)
		if err := os.WriteFile(p, []byte(cmd), 0o755); err != nil {
			return out, err
		}
		out = append(out, p)

		shName := "start-caihong-web.sh"
		sh := "#!/bin/sh\n" +
			"# 彩虹市网页服务端；只跑网页不要登录/聊天时删掉 --backend 那段\n" +
			"cd \"$(dirname \"$0\")/" + webDirName + "\" || exit 1\n" +
			"exec node server.mjs --port 3000 --backend http://127.0.0.1:8890\n"
		p2 := filepath.Join(dir, shName)
		if err := os.WriteFile(p2, []byte(sh), 0o755); err != nil {
			return out, err
		}
		out = append(out, p2)
	}
	return out, nil
}

/* -------------------------------- 系统交互 ------------------------------- */

func writeJSON(w http.ResponseWriter, v any) { writeJSONStatus(w, 200, v) }

func writeJSONStatus(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func openBrowser(url string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	case "darwin":
		cmd = exec.Command("open", url)
	default:
		cmd = exec.Command("xdg-open", url)
	}
	_ = cmd.Start()
}

func pickAvailable() bool {
	switch runtime.GOOS {
	case "windows", "darwin":
		return true
	}
	for _, bin := range []string{"zenity", "kdialog"} {
		if _, err := exec.LookPath(bin); err == nil {
			return true
		}
	}
	return false
}

// pickFolder 弹各平台自带的选目录对话框；返回空字符串表示用户取消了
func pickFolder() (string, error) {
	switch runtime.GOOS {
	case "windows":
		script := `Add-Type -AssemblyName System.Windows.Forms
$d = New-Object System.Windows.Forms.FolderBrowserDialog
$d.Description = '选择游戏服务端根目录（就是有 mods 文件夹的那一层）'
$d.ShowNewFolderButton = $true
if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $d.SelectedPath }`
		cmd := exec.Command("powershell", "-NoProfile", "-STA", "-Command", script)
		out, err := cmd.Output()
		if err != nil {
			return "", fmt.Errorf("打开文件夹选择框失败：%w", err)
		}
		return strings.TrimSpace(string(out)), nil

	case "darwin":
		cmd := exec.Command("osascript", "-e", `POSIX path of (choose folder with prompt "选择游戏服务端根目录")`)
		out, err := cmd.Output()
		if err != nil {
			// 用户点取消时 osascript 也返回非 0，这里当作取消处理
			return "", nil
		}
		return strings.TrimSpace(string(out)), nil

	default:
		if p, err := exec.LookPath("zenity"); err == nil {
			cmd := exec.Command(p, "--file-selection", "--directory",
				"--title=选择游戏服务端根目录")
			out, err := cmd.Output()
			if err != nil {
				return "", nil
			}
			return strings.TrimSpace(string(out)), nil
		}
		if p, err := exec.LookPath("kdialog"); err == nil {
			cmd := exec.Command(p, "--getexistingdirectory", ".")
			out, err := cmd.Output()
			if err != nil {
				return "", nil
			}
			return strings.TrimSpace(string(out)), nil
		}
		return "", errors.New("这个系统没有可用的文件夹选择框，请直接在输入框里粘贴路径")
	}
}

// guessServerDir 猜一个起始目录：先看程序自己所在的目录像不像服务端，再退回当前目录
func guessServerDir() string {
	exe, err := os.Executable()
	if err == nil {
		exe, _ = filepath.Abs(exe)
		d := filepath.Dir(exe)
		for i := 0; i < 3; i++ {
			if looksLikeServerDir(d) {
				return d
			}
			parent := filepath.Dir(d)
			if parent == d {
				break
			}
			d = parent
		}
	}
	if wd, err := os.Getwd(); err == nil {
		return wd
	}
	return ""
}

func looksLikeServerDir(d string) bool {
	for _, name := range []string{"mods", "server.properties", "fabric-server-launch.jar", "eula.txt"} {
		if _, err := os.Stat(filepath.Join(d, name)); err == nil {
			return true
		}
	}
	return false
}

func dirSize(p string) int64 {
	var total int64
	_ = filepath.Walk(p, func(_ string, info os.FileInfo, err error) error {
		if err == nil && !info.IsDir() {
			total += info.Size()
		}
		return nil
	})
	return total
}

func humanSize(n int64) string {
	switch {
	case n > 1<<20:
		return fmt.Sprintf("%.1f MB", float64(n)/(1<<20))
	case n > 1<<10:
		return fmt.Sprintf("%.1f KB", float64(n)/(1<<10))
	default:
		return fmt.Sprintf("%d B", n)
	}
}

// 小工具：把命令输出整行收集起来（调试用，未在正式流程里使用）
func runLines(name string, args ...string) ([]string, error) {
	cmd := exec.Command(name, args...)
	var buf bytes.Buffer
	cmd.Stdout = &buf
	if err := cmd.Run(); err != nil {
		return nil, err
	}
	var out []string
	sc := bufio.NewScanner(&buf)
	for sc.Scan() {
		out = append(out, sc.Text())
	}
	return out, nil
}
