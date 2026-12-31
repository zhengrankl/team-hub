/* 团队管理系统 · 本地部署版 — 应用主逻辑（数据经 local-api.js 读写本地服务端） */
(function () {
  'use strict';

  const STORE_KEY = 'team_hub_db_v1';
  const NAV = [
    { route: 'dashboard', label: '首页驾驶舱', num: '◆', group: '总览' },
    { route: 'org', label: '组织定位', num: '1', group: '组织与协同' },
    { route: 'collab', label: '业务范围与协同', num: '2', group: '组织与协同' },
    { route: 'risks', label: '项目 TopN 风险', num: '3', group: '目标与执行' },
    { route: 'affairs', label: '公共事务', num: '5', group: '目标与执行' },
    { route: 'plans', label: '年度工作规划', num: '6', group: '目标与执行' },
    { route: 'culture', label: '组织氛围', num: '4', group: '文化与荣誉' }
  ];
  const RISK_LEVEL = { '高': 3, '中': 2, '低': 1 };
  const COLLAB_TYPE = ['上下游', '共享支撑', '联合项目'];
  const CULTURE_KINDS = ['团队风采', '荣誉榜', '团建活动总结'];
  const AFFAIR_CATS = ['行政', 'IT', '财务', '人力', '安全', '文化'];

  const $ = (s) => document.querySelector(s);
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const num = (v) => { const n = Number(v); return isFinite(n) ? n : 0; };

  const TABLES = ['depts', 'businesses', 'collaborations', 'goals', 'risks', 'affairs', 'affair_likes', 'culture'];
  let db = clone(window.SEED_DB);
  let lastSnapshot = null;
  let settingsRowId = null;
  let cloudSession = null;
  let saving = false;
  let pendingSave = false;
  let route = 'dashboard';
  let cultureTab = '团队风采';
  let affairsView = 'byAffair';
  let likeStatsYear = null;
  let likeStatsQuarter = 'all';
  let expandedLikes = new Set();
  let collabFilter = '全部';
  let collabSelected = null;
  let selectedDeptId = null;
  let collapsedDepts = new Set();
  let modalSubmit = null;

  function emptyDb() {
    const o = { currentDeptId: 1, year: 2026, topN: 5 };
    TABLES.forEach((t) => { o[t] = []; });
    return o;
  }
  function cleanRow(r) { const o = Object.assign({}, r); delete o.owner_id; delete o.created_at; return o; }
  function setSync(text, isError) {
    const el = $('#syncBadge');
    if (!el) return;
    el.textContent = text;
    el.className = 'badge ' + (isError ? 'badge-red' : 'badge-green');
  }
  async function runOp(o) {
    let res;
    if (o.t === 'settings') {
      if (!settingsRowId) {
        res = await cloud.database.from('settings').insert(o.row).select('id').single();
        if (res.error) throw res.error;
        settingsRowId = res.data && res.data.id;
      } else {
        res = await cloud.database.from('settings').update(o.row).eq('id', settingsRowId).select();
        if (res.error) throw res.error;
        if (!res.data || !res.data.length) throw new Error('设置保存被权限策略拒绝');
      }
      return;
    }
    if (o.op === 'insert') res = await cloud.database.from(o.t).insert(o.row).select();
    else if (o.op === 'update') {
      const patch = Object.assign({}, o.row);
      delete patch.id;
      delete patch.owner_id;
      delete patch.created_at;
      res = await cloud.database.from(o.t).update(patch).eq('id', o.id).select();
    }
    else res = await cloud.database.from(o.t).delete().eq('id', o.id).select();
    if (res.error) throw res.error;
    if (o.op !== 'delete' && (!res.data || !res.data.length)) throw new Error('写入被权限策略拒绝');
  }
  async function save() {
    if (!cloudSession) return;
    if (saving) { pendingSave = true; return; }
    saving = true;
    setSync('保存中…');
    try {
      const cur = clone(db);
      const prev = lastSnapshot || emptyDb();
      const ops = [];
      TABLES.forEach((t) => {
        const pm = new Map(prev[t].map((r) => [Number(r.id), r]));
        const cm = new Map(cur[t].map((r) => [Number(r.id), r]));
        cm.forEach((row, id) => {
          const old = pm.get(id);
          if (!old) ops.push({ t, op: 'insert', row });
          else if (JSON.stringify(old) !== JSON.stringify(row)) ops.push({ t, op: 'update', id, row });
        });
        pm.forEach((_, id) => { if (!cm.has(id)) ops.push({ t, op: 'delete', id }); });
      });
      const sp = { current_dept_id: Number(cur.currentDeptId), year: Number(cur.year), top_n: Number(cur.topN) };
      const prevSnap = lastSnapshot ? { current_dept_id: Number(lastSnapshot.currentDeptId), year: Number(lastSnapshot.year), top_n: Number(lastSnapshot.topN) } : null;
      if (!settingsRowId || JSON.stringify(sp) !== JSON.stringify(prevSnap)) ops.push({ t: 'settings', op: 'upsert', row: sp });
      const bizOps = ops.filter((o) => o.t !== 'settings');
      const settingsOps = ops.filter((o) => o.t === 'settings');
      await Promise.all(bizOps.map((o) => runOp(o)));
      for (const o of settingsOps) await runOp(o);
      lastSnapshot = cur;
      setSync('已保存');
    } catch (err) {
      setSync('保存失败', true);
      toast('保存失败：' + (err && err.message ? err.message : '请重试'), true);
    } finally {
      saving = false;
      if (pendingSave) { pendingSave = false; save(); }
    }
  }
  async function loadFromCloud() {
    const results = await Promise.all(TABLES.map((t) => cloud.database.from(t).select('*')));
    const setRes = await cloud.database.from('settings').select('*').limit(1);
    if (setRes.error) throw setRes.error;
    const s = (setRes.data || [])[0];
    settingsRowId = s ? s.id : null;
    const loaded = emptyDb();
    results.forEach((r, i) => {
      if (r.error) throw r.error;
      loaded[TABLES[i]] = (r.data || []).map(cleanRow);
    });
    if (s) {
      loaded.currentDeptId = Number(s.current_dept_id) || 1;
      loaded.year = Number(s.year) || 2026;
      loaded.topN = Number(s.top_n) || 5;
    }
    if (!loaded.depts.length) {
      db = clone(window.SEED_DB);
      lastSnapshot = null;
      await save();
      return;
    }
    db = loaded;
    lastSnapshot = clone(db);
  }
  function nextId(table) {
    const rows = db[table] || [];
    return rows.reduce((m, r) => Math.max(m, num(r.id)), 0) + 1;
  }
  function dept(id) { return db.depts.find((d) => d.id === Number(id)) || null; }
  function deptName(id) { const d = dept(id); return d ? d.name : '—'; }
  function orgType(d) { return d && d.org_type === '团队' ? '团队' : '部门'; }
  function isTeam(d) { return orgType(d) === '团队'; }
  function deptPath(id) {
    const chain = []; let cur = dept(id); let guard = 0;
    while (cur && guard++ < 20) { chain.unshift(cur); cur = cur.parent_id ? dept(cur.parent_id) : null; }
    return chain;
  }
  function goal(id) { return db.goals.find((g) => g.id === Number(id)) || null; }
  function goalTitle(id) { const g = goal(id); return g ? g.title : '—'; }
  /* ---------- 点赞辅助 ---------- */
  function quarterOf(dateStr) {
    const m = /^(\d{4})-(\d{2})/.exec(String(dateStr || ''));
    if (!m) return 'Q' + (Math.floor(new Date().getMonth() / 3) + 1);
    return 'Q' + (Math.floor((Number(m[2]) - 1) / 3) + 1);
  }
  function yearOf(dateStr) {
    const m = /^(\d{4})/.exec(String(dateStr || ''));
    return m ? Number(m[1]) : new Date().getFullYear();
  }
  function likeQuarter(l) { return l.quarter || quarterOf(l.date); }
  function likeYear(l) { return Number(l.year || yearOf(l.date)); }
  function currentUserName() {
    const u = (cloudSession && cloudSession.user) || {};
    return String(u.name || u.username || u.email || '');
  }
  function likesOf(affairId) { return (db.affair_likes || []).filter((l) => Number(l.affair_id) === Number(affairId)); }
  function likeCount(affairId) { return likesOf(affairId).length; }
  function isOverdue(r) { return r.status !== '已关闭' && r.due && r.due < today(); }
  function riskScore(r) {
    const base = (RISK_LEVEL[r.level] || 1) * num(r.impact);
    const overdue = isOverdue(r) ? Math.min(20, Math.ceil((new Date(today()) - new Date(r.due)) / 86400000) * 0.8) : 0;
    return base + overdue;
  }
  function openRisks() { return db.risks.filter((r) => r.status !== '已关闭').sort((a, b) => riskScore(b) - riskScore(a)); }
  function effectiveGoalProgress(g) {
    if (g.mode !== 'auto') return Math.min(100, Math.max(0, num(g.progress)));
    const affairs = db.affairs.filter((a) => Number(a.goal_id) === Number(g.id));
    const risks = db.risks.filter((r) => Number(r.goal_id) === Number(g.id));
    const parts = [];
    if (affairs.length) parts.push({ w: 0.7, v: affairs.reduce((s, a) => s + num(a.progress), 0) / affairs.length });
    if (risks.length) {
      const credit = { '待处理': 0, '处理中': 50, '已关闭': 100 };
      parts.push({ w: 0.3, v: risks.reduce((s, r) => s + (credit[r.status] != null ? credit[r.status] : 0), 0) / risks.length });
    }
    if (!parts.length) return Math.min(100, Math.max(0, num(g.progress)));
    const wsum = parts.reduce((s, p) => s + p.w, 0);
    return Math.round(parts.reduce((s, p) => s + p.v * p.w, 0) / wsum);
  }
  function yearGoals() { return db.goals.filter((g) => Number(g.year) === Number(db.year)); }
  function overallRate() {
    const gs = yearGoals();
    const tw = gs.reduce((s, g) => s + num(g.weight), 0);
    if (!tw) return 0;
    return Math.round(gs.reduce((s, g) => s + effectiveGoalProgress(g) * num(g.weight), 0) / tw);
  }
  function toast(msg, error) {
    const el = $('#toast'); el.textContent = msg; el.className = 'toast show' + (error ? ' error' : '');
    clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove('show'), 2800);
  }
  function bar(p, cls) {
    const v = Math.min(100, Math.max(0, Math.round(num(p))));
    return `<div class="progress-row"><div class="progress"><i class="${cls || (v >= 85 ? 'good' : v < 60 ? 'warn' : '')}" style="width:${v}%"></i></div><span>${v}%</span></div>`;
  }

  /* ---------- Navigation & Shell ---------- */
  function renderNav() {
    let html = '', lastGroup = '';
    NAV.forEach((n) => {
      if (n.group !== lastGroup) { html += `<div class="nav-group">${n.group}</div>`; lastGroup = n.group; }
      html += `<button class="nav-item ${route === n.route ? 'active' : ''}" data-act="nav" data-route="${n.route}"><span class="nav-num">${n.num}</span>${n.label}</button>`;
    });
    $('#nav').innerHTML = html;
    $('#pageTitle').textContent = (NAV.find((n) => n.route === route) || {}).label || '团队管理系统';
    $('#deptSelect').innerHTML = deptPath(db.currentDeptId).map((d) => `<option value="${d.id}">${esc(d.name)}</option>`).join('');
    $('#deptSelect').value = db.currentDeptId;
    $('#yearSelect').innerHTML = [2025, 2026, 2027].map((y) => `<option value="${y}">${y} 年度</option>`).join('');
    $('#yearSelect').value = db.year;
  }
  function render() {
    renderNav();
    const map = { dashboard: viewDashboard, org: viewOrg, collab: viewCollab, risks: viewRisks, affairs: viewAffairs, plans: viewPlans, culture: viewCulture };
    $('#content').innerHTML = (map[route] || viewDashboard)();
  }

  /* ---------- 首页驾驶舱 ---------- */
  function viewDashboard() {
    const top = openRisks().slice(0, num(db.topN) || 5);
    const high = top.filter((r) => r.level === '高').length;
    const collabCount = db.collaborations.filter((c) => Number(c.from_dept_id) === Number(db.currentDeptId) || Number(c.to_dept_id) === Number(db.currentDeptId)).length;
    const affAvg = db.affairs.length ? Math.round(db.affairs.reduce((s, a) => s + num(a.progress), 0) / db.affairs.length) : 0;
    const honors = db.culture.filter((c) => c.kind === '荣誉榜').length;
    const gs = yearGoals();
    return `
      <div class="grid grid-4">
        <div class="kpi accent"><div class="kpi-label">年度目标整体达成率</div><div class="kpi-value">${overallRate()}%</div><div class="kpi-sub">${db.year} 年 · ${gs.length} 项目标加权</div></div>
        <div class="kpi red"><div class="kpi-label">Top${num(db.topN) || 5} 高风险/问题</div><div class="kpi-value">${high} <span style="font-size:14px;font-weight:600">/ ${top.length}</span></div><div class="kpi-sub">其中逾期 ${openRisks().filter(isOverdue).length} 项</div></div>
        <div class="kpi green"><div class="kpi-label">公共事务平均进度</div><div class="kpi-value">${affAvg}%</div><div class="kpi-sub">${db.affairs.length} 项事务 · ${new Set(db.affairs.map(a=>a.owner)).size} 位责任人</div></div>
        <div class="kpi amber"><div class="kpi-label">组织与协同</div><div class="kpi-value">${db.depts.length} <span style="font-size:14px;font-weight:600">部门</span></div><div class="kpi-sub">${collabCount} 条协同关系 · ${honors} 项荣誉</div></div>
      </div>
      <div class="grid grid-2">
        <div class="card">
          <div class="card-head"><h3 class="card-title">项目 Top${num(db.topN) || 5} 风险与问题</h3><button class="btn btn-xs" data-act="nav" data-route="risks">查看全部 →</button></div>
          ${top.length ? top.slice(0, 5).map((r) => `
            <div class="link-item"><div><b>${esc(r.title)}</b><div class="risk-meta">${esc(r.project)} · 责任人 ${esc(r.owner)} · ${isOverdue(r) ? '<span class="overdue">已逾期 ' + esc(r.due) + '</span>' : '计划 ' + esc(r.due)}</div></div>
            <span class="badge ${r.level === '高' ? 'badge-red' : r.level === '中' ? 'badge-amber' : 'badge-gray'}">${esc(r.level)}</span></div>`).join('') : '<div class="empty">暂无未关闭风险</div>'}
        </div>
        <div class="card">
          <div class="card-head"><h3 class="card-title">年度目标达成情况</h3><button class="btn btn-xs" data-act="nav" data-route="plans">查看规划 →</button></div>
          ${gs.length ? gs.map((g) => `<div style="margin-bottom:12px"><div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:5px"><span style="font-weight:600;font-size:13px">${esc(g.title)}</span><small style="color:var(--muted)">${esc(g.owner)} · ${num(g.weight)}%</small></div>${bar(effectiveGoalProgress(g))}</div>`).join('') : '<div class="empty">暂无年度目标</div>'}
        </div>
      </div>
      <div class="grid grid-2">
        <div class="card">
          <div class="card-head"><h3 class="card-title">组织定位与业务协同</h3><button class="btn btn-xs" data-act="nav" data-route="collab">关系示意图 →</button></div>
          <div class="kv-list">
            <div class="kv"><div class="kv-label">当前部门</div><div class="kv-val">${esc(deptName(db.currentDeptId))}</div></div>
            <div class="kv"><div class="kv-label">部门负责人</div><div class="kv-val">${esc((dept(db.currentDeptId) || {}).leader || '—')}</div></div>
            <div class="kv"><div class="kv-label">部门定位</div><div class="kv-val">${esc((dept(db.currentDeptId) || {}).position || '—')}</div></div>
            <div class="kv"><div class="kv-label">业务范围条目</div><div class="kv-val">${db.businesses.length} 项</div></div>
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h3 class="card-title">组织氛围 · 最新动态</h3><button class="btn btn-xs" data-act="nav" data-route="culture">进入氛围墙 →</button></div>
          ${db.culture.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 4).map((c) => `
            <div class="link-item"><div><b>${esc(c.title)}</b><div class="risk-meta">${esc(c.kind)} · ${esc(c.date)} · ${esc(c.author)}</div></div>
            <span class="badge ${c.kind === '荣誉榜' ? 'badge-amber' : c.kind === '团建活动总结' ? 'badge-purple' : 'badge-blue'}">${esc(c.kind)}</span></div>`).join('') || '<div class="empty">暂无动态</div>'}
        </div>
      </div>`;
  }

  /* ---------- 1 组织定位（树状图 + 部门/团队详情） ---------- */
  function orgCardHtml(d) {
    const children = isTeam(d) ? [] : db.depts.filter((x) => Number(x.parent_id) === Number(d.id));
    const collapsed = collapsedDepts.has(d.id);
    const isCurrent = Number(d.id) === Number(db.currentDeptId);
    const team = isTeam(d);
    const tag = [team ? '团队' : '', isCurrent ? '当前' : ''].filter(Boolean).join(' · ');
    return `<div class="org-card ${team ? 'is-team' : ''} ${selectedDeptId === d.id ? 'selected' : ''}" data-act="select-dept" data-id="${d.id}" title="点击查看${team ? '团队' : '部门'}详情">
      <div class="org-card-top">
        <span class="org-avatar">${esc(d.name.slice(0, 1))}</span>
        <div class="org-card-name">${esc(d.name)}</div>
        ${tag ? `<span class="org-current-tag">${tag}</span>` : ''}
      </div>
      <div class="org-card-line">${esc(d.code)} · ${esc(d.leader)}</div>
      <div class="org-card-line">${num(d.headcount)}/${num(d.quota)} 人${children.length ? ' · ' + children.length + ' 个下属' : ''}</div>
      <div class="org-card-pos">${esc(d.position || '—')}</div>
      ${children.length ? `<button class="org-toggle" data-act="toggle-dept-branch" data-id="${d.id}" title="${collapsed ? '展开下属组织' : '收起下属组织'}">${collapsed ? '+' + children.length : '−'}</button>` : ''}
    </div>`;
  }
  function orgChartBranch(d) {
    const children = isTeam(d) ? [] : db.depts.filter((x) => Number(x.parent_id) === Number(d.id));
    if (!children.length || collapsedDepts.has(d.id)) return `<li class="org-branch ${isTeam(d) ? 'is-team-leaf' : ''}">${orgCardHtml(d)}</li>`;
    return `<li class="org-branch">${orgCardHtml(d)}<ul>${children.map(orgChartBranch).join('')}</ul></li>`;
  }
  function viewOrg() {
    if (selectedDeptId == null || !dept(selectedDeptId)) selectedDeptId = Number(db.currentDeptId);
    const d = dept(selectedDeptId);
    const path = deptPath(selectedDeptId);
    const type = orgType(d);
    const team = type === '团队';
    const children = team ? [] : db.depts.filter((x) => Number(x.parent_id) === selectedDeptId);
    const roots = db.depts.filter((x) => (!x.parent_id || !dept(x.parent_id)) && !isTeam(x));
    const bizCount = db.businesses.filter((x) => Number(x.dept_id) === d.id).length;
    const collabLinks = db.collaborations.filter((c) => Number(c.from_dept_id) === d.id || Number(c.to_dept_id) === d.id).length;
    return `
      <div class="card-head"><div><h2 style="margin:0;font-size:17px">部门在组织中的位置</h2><div class="card-desc" style="margin:4px 0 0">树状图展示完整组织架构；点击任意部门或团队节点查看其详情与组织路径。</div></div>
        <div class="toolbar">
          <button class="btn btn-xs" data-act="org-expand-all">全部展开</button>
          <button class="btn btn-xs" data-act="org-collapse-all">全部收起</button>
          <button class="btn btn-primary" data-act="edit-dept" data-id="${d.id}">编辑「${esc(d.name)}」</button>
          ${!team && Number(d.id) !== Number(db.currentDeptId) ? `<button class="btn" data-act="set-current-dept" data-id="${d.id}">设为当前部门</button>` : ''}
          <button class="btn" data-act="add-dept" data-org-type="部门">+ 新增部门</button>
          <button class="btn" data-act="add-dept" data-org-type="团队">+ 新增团队</button>
          <button class="btn btn-danger" data-act="del-dept" data-id="${d.id}">删除</button>
        </div></div>
      <div class="card org-chart-card">
        <div class="org-chart-scroll"><div class="org-chart"><ul>${roots.map(orgChartBranch).join('')}</ul></div></div>
        <div class="hint" style="margin-top:8px">点击卡片查看详情；部门节点右下角 +/− 可展开或收起下属组织。「团队」为部门下的附属组织，不支持继续挂接部门或团队。</div>
      </div>
      <div class="card" style="margin-top:14px">
        <div class="card-head"><div><h3 class="card-title" style="margin:0">${esc(d.name)} · ${type}详情</h3><div class="breadcrumb" style="margin:6px 0 0">组织路径：${path.map((x) => `<b>${esc(x.name)}</b>`).join(' › ')}</div></div>
          <div class="toolbar">${team ? '<span class="badge badge-purple">团队 · 不可挂接下级</span>' : '<button class="btn btn-xs" data-act="add-dept" data-org-type="团队">+ 在此部门下新增团队</button>'}<button class="btn btn-xs" data-act="nav" data-route="collab">查看协同关系 →</button></div></div>
        <div class="org-stat-row">
          <div class="org-stat">业务范围 <b>${bizCount}</b> 项</div>
          <div class="org-stat">协同关系 <b>${collabLinks}</b> 条</div>
          <div class="org-stat">下属组织 <b>${children.length}</b> 个</div>
          <div class="org-stat">编制 / 实际 <b>${num(d.headcount)} / ${num(d.quota)}</b> 人</div>
        </div>
        <div class="kv-list">
          <div class="kv"><div class="kv-label">组织类型</div><div class="kv-val">${team ? '<span class="badge badge-purple">团队（部门下附属组织）</span>' : '<span class="badge badge-blue">部门</span>'}</div></div>
          <div class="kv"><div class="kv-label">${team ? '团队编号' : '部门编号'}</div><div class="kv-val">${esc(d.code)}</div></div>
          <div class="kv"><div class="kv-label">${team ? '团队负责人' : '部门负责人'}</div><div class="kv-val">${esc(d.leader)}</div></div>
          <div class="kv"><div class="kv-label">成立日期</div><div class="kv-val">${esc(d.founded)}</div></div>
          <div class="kv"><div class="kv-label">${team ? '所属部门' : '上级部门'}</div><div class="kv-val">${path.length > 1 ? esc(path[path.length - 2].name) + '（' + orgType(path[path.length - 2]) + '）' : '顶层部门（无上级）'}</div></div>
          <div class="kv"><div class="kv-label">下属组织</div><div class="kv-val">${children.length ? children.map((x) => `<span class="org-inline-link" data-act="select-dept" data-id="${x.id}">${esc(x.name)}<em class="org-mini-type">${orgType(x)}</em></span>`).join('、') : (team ? '无（团队下不支持挂接部门或团队）' : '无')}</div></div>
          <div class="kv"><div class="kv-label">${team ? '团队定位' : '部门定位'}</div><div class="kv-val">${esc(d.position)}</div></div>
          <div class="kv" style="grid-column:1/-1"><div class="kv-label">核心职责</div><div class="kv-val">${esc(d.duties)}</div></div>
        </div>
      </div>`;
  }

  /* ---------- 2 业务范围与协同 ---------- */
  function collabSvg() {
    const centerId = Number(db.currentDeptId);
    const links = db.collaborations.filter((c) => Number(c.from_dept_id) === centerId || Number(c.to_dept_id) === centerId);
    const others = [];
    links.forEach((c) => {
      const oid = Number(c.from_dept_id) === centerId ? Number(c.to_dept_id) : Number(c.from_dept_id);
      const od = dept(oid);
      if (od && !others.some((x) => x.id === oid)) others.push(od);
    });
    const W = 760, H = 400, cx = 380, cy = 200, rx = 270, ry = 145;
    const pos = { [centerId]: { x: cx, y: cy } };
    others.forEach((d, i) => {
      const a = -Math.PI / 2 + (2 * Math.PI * i) / Math.max(1, others.length);
      pos[d.id] = { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) };
    });
    const color = { '上下游': '#2563eb', '共享支撑': '#16a34a', '联合项目': '#7c3aed' };
    let lines = '';
    links.forEach((c) => {
      const oid = Number(c.from_dept_id) === centerId ? Number(c.to_dept_id) : Number(c.from_dept_id);
      const p = pos[oid]; if (!p) return;
      const col = color[c.type] || '#64748b';
      const sel = collabSelected === c.id;
      const mx = (cx + p.x) / 2, my = (cy + p.y) / 2;
      lines += `<g data-act="view-collab" data-id="${c.id}" style="cursor:pointer">
        <line x1="${cx}" y1="${cy}" x2="${p.x}" y2="${p.y}" stroke="${col}" stroke-width="${sel ? 4 : 2}" stroke-opacity="${sel ? 1 : .55}" ${c.type === '共享支撑' ? 'stroke-dasharray="6 4"' : ''}/>
        <rect x="${mx - 52}" y="${my - 11}" width="104" height="22" rx="11" fill="#fff" stroke="${col}" stroke-width="${sel ? 2 : 1}"/>
        <text x="${mx}" y="${my + 4}" text-anchor="middle" font-size="10" font-weight="700" fill="${col}">${esc(c.type)}</text>
      </g>`;
    });
    let nodes = '';
    others.forEach((d) => {
      const p = pos[d.id];
      nodes += `<g data-act="select-collab-dept" data-id="${d.id}" style="cursor:pointer">
        <circle cx="${p.x}" cy="${p.y}" r="40" fill="#fff" stroke="#cbd5e1" stroke-width="2"/>
        <circle cx="${p.x}" cy="${p.y - 10}" r="12" fill="#eff6ff"/>
        <text x="${p.x}" y="${p.y - 6}" text-anchor="middle" font-size="11" font-weight="700" fill="#2563eb">${esc(d.name.slice(0, 1))}</text>
        <text x="${p.x}" y="${p.y + 12}" text-anchor="middle" font-size="11" font-weight="700" fill="#0f172a">${esc(d.name.slice(0, 6))}</text>
        <text x="${p.x}" y="${p.y + 26}" text-anchor="middle" font-size="9" fill="#94a3b8">${esc(d.leader)}</text>
      </g>`;
    });
    const cd = dept(centerId) || { name: '部门' };
    return `<div class="diagram-box"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="协同关系示意图">
      ${lines}
      <circle cx="${cx}" cy="${cy}" r="54" fill="#2563eb" stroke="#93c5fd" stroke-width="6"/>
      <text x="${cx}" y="${cy - 4}" text-anchor="middle" font-size="14" font-weight="800" fill="#fff">${esc(cd.name.slice(0, 7))}</text>
      <text x="${cx}" y="${cy + 16}" text-anchor="middle" font-size="10" fill="#dbeafe">${esc(cd.leader)} · 中心部门</text>
      ${nodes}
    </svg>
    <div class="diagram-legend">${COLLAB_TYPE.map((t) => `<span><i class="legend-line" style="background:${color[t]}"></i>${t}</span>`).join('')} <span style="color:var(--muted)">点击连线查看协同详情</span></div></div>`;
  }
  function viewCollab() {
    const centerId = Number(db.currentDeptId);
    const all = db.collaborations.filter((c) => Number(c.from_dept_id) === centerId || Number(c.to_dept_id) === centerId);
    const shown = all.filter((c) => collabFilter === '全部' || c.type === collabFilter);
    const sel = all.find((c) => c.id === collabSelected);
    const biz = db.businesses.filter((b) => Number(b.dept_id) === centerId);
    return `
      <div class="card-head"><div><h2 style="margin:0;font-size:17px">业务范围与周边部门协同</h2><div class="card-desc" style="margin:4px 0 0">以 ${esc(deptName(centerId))} 为中心展示协同关系，联动业务边界与接口人。</div></div>
        <div class="toolbar"><button class="btn btn-primary" data-act="add-collab">+ 新增协同关系</button><button class="btn" data-act="add-business">+ 新增业务范围</button></div></div>
      <div class="card">
        <div class="card-head"><h3 class="card-title">协同关系示意图</h3>
          <div class="toolbar">${['全部'].concat(COLLAB_TYPE).map((t) => `<button class="btn btn-xs ${collabFilter === t ? 'btn-primary' : ''}" data-act="filter-collab" data-val="${t}">${t}</button>`).join('')}</div></div>
        ${collabSvg()}
        ${sel ? `<div style="margin-top:14px;padding:12px 14px;background:var(--accent-soft);border:1px solid #bfdbfe;border-radius:9px">
          <div style="display:flex;justify-content:space-between;gap:8px"><b>${esc(deptName(sel.from_dept_id))} ↔ ${esc(deptName(sel.to_dept_id))} · ${esc(sel.type)}</b>
          <span><button class="btn btn-xs" data-act="edit-collab" data-id="${sel.id}">编辑</button> <button class="btn btn-xs btn-danger" data-act="del-collab" data-id="${sel.id}">删除</button></span></div>
          <div style="font-size:13px;margin-top:6px">协同事项：${esc(sel.matter)}｜频率：${esc(sel.frequency)}｜我方接口人：${esc(sel.owner)}｜对方接口人：${esc(sel.partner)}</div>
          ${sel.note ? `<div class="hint" style="margin-top:4px">备注：${esc(sel.note)}</div>` : ''}
        </div>` : ''}
      </div>
      <div class="grid grid-2">
        <div class="card"><div class="card-head"><h3 class="card-title">业务范围与边界</h3></div>
          ${biz.length ? biz.map((b) => `<div style="padding:10px 0;border-bottom:1px solid var(--border)">
            <div style="display:flex;justify-content:space-between;gap:8px"><b>${esc(b.name)}</b><span>
              <button class="btn btn-ghost btn-xs" data-act="edit-business" data-id="${b.id}">编辑</button>
              <button class="btn btn-ghost btn-xs" data-act="del-business" data-id="${b.id}">删除</button></span></div>
            <div style="font-size:12px;color:var(--text-2);margin-top:4px">范围：${esc(b.scope)}</div>
            <div style="font-size:12px;color:var(--muted)">边界：${esc(b.boundary)}</div>
            <div style="font-size:12px;color:var(--muted)">输入/输出：${esc(b.io)}</div>
          </div>`).join('') : '<div class="empty">暂无业务范围，点击右上角新增</div>'}
        </div>
        <div class="card"><div class="card-head"><h3 class="card-title">协同关系清单（${shown.length}）</h3></div>
          <div class="table-wrap"><table class="tbl"><thead><tr><th>协同部门</th><th>类型</th><th>协同事项</th><th>接口人</th><th>操作</th></tr></thead><tbody>
          ${shown.map((c) => { const oid = Number(c.from_dept_id) === centerId ? c.to_dept_id : c.from_dept_id; return `<tr>
            <td><b>${esc(deptName(oid))}</b><div class="risk-meta">${esc(c.frequency)}</div></td>
            <td><span class="badge ${c.type === '上下游' ? 'badge-blue' : c.type === '共享支撑' ? 'badge-green' : 'badge-purple'}">${esc(c.type)}</span></td>
            <td>${esc(c.matter)}</td><td>${esc(c.owner)} / ${esc(c.partner)}</td>
            <td><div class="table-actions"><button class="btn btn-ghost btn-xs" data-act="view-collab" data-id="${c.id}">详情</button><button class="btn btn-ghost btn-xs" data-act="edit-collab" data-id="${c.id}">编辑</button><button class="btn btn-ghost btn-xs" data-act="del-collab" data-id="${c.id}">删</button></div></td>
          </tr>`; }).join('') || '<tr><td colspan="5" class="empty">暂无协同关系</td></tr>'}
          </tbody></table></div>
        </div>
      </div>`;
  }

  /* ---------- 3 项目 TopN 风险及问题 ---------- */
  function viewRisks() {
    const open = openRisks();
    const topN = num(db.topN) || 5;
    const top = open.slice(0, topN);
    const closed = db.risks.filter((r) => r.status === '已关闭');
    const stats = { '高': open.filter((r) => r.level === '高').length, '中': open.filter((r) => r.level === '中').length, '低': open.filter((r) => r.level === '低').length };
    return `
      <div class="card-head"><div><h2 style="margin:0;font-size:17px">项目管理 TopN 风险及问题</h2><div class="card-desc" style="margin:4px 0 0">排序 = 等级权重 × 影响面 + 逾期加权；已关闭项自动移出 TopN 并归档。</div></div>
        <div class="toolbar"><label style="font-size:12px;color:var(--text-2)">Top N</label>
          <select class="select-sm" data-change="topn">${[3, 5, 10].map((n) => `<option value="${n}" ${Number(db.topN) === n ? 'selected' : ''}>Top${n}</option>`).join('')}</select>
          <button class="btn btn-primary" data-act="add-risk">+ 新增风险/问题</button></div></div>
      <div class="grid grid-4">
        <div class="kpi red"><div class="kpi-label">高风险</div><div class="kpi-value">${stats['高']}</div></div>
        <div class="kpi amber"><div class="kpi-label">中风险</div><div class="kpi-value">${stats['中']}</div></div>
        <div class="kpi"><div class="kpi-label">低风险</div><div class="kpi-value">${stats['低']}</div></div>
        <div class="kpi green"><div class="kpi-label">已关闭 / 逾期</div><div class="kpi-value">${closed.length} <span style="font-size:14px">/ ${open.filter(isOverdue).length}</span></div></div>
      </div>
      <div class="card"><div class="card-head"><h3 class="card-title">🔥 Top${topN} 重点关注（按风险分排序）</h3></div>
        <div class="table-wrap"><table class="tbl"><thead><tr><th style="width:44px">#</th><th>风险 / 问题</th><th>等级</th><th>影响</th><th>关联目标</th><th>责任人</th><th>计划完成</th><th>状态</th><th>操作</th></tr></thead><tbody>
        ${top.map((r, i) => `<tr>
          <td><b style="color:${i < 2 && r.level === '高' ? 'var(--red)' : 'var(--muted)'}">${i + 1}</b></td>
          <td><div class="risk-title">${esc(r.title)}</div><div class="risk-meta">${esc(r.project)} · ${esc(r.type)} · 得分 ${riskScore(r).toFixed(1)}</div>${r.action ? `<div class="risk-meta">措施：${esc(r.action)}</div>` : ''}</td>
          <td><span class="badge ${r.level === '高' ? 'badge-red' : r.level === '中' ? 'badge-amber' : 'badge-gray'}">${esc(r.level)}</span></td>
          <td>${num(r.impact)} / 5</td>
          <td style="font-size:12px">${esc(goalTitle(r.goal_id))}</td>
          <td>${esc(r.owner)}</td>
          <td class="${isOverdue(r) ? 'overdue' : ''}">${esc(r.due)}${isOverdue(r) ? ' 逾期' : ''}</td>
          <td><span class="badge ${r.status === '已关闭' ? 'badge-green' : r.status === '处理中' ? 'badge-blue' : 'badge-gray'}">${esc(r.status)}</span></td>
          <td><div class="table-actions"><button class="btn btn-ghost btn-xs" data-act="close-risk" data-id="${r.id}">关闭</button><button class="btn btn-ghost btn-xs" data-act="edit-risk" data-id="${r.id}">编辑</button><button class="btn btn-ghost btn-xs" data-act="del-risk" data-id="${r.id}">删</button></div></td>
        </tr>`).join('') || '<tr><td colspan="9" class="empty">暂无未关闭风险</td></tr>'}
        </tbody></table></div>
      </div>
      <div class="card"><div class="card-head"><h3 class="card-title">全量清单与历史归档（${db.risks.length}）</h3></div>
        <div class="table-wrap"><table class="tbl"><thead><tr><th>项目</th><th>描述</th><th>等级</th><th>责任人</th><th>状态</th><th>操作</th></tr></thead><tbody>
        ${db.risks.slice().sort((a, b) => riskScore(b) - riskScore(a)).map((r) => `<tr>
          <td>${esc(r.project)}</td><td>${esc(r.title)}</td>
          <td><span class="badge ${r.level === '高' ? 'badge-red' : r.level === '中' ? 'badge-amber' : 'badge-gray'}">${esc(r.level)}</span></td>
          <td>${esc(r.owner)}</td><td><span class="badge ${r.status === '已关闭' ? 'badge-green' : 'badge-blue'}">${esc(r.status)}</span></td>
          <td><div class="table-actions"><button class="btn btn-ghost btn-xs" data-act="edit-risk" data-id="${r.id}">编辑</button><button class="btn btn-ghost btn-xs" data-act="del-risk" data-id="${r.id}">删</button></div></td>
        </tr>`).join('')}
        </tbody></table></div></div>`;
  }

  /* ---------- 4 组织氛围 ---------- */
  function viewCulture() {
    const rows = db.culture.filter((c) => c.kind === cultureTab).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    return `
      <div class="card-head"><div><h2 style="margin:0;font-size:17px">组织氛围</h2><div class="card-desc" style="margin:4px 0 0">沉淀团队风采、部门荣誉榜与团建活动总结。</div></div>
        <button class="btn btn-primary" data-act="add-culture" data-kind="${cultureTab}">+ 发布${cultureTab}</button></div>
      <div class="tabs">${CULTURE_KINDS.map((k) => `<button class="tab ${cultureTab === k ? 'active' : ''}" data-act="culture-tab" data-val="${k}">${k} (${db.culture.filter((c) => c.kind === k).length})</button>`).join('')}</div>
      <div class="culture-grid">${rows.map((c) => `
        <div class="culture-card">${c.image ? `<img src="${esc(c.image)}" alt="${esc(c.title)}">` : ''}
          <div class="culture-body"><h4 class="culture-title">${esc(c.title)}</h4>
          <p class="culture-text">${esc(c.content)}</p>
          <div style="margin-bottom:8px">${(c.tags || '').split(/[,，]/).filter(Boolean).map((t) => `<span class="badge badge-gray" style="margin-right:4px">${esc(t.trim())}</span>`).join('')}</div>
          <div class="culture-foot"><span>${esc(c.date)} · ${esc(c.author)}</span><span>
            <button class="btn btn-ghost btn-xs" data-act="edit-culture" data-id="${c.id}">编辑</button>
            <button class="btn btn-ghost btn-xs" data-act="del-culture" data-id="${c.id}">删除</button></span></div>
          </div></div>`).join('') || '<div class="empty" style="grid-column:1/-1">暂无内容，点击右上角发布</div>'}</div>`;
  }

  /* ---------- 5 公共事务 ---------- */
  function likeBtnHtml(a) {
    const list = likesOf(a.id);
    const me = currentUserName();
    const liked = me && list.some((l) => l.user_name === me);
    return `<button class="like-btn ${liked ? 'liked' : ''}" data-act="like-affair" data-id="${a.id}" title="${liked ? '已点赞，点击修改留言' : '为这项事务点赞'}">♥ ${list.length}</button>`;
  }
  function likeBadgeHtml(a) {
    const open = expandedLikes.has(Number(a.id));
    return `<div class="like-cell">${likeBtnHtml(a)}<button class="like-more" data-act="toggle-likes" data-id="${a.id}" title="查看点赞明细">${open ? '收起' : '明细'}</button></div>`;
  }
  function likeDetailHtml(a) {
    const list = likesOf(a.id).slice().sort((x, y) => String(y.date || '').localeCompare(String(x.date || '')) || Number(y.id) - Number(x.id));
    const me = currentUserName();
    const msgCount = list.filter((l) => l.message).length;
    return `<div class="like-detail">
      <div class="like-detail-head"><b>「${esc(a.name)}」的点赞明细</b><span class="hint">共 ${list.length} 人次${msgCount ? ' · ' + msgCount + ' 条留言' : ''}</span></div>
      ${list.length ? `<div class="like-list">${list.map((l) => `
        <div class="like-item">
          <span class="like-avatar">${esc(String(l.user_name || '?').slice(0, 1))}</span>
          <div class="like-main">
            <div class="like-line"><b>${esc(l.user_name)}</b>${l.user_name === me ? '<span class="badge badge-blue">我</span>' : ''}
              <span class="like-q">${esc(likeQuarter(l))} · ${esc(l.date || '—')}</span></div>
            <div class="like-msg">${l.message ? '“' + esc(l.message) + '”' : '<span class="hint">未填写留言</span>'}</div>
          </div>
          <button class="btn btn-ghost btn-xs" data-act="unlike" data-id="${l.id}">取消</button>
        </div>`).join('')}</div>` : '<div class="hint" style="padding:6px 0">暂无点赞，点击下方按钮为这项事务点个赞。</div>'}
      <div style="margin-top:10px"><button class="btn btn-primary btn-xs" data-act="like-affair" data-id="${a.id}">♥ 点赞 / 写留言</button></div>
    </div>`;
  }
  function likeWallHtml() {
    const nameOf = (id) => { const a = db.affairs.find((x) => x.id === Number(id)); return a ? a.name : '—'; };
    const rows = (db.affair_likes || []).filter((l) => l.message)
      .slice().sort((x, y) => String(y.date || '').localeCompare(String(x.date || '')) || Number(y.id) - Number(x.id))
      .slice(0, 12);
    return `<div class="card" style="margin-top:14px">
      <div class="card-head"><div><h3 class="card-title" style="margin:0">点赞墙 · 留言展示</h3><div class="card-desc" style="margin:4px 0 0">展示全部点赞文字内容，按时间倒序。</div></div>
        <div class="toolbar"><span class="badge badge-red">累计 ${(db.affair_likes || []).length} 次点赞</span>
        <button class="btn btn-xs" data-act="affairs-view" data-val="likeStats">按季度统计 →</button></div></div>
      ${rows.length ? `<div class="like-wall">${rows.map((l) => `
        <div class="like-wall-item">
          <span class="like-avatar">${esc(String(l.user_name || '?').slice(0, 1))}</span>
          <div class="like-main">
            <div class="like-msg">“${esc(l.message)}”</div>
            <div class="like-line"><b>${esc(l.user_name)}</b><span class="hint">点赞了「${esc(nameOf(l.affair_id))}」</span>
              <span class="like-q">${esc(likeQuarter(l))} · ${esc(l.date || '—')}</span></div>
          </div>
        </div>`).join('')}</div>` : '<div class="empty">暂无点赞留言</div>'}
    </div>`;
  }
  function viewLikeStats() {
    const all = db.affair_likes || [];
    const years = [...new Set([Number(db.year), ...all.map(likeYear)])].filter((y) => y > 0).sort((a, b) => b - a);
    const year = likeStatsYear != null && years.includes(Number(likeStatsYear)) ? Number(likeStatsYear) : Number(db.year);
    likeStatsYear = year;
    const q = likeStatsQuarter || 'all';
    const yearLikes = all.filter((l) => likeYear(l) === year);
    const filtered = yearLikes.filter((l) => q === 'all' || likeQuarter(l) === q);
    const qCounts = { Q1: 0, Q2: 0, Q3: 0, Q4: 0 };
    yearLikes.forEach((l) => { const k = likeQuarter(l); if (qCounts[k] != null) qCounts[k]++; });
    const maxQ = Math.max(1, ...Object.values(qCounts));
    const people = new Set(filtered.map((l) => l.user_name)).size;
    const withMsg = filtered.filter((l) => l.message).length;
    const byAffair = new Map();
    filtered.forEach((l) => { const k = Number(l.affair_id); byAffair.set(k, (byAffair.get(k) || 0) + 1); });
    let hot = { name: '—', n: 0 };
    byAffair.forEach((v, k) => { if (v > hot.n) hot = { name: (db.affairs.find((a) => a.id === k) || {}).name || '—', n: v }; });
    const scopeLabel = year + ' 年' + (q === 'all' ? '全年' : ' ' + q);
    const qBtn = (val, label) => `<button class="btn btn-xs ${q === val ? 'btn-primary' : ''}" data-act="like-quarter" data-val="${val}">${label}</button>`;
    const chart = ['Q1', 'Q2', 'Q3', 'Q4'].map((k) => {
      const n = qCounts[k];
      return `<button class="q-bar-col ${q === k ? 'active' : ''}" data-act="like-quarter" data-val="${k}" title="${year} 年 ${k}：${n} 次点赞">
        <span class="q-bar-num">${n}</span>
        <span class="q-bar-track"><i style="height:${n ? Math.max(8, Math.round((n / maxQ) * 100)) : 0}%"></i></span>
        <span class="q-bar-label">${k}</span>
      </button>`;
    }).join('');
    const matrix = db.affairs.map((a) => {
      const ls = yearLikes.filter((l) => Number(l.affair_id) === Number(a.id));
      if (!ls.length) return '';
      const cnt = { Q1: 0, Q2: 0, Q3: 0, Q4: 0 };
      ls.forEach((l) => { const k = likeQuarter(l); if (cnt[k] != null) cnt[k]++; });
      return `<tr><td><b>${esc(a.name)}</b><div class="risk-meta">${esc(a.category)} · ${esc(a.owner)}</div></td>
        ${['Q1', 'Q2', 'Q3', 'Q4'].map((k) => `<td class="q-num ${q === k ? 'hl' : ''}">${cnt[k] ? cnt[k] : '<span class="hint">—</span>'}</td>`).join('')}
        <td class="q-num"><b>${ls.length}</b></td></tr>`;
    }).filter(Boolean).join('') || '<tr><td colspan="6" class="empty">该年度暂无点赞数据</td></tr>';
    const detail = filtered.slice().sort((x, y) => String(y.date || '').localeCompare(String(x.date || '')) || Number(y.id) - Number(x.id));
    const withMsgList = detail.filter((l) => l.message);
    const affairName = (id) => { const a = db.affairs.find((x) => x.id === Number(id)); return a ? a.name : '—'; };
    return `
      <div class="card-head"><div><h2 style="margin:0;font-size:17px">公共事务点赞季度统计</h2><div class="card-desc" style="margin:4px 0 0">按点赞日期归属季度统计，展示各季度点赞量、参与人数与留言内容。</div></div></div>
      <div class="card">
        <div class="stats-filter">
          <label>统计年度</label>
          <select data-change="like-year">${years.map((y) => `<option value="${y}" ${y === year ? 'selected' : ''}>${y} 年</option>`).join('')}</select>
          <label style="margin-left:12px">季度</label>
          <div class="seg">${qBtn('all', '全年')}${qBtn('Q1', 'Q1')}${qBtn('Q2', 'Q2')}${qBtn('Q3', 'Q3')}${qBtn('Q4', 'Q4')}</div>
          <span class="hint" style="margin-left:auto">当前范围：<b>${scopeLabel}</b></span>
        </div>
        <div class="grid grid-4" style="margin-top:12px">
          <div class="kpi red"><div class="kpi-label">${scopeLabel} 点赞数</div><div class="kpi-value">${filtered.length}</div><div class="kpi-sub">年度累计 ${yearLikes.length} 次</div></div>
          <div class="kpi accent"><div class="kpi-label">参与点赞人数</div><div class="kpi-value">${people}</div><div class="kpi-sub">按点赞人姓名去重</div></div>
          <div class="kpi green"><div class="kpi-label">留言条数</div><div class="kpi-value">${withMsg}</div><div class="kpi-sub">带文字内容的点赞</div></div>
          <div class="kpi amber"><div class="kpi-label">最受欢迎事务</div><div class="kpi-value" style="font-size:19px;line-height:1.35">${hot.n ? esc(hot.name) : '—'}</div><div class="kpi-sub">${hot.n ? hot.n + ' 次点赞' : '暂无点赞'}</div></div>
        </div>
      </div>
      <div class="grid grid-2">
        <div class="card">
          <h3 class="card-title" style="margin:0 0 4px">${year} 年各季度点赞趋势</h3>
          <div class="hint" style="margin-bottom:8px">点击柱形可切换季度筛选</div>
          <div class="q-chart">${chart}</div>
        </div>
        <div class="card">
          <h3 class="card-title" style="margin:0 0 10px">${scopeLabel} 留言摘录</h3>
          ${withMsgList.length ? `<div class="like-wall" style="grid-template-columns:1fr;max-height:214px;overflow:auto">${withMsgList.map((l) => `
            <div class="like-wall-item"><span class="like-avatar">${esc(String(l.user_name || '?').slice(0, 1))}</span>
              <div class="like-main"><div class="like-msg">“${esc(l.message)}”</div>
                <div class="like-line"><b>${esc(l.user_name)}</b><span class="hint">点赞了「${esc(affairName(l.affair_id))}」</span>
                <span class="like-q">${esc(likeQuarter(l))} · ${esc(l.date || '—')}</span></div></div></div>`).join('')}</div>` : '<div class="empty">当前范围暂无点赞留言</div>'}
        </div>
      </div>
      <div class="card">
        <h3 class="card-title" style="margin:0 0 10px">${year} 年 事务 × 季度 点赞统计</h3>
        <div class="table-wrap"><table class="tbl q-tbl"><thead><tr><th>公共事务</th><th>Q1</th><th>Q2</th><th>Q3</th><th>Q4</th><th>年度合计</th></tr></thead>
          <tbody>${matrix}</tbody></table></div>
      </div>
      <div class="card">
        <h3 class="card-title" style="margin:0 0 10px">点赞明细（${scopeLabel}，共 ${detail.length} 条）</h3>
        ${detail.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>日期</th><th>季度</th><th>点赞人</th><th>事务</th><th>点赞文字内容</th></tr></thead><tbody>
          ${detail.map((l) => `<tr><td>${esc(l.date || '—')}</td><td><span class="badge badge-gray">${esc(likeQuarter(l))}</span></td><td><b>${esc(l.user_name)}</b></td><td>${esc(affairName(l.affair_id))}</td><td>${l.message ? esc(l.message) : '<span class="hint">—</span>'}</td></tr>`).join('')}
        </tbody></table></div>` : '<div class="empty">当前范围暂无点赞记录</div>'}
      </div>`;
  }
  function viewAffairs() {
    const owners = [...new Set(db.affairs.map((a) => a.owner))];
    const avg = db.affairs.length ? Math.round(db.affairs.reduce((s, a) => s + num(a.progress), 0) / db.affairs.length) : 0;
    const byAffair = `<div class="table-wrap"><table class="tbl"><thead><tr><th>分类</th><th>事务名称与职责</th><th>主责任人</th><th>协作人</th><th>年度目标</th><th>进度</th><th>点赞</th><th>操作</th></tr></thead><tbody>
      ${db.affairs.map((a) => `<tr>
        <td><span class="badge badge-blue">${esc(a.category)}</span></td>
        <td><div class="risk-title">${esc(a.name)}</div><div class="risk-meta">${esc(a.duty)}</div><div class="risk-meta">年度目标：${esc(a.target)}</div></td>
        <td><b>${esc(a.owner)}</b></td><td>${esc(a.partner)}</td>
        <td style="font-size:12px">${esc(goalTitle(a.goal_id))}</td>
        <td style="min-width:130px">${bar(a.progress)}</td>
        <td>${likeBadgeHtml(a)}</td>
        <td><div class="table-actions"><button class="btn btn-ghost btn-xs" data-act="edit-affair" data-id="${a.id}">编辑</button><button class="btn btn-ghost btn-xs" data-act="del-affair" data-id="${a.id}">删</button></div></td>
      </tr>${expandedLikes.has(Number(a.id)) ? `<tr class="like-detail-row"><td colspan="8">${likeDetailHtml(a)}</td></tr>` : ''}`).join('') || '<tr><td colspan="8" class="empty">暂无公共事务</td></tr>'}
    </tbody></table></div>`;
    const byOwner = owners.map((o) => {
      const list = db.affairs.filter((a) => a.owner === o);
      const avgP = Math.round(list.reduce((s, a) => s + num(a.progress), 0) / list.length);
      return `<div class="card" style="margin-bottom:12px"><div class="card-head"><h3 class="card-title">${esc(o)} <span class="badge badge-blue">${list.length} 项事务</span></h3><div style="min-width:160px">${bar(avgP)}</div></div>
        ${list.map((a) => `<div class="link-item"><div><b>${esc(a.name)}</b><div class="risk-meta">${esc(a.category)} · 年度目标：${esc(a.target)}</div></div><div style="display:flex;align-items:center;gap:10px">${likeBtnHtml(a)}${bar(a.progress)}</div></div>`).join('')}
      </div>`;
    }).join('') || '<div class="empty">暂无责任人</div>';
    const body = affairsView === 'likeStats' ? viewLikeStats()
      : `<div class="card">${affairsView === 'byAffair' ? byAffair : byOwner}</div>${affairsView === 'byAffair' ? likeWallHtml() : ''}`;
    return `
      <div class="card-head"><div><h2 style="margin:0;font-size:17px">公共事务、责任人与年度目标</h2><div class="card-desc" style="margin:4px 0 0">每项事务指定唯一主责任人，年度目标进度自动汇总至责任人视图；支持点赞、留言展示与按季度统计。</div></div>
        <div class="toolbar"><button class="btn ${affairsView === 'byAffair' ? 'btn-primary' : ''}" data-act="affairs-view" data-val="byAffair">按事务</button>
          <button class="btn ${affairsView === 'byOwner' ? 'btn-primary' : ''}" data-act="affairs-view" data-val="byOwner">按责任人</button>
          <button class="btn ${affairsView === 'likeStats' ? 'btn-primary' : ''}" data-act="affairs-view" data-val="likeStats">按季度统计</button>
          <button class="btn btn-primary" data-act="add-affair">+ 新增事务</button></div></div>
      <div class="grid grid-4">
        <div class="kpi accent"><div class="kpi-label">事务总数</div><div class="kpi-value">${db.affairs.length}</div></div>
        <div class="kpi green"><div class="kpi-label">平均完成度</div><div class="kpi-value">${avg}%</div></div>
        <div class="kpi"><div class="kpi-label">责任人数</div><div class="kpi-value">${owners.length}</div></div>
        <div class="kpi red"><div class="kpi-label">累计点赞</div><div class="kpi-value">${(db.affair_likes || []).length}</div><div class="kpi-sub">${new Set((db.affair_likes || []).map((l) => l.user_name)).size} 人参与 · ${new Set(db.affairs.map(a=>a.category)).size} 类事务</div></div>
      </div>
      ${body}`;
  }

  /* ---------- 6 年度工作规划 ---------- */
  function viewPlans() {
    const gs = yearGoals();
    const weightSum = gs.reduce((s, g) => s + num(g.weight), 0);
    return `
      <div class="card-head"><div><h2 style="margin:0;font-size:17px">部门年度工作规划 · ${db.year}</h2><div class="card-desc" style="margin:4px 0 0">目标 → 责任人 → 项目风险与公共事务的联动视图；自动汇总模式下进度由下挂事务与风险计算。</div></div>
        <button class="btn btn-primary" data-act="add-goal">+ 新增年度目标</button></div>
      <div class="grid grid-4">
        <div class="kpi accent"><div class="kpi-label">加权整体达成率</div><div class="kpi-value">${overallRate()}%</div></div>
        <div class="kpi"><div class="kpi-label">目标数量</div><div class="kpi-value">${gs.length}</div></div>
        <div class="kpi ${weightSum === 100 ? 'green' : 'amber'}"><div class="kpi-label">权重合计</div><div class="kpi-value">${weightSum}%</div><div class="kpi-sub">${weightSum === 100 ? '符合 100% 校验' : '建议调整至 100%'}</div></div>
        <div class="kpi red"><div class="kpi-label">需关注目标</div><div class="kpi-value">${gs.filter((g) => g.status === '需关注').length}</div></div>
      </div>
      ${gs.map((g) => {
        const rs = db.risks.filter((r) => Number(r.goal_id) === Number(g.id));
        const afs = db.affairs.filter((a) => Number(a.goal_id) === Number(g.id));
        const p = effectiveGoalProgress(g);
        return `<div class="card">
          <div class="card-head"><div><h3 class="card-title">${esc(g.title)}
            <span class="badge ${g.type === 'OKR' ? 'badge-purple' : 'badge-blue'}">${esc(g.type)}</span>
            <span class="badge ${g.status === '需关注' ? 'badge-amber' : 'badge-green'}">${esc(g.status)}</span></h3>
            <div class="hint" style="margin-top:4px">指标：${esc(g.metric)} ｜ 目标值：${esc(g.target)} ｜ 周期：${esc(g.quarter)} ｜ 进度模式：${g.mode === 'auto' ? '自动汇总' : '手动填报'}</div></div>
            <div class="toolbar"><span style="font-size:12px;color:var(--text-2)">权重 ${num(g.weight)}% · 责任人 <b>${esc(g.owner)}</b></span>
              <button class="btn btn-xs" data-act="edit-goal" data-id="${g.id}">编辑</button>
              <button class="btn btn-xs btn-danger" data-act="del-goal" data-id="${g.id}">删除</button></div></div>
          <div style="margin-bottom:12px;max-width:420px">${bar(p)}</div>
          ${g.note ? `<div class="hint" style="margin-bottom:8px">备注：${esc(g.note)}</div>` : ''}
          <div class="grid grid-2">
            <div style="border:1px solid var(--border);border-radius:8px;padding:10px 12px">
              <div style="font-size:12px;font-weight:700;margin-bottom:6px">关联项目风险 / 问题（${rs.length}）</div>
              ${rs.length ? rs.map((r) => `<div class="link-item"><div><b>${esc(r.title)}</b><div class="risk-meta">${esc(r.project)} · ${esc(r.owner)} · ${esc(r.status)}</div></div><span class="badge ${r.level === '高' ? 'badge-red' : 'badge-amber'}">${esc(r.level)}</span></div>`).join('') : '<div class="hint">暂无关联风险</div>'}
            </div>
            <div style="border:1px solid var(--border);border-radius:8px;padding:10px 12px">
              <div style="font-size:12px;font-weight:700;margin-bottom:6px">关联公共事务（${afs.length}）</div>
              ${afs.length ? afs.map((a) => `<div class="link-item"><div><b>${esc(a.name)}</b><div class="risk-meta">${esc(a.category)} · ${esc(a.owner)}</div></div>${bar(a.progress)}</div>`).join('') : '<div class="hint">暂无关联事务</div>'}
            </div>
          </div>
        </div>`;
      }).join('') || '<div class="card empty">暂无年度目标</div>'}`;
  }

  /* ---------- Modal 表单 ---------- */
  function openForm(title, fields, values, onSubmit) {
    $('#modalTitle').textContent = title;
    $('#modalBody').innerHTML = `<div class="form-grid">` + fields.map((f) => {
      const v = values && values[f.name] != null ? values[f.name] : (f.default != null ? f.default : '');
      let input = '';
      if (f.type === 'select') {
        input = `<select name="${f.name}" ${f.required ? 'required' : ''}>${(f.options || []).map((o) => {
          const val = typeof o === 'object' ? o.value : o, lab = typeof o === 'object' ? o.label : o;
          return `<option value="${esc(val)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(lab)}</option>`;
        }).join('')}</select>`;
      } else if (f.type === 'textarea') {
        input = `<textarea name="${f.name}" placeholder="${esc(f.placeholder || '')}" ${f.required ? 'required' : ''}>${esc(v)}</textarea>`;
      } else if (f.type === 'image') {
        input = `<input type="file" name="${f.name}_file" accept="image/*"><input type="hidden" name="${f.name}" value="${esc(v)}"><div class="hint">可选，上传后自动压缩存储；留空则不显示图片</div>`;
      } else {
        input = `<input type="${f.type || 'text'}" name="${f.name}" value="${esc(v)}" placeholder="${esc(f.placeholder || '')}" ${f.min != null ? 'min="' + f.min + '"' : ''} ${f.max != null ? 'max="' + f.max + '"' : ''} ${f.required ? 'required' : ''}>`;
      }
      return `<div class="form-field ${f.full ? 'full' : ''}"><label>${esc(f.label)}${f.required ? ' *' : ''}</label>${input}</div>`;
    }).join('') + '</div>';
    $('#modalFoot').innerHTML = `<button class="btn" id="modalCancel">取消</button><button class="btn btn-primary" id="modalSave">保存</button>`;
    modalSubmit = onSubmit;
    $('#modalMask').classList.add('show');
    $('#modalCancel').onclick = closeModal;
    $('#modalSave').onclick = () => {
      const root = $('#modalBody');
      const data = {};
      // 直接从表单控件取值：modalBody 是 div，new FormData(div) 在浏览器中会抛 TypeError
      if (root && typeof root.querySelectorAll === 'function') {
        root.querySelectorAll('[name]').forEach((el) => {
          const key = el.getAttribute('name');
          if (!key || key.endsWith('_file')) return;
          if (el.type === 'checkbox') data[key] = el.checked ? (el.value || 'on') : '';
          else if (el.type === 'radio') { if (el.checked) data[key] = el.value; }
          else data[key] = el.value;
        });
      } else {
        try { new FormData(root).forEach((val, key) => { if (!key.endsWith('_file')) data[key] = val; }); } catch (e) { /* 非标准 DOM，忽略 */ }
      }
      const missing = fields.find((f) => f.required && String(data[f.name] == null ? '' : data[f.name]).trim() === '');
      if (missing) { toast('请填写：' + missing.label, true); return; }
      onSubmit(data);
    };
  }
  function closeModal() { $('#modalMask').classList.remove('show'); modalSubmit = null; }
  function readImage(file, cb) {
    if (!file) return cb('');
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 800 / img.width);
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        cb(c.toDataURL('image/jpeg', 0.75));
      };
      img.onerror = () => cb('');
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  }
  function delRow(table, id, label) {
    if (!confirm('确定删除「' + label + '」？此操作不可撤销。')) return;
    db[table] = db[table].filter((r) => Number(r.id) !== Number(id));
    save(); render(); toast('已删除');
  }
  const idOpts = (rows, labelFn) => [{ value: '', label: '— 不关联 —' }].concat(rows.map((r) => ({ value: r.id, label: labelFn(r) })));

  /* ---------- 各模块表单 ---------- */
  function deptForm(id, presetType) {
    const d = id ? dept(id) : null;
    const type = d ? orgType(d) : (presetType === '团队' ? '团队' : '部门');
    const selfAndDesc = new Set();
    if (d) {
      const stack = [d.id];
      while (stack.length) {
        const curId = stack.pop();
        selfAndDesc.add(curId);
        db.depts.forEach((x) => { if (Number(x.parent_id) === curId) stack.push(x.id); });
      }
    }
    const parentOptions = db.depts.filter((x) => !isTeam(x) && !selfAndDesc.has(x.id));
    const cur = dept(selectedDeptId);
    const base = cur && isTeam(cur) ? dept(cur.parent_id) : cur;
    const defaultParent = d ? d.parent_id : (type === '团队' && base ? base.id : 0);
    openForm(d ? `编辑${type}` : `新增${type}`, [
      { name: 'org_type', label: '组织类型', type: 'select', required: true,
        options: [{ value: '部门', label: '部门' }, { value: '团队', label: '团队（部门下附属组织）' }] },
      { name: 'name', label: `${type}名称`, required: true },
      { name: 'code', label: `${type}编号`, required: true },
      { name: 'parent_id', label: '上级部门', type: 'select',
        options: (type === '部门' ? [{ value: 0, label: '— 顶层部门 —' }] : [])
          .concat(parentOptions.map((x) => ({ value: x.id, label: x.name }))) },
      { name: 'leader', label: `${type}负责人`, required: true },
      { name: 'headcount', label: '实际人数', type: 'number', min: 0, default: 0 },
      { name: 'quota', label: '编制人数', type: 'number', min: 0, default: 0 },
      { name: 'founded', label: '成立日期', type: 'date' },
      { name: 'position', label: '组织定位（一句话）', full: true, type: 'textarea' },
      { name: 'duties', label: '核心职责', full: true, type: 'textarea' }
    ], Object.assign({}, d || {}, { org_type: type, parent_id: defaultParent }), (v) => {
      const newType = v.org_type === '团队' ? '团队' : '部门';
      const parentId = Number(v.parent_id);
      const parent = parentId ? dept(parentId) : null;
      if (newType === '团队' && !parent) { toast('团队必须挂接在某个部门下，请选择上级部门', true); return; }
      if (parent && isTeam(parent)) { toast('团队为部门下附属组织，不能再挂接部门或团队', true); return; }
      if (d && newType === '团队' && db.depts.some((x) => Number(x.parent_id) === d.id)) { toast('该组织下已有下属组织，不能改为团队', true); return; }
      if (d && parentId) {
        let curP = parent, guard = 0;
        while (curP && guard++ < 20) { if (curP.id === d.id) { toast('上级部门不能形成循环', true); return; } curP = curP.parent_id ? dept(curP.parent_id) : null; }
      }
      const row = Object.assign({}, d || { id: nextId('depts') }, v, { org_type: newType, parent_id: parentId, headcount: num(v.headcount), quota: num(v.quota) });
      if (d) db.depts = db.depts.map((x) => x.id === d.id ? row : x); else db.depts.push(row);
      save(); closeModal(); render(); toast(newType + '信息已保存');
    });
  }
  function businessForm(id) {
    const b = id ? db.businesses.find((x) => x.id === Number(id)) : null;
    openForm(b ? '编辑业务范围' : '新增业务范围', [
      { name: 'name', label: '业务名称', required: true, full: true },
      { name: 'scope', label: '业务范围', full: true, type: 'textarea', required: true },
      { name: 'boundary', label: '边界（不负责事项）', full: true, type: 'textarea' },
      { name: 'io', label: '输入 / 输出', full: true }
    ], b || { dept_id: db.currentDeptId }, (v) => {
      const row = Object.assign({}, b || { id: nextId('businesses'), dept_id: Number(db.currentDeptId) }, v);
      if (b) db.businesses = db.businesses.map((x) => x.id === b.id ? row : x); else db.businesses.push(row);
      save(); closeModal(); render(); toast('业务范围已保存');
    });
  }
  function collabForm(id) {
    const c = id ? db.collaborations.find((x) => x.id === Number(id)) : null;
    openForm(c ? '编辑协同关系' : '新增协同关系', [
      { name: 'from_dept_id', label: '本方部门', type: 'select', options: db.depts.map((d) => ({ value: d.id, label: d.name })), default: db.currentDeptId, required: true },
      { name: 'to_dept_id', label: '协同部门', type: 'select', options: db.depts.map((d) => ({ value: d.id, label: d.name })), required: true },
      { name: 'type', label: '协同类型', type: 'select', options: COLLAB_TYPE },
      { name: 'frequency', label: '协同频率', placeholder: '每周 / 每月 / 每日' },
      { name: 'matter', label: '协同事项', full: true, required: true },
      { name: 'owner', label: '我方接口人', required: true },
      { name: 'partner', label: '对方接口人', required: true },
      { name: 'note', label: '痛点与备注', full: true, type: 'textarea' }
    ], c || {}, (v) => {
      if (Number(v.from_dept_id) === Number(v.to_dept_id)) { toast('本方部门与协同部门不能相同', true); return; }
      const row = Object.assign({}, c || { id: nextId('collaborations') }, v, { from_dept_id: Number(v.from_dept_id), to_dept_id: Number(v.to_dept_id) });
      if (c) db.collaborations = db.collaborations.map((x) => x.id === c.id ? row : x); else db.collaborations.push(row);
      collabSelected = row.id; save(); closeModal(); render(); toast('协同关系已保存');
    });
  }
  function riskForm(id) {
    const r = id ? db.risks.find((x) => x.id === Number(id)) : null;
    openForm(r ? '编辑风险/问题' : '新增风险/问题', [
      { name: 'title', label: '风险 / 问题描述', full: true, required: true },
      { name: 'project', label: '所属项目', required: true },
      { name: 'type', label: '类型', type: 'select', options: ['风险', '问题'] },
      { name: 'level', label: '等级', type: 'select', options: ['高', '中', '低'] },
      { name: 'impact', label: '影响面 (1-5)', type: 'number', min: 1, max: 5, default: 3 },
      { name: 'goal_id', label: '关联年度目标', type: 'select', options: idOpts(db.goals, (g) => g.title) },
      { name: 'owner', label: '责任人', required: true },
      { name: 'due', label: '计划完成日', type: 'date', required: true },
      { name: 'status', label: '状态', type: 'select', options: ['待处理', '处理中', '已关闭'] },
      { name: 'action', label: '应对措施', full: true, type: 'textarea' },
      { name: 'note', label: '备注', full: true }
    ], r || { type: '风险', level: '中', impact: 3, status: '待处理', due: today() }, (v) => {
      const row = Object.assign({}, r || { id: nextId('risks') }, v, { impact: num(v.impact), goal_id: v.goal_id ? Number(v.goal_id) : '' });
      if (r) db.risks = db.risks.map((x) => x.id === r.id ? row : x); else db.risks.push(row);
      save(); closeModal(); render(); toast('风险记录已保存');
    });
  }
  function affairForm(id) {
    const a = id ? db.affairs.find((x) => x.id === Number(id)) : null;
    openForm(a ? '编辑公共事务' : '新增公共事务', [
      { name: 'name', label: '事务名称', required: true },
      { name: 'category', label: '分类', type: 'select', options: AFFAIR_CATS },
      { name: 'owner', label: '主责任人（唯一）', required: true },
      { name: 'partner', label: '协作人' },
      { name: 'goal_id', label: '关联年度目标', type: 'select', options: idOpts(db.goals, (g) => g.title) },
      { name: 'progress', label: '当前完成度 (%)', type: 'number', min: 0, max: 100, default: 0 },
      { name: 'duty', label: '职责说明', full: true, type: 'textarea', required: true },
      { name: 'target', label: '年度目标与衡量标准', full: true, type: 'textarea' },
      { name: 'note', label: '备注', full: true }
    ], a || { progress: 0 }, (v) => {
      const row = Object.assign({}, a || { id: nextId('affairs') }, v, { progress: num(v.progress), goal_id: v.goal_id ? Number(v.goal_id) : '' });
      if (a) db.affairs = db.affairs.map((x) => x.id === a.id ? row : x); else db.affairs.push(row);
      save(); closeModal(); render(); toast('公共事务已保存');
    });
  }
  function likeForm(affairId) {
    const a = db.affairs.find((x) => x.id === Number(affairId));
    if (!a) return;
    const me = currentUserName();
    const mine = (db.affair_likes || []).find((l) => Number(l.affair_id) === Number(a.id) && l.user_name === me);
    const existing = mine || null;
    openForm((existing ? '修改点赞' : '点赞') + ' · ' + a.name, [
      { name: 'user_name', label: '点赞人', required: true, placeholder: '默认为当前登录账号，可改成他人姓名代录' },
      { name: 'date', label: '点赞日期', type: 'date', required: true },
      { name: 'message', label: '点赞文字内容（选填，最多 100 字）', full: true, type: 'textarea', placeholder: '写一句鼓励或肯定的话…' }
    ], existing || { user_name: me, message: '', date: today() }, (v) => {
      const name = String(v.user_name || '').trim();
      const msg = String(v.message || '').trim();
      const date = String(v.date || today());
      if (!name) { toast('请填写点赞人', true); return; }
      if (msg.length > 100) { toast('点赞文字内容不能超过 100 字', true); return; }
      const dup = (db.affair_likes || []).find((l) => Number(l.affair_id) === Number(a.id) && l.user_name === name && (!existing || l.id !== existing.id));
      if (dup) { toast(`「${name}」已为该事务点过赞，可在明细中修改或取消`, true); return; }
      const row = Object.assign({}, existing || { id: nextId('affair_likes'), affair_id: Number(a.id) }, { user_name: name, message: msg, date, year: yearOf(date), quarter: quarterOf(date) });
      if (existing) db.affair_likes = db.affair_likes.map((l) => l.id === existing.id ? row : l);
      else db.affair_likes.push(row);
      expandedLikes.add(Number(a.id));
      save(); closeModal(); render(); toast(existing ? '点赞已更新' : '点赞成功');
    });
  }
  function goalForm(id) {
    const g = id ? db.goals.find((x) => x.id === Number(id)) : null;
    openForm(g ? '编辑年度目标' : '新增年度目标', [
      { name: 'title', label: '目标描述', full: true, required: true },
      { name: 'type', label: '类型', type: 'select', options: ['OKR', 'KPI'] },
      { name: 'weight', label: '权重 (%)', type: 'number', min: 0, max: 100, default: 10 },
      { name: 'owner', label: '责任人', required: true },
      { name: 'metric', label: '量化指标' },
      { name: 'target', label: '目标值' },
      { name: 'quarter', label: '周期', placeholder: 'Q1-Q4' },
      { name: 'progress', label: '进度 (%)', type: 'number', min: 0, max: 100, default: 0 },
      { name: 'mode', label: '进度模式', type: 'select', options: [{ value: 'manual', label: '手动填报' }, { value: 'auto', label: '自动汇总（关联事务与风险）' }] },
      { name: 'status', label: '状态', type: 'select', options: ['正常', '需关注', '已达成'] },
      { name: 'note', label: '关键举措 / 备注', full: true, type: 'textarea' }
    ], g || { year: db.year, type: 'KPI', weight: 10, mode: 'manual', status: '正常', progress: 0 }, (v) => {
      const row = Object.assign({}, g || { id: nextId('goals'), year: Number(db.year) }, v, { weight: num(v.weight), progress: num(v.progress) });
      if (g) db.goals = db.goals.map((x) => x.id === g.id ? row : x); else db.goals.push(row);
      save(); closeModal(); render(); toast('年度目标已保存');
    });
  }
  function cultureForm(id, kind) {
    const c = id ? db.culture.find((x) => x.id === Number(id)) : null;
    openForm(c ? '编辑内容' : '发布' + (kind || cultureTab), [
      { name: 'title', label: '标题', full: true, required: true },
      { name: 'kind', label: '栏目', type: 'select', options: CULTURE_KINDS },
      { name: 'date', label: '日期', type: 'date', required: true },
      { name: 'author', label: '发布人 / 获奖人', required: true },
      { name: 'tags', label: '标签（逗号分隔）', full: true, placeholder: '攻坚,交付' },
      { name: 'content', label: '正文 / 总结', full: true, type: 'textarea', required: true },
      { name: 'image', label: '配图', type: 'image', full: true }
    ], c || { kind: kind || cultureTab, date: today() }, (v) => {
      const row = Object.assign({}, c || { id: nextId('culture') }, v);
      if (c) db.culture = db.culture.map((x) => x.id === c.id ? row : x); else db.culture.push(row);
      cultureTab = row.kind;
      save(); closeModal(); render(); toast('内容已发布');
    });
    const fileInput = $('#modalBody input[type="file"]');
    if (fileInput) fileInput.addEventListener('change', () => {
      readImage(fileInput.files[0], (dataUrl) => { $('#modalBody input[name="image"]').value = dataUrl; });
    });
  }

  /* ---------- Event Delegation ---------- */
  $('#content').addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act, id = Number(el.dataset.id), val = el.dataset.val;
    switch (act) {
      case 'nav': route = el.dataset.route; collabSelected = null; render(); break;
      case 'select-dept': selectedDeptId = id; render(); break;
      case 'toggle-dept-branch':
        if (collapsedDepts.has(id)) collapsedDepts.delete(id); else collapsedDepts.add(id);
        render(); break;
      case 'org-expand-all': collapsedDepts.clear(); render(); break;
      case 'org-collapse-all':
        collapsedDepts = new Set(db.depts.filter((d) => db.depts.some((x) => Number(x.parent_id) === d.id)).map((d) => d.id));
        render(); break;
      case 'set-current-dept':
        db.currentDeptId = id; selectedDeptId = id; collabSelected = null; save(); render();
        toast('已切换中心部门：' + dept(id).name); break;
      case 'edit-dept': deptForm(id); break;
      case 'add-dept': deptForm(null, el.dataset.orgType || '部门'); break;
      case 'del-dept':
        if (db.depts.filter((d) => Number(d.parent_id) === id).length) { toast('请先删除或迁移其下属组织', true); break; }
        delRow('depts', id, dept(id).name); break;
      case 'add-business': businessForm(); break;
      case 'edit-business': businessForm(id); break;
      case 'del-business': delRow('businesses', id, (db.businesses.find((x) => x.id === id) || {}).name); break;
      case 'add-collab': collabForm(); break;
      case 'edit-collab': collabForm(id); break;
      case 'del-collab': delRow('collaborations', id, (db.collaborations.find((x) => x.id === id) || {}).matter); break;
      case 'view-collab': collabSelected = collabSelected === id ? null : id; render(); break;
      case 'select-collab-dept': {
        const c = db.collaborations.find((x) => (Number(x.from_dept_id) === Number(db.currentDeptId) && Number(x.to_dept_id) === id) || (Number(x.to_dept_id) === Number(db.currentDeptId) && Number(x.from_dept_id) === id));
        if (c) { collabSelected = c.id; render(); } else toast('该部门暂无直接协同关系');
        break;
      }
      case 'filter-collab': collabFilter = val; render(); break;
      case 'add-risk': riskForm(); break;
      case 'edit-risk': riskForm(id); break;
      case 'del-risk': delRow('risks', id, (db.risks.find((x) => x.id === id) || {}).title); break;
      case 'close-risk': {
        const r = db.risks.find((x) => x.id === id);
        if (r) { r.status = '已关闭'; save(); render(); toast('已关闭并归档：' + r.title); }
        break;
      }
      case 'add-culture': cultureForm(null, el.dataset.kind || cultureTab); break;
      case 'edit-culture': cultureForm(id); break;
      case 'del-culture': delRow('culture', id, (db.culture.find((x) => x.id === id) || {}).title); break;
      case 'culture-tab': cultureTab = val; render(); break;
      case 'affairs-view': affairsView = val; render(); break;
      case 'add-affair': affairForm(); break;
      case 'edit-affair': affairForm(id); break;
      case 'del-affair':
        db.affair_likes = (db.affair_likes || []).filter((l) => Number(l.affair_id) !== Number(id));
        delRow('affairs', id, (db.affairs.find((x) => x.id === id) || {}).name); break;
      case 'like-affair': likeForm(id); break;
      case 'toggle-likes':
        if (expandedLikes.has(id)) expandedLikes.delete(id); else expandedLikes.add(id);
        render(); break;
      case 'unlike': {
        const l = (db.affair_likes || []).find((x) => x.id === id);
        if (!l) break;
        if (!confirm('确定取消「' + l.user_name + '」的点赞？')) break;
        db.affair_likes = (db.affair_likes || []).filter((x) => x.id !== id);
        save(); render(); toast('已取消点赞');
        break;
      }
      case 'like-quarter': likeStatsQuarter = val || 'all'; render(); break;
      case 'add-goal': goalForm(); break;
      case 'edit-goal': goalForm(id); break;
      case 'del-goal': delRow('goals', id, (db.goals.find((x) => x.id === id) || {}).title); break;
    }
  });
  $('#content').addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.change === 'topn') { db.topN = Number(t.value); save(); render(); toast('TopN 已更新为 Top' + db.topN); }
    if (t.dataset.change === 'like-year') { likeStatsYear = Number(t.value); likeStatsQuarter = 'all'; render(); }
  });
  $('#nav').addEventListener('click', (e) => {
    const el = e.target.closest('[data-act="nav"]');
    if (el) { route = el.dataset.route; collabSelected = null; render(); }
  });
  $('#deptSelect').addEventListener('change', (e) => {
    db.currentDeptId = Number(e.target.value); selectedDeptId = db.currentDeptId; collabSelected = null; save(); render();
  });
  $('#yearSelect').addEventListener('change', (e) => { db.year = Number(e.target.value); save(); render(); });
  $('#modalClose').onclick = closeModal;
  $('#modalMask').addEventListener('click', (e) => { if (e.target === $('#modalMask')) closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

  /* ---------- 导入导出与重置 ---------- */
  $('#btnExport').onclick = () => {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = '团队管理系统_数据备份_' + today() + '.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('数据已导出');
  };
  $('#btnImport').onclick = () => $('#fileImport').click();
  $('#fileImport').addEventListener('change', (e) => {
    const f = e.target.files[0]; if (!f) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(ev.target.result);
        if (!parsed || !Array.isArray(parsed.depts)) throw new Error('invalid');
        if (!confirm('导入将覆盖当前全部数据，确定继续？')) return;
        TABLES.forEach((t) => { if (!Array.isArray(parsed[t])) parsed[t] = []; });
        db = parsed; save(); selectedDeptId = Number(db.currentDeptId); render(); toast('数据导入成功');
      } catch (err) { toast('导入失败：JSON 格式不正确', true); }
    };
    reader.readAsText(f);
    e.target.value = '';
  });
  $('#btnReset').onclick = () => {
    if (!confirm('恢复演示数据将覆盖当前全部内容，确定继续？')) return;
    db = clone(window.SEED_DB); save(); selectedDeptId = Number(db.currentDeptId); collabSelected = null; render(); toast('已恢复演示数据');
  };

  /* ---------- 本地账号登录与启动 ---------- */
  function showLoginError(msg) { $('#loginError').textContent = msg || ''; }
  function showLogin() {
    $('#appShell').style.display = 'none';
    $('#loginScreen').style.display = 'flex';
    showLoginError('');
    const input = $('#loginUser');
    if (input) setTimeout(() => input.focus(), 60);
  }
  function openPasswordDialog() {
    if (!cloudSession) return;
    openForm('修改密码 · ' + ((cloudSession.user && cloudSession.user.username) || ''), [
      { name: 'oldPassword', label: '当前密码', type: 'password', required: true },
      { name: 'newPassword', label: '新密码（至少 6 位）', type: 'password', required: true },
      { name: 'confirmPassword', label: '确认新密码', type: 'password', required: true }
    ], {}, async (v) => {
      if (String(v.newPassword).length < 6) { toast('新密码至少 6 位', true); return; }
      if (v.newPassword !== v.confirmPassword) { toast('两次输入的新密码不一致', true); return; }
      const r = await cloud.auth.changePassword(v.oldPassword, v.newPassword);
      if (r.error) { toast('修改失败：' + r.error.message, true); return; }
      closeModal();
      toast('密码已修改');
    });
  }
  async function enterApp(session) {
    cloudSession = session;
    $('#loginScreen').style.display = 'none';
    $('#appShell').style.display = 'flex';
    const u = session.user || {};
    const chip = $('#userChip');
    chip.textContent = u.name || u.username || '已登录';
    chip.title = '账号：' + (u.username || '-') + ' · 点击修改密码';
    chip.onclick = openPasswordDialog;
    setSync('加载中…');
    try {
      await loadFromCloud();
      if (!$('#syncBadge').classList.contains('badge-red')) setSync('已保存');
      selectedDeptId = Number(db.currentDeptId);
      render();
    } catch (err) {
      setSync('加载失败', true);
      toast('数据加载失败：' + (err && err.message ? err.message : '请刷新重试'), true);
    }
  }
  async function boot() {
    try {
      const { data: session } = await cloud.auth.getSession();
      if (!session) { showLogin(); return; }
      await enterApp(session);
    } catch (err) {
      showLogin();
      showLoginError(err && err.message ? err.message : '初始化失败，请确认本地服务已启动');
    }
  }
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    showLoginError('');
    const username = $('#loginUser').value.trim();
    const password = $('#loginPass').value;
    if (!username || !password) { showLoginError('请输入用户名和密码'); return; }
    const btn = $('#btnLogin');
    btn.disabled = true;
    btn.textContent = '登录中…';
    try {
      const { data, error } = await cloud.auth.signIn({ username, password });
      if (error) { showLoginError(error.message || '登录失败，请重试'); return; }
      $('#loginPass').value = '';
      await enterApp(data);
    } catch (err) {
      showLoginError('登录失败：' + (err && err.message ? err.message : '请检查服务是否运行'));
    } finally {
      btn.disabled = false;
      btn.textContent = '登录';
    }
  });
  $('#btnLogout').onclick = async () => {
    if (!confirm('确定退出登录？')) return;
    await cloud.auth.signOut();
    cloudSession = null; lastSnapshot = null; settingsRowId = null;
    showLogin();
  };
  boot();
})();
