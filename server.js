#!/usr/bin/env node
/*
 * 团队管理系统 · 本地部署服务端
 * 零外部依赖：静态资源托管 + 本地账号登录 + 表数据 REST 接口 + JSON 文件持久化
 *
 * 启动：node server.js
 * 账号：node server.js --add-user <用户名> <密码> [显示名]
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT) || 8080;
const MAX_BODY = (Number(process.env.MAX_BODY_MB) || 20) * 1024 * 1024;
const SESSION_TTL_MS = (Number(process.env.SESSION_TTL_HOURS) || 168) * 3600 * 1000;
const TABLES = ['depts', 'businesses', 'collaborations', 'goals', 'risks', 'affairs', 'affair_likes', 'culture', 'settings'];
const PROTECTED_FIELDS = new Set(['id', 'owner_id', 'created_at']);
const MIN_PASSWORD_LEN = 6;

/* ---------------- 存储层 ---------------- */

function nowIso() { return new Date().toISOString(); }

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function emptyStore() {
  const tables = {};
  TABLES.forEach((t) => { tables[t] = []; });
  return { version: 1, users: [], sessions: {}, tables, counters: {} };
}

let store = emptyStore();
let storeMtimeMs = 0;

function normalizeStore(raw) {
  const s = emptyStore();
  if (!raw || typeof raw !== 'object') return s;
  if (Array.isArray(raw.users)) s.users = raw.users;
  if (raw.sessions && typeof raw.sessions === 'object') s.sessions = raw.sessions;
  if (raw.tables && typeof raw.tables === 'object') {
    TABLES.forEach((t) => { if (Array.isArray(raw.tables[t])) s.tables[t] = raw.tables[t]; });
  }
  if (raw.counters && typeof raw.counters === 'object') s.counters = raw.counters;
  return s;
}

function loadStore() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) {
    store = emptyStore();
    saveStore();
    return;
  }
  try {
    store = normalizeStore(JSON.parse(fs.readFileSync(DB_FILE, 'utf8')));
    storeMtimeMs = fs.statSync(DB_FILE).mtimeMs;
  } catch (err) {
    const backup = DB_FILE + '.broken-' + Date.now();
    try { fs.copyFileSync(DB_FILE, backup); } catch (e) { /* ignore */ }
    console.error(`[warn] 数据文件解析失败，已备份到 ${backup} 并重新初始化：${err.message}`);
    store = emptyStore();
    saveStore();
  }
}

function saveStore() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2));
  fs.renameSync(tmp, DB_FILE);
  storeMtimeMs = fs.statSync(DB_FILE).mtimeMs;
}

/* 服务运行期间通过命令行（--add-user / --reset-password）修改了数据文件时，自动重新加载，避免内存数据覆盖磁盘改动 */
function refreshStoreIfChanged() {
  try {
    const st = fs.statSync(DB_FILE);
    if (st.mtimeMs !== storeMtimeMs) {
      loadStore();
      return true;
    }
  } catch (e) { /* 文件暂不可用时沿用内存数据 */ }
  return false;
}

/* ---------------- 账号与会话 ---------------- */

function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), String(salt), 32).toString('hex');
}

function verifyPassword(user, password) {
  const expected = Buffer.from(String(user.password_hash || ''), 'hex');
  const actual = Buffer.from(hashPassword(password, user.salt), 'hex');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function createUser(username, password, name, role) {
  const salt = crypto.randomBytes(16).toString('hex');
  return {
    id: crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex'),
    username: String(username),
    name: String(name || username),
    role: role || 'admin',
    salt,
    password_hash: hashPassword(password, salt),
    created_at: nowIso()
  };
}

function publicUser(u) {
  return { id: u.id, username: u.username, name: u.name, role: u.role };
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  store.sessions[token] = { user_id: userId, expires_at: Date.now() + SESSION_TTL_MS };
  return token;
}

function getBearerToken(req) {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers['authorization'] || '');
  return m ? m[1].trim() : '';
}

function getSessionUser(req) {
  const token = getBearerToken(req);
  if (!token) return null;
  const sess = store.sessions[token];
  if (!sess) return null;
  if (sess.expires_at < Date.now()) {
    delete store.sessions[token];
    saveStore();
    return null;
  }
  const user = store.users.find((u) => u.id === sess.user_id);
  if (!user) {
    delete store.sessions[token];
    saveStore();
    return null;
  }
  return { token, user };
}

