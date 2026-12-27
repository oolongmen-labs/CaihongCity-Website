#!/usr/bin/env node
/*
 * 彩虹市服务端官网 · Node.js 宿主
 *
 * 职责只有两件事：
 *   1. 把 portal/ 与 chatroom/ 里的页面按门户那套路径发出去（/、/login、/verify、/chat/ …）；
 *   2. 把 /api/* 与 /chat/api/* 原样反代给门模组（默认 http://127.0.0.1:8890），包括 SSE。
 *
 * 它不是第二个后端：账号、会话、聊天记录仍由模组持有，这里只是"网页端"的入口。
 * 零依赖，Node.js >= 18，`node server.mjs` 即可。
 */

import {createServer} from 'node:http';
import {request as httpRequest} from 'node:http';
import {request as httpsRequest} from 'node:https';
import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

/* ------------------------------- 配置 ------------------------------- */

function arg(name, fallback) {
  const i = process.argv.indexOf('--' + name);
  if (i !== -1 && process.argv[i + 1]) {
    return process.argv[i + 1];
  }
  const prefixed = process.argv.find((a) => a.startsWith('--' + name + '='));
  return prefixed ? prefixed.slice(name.length + 3) : fallback;
}

const PORT = Number(arg('port', process.env.PORT || 3000));
const HOST = arg('host', process.env.HOST || '0.0.0.0');
// --backend off 表示「只有网页端」：页面照发，所有接口回「没有配置登录功能」
const BACKEND_SPEC = arg('backend', process.env.BACKEND_URL || 'http://127.0.0.1:8890');
const BACKEND_OFF = /^(off|none|false|disabled|no)$/i.test(String(BACKEND_SPEC).trim());
const BACKEND = BACKEND_OFF ? null : new URL(BACKEND_SPEC);
const PORTAL_DIR = path.resolve(arg('portal-dir', process.env.PORTAL_DIR || path.join(ROOT, 'portal')));
const CHATROOM_DIR = path.resolve(arg('chatroom-dir', process.env.CHATROOM_DIR || path.join(ROOT, 'chatroom')));
// 只有网页端时「访客能不能发言」没法问模组，只能由服主在启动参数里声明：
// 开着时聊天页提示「只能以访客身份发言」，关着时提示「无法发言、只能看历史」
const OFFLINE_GUEST_SEND = /^(on|true|yes|1)$/i.test(String(arg('guest-send', process.env.GUEST_SEND || 'off')).trim());
const UI_DIR = path.join(ROOT, 'ui');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

/* ------------------------------- 路由 ------------------------------- */

// inject: 需要往 </head> 里插样式表链接（门户页插 /custom.css，聊天页插 /chat/custom.css）
const ROUTES = new Map([
  ['/', {dir: 'portal', file: 'lobby.html', inject: 'portal', ui: true}],
  ['/lobby', {dir: 'portal', file: 'lobby.html', inject: 'portal', ui: true}],
  ['/login', {dir: 'portal', file: 'login.html', inject: 'portal', ui: true}],
  ['/verify', {dir: 'portal', file: 'verify.html', inject: 'portal', ui: true}],
  ['/sessions', {dir: 'portal', file: 'sessions.html', inject: 'portal', ui: true}],
  ['/hero.jpg', {dir: 'portal', file: 'hero.jpg'}],
  ['/portal-api.js', {dir: 'portal', file: 'portal-api.js'}],
  ['/custom.css', {dir: 'portal', file: 'custom.css'}],
  ['/maps.css', {dir: 'portal', file: 'maps.css'}],
  ['/chat/', {dir: 'chatroom', file: 'index.html', inject: 'chat', ui: true}],
  ['/chat/index.html', {dir: 'chatroom', file: 'index.html', inject: 'chat', ui: true}],
  ['/chat/custom.css', {dir: 'chatroom', file: 'custom.css'}],
  ['/assets/cc-ui.js', {dir: 'ui', file: 'cc-ui.js'}]
]);

const INJECT = {
  portal: '<link rel="stylesheet" href="/custom.css">',
  chat: '<link rel="stylesheet" href="/chat/custom.css">'
};

// 这些页面用得上自制弹窗：登录页（没配后端时弹窗说明）、聊天页（同上 + 访客发言提示）
const UI_SCRIPT = '<script src="/assets/cc-ui.js"></script>';

const isApi = (p) => p === '/api' || p.startsWith('/api/') || p === '/chat/api' || p.startsWith('/chat/api/');

/* ------------------------------ 静态文件 ----------------------------- */

function dirOf(name) {
  if (name === 'ui') {
    return UI_DIR;
  }
  return name === 'portal' ? PORTAL_DIR : CHATROOM_DIR;
}

