/* 本地部署版 API 适配层：对接本地 Node 服务（/api），提供页面所需的 auth / database 接口 */
(function () {
  'use strict';
  const TOKEN_KEY = 'team_hub_local_token';

  async function request(method, url, body) {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const token = localStorage.getItem(TOKEN_KEY);
    if (token) headers.Authorization = 'Bearer ' + token;

    let res;
    try {
      res = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    } catch (e) {
      return { data: null, error: { message: '无法连接本地服务，请确认服务端已启动', status: 0 } };
    }
    let payload = null;
    try { payload = await res.json(); } catch (e) { payload = null; }
    if (!res.ok) {
      if (res.status === 401 && url !== '/api/auth/login') localStorage.removeItem(TOKEN_KEY);
      return {
        data: null,
        error: { message: (payload && payload.error) || ('请求失败（HTTP ' + res.status + '）'), status: res.status }
      };
    }
    return { data: payload, error: null };
  }

  const auth = {
    async getSession() {
      if (!localStorage.getItem(TOKEN_KEY)) return { data: null, error: null };
      const r = await request('GET', '/api/auth/session');
      if (r.error) { localStorage.removeItem(TOKEN_KEY); return { data: null, error: null }; }
      return { data: { user: r.data.user }, error: null };
    },
    async signIn(creds) {
      const r = await request('POST', '/api/auth/login', { username: creds.username, password: creds.password });
      if (r.error) return { data: null, error: r.error };
      localStorage.setItem(TOKEN_KEY, r.data.token);
      return { data: { user: r.data.user }, error: null };
    },
    async signOut() {
      await request('POST', '/api/auth/logout');
      localStorage.removeItem(TOKEN_KEY);
      return { data: null, error: null };
    },
    async changePassword(oldPassword, newPassword) {
      return request('POST', '/api/auth/password', { oldPassword, newPassword });
    }
  };

  async function execute(s) {
    const base = '/api/tables/' + encodeURIComponent(s.table);
    let r;
    if (s.op === 'select') r = await request('GET', base);
    else if (s.op === 'insert') r = await request('POST', base, s.payload || {});
    else if (s.op === 'update') r = await request('PATCH', base + '/' + encodeURIComponent(s.id), s.payload || {});
    else r = await request('DELETE', base + '/' + encodeURIComponent(s.id));
    if (r.error) return { data: null, error: r.error };

    if (s.op === 'select') {
      const rows = Array.isArray(r.data) ? r.data : [];
      return { data: s.single ? (rows[0] || null) : rows, error: null };
    }
    const row = r.data;
    return { data: s.single ? row : (row ? [row] : []), error: null };
  }

  function from(table) {
    const state = { table, op: 'select', payload: null, id: null, single: false };
    const builder = {
      select() { return builder; },
      limit() { return builder; },
      single() { state.single = true; return builder; },
      eq(col, val) { if (col === 'id') state.id = val; return builder; },
      insert(row) { state.op = 'insert'; state.payload = row; return builder; },
      update(patch) { state.op = 'update'; state.payload = patch; return builder; },
      delete() { state.op = 'delete'; return builder; },
      then(onFulfilled, onRejected) { return execute(state).then(onFulfilled, onRejected); },
      catch(onRejected) { return builder.then(undefined, onRejected); },
      finally(fn) { return execute(state).finally(fn); }
    };
    return builder;
  }

  window.cloud = { auth, database: { from } };
})();