function pruneSessions() {
  const now = Date.now();
  let changed = false;
  Object.keys(store.sessions).forEach((k) => {
    if (!store.sessions[k] || store.sessions[k].expires_at < now) { delete store.sessions[k]; changed = true; }
  });
  if (changed) saveStore();
}

/* ---------------- 表数据操作（按账号隔离） ---------------- */

function ownedRows(table, userId) {
  return store.tables[table].filter((r) => r.owner_id === userId);
}

function insertRow(table, userId, body) {
  const rows = store.tables[table];
  const row = {};
  Object.keys(body || {}).forEach((k) => {
    if (!PROTECTED_FIELDS.has(k)) row[k] = body[k];
  });
  const mine = ownedRows(table, userId);
  let id = Number(body && body.id);
  if (!Number.isInteger(id) || id <= 0 || mine.some((r) => Number(r.id) === id)) id = null;
  if (id == null) {
    const maxRow = mine.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0);
    id = maxRow + 1;
  }
  row.id = id;
  row.owner_id = userId;
  row.created_at = nowIso();
  rows.push(row);
  saveStore();
  return row;
}

function updateRow(table, userId, id, body) {
  const row = store.tables[table].find((r) => r.owner_id === userId && Number(r.id) === Number(id));
  if (!row) return null;
  Object.keys(body || {}).forEach((k) => {
    if (!PROTECTED_FIELDS.has(k)) row[k] = body[k];
  });
  saveStore();
  return row;
}

function deleteRow(table, userId, id) {
  const rows = store.tables[table];
  const idx = rows.findIndex((r) => r.owner_id === userId && Number(r.id) === Number(id));
  if (idx < 0) return null;
  const removed = rows.splice(idx, 1)[0];
  saveStore();
  return removed;
}

/* ---------------- HTTP 工具 ---------------- */

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(body);
}

function sendError(res, status, message) {
  sendJson(res, status, { error: message });
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooBig = false;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { tooBig = true; return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (tooBig) return reject(httpError(413, `请求体过大（上限 ${Math.round(MAX_BODY / 1048576)} MB）`));
      if (!chunks.length) return resolve({});
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return reject(httpError(400, '请求体必须是 JSON 对象'));
        }
        resolve(parsed);
      } catch (e) {
        reject(httpError(400, '请求体不是合法的 JSON'));
      }
    });
    req.on('error', () => reject(httpError(400, '请求读取失败')));
  });
}

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/* ---------------- API ---------------- */

async function handleApi(req, res, url) {
  const method = req.method || 'GET';
  const seg = url.pathname.split('/').filter(Boolean); // ['api', ...]
  refreshStoreIfChanged();

  if (seg[1] === 'health' && method === 'GET') {
    return sendJson(res, 200, { ok: true, service: 'team-hub-local', time: nowIso() });
  }

  /* 登录 / 会话 */
  if (seg[1] === 'auth' && seg[2] === 'login' && method === 'POST') {
    const body = await readJsonBody(req);
    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    const user = store.users.find((u) => u.username === username);
    if (!user || !verifyPassword(user, password)) return sendError(res, 401, '用户名或密码错误');
    const token = createSession(user.id);
    saveStore();
    return sendJson(res, 200, { token, user: publicUser(user) });
  }

  if (seg[1] === 'auth' && seg[2] === 'logout' && method === 'POST') {
    const token = getBearerToken(req);
    if (token && store.sessions[token]) {
      delete store.sessions[token];
      saveStore();
    }
    return sendJson(res, 200, { ok: true });
  }

  const ctx = getSessionUser(req);
  if (seg[1] === 'auth' && seg[2] === 'session' && method === 'GET') {
    if (!ctx) return sendError(res, 401, '未登录或登录已过期，请重新登录');
    return sendJson(res, 200, { user: publicUser(ctx.user) });
  }

  if (!ctx) return sendError(res, 401, '未登录或登录已过期，请重新登录');

  if (seg[1] === 'auth' && seg[2] === 'password' && method === 'POST') {
    const body = await readJsonBody(req);
    const oldPassword = String(body.oldPassword || '');
    const newPassword = String(body.newPassword || '');
    if (!verifyPassword(ctx.user, oldPassword)) return sendError(res, 400, '当前密码不正确');
    if (newPassword.length < MIN_PASSWORD_LEN) return sendError(res, 400, `新密码至少 ${MIN_PASSWORD_LEN} 位`);
    ctx.user.salt = crypto.randomBytes(16).toString('hex');
    ctx.user.password_hash = hashPassword(newPassword, ctx.user.salt);
    // 其他设备上的会话失效，仅保留当前会话
    Object.keys(store.sessions).forEach((token) => {
      if (token !== ctx.token && store.sessions[token] && store.sessions[token].user_id === ctx.user.id) delete store.sessions[token];
    });
    saveStore();
    return sendJson(res, 200, { ok: true });
  }

  /* 表数据 */
  if (seg[1] === 'tables') {
    const table = seg[2];
    if (!TABLES.includes(table)) return sendError(res, 404, '数据表不存在');
    const userId = ctx.user.id;

    if (seg.length === 3 && method === 'GET') {
      const rows = ownedRows(table, userId).slice().sort((a, b) => Number(a.id) - Number(b.id));
      return sendJson(res, 200, rows);
    }
    if (seg.length === 3 && method === 'POST') {
      const body = await readJsonBody(req);
      return sendJson(res, 200, insertRow(table, userId, body));
    }
    if (seg.length === 4 && method === 'PATCH') {
      const body = await readJsonBody(req);
      const row = updateRow(table, userId, seg[3], body);
      if (!row) return sendError(res, 404, '记录不存在或无权操作');
      return sendJson(res, 200, row);
    }
    if (seg.length === 4 && method === 'DELETE') {
      const row = deleteRow(table, userId, seg[3]);
      if (!row) return sendError(res, 404, '记录不存在或无权操作');
      return sendJson(res, 200, row);
    }
    return sendError(res, 405, '不支持的请求方法');
  }

  return sendError(res, 404, '接口不存在');
}

