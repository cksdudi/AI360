/**
 * AI 360 — 교육대상 구분(전체 · 간부 · AI리더 · 기타)별 필수교육 이수 기준
 *
 *  - 직원마다 네 구분의 해당 여부를 각각 표시 (한 사람이 여러 구분에 해당할 수 있음)
 *      처음 값: 전체 = 모두 해당 / 간부 = 지정한 직급 / AI리더 = 없음 / 기타 = 간부도 AI리더도 아닌 직원
 *  - 교육마다 「어느 구분의 필수교육인지」를 지정 (course.reqGroups)
 *  - 직원이 들어야 할 필수교육 = 본인이 해당하는 모든 구분의 필수교육 (전체 대상 교육 포함)
 *  - 이수 기준도 구분마다 정하고, 여러 구분에 해당하면 가장 높은 기준을 적용
 *  - 이수율은 모든 화면 · 보고서 · 공동활용 자료가 stat() 하나로 계산
 *  - 같은 교육의 1기 · 2기는 한 개로 셈
 */
(function () {
  'use strict';

  const Store = window.AI360Store;
  const { esc, showToast, downloadExcel } = window.AI360Utils;
  const { isEmployeeEligibleForCourse } = window.AI360Seed;
  const DB = () => Store.getDB();
  const IDS = ['T', 'E', 'L', 'O'];
  const NAMES = { T: '전체', E: '간부', L: 'AI리더', O: '기타' };
  const RANKS = ['과장', '서기관', '사무관', '주무관'];
  const COLOR = { T: '#64748b', E: '#1d4ed8', L: '#0d9488', O: '#f59e0b' };
  const ENDED = ['만족도 조사', '결과보고 완료'];
  const r1 = (x) => Math.round(x * 10) / 10;

  /* ---------------- 1. 설정 ---------------- */
  // 이전 판(A 간부 · B 서기관급 · C 실무자) 설정을 새 구분으로 옮김
  const OLD = { A: 'E', B: 'L', C: 'O' };
  const upgradeIds = (list) => {
    const l = Array.isArray(list) ? list : [];
    if (['A', 'B', 'C'].every((x) => l.includes(x))) return ['T'];
    return IDS.filter((id) => l.some((x) => (OLD[x] || x) === id));
  };
  const cleanNeed = (n) => (n === 'all' ? 'all' : Math.max(1, Math.round(Number(n)) || 1));
  function config() {
    const d = DB(); const s = d.groupConfig || {};
    const need = {}; let exeRanks = ['과장']; let members = {};
    if (s.v === 2) {
      IDS.forEach((id) => { need[id] = cleanNeed((s.need || {})[id]); });
      exeRanks = Array.isArray(s.exeRanks) ? s.exeRanks : exeRanks; members = s.members || {};
    } else {
      const g = s.groups || {}; const old = d.metricConfig && d.metricConfig.reqRule === 'all' ? 'all' : 1;
      need.T = old; need.E = g.A ? cleanNeed(g.A.need) : old; need.L = g.B ? cleanNeed(g.B.need) : old; need.O = g.C ? cleanNeed(g.C.need) : old;
      if (s.ranks) exeRanks = RANKS.filter((r) => s.ranks[r] === 'A');
      Object.entries(s.members || {}).forEach(([id, x]) => { if (OLD[x]) members[id] = { E: OLD[x] === 'E', L: OLD[x] === 'L', O: OLD[x] === 'O' }; });
    }
    return { need, exeRanks, members };
  }
  function save(patch, log) {
    const c = config();
    DB().groupConfig = { v: 2, need: patch.need || c.need, exeRanks: patch.exeRanks || c.exeRanks, members: patch.members || c.members };
    if (log) Store.addAuditLog('교육대상 구분 설정', log);
  }
  // 직원의 구분별 해당 여부 { T, E, L, O }
  function flags(emp, cfg) {
    const c = cfg || config(); const m = c.members[emp.id] || {};
    const f = { T: m.T !== undefined ? m.T : true, E: m.E !== undefined ? m.E : c.exeRanks.includes(emp.rank), L: m.L !== undefined ? m.L : false };
    f.O = m.O !== undefined ? m.O : !f.E && !f.L;
    return f;
  }
  const groupsOf = (emp, cfg) => { const f = flags(emp, cfg); return IDS.filter((id) => f[id]); };
  const label = (ids) => ids.map((id) => NAMES[id]).join(' · ');
  // list: [[직원 id, { T?: true|false|null, … }], …]  null = 처음 값(자동)으로 되돌림
  function setMembers(list) {
    const m = Object.assign({}, config().members);
    list.forEach(([id, p]) => {
      const cur = Object.assign({}, m[id]);
      IDS.forEach((k) => { if (p[k] === null) delete cur[k]; else if (p[k] !== undefined) cur[k] = !!p[k]; });
      if (Object.keys(cur).length) m[id] = cur; else delete m[id];
    });
    save({ members: m });
  }

  // 명단에서 한 칸을 바꿀 때 : 처음 값과 같은 칸은 직접 지정으로 남기지 않음
  function setFlag(emp, id, on) {
    setMembers([[emp.id, { [id]: on }]]);
    IDS.slice().reverse().forEach((k) => {
      const before = flags(emp); const cur = (config().members[emp.id] || {})[k];
      if (cur === undefined) return;
      setMembers([[emp.id, { [k]: null }]]);
      const after = flags(emp);
      if (IDS.some((x) => before[x] !== after[x])) setMembers([[emp.id, { [k]: cur }]]);
    });
    return flags(emp);
  }

  /* ---------------- 2. 구분별 필수교육 ---------------- */
  // 따로 지정하지 않은 필수교육은 신청 대상에 맞춰 구분을 정함
  function defaultGroups(course) {
    const t = String(course.targetType || '');
    if (/^간부/.test(t)) return ['E'];
    if (t === 'AI리더') return ['L'];
    if (t === '기타' || /^(리더|실무자)/.test(t)) return ['O'];
    return ['T'];
  }
  function reqGroupsOf(course) {
    if (!course || !course.required) return [];
    const g = upgradeIds(course.reqGroups);
    return g.length ? g : defaultGroups(course);
  }
  const trackTitle = (course) => String(course.title).replace(/\s*\(\s*\d+\s*기\s*\)\s*$/, '').trim();
  function tracks(list) {
    const m = new Map();
    list.forEach((c) => { const k = trackTitle(c); if (!m.has(k)) m.set(k, { key: k, title: k, courses: [] }); m.get(k).courses.push(c); });
    return [...m.values()];
  }

  // 계산에 필요한 값을 한 번에 준비
  function context(completions) {
    const cfg = config(); const d = DB(); const memo = {};
    const own = {}; IDS.forEach((id) => { own[id] = tracks(d.courses.filter((c) => reqGroupsOf(c).includes(id))); });
    // 구분 묶음(예: 전체+간부)이 들어야 할 필수교육 · 이수 기준
    const plan = (ids) => {
      const k = ids.join(''); if (memo[k]) return memo[k];
      const cs = d.courses.filter((c) => reqGroupsOf(c).some((g) => ids.includes(g))); const ts = tracks(cs);
      const ended = ts.filter((t) => t.courses.some((c) => ENDED.includes(c.status))).length;
      const need = ts.length ? Math.max(0, ...ids.map((id) => (cfg.need[id] === 'all' ? ended : cfg.need[id]))) : 0;
      memo[k] = { total: ts.length, need, set: new Set(cs.map((c) => c.id)) }; return memo[k];
    };
    const keyOf = {}; d.courses.forEach((c) => { keyOf[c.id] = trackTitle(c); });
    const by = {}; (completions || d.completions).forEach((c) => { (by[c.employeeId] = by[c.employeeId] || []).push(c.courseId); });
    const count = (empId, p) => new Set((by[empId] || []).filter((c) => p.set.has(c)).map((c) => keyOf[c])).size;
    return { cfg, own, plan, count };
  }
  function status(emp, ctx) {
    const x = ctx || context(); const ids = groupsOf(emp, x.cfg); const p = x.plan(ids);
    const done = x.count(emp.id, p); const target = p.total > 0 && p.need > 0;
    return { groups: ids, label: label(ids.length > 1 ? ids.filter((g) => g !== 'T') : ids) || '구분 없음', need: p.need, total: p.total, done, target, ok: !target || done >= p.need };
  }
  const isReqFor = (empId, course) => { const e = Store.getEmployeeById(empId); if (!e) return false; const g = groupsOf(e); return reqGroupsOf(course).some((x) => g.includes(x)); };

  /**
   * 이수율 : 본인에게 적용되는 기준을 채운 직원 ÷ 필수교육이 있는 직원
   * 전체 줄은 모든 직원을 각자의 기준으로, 간부 · AI리더 · 기타 줄은 「전체 대상 + 해당 구분」 필수교육으로 계산
   * steps[k-1] = 필수교육을 k개 이상 수료한 비율
   */
  function stat(emps, completions) {
    const x = context(completions); const G = {};
    IDS.forEach((id) => { const p = id === 'T' ? null : x.plan(['T', id]); G[id] = { id, name: NAMES[id], people: 0, den: 0, num: 0, total: p ? p.total : 0, need: p ? p.need : null, own: x.own[id].length, cum: [] }; });
    let none = 0; const miss = [];
    const add = (r, done, ok) => { r.den++; if (ok) r.num++; for (let k = 0; k < done; k++) r.cum[k] = (r.cum[k] || 0) + 1; };
    emps.forEach((e) => {
      const s = status(e, x);
      s.groups.forEach((id) => { G[id].people++; });
      if (!s.target) { none++; return; }
      G.T.total = Math.max(G.T.total, s.total); add(G.T, s.done, s.ok);
      if (!s.ok) miss.push({ emp: e, s });
      s.groups.filter((id) => id !== 'T').forEach((id) => {
        const p = x.plan(s.groups.includes('T') ? ['T', id] : [id]); if (!p.total || !p.need) return;
        const n = x.count(e.id, p); add(G[id], n, n >= p.need);
      });
    });
    const K = Math.max(3, ...IDS.map((id) => G[id].total), ...IDS.map((id) => (G[id].den ? G[id].need || 0 : 0)));
    IDS.forEach((id) => { const r = G[id]; r.cum = Array.from({ length: K }, (_, k) => r.cum[k] || 0); r.rate = r.den ? r1((r.num / r.den) * 100) : null; r.steps = r.cum.map((n, k) => (r.den && k < r.total ? r1((n / r.den) * 100) : null)); });
    return { value: G.T.rate, num: G.T.num, den: G.T.den, all: G.T, groups: IDS.filter((id) => id !== 'T').map((id) => G[id]), K, none, miss, ctx: x };
  }

  const needText = (n) => (n === 'all' ? '종료된 필수교육 전부' : `${n}개 이상`);
  const ruleText = () => { const c = config(); return IDS.map((id) => `${id}:${c.need[id]}`).join(','); };
  const ruleLabel = () => { const c = config(); return IDS.map((id) => `${NAMES[id]} ${needText(c.need[id])}`).join(' · '); };

  /* ---------------- 3. 그래프 (1개 이상 · 2개 이상 · 3개 이상 … 를 한 그래프로) ---------------- */
  function chartHTML(S) {
    const series = (S.all.den ? [S.all] : []).concat(S.groups.filter((g) => g.den));
    if (!series.length) return '<div class="empty-hint">지정된 필수교육이 없습니다. 분석·보고 › 필수교육 이수에서 구분별 필수교육을 지정해 주세요.</div>';
    const bw = 48; const gap = 6; const n = series.length; const gw = Math.max(280, n * (bw + gap) + 60);
    const L = 44; const top = 34; const ph = 240; const W = L + gw * S.K + 10; const H = top + ph + 34;
    const peak = Math.max(...series.flatMap((s) => s.steps.filter((v) => v !== null)));
    const max = [10, 20, 40, 60, 80, 100].find((v) => v >= peak * 1.1) || 100;
    const y = (v) => top + ph - (v / max) * ph;
    let g = '';
    for (let i = 0; i <= 4; i++) { const v = (max / 4) * i; g += `<line x1="${L}" x2="${W - 10}" y1="${y(v)}" y2="${y(v)}" stroke="#e2e8f0"/><text x="${L - 7}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="#64748b">${r1(v)}%</text>`; }
    for (let k = 0; k < S.K; k++) {
      const x0 = L + gw * k + (gw - n * (bw + gap) + gap) / 2;
      series.forEach((s, i) => {
        const v = s.steps[k]; const x = x0 + i * (bw + gap); const cx = x + bw / 2;
        if (v === null) { g += `<text x="${cx}" y="${top + ph - 6}" text-anchor="middle" font-size="11" fill="#64748b">–<title>${esc(s.name)}의 필수교육은 ${s.total}개입니다</title></text>`; return; }
        const h = (v / max) * ph; const r = Math.min(4, h); const yt = top + ph - h; const std = s.need === k + 1;
        const nm = s.name;
        g += `<g><title>${esc(nm)} · 필수교육 ${k + 1}개 이상 수료: ${s.cum[k].toLocaleString()} / ${s.den.toLocaleString()}명 (${v}%)${std ? ' — 이 구분의 이수 기준' : ''}</title>
          <rect x="${x}" y="${top}" width="${bw}" height="${ph}" fill="transparent"/>
          ${h > 0 ? `<path d="M${x},${top + ph} V${yt + r} Q${x},${yt} ${x + r},${yt} H${x + bw - r} Q${x + bw},${yt} ${x + bw},${yt + r} V${top + ph} Z" fill="${COLOR[s.id]}"/>` : ''}
          <text x="${cx}" y="${yt - 5}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#0f172a">${v}%</text>
          ${std ? `<text x="${cx}" y="${yt - 19}" text-anchor="middle" font-size="11" font-weight="700" fill="#0f172a">★기준</text>` : ''}</g>`;
      });
      g += `<text x="${L + gw * k + gw / 2}" y="${H - 12}" text-anchor="middle" font-size="13" font-weight="700" fill="#334155">${k + 1}개 이상</text>`;
    }
    g += `<line x1="${L}" x2="${W - 10}" y1="${top + ph}" y2="${top + ph}" stroke="#94a3b8"/>`;
    return `<div class="gx-req-legend">${series.map((s) => `<span><i style="background:${COLOR[s.id]}"></i>${esc(s.name)} <small>${s.den.toLocaleString()}명</small></span>`).join('')}<span>★ 구분별 이수 기준</span></div>
      <div class="lc-scroll"><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="필수교육 수료 개수별 이수율">${g}</svg></div>`;
  }
  function tableHTML(S) {
    const row = (s) => `<tr><td><strong>${esc(s.name)}</strong></td><td>${s.people.toLocaleString()}명</td><td>${s.id === 'T' ? `최대 ${s.total}개` : `${s.total}개`}</td><td>${s.id === 'T' ? '각자 기준' : s.den ? `${s.need}개 이상` : '대상 아님'}</td><td><strong>${s.rate === null ? '-' : `${s.rate}%`}</strong> <small class="text-muted">${s.den ? `${s.num.toLocaleString()} / ${s.den.toLocaleString()}명` : ''}</small></td>${s.steps.map((v, k) => `<td>${v === null ? '-' : `${v}% <small class="text-muted">${s.cum[k].toLocaleString()}명</small>`}</td>`).join('')}</tr>`;
    return `<div class="table-wrap mt-12"><table class="data-table compact"><thead><tr><th>교육대상 구분</th><th>해당 인원</th><th>들어야 할 필수교육</th><th>이수 기준</th><th>이수율</th>${Array.from({ length: S.K }, (_, k) => `<th>${k + 1}개 이상</th>`).join('')}</tr></thead><tbody>${row(S.all)}${S.groups.map(row).join('')}</tbody></table></div>`;
  }
  const cardOf = (S) => `<div class="card mb-16"><div class="card-header"><div><h3>필수교육 수료 개수별 이수율</h3><small class="text-muted">간부 · AI리더 · 기타의 필수교육에는 「전체」 대상 교육도 포함됩니다 · 같은 교육의 1기·2기는 1개로 셉니다</small></div></div>${chartHTML(S)}${tableHTML(S)}${S.none ? `<small class="text-muted">필수교육 대상이 아닌 직원 ${S.none.toLocaleString()}명은 제외했습니다.</small>` : ''}</div>`;
  const cardHTML = (emps, completions) => cardOf(stat(emps, completions));

  /* ---------------- 4. 화면 : 분석 · 보고 › 필수교육 이수 ---------------- */
  let orgSel = ''; let source = 'all';
  function render(c) {
    const d = DB(); const M = window.AI360Metrics; const cfg = config();
    const emps = Store.filterEmployeesByScope(orgSel ? { org: orgSel } : {});
    const S = stat(emps, M.pick(d.completions, source));
    const ALL = tracks(d.courses.slice().sort((a, b) => a.date.localeCompare(b.date)));
    const fl = d.employees.map((e) => [e, flags(e, cfg)]);
    const cnt = {}; IDS.forEach((id) => { cnt[id] = fl.filter((x) => x[1][id]).length; });
    const direct = Object.keys(cfg.members).length;
    const short = S.groups.filter((g) => g.den && g.need > g.total).map((g) => g.name);
    const can = (id, t) => t.courses.some((x) => fl.some(([e, f]) => f[id] && isEmployeeEligibleForCourse(e, x)));
    const kpi = (g) => `<div class="kpi-card ${g.id === 'T' ? 'highlight' : ''}"><div class="kpi-label">${g.id === 'T' ? '전체 필수교육 이수율' : esc(g.name)}</div><div class="kpi-value">${g.rate === null ? '-' : `${g.rate}%`}</div><div class="kpi-sub">${g.den ? `${g.num.toLocaleString()} / ${g.den.toLocaleString()}명${g.id === 'T' ? ' · 각자 기준 충족' : ` · 필수 ${g.total}개 중 ${g.need}개 이상`}` : g.people ? '필수교육 미지정' : '해당 직원 없음'}</div></div>`;
    c.innerHTML = `
      <div class="page-head"><div><span class="section-eyebrow">교육대상 구분별 기준</span><h1 class="page-title">필수교육 이수</h1><p class="page-desc">전체 · 간부 · AI리더 · 기타마다 필수교육과 이수 기준을 다르게 적용합니다</p></div><div class="head-actions"><button class="btn btn-outline" id="rq-xlsx">📥 미이수자 엑셀 (${S.miss.length.toLocaleString()}명)</button></div></div>
      <div class="gx-filters mb-12"><select id="rq-org" class="form-select select-xs" aria-label="소속기관"><option value="">모든 소속기관</option>${d.orgs.map((o) => `<option ${o.name === orgSel ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select><div class="gx-src"><button class="filter-pill ${source === 'all' ? 'active' : ''}" data-rq-src="all">전체 (가상 포함)</button><button class="filter-pill ${source === 'actual' ? 'active' : ''}" data-rq-src="actual">화면 입력분만</button></div></div>
      ${short.length ? `<div class="gx-note">⚠ ${short.join(' · ')}: 필수교육 수보다 이수 기준이 커서 아무도 이수할 수 없습니다. 아래에서 기준이나 필수교육을 고쳐 주세요.</div>` : ''}
      <div class="kpi-grid kpi-grid-4 mb-16">${[S.all].concat(S.groups).map(kpi).join('')}</div>
      ${cardOf(S)}
      <form class="card" id="rq-form"><div class="card-header"><div><h3>교육대상 구분과 이수 기준 설정</h3><small class="text-muted">저장하면 모든 화면과 보고서의 필수교육 이수율에 적용됩니다</small></div></div>
        <h4 class="sub-heading">1. 구분별 이수 기준</h4>
        <div class="table-wrap mb-8"><table class="data-table compact"><thead><tr><th>교육대상 구분</th><th>해당 인원</th><th>처음 값</th><th>이수 기준</th></tr></thead><tbody>${IDS.map((id) => { const v = cfg.need[id]; const mx = Math.max(ALL.length ? 5 : 1, v === 'all' ? 0 : v); return `<tr><td><strong>${NAMES[id]}</strong></td><td>${cnt[id].toLocaleString()}명</td><td><small>${{ T: '모든 직원', E: `${cfg.exeRanks.join(' · ') || '없음'}`, L: '없음 — 명단에서 지정', O: '간부도 AI리더도 아닌 직원' }[id]}</small></td><td><select name="need${id}" class="form-select" aria-label="${NAMES[id]} 이수 기준">${Array.from({ length: mx }, (_, i) => `<option value="${i + 1}" ${v === i + 1 ? 'selected' : ''}>${i + 1}개 이상 수료</option>`).join('')}<option value="all" ${v === 'all' ? 'selected' : ''}>종료된 필수교육 전부</option></select></td></tr>`; }).join('')}</tbody></table></div>
        <p class="text-muted mb-16">여러 구분에 해당하는 직원에게는 가장 높은 기준을 적용합니다.</p>
        <h4 class="sub-heading">2. 간부로 볼 직급</h4>
        <div class="gx-rank mb-8">${RANKS.map((rk) => `<label><input type="checkbox" name="exe" value="${rk}" ${cfg.exeRanks.includes(rk) ? 'checked' : ''}> ${rk}</label>`).join('')}</div>
        <p class="text-muted mb-16">사람마다 다르게 정하려면 <button type="button" class="link-btn" id="rq-roster"><strong>교육생 명단</strong></button>에서 전체 · 간부 · AI리더 · 기타를 직접 체크하세요. 현재 직접 체크한 직원 ${direct.toLocaleString()}명.</p>
        <h4 class="sub-heading">3. 구분별 필수교육</h4>
        <div class="table-wrap"><table class="data-table compact"><thead><tr><th>교육</th><th>신청 대상</th>${IDS.map((id) => `<th class="text-center">${NAMES[id]}</th>`).join('')}</tr></thead><tbody>${ALL.map((t, i) => { const on = new Set(t.courses.flatMap((x) => reqGroupsOf(x))); return `<tr><td>${esc(t.title)} <small class="text-muted">${t.courses.map((x) => esc(x.date)).join(', ')}</small></td><td><small>${esc([...new Set(t.courses.map((x) => x.targetType))].join(', '))}</small></td>${IDS.map((id) => `<td class="text-center"><label class="gx-chk"><input type="checkbox" name="t${i}" value="${id}" ${on.has(id) ? 'checked' : ''} aria-label="${esc(t.title)} — ${NAMES[id]} 필수"></label>${on.has(id) && cnt[id] && !can(id, t) ? '<small class="gx-warn">신청 대상 아님</small>' : ''}</td>`).join('')}</tr>`; }).join('')}</tbody></table></div>
        <p class="text-muted">체크를 모두 풀면 필수교육이 아닌 교육이 됩니다. 1기·2기는 함께 적용됩니다.</p>
        <button class="btn btn-primary" type="submit">설정 저장</button></form>`;
    c.querySelector('#rq-org').addEventListener('change', (e) => { orgSel = e.target.value; render(c); });
    c.querySelectorAll('[data-rq-src]').forEach((b) => b.addEventListener('click', () => { source = b.dataset.rqSrc; render(c); }));
    c.querySelector('#rq-roster').addEventListener('click', () => { Store.setActiveMenu('admin-roster'); window.scrollTo({ top: 0 }); });
    c.querySelector('#rq-xlsx').addEventListener('click', () => downloadExcel('AI360_필수교육_미이수자.xlsx', '미이수자', [['소속기관', '실·국', '부서', '직급', '이름', '교육대상 구분', '이수 기준(개)', '수료한 필수교육(개)', '더 들어야 할 수(개)']].concat(S.miss.map(({ emp: e, s }) => [e.org, e.bureau, e.dept, e.rank, e.name, label(s.groups), s.need, s.done, s.need - s.done]))));
    bindExclusive(c.querySelector('#rq-form'));
    c.querySelector('#rq-form').addEventListener('submit', (e) => {
      e.preventDefault(); const fd = new FormData(e.target);
      const pick = ALL.map((_, i) => fd.getAll(`t${i}`)); const need = {}; const err = [];
      IDS.forEach((id) => { need[id] = cleanNeed(fd.get(`need${id}`)); });
      IDS.forEach((id) => {
        const total = pick.filter((p) => p.includes('T') || p.includes(id)).length;
        if (need[id] !== 'all' && total > 0 && need[id] > total) err.push(`${NAMES[id]}: 필수교육 ${total}개인데 기준이 ${need[id]}개`);
      });
      if (err.length) { showToast(`${err.join(' / ')} — 필수교육을 더 지정하거나 기준을 낮춰 주세요.`, 'warning'); return; }
      ALL.forEach((t, i) => t.courses.forEach((x) => { x.required = pick[i].length > 0; x.reqGroups = pick[i].slice(); }));
      save({ need, exeRanks: fd.getAll('exe') }, IDS.map((id) => `${NAMES[id]} ${needText(need[id])}`).join(' · '));
      Store.saveDB(true); showToast('구분별 필수교육 기준을 저장했습니다.', 'success');
    });
  }

  /* ---------------- 5. 교육 만들기 · 수정 화면의 구분 선택 ---------------- */
  function pickerHTML(selected, name) {
    const sel = upgradeIds(selected);
    return `<div class="gx-pick" role="group" aria-label="교육대상 구분"><span>교육대상 구분</span>${IDS.map((id) => `<label><input type="checkbox" name="${name}" value="${id}" ${sel.includes(id) ? 'checked' : ''}> ${NAMES[id]}</label>`).join('')}</div>`;
  }
  const readPicker = (root, name) => [...root.querySelectorAll(`input[name="${name}"]:checked`)].map((x) => x.value);
  // 「전체」는 모든 직원을 포함하므로 다른 구분과 함께 선택하지 않음
  function bindExclusive(root) {
    root.addEventListener('change', (e) => {
      const x = e.target; if (x.type !== 'checkbox' || !x.checked || !IDS.includes(x.value)) return;
      root.querySelectorAll(`input[type="checkbox"][name="${x.name}"]`).forEach((y) => { if (y !== x && (x.value === 'T' || y.value === 'T')) y.checked = false; });
    });
  }

  window.AI360Req = { IDS, NAMES, config, flags, groupsOf, label, setMembers, setFlag, reqGroupsOf, defaultGroups, context, status, isReqFor, stat, needText, ruleText, ruleLabel, chartHTML, cardHTML, render, pickerHTML, readPicker, bindExclusive };
})();