async function sendStatic(req, res, route) {
  const dir = dirOf(route.dir);
  const bundled = path.join(ROOT, route.dir);
  let file = path.join(dir, route.file);
  if (!file.startsWith(dir + path.sep)) {
    return sendText(res, 400, '路径不合法');
  }
  let info;
  try {
    info = await stat(file);
  } catch {
    // 自定义目录里没有（比如指向 config 的 pages/，不含 portal-api.js）：回退仓库自带那份
    if (dir !== bundled) {
      const fallback = path.join(bundled, route.file);
      try {
        info = await stat(fallback);
        file = fallback;
      } catch {
        info = undefined;
      }
    }
  }
  if (!info || !info.isFile()) {
    return sendText(res, 404, `页面文件不存在：${path.join(dir, route.file)}（自带副本也没有）\n用 --portal-dir / --chatroom-dir 指向存放页面的目录。`);
  }

  const ext = path.extname(file).toLowerCase();
  const type = TYPES[ext] || 'application/octet-stream';
  const isHtml = ext === '.html';

  const headers = {
    'content-type': type,
    'cache-control': isHtml || ext === '.css' || ext === '.js' ? 'no-store' : 'public, max-age=3600',
    'x-content-type-options': 'nosniff'
  };

  if (isHtml && route.inject) {
    let html = await readAll(file);
    const link = INJECT[route.inject];
    html = html.includes('</head>') ? html.replace('</head>', `  ${link}\n</head>`) : link + html;
    if (route.ui) {
      html = html.includes('</body>')
        ? html.replace('</body>', `  ${UI_SCRIPT}\n</body>`)
        : html + UI_SCRIPT;
    }
    headers['content-length'] = Buffer.byteLength(html);
    res.writeHead(200, headers);
    return req.method === 'HEAD' ? res.end() : res.end(html);
  }

  headers['content-length'] = info.size;
  res.writeHead(200, headers);
  if (req.method === 'HEAD') {
    return res.end();
  }
  createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

async function readAll(file) {
  const {readFile} = await import('node:fs/promises');
  return readFile(file, 'utf8');
}

function sendText(res, status, text) {
  const body = Buffer.from(text, 'utf8');
  res.writeHead(status, {
    'content-type': 'text/plain; charset=utf-8',
    'content-length': body.length,
    'cache-control': 'no-store'
  });
  res.end(body);
}

/* ------------------------------- 无后端 ----------------------------- */

/** 只有网页端（或后端没起来）时统一的 JSON 应答：code 供页面判断，error 直接给玩家看。 */
function noBackend(res, code, error, status = 503) {
  const body = JSON.stringify({
    ok: false,
    code,
    error,
    // 只有网页端时，聊天页按它决定提示哪种「不能发」的文案
    guestSend: OFFLINE_GUEST_SEND,
    hint: '网页端可以单独运行，但账号、会话、聊天记录都由模组端「彩虹市：网页接口」提供；'
      + '装好模组并让它监听 127.0.0.1:8890（或用 --backend 指向它）后刷新即可。'
  });
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-caihong-backend': BACKEND ? 'unreachable' : 'none'
  });
  res.end(body);
}

/** conn 层错误里哪些属于「后端根本没在那儿」。 */
const UNREACHABLE = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'ENETUNREACH', 'EAI_AGAIN', 'ECONNRESET']);

/* -------------------------------- 反代 ------------------------------ */

function proxy(req, res) {
  const target = BACKEND.pathname.replace(/\/+$/, '') + req.url;
  const headers = {...req.headers};
  delete headers.host;
  delete headers.connection;
  headers['x-forwarded-host'] = req.headers.host || '';
  headers['x-forwarded-proto'] = req.socket.encrypted ? 'https' : 'http';
  const ip = req.socket.remoteAddress;
  if (ip) {
    headers['x-forwarded-for'] = headers['x-forwarded-for'] ? `${headers['x-forwarded-for']}, ${ip}` : ip;
  }

  const secure = BACKEND.protocol === 'https:';
  const upstream = (secure ? httpsRequest : httpRequest)({
    protocol: BACKEND.protocol,
    hostname: BACKEND.hostname,
    port: BACKEND.port || (secure ? 443 : 80),
    method: req.method,
    path: target,
    headers
  });

  upstream.setTimeout(0); // SSE 是长连接，不要按空闲超时掐断

  upstream.on('response', (up) => {
    const out = {...up.headers};
    const sse = String(up.headers['content-type'] || '').includes('text/event-stream');
    if (sse) {
      out['x-accel-buffering'] = 'off'; // 让 nginx 别缓冲
      out['cache-control'] = 'no-store';
    }
    res.writeHead(up.statusCode || 502, out);
    up.pipe(res);
    up.on('error', () => res.destroy());
  });

  upstream.on('error', (err) => {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    console.error('反代失败', err.code || err.message, '@', BACKEND.origin);
    if (UNREACHABLE.has(err.code)) {
      // 配置了后端但没起来：玩家看到的是「登录服务没启动」，而不是一个裸 502
      return noBackend(res, 'backend_unreachable', '登录服务没有启动（模组端「彩虹市：网页接口」未运行）');
    }
    return noBackend(res, 'backend_error', '登录服务暂时不可用：' + (err.code || err.message));
  });

  req.pipe(upstream);
}