/* ---------------- 静态资源 ---------------- */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8'
};

function serveStatic(req, res, pathname) {
  const method = req.method || 'GET';
  if (method !== 'GET' && method !== 'HEAD') return sendError(res, 405, '方法不允许');

  let rel;
  try { rel = decodeURIComponent(pathname); } catch (e) { return sendError(res, 400, '无效的路径'); }

  const safeRel = path.posix.normalize(rel).replace(/^\/+/, '');
  let target = path.join(PUBLIC_DIR, safeRel);
  if (target !== PUBLIC_DIR && !target.startsWith(PUBLIC_DIR + path.sep)) return sendError(res, 403, '禁止访问');

  let stat = null;
  try { stat = fs.statSync(target); } catch (e) { stat = null; }
  if (stat && stat.isDirectory()) {
    target = path.join(target, 'index.html');
    try { stat = fs.statSync(target); } catch (e) { stat = null; }
  }
  if (!stat || !stat.isFile()) {
    // 前端为单页应用，未命中的非 API 路径回退到 index.html
    target = path.join(PUBLIC_DIR, 'index.html');
    try { stat = fs.statSync(target); } catch (e) { return sendError(res, 404, '资源不存在'); }
  }

  const ext = path.extname(target).toLowerCase();
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'same-origin'
  };
  res.writeHead(200, headers);
  if (method === 'HEAD') return res.end();
  fs.createReadStream(target).on('error', () => res.end()).pipe(res);
}

/* ---------------- 服务启动 ---------------- */

function printHelp() {
  console.log([
    '团队管理系统 · 本地部署服务端',
    '',
    '用法：',
    '  node server.js                                   启动服务（默认端口 8080）',
    '  node server.js --add-user <用户名> <密码> [姓名]   新增一个登录账号',
    '  node server.js --reset-password <用户名> <密码>    重置指定账号的密码',
    '  node server.js --list-users                      查看已有账号',
    '',
    '环境变量：',
    '  PORT                  监听端口，默认 8080',
    '  HOST                  监听地址，默认 0.0.0.0',
    '  DATA_DIR              数据目录，默认 ./data',
    '  ADMIN_USER            首次启动创建的默认管理员用户名，默认 admin',
    '  ADMIN_PASSWORD        默认管理员密码，默认 admin123',
    '  SESSION_TTL_HOURS     登录有效期（小时），默认 168（7 天）',
    '  MAX_BODY_MB           单次请求体上限（MB），默认 20'
  ].join('\n'));
}

function ensureAdmin() {
  if (store.users.length) return;
  const username = process.env.ADMIN_USER || 'admin';
  const password = process.env.ADMIN_PASSWORD || 'admin123';
  const name = process.env.ADMIN_NAME || '系统管理员';
  store.users.push(createUser(username, password, name));
  saveStore();
  console.log(`[init] 已创建默认账号：${username} / ${password}`);
  if (password === 'admin123') console.log('[init] 默认密码仅用于首次体验，请登录后点击右上角用户名修改密码。');
}

