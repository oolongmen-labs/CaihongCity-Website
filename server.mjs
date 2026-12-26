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
const BACKEND = new URL(arg('backend', process.env.BACKEND_URL || 'http://127.0.0.1:8890'));
const PORTAL_DIR = path.resolve(arg('portal-dir', process.env.PORTAL_DIR || path.join(ROOT, 'portal')));
const CHATROOM_DIR = path.resolve(arg('chatroom-dir', process.env.CHATROOM_DIR || path.join(ROOT, 'chatroom')));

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
  ['/', {dir: 'portal', file: 'lobby.html', inject: 'portal'}],
  ['/lobby', {dir: 'portal', file: 'lobby.html', inject: 'portal'}],
  ['/login', {dir: 'portal', file: 'login.html', inject: 'portal'}],
  ['/verify', {dir: 'portal', file: 'verify.html', inject: 'portal'}],
  ['/hero.jpg', {dir: 'portal', file: 'hero.jpg'}],
  ['/portal-api.js', {dir: 'portal', file: 'portal-api.js'}],
  ['/custom.css', {dir: 'portal', file: 'custom.css'}],
  ['/maps.css', {dir: 'portal', file: 'maps.css'}],
  ['/chat/', {dir: 'chatroom', file: 'index.html', inject: 'chat'}],
  ['/chat/index.html', {dir: 'chatroom', file: 'index.html', inject: 'chat'}],
  ['/chat/custom.css', {dir: 'chatroom', file: 'custom.css'}]
]);

const INJECT = {
  portal: '<link rel="stylesheet" href="/custom.css">',
  chat: '<link rel="stylesheet" href="/chat/custom.css">'
};

const isApi = (p) => p === '/api' || p.startsWith('/api/') || p === '/chat/api' || p.startsWith('/chat/api/');

/* ------------------------------ 静态文件 ----------------------------- */

function dirOf(name) {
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
    const body = JSON.stringify({
      ok: false,
      error: 'backend_unreachable',
      detail: `${err.code || err.message} @ ${BACKEND.origin}`,
      hint: '门户模组没起来，或 BACKEND_URL 指错了；页面本身仍然可用。'
    });
    res.writeHead(503, {
      'content-type': 'application/json; charset=utf-8',
      'content-length': Buffer.byteLength(body),
      'cache-control': 'no-store'
    });
    res.end(body);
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
      return proxy(req, res);
    }

    if (pathname === '/healthz') {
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
  console.log(`  后端：${BACKEND.origin}（/api/* 与 /chat/api/* 反代到这里）`);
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