/* ------------------------------- 健康检查 --------------------------- */

async function probeBackend() {
  return new Promise((resolve) => {
    const secure = BACKEND.protocol === 'https:';
    const req = (secure ? httpsRequest : httpRequest)({
      protocol: BACKEND.protocol,
      hostname: BACKEND.hostname,
      port: BACKEND.port || (secure ? 443 : 80),
      method: 'GET',
      path: BACKEND.pathname.replace(/\/+$/, '') + '/api/state',
      headers: {accept: 'application/json'}
    }, (res) => {
      res.resume();
      resolve({ok: res.statusCode === 200, status: res.statusCode});
    });
    req.setTimeout(2000, () => req.destroy(new Error('timeout')));
    req.on('error', (err) => resolve({ok: false, error: err.code || err.message}));
    req.end();
  });
}

/* -------------------------------- 服务 ------------------------------ */

const server = createServer(async (req, res) => {
  const started = Date.now();
  const url = new URL(req.url, 'http://placeholder');
  const pathname = decodeURIComponent(url.pathname);

  res.on('finish', () => {
    const ms = Date.now() - started;
    console.log(`${new Date().toISOString()} ${req.method} ${pathname} → ${res.statusCode} ${ms}ms`);
  });

  try {
    if (isApi(pathname)) {
      if (!BACKEND) {
        return noBackend(res, 'no_backend', '没有配置登录功能');
      }
      return proxy(req, res);
    }

    if (pathname === '/healthz') {
      if (!BACKEND) {
        const body = JSON.stringify({
          ok: false,
          host: 'caihongcity-website',
          port: PORT,
          backend: 'none',
          code: 'no_backend',
          message: '没有配置登录功能（只有网页端）',
          portalDir: PORTAL_DIR,
          chatroomDir: CHATROOM_DIR
        }, null, 2);
        res.writeHead(200, {
          'content-type': 'application/json; charset=utf-8',
          'content-length': Buffer.byteLength(body),
          'cache-control': 'no-store'
        });
        return res.end(body);
      }
      const backend = await probeBackend();
      const body = JSON.stringify({
        ok: backend.ok,
        host: 'caihongcity-website',
        port: PORT,
        backend: BACKEND.origin,
        backendStatus: backend.status ?? backend.error ?? null,
        portalDir: PORTAL_DIR,
        chatroomDir: CHATROOM_DIR
      }, null, 2);
      res.writeHead(backend.ok ? 200 : 503, {
        'content-type': 'application/json; charset=utf-8',
        'content-length': Buffer.byteLength(body),
        'cache-control': 'no-store'
      });
      return res.end(body);
    }

    if (pathname === '/chat') {
      res.writeHead(301, {location: '/chat/' + url.search, 'content-length': 0});
      return res.end();
    }

    // /favicon.ico 不在仓库里，返回空 204 免得刷 404 日志
    if (pathname === '/favicon.ico') {
      res.writeHead(204, {'cache-control': 'public, max-age=86400'});
      return res.end();
    }

    const route = ROUTES.get(pathname);
    if (!route) {
      if (!BACKEND) {
        // 只有网页端：页面之外的路径（地图反代、子页面）本来就不存在
        return sendText(res, 404, `网页端独立运行：${pathname} 需要模组端「彩虹市：网页接口」才有`);
      }
      // 页面与接口之外的路径一律交给后端：/dynmap/、/squaremap/、/mtr/ 这类反代页面、
      // 以及以后模块自己注册的子页面，都不需要在这里登记
      return proxy(req, res);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('allow', 'GET, HEAD');
      return sendText(res, 405, '静态页面只接受 GET / HEAD');
    }
    return await sendStatic(req, res, route);
  } catch (err) {
    console.error('请求处理失败', req.method, pathname, err);
    if (!res.headersSent) {
      res.writeHead(500, {'content-type': 'text/plain; charset=utf-8'});
    }
    res.end('内部错误：' + (err?.message || err));
  }
});

server.headersTimeout = 65_000;
server.requestTimeout = 0; // 允许长连接（SSE 读流）

server.listen(PORT, HOST, () => {
  console.log('彩虹市服务端官网已启动');
  console.log(`  监听：http://${HOST}:${PORT}`);
  console.log(BACKEND
    ? `  后端：${BACKEND.origin}（/api/* 与 /chat/api/* 反代到这里）`
    : '  后端：未配置（只有网页端：页面照发，登录/聊天接口一律回「没有配置登录功能」）');
  console.log(`  页面：${PORTAL_DIR}`);
  console.log(`  聊天：${CHATROOM_DIR}`);
  console.log(`  健康：http://${HOST}:${PORT}/healthz`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log(`收到 ${signal}，关闭中…`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