function lanAddresses() {
  const list = [];
  const nets = os.networkInterfaces();
  Object.keys(nets).forEach((name) => {
    (nets[name] || []).forEach((n) => {
      if (n && n.family === 'IPv4' && !n.internal) list.push(n.address);
    });
  });
  return list;
}

function startServer() {
  const server = http.createServer(async (req, res) => {
    const started = Date.now();
    let url;
    try {
      url = new URL(req.url || '/', 'http://localhost');
    } catch (e) {
      return sendError(res, 400, '无效的请求地址');
    }
    res.on('finish', () => {
      if (url.pathname.startsWith('/api/')) {
        const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
        console.log(`[${time}] ${req.method} ${url.pathname} -> ${res.statusCode} (${Date.now() - started}ms)`);
      }
    });
    try {
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        await handleApi(req, res, url);
      } else {
        serveStatic(req, res, url.pathname);
      }
    } catch (err) {
      const status = err && err.status ? err.status : 500;
      if (status >= 500) console.error('[error]', err);
      if (!res.headersSent) sendError(res, status, status >= 500 ? '服务器内部错误' : err.message);
      else res.end();
    }
  });

  server.on('error', (err) => {
    if (err && err.code === 'EADDRINUSE') {
      console.error(`[error] 端口 ${PORT} 已被占用，请更换端口，例如：PORT=8090 node server.js`);
    } else if (err && err.code === 'EACCES') {
      console.error(`[error] 没有权限监听端口 ${PORT}，请换用 1024 以上端口`);
    } else {
      console.error('[error] 服务启动失败：', err);
    }
    process.exit(1);
  });

  server.listen(PORT, HOST, () => {
    console.log('==============================================');
    console.log(' 团队管理系统 · 本地部署版 已启动');
    console.log(` 本机访问   http://localhost:${PORT}`);
    lanAddresses().forEach((ip) => console.log(` 局域网访问 http://${ip}:${PORT}`));
    console.log(` 数据文件   ${DB_FILE}`);
    console.log(` 已注册账号 ${store.users.length} 个`);
    console.log('==============================================');
  });

  const shutdown = () => {
    console.log('\n正在关闭服务…');
    server.close(() => {
      try { saveStore(); } catch (e) { /* ignore */ }
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 1500).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

function main() {
  loadStore();
  const args = process.argv.slice(2);

  if (args.length) {
    const cmd = args[0];
    if (cmd === '--help' || cmd === '-h') { printHelp(); return; }
    if (cmd === '--add-user') {
      const [, username, password, name] = args;
      if (!username || !password) {
        console.error('用法：node server.js --add-user <用户名> <密码> [显示名]');
        process.exit(1);
      }
      if (store.users.some((u) => u.username === username)) {
        console.error('用户已存在：' + username);
        process.exit(1);
      }
      if (String(password).length < MIN_PASSWORD_LEN) {
        console.error(`密码至少 ${MIN_PASSWORD_LEN} 位`);
        process.exit(1);
      }
      store.users.push(createUser(username, password, name || username));
      saveStore();
      console.log('已创建用户：' + username + (name ? '（' + name + '）' : ''));
      return;
    }
    if (cmd === '--reset-password') {
      const [, username, password] = args;
      if (!username || !password) {
        console.error('用法：node server.js --reset-password <用户名> <密码>');
        process.exit(1);
      }
      const user = store.users.find((u) => u.username === username);
      if (!user) { console.error('用户不存在：' + username); process.exit(1); }
      if (String(password).length < MIN_PASSWORD_LEN) { console.error(`密码至少 ${MIN_PASSWORD_LEN} 位`); process.exit(1); }
      user.salt = crypto.randomBytes(16).toString('hex');
      user.password_hash = hashPassword(password, user.salt);
      Object.keys(store.sessions).forEach((t) => {
        if (store.sessions[t] && store.sessions[t].user_id === user.id) delete store.sessions[t];
      });
      saveStore();
      console.log('已重置密码：' + username + '（该账号已登录的会话全部失效）');
      return;
    }
    if (cmd === '--list-users') {
      if (!store.users.length) { console.log('暂无账号'); return; }
      store.users.forEach((u) => console.log(`${u.username}\t${u.name}\t${u.created_at}`));
      return;
    }
    console.error('未知参数：' + args.join(' '));
    printHelp();
    process.exit(1);
  }

  ensureAdmin();
  pruneSessions();
  startServer();
}

main();
