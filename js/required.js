/**
 * AI 360 — 그룹별 필수교육 이수 기준
 *
 *  - 교육대상자를 A · B · C 그룹으로 나눔 : 직급으로 자동 배정하고, 필요한 사람만 직접 지정
 *  - 교육마다 「어느 그룹의 필수교육인지」를 지정 (course.reqGroups)
 *  - 그룹마다 이수 기준(몇 개 이상 수료)을 따로 정함
 *  - 이수율은 모든 화면 · 보고서 · 공동활용 자료가 stat() 하나로 계산
 *  - 같은 교육의 1기 · 2기는 한 개로 셈
 */
(function () {
  'use strict';

  const Store = window.AI360Store;
  const { esc, showToast, downloadExcel } = window.AI360Utils;
  const { isEmployeeEligibleForCourse } = window.AI360Seed;
  const DB = () => Store.getDB();
  const IDS = ['A', 'B', 'C'];
  const RANKS = ['과장', '서기관', '사무관', '주무관'];
  const COLOR = { A: '#1d4ed8', B: '#0d9488', C: '#f59e0b', T: '#64748b' };
  const ENDED = ['만족도 조사', '결과보고 완료'];
  const r1 = (x) => Math.round(x * 10) / 10;

  /* ---------------- 1. 설정 ---------------- */
  function config() {
    const d = DB(); const s = d.groupConfig || {};
    const old = d.metricConfig && d.metricConfig.reqRule === 'all' ? 'all' : 1; // 이전 판의 「전부」 설정 승계
    const base = { A: '간부', B: '서기관급', C: '실무자' };
    const groups = {};
    IDS.forEach((id) => {
      const g = (s.groups || {})[id] || {};
      const n = g.need === 'all' ? 'all' : Math.max(1, Math.round(Number(g.need)) || 0);
      groups[id] = { id, name: g.name || base[id], need: g.need === undefined ? old : n };
    });
    return { groups, ranks: Object.assign({ 과장: 'A', 서기관: 'B', 사무관: 'C', 주무관: 'C' }, s.ranks || {}), members: s.members || {} };
  }
  function save(patch, log) {
    const c = config();
    DB().groupConfig = { groups: patch.groups || c.groups, ranks: patch.ranks || c.ranks, members: patch.members || c.members };
    if (log) Store.addAuditLog('필수교육 그룹 설정', log);
  }
  function groupOf(emp, cfg) {
    const c = cfg || config(); const m = c.members[emp.id];
    if (IDS.includes(m)) return { id: m, auto: false };
    return { id: IDS.includes(c.ranks[emp.rank]) ? c.ranks[emp.rank] : null, auto: true };
  }
  // list: [[직원 id, 'A'|'B'|'C'|null(자동)], …]
  function setMembers(list) {
    const m = Object.assign({}, config().members);
    list.forEach(([id, g]) => { if (IDS.includes(g)) m[id] = g; else delete m[id]; });
    save({ members: m });
  }

  /* ---------------- 2. 그룹별 필수교육 ---------------- */
  // 따로 지정하지 않은 필수교육은 신청 대상 직급이 속한 그룹의 필수교육으로 봄
  function defaultGroups(course, cfg) {
    const c = cfg || config();
    if (course.targetType === '특정 기관·실국·부서 지정') return IDS.slice();
    return IDS.filter((id) => RANKS.some((rank) => c.ranks[rank] === id && isEmployeeEligibleForCourse({ rank }, course)));
  }
  function reqGroupsOf(course, cfg) {
    if (!course || !course.required) return [];
    const g = (Array.isArray(course.reqGroups) ? course.reqGroups : []).filter((x) => IDS.includes(x));
    return g.length ? g : defaultGroups(course, cfg);
  }
  const trackTitle = (course) => String(course.title).replace(/\s*\(\s*\d+\s*기\s*\)\s*$/, '').trim();
  function tracks(list) {
    const m = new Map();
    list.forEach((c) => { const k = trackTitle(c); if (!m.has(k)) m.set(k, { key: k, title: k, courses: [] }); m.get(k).courses.push(c); });
    return [...m.values()];
  }

  // 계산에 필요한 값을 한 번에 준비
  function context(completions) {
    const cfg = config(); const d = DB(); const T = {}; const need = {};
    IDS.forEach((id) => {
      T[id] = tracks(d.courses.filter((c) => reqGroupsOf(c, cfg).includes(id)));
      const n = cfg.groups[id].need;
      need[id] = n === 'all' ? T[id].filter((t) => t.courses.some((c) => ENDED.includes(c.status))).length : n;
    });
    const keyOf = {}; d.courses.forEach((c) => { keyOf[c.id] = trackTitle(c); });
    const set = {}; IDS.forEach((id) => { set[id] = new Set(T[id].flatMap((t) => t.courses.map((c) => c.id))); });
    const by = {}; (completions || d.completions).forEach((c) => { (by[c.employeeId] = by[c.employeeId] || []).push(c.courseId); });
    return { cfg, T, need, keyOf, set, by };
  }
  function status(emp, ctx) {
    const x = ctx || context(); const g = groupOf(emp, x.cfg);
    if (!g.id) return { group: null, auto: true, need: 0, total: 0, done: 0, target: false, ok: true };
    const done = new Set((x.by[emp.id] || []).filter((c) => x.set[g.id].has(c)).map((c) => x.keyOf[c])).size;
    const total = x.T[g.id].length; const need = x.need[g.id]; const target = total > 0 && need > 0;
    return { group: g.id, auto: g.auto, need, total, done, target, ok: !target || done >= need };
  }
  const isReqFor = (empId, course) => { const e = Store.getEmployeeById(empId); return !!e && reqGroupsOf(course).includes(groupOf(e).id); };

  /**
   * 이수율 : 그룹 기준을 채운 직원 ÷ 필수교육이 지정된 그룹의 직원
   * steps[k-1] = 필수교육을 k개 이상 수료한 비율
   */
  function stat(emps, completions) {
    const x = context(completions);
    const K = Math.max(3, ...IDS.map((id) => x.T[id].length), ...IDS.map((id) => x.need[id]));
    const mk = (id) => ({ id, name: id === 'T' ? '전체' : x.cfg.groups[id].name, total: id === 'T' ? K : x.T[id].length, need: id === 'T' ? null : x.need[id], people: 0, den: 0, num: 0, cum: Array(K).fill(0) });
    const all = mk('T'); const G = {}; IDS.forEach((id) => { G[id] = mk(id); });
    let none = 0; const miss = [];
    emps.forEach((e) => {
      const s = status(e, x);
      if (!s.group) { none++; return; }
      const g = G[s.group]; g.people++;
      if (!s.target) return;
      [g, all].forEach((r) => { r.den++; if (s.ok) r.num++; for (let k = 0; k < s.done; k++) r.cum[k]++; });
      if (!s.ok) miss.push({ emp: e, s });
    });
    const fin = (r) => Object.assign(r, { rate: r.den ? r1((r.num / r.den) * 100) : null, steps: r.cum.map((n, k) => (r.den && k < r.total ? r1((n / r.den) * 100) : null)) });
    fin(all); IDS.forEach((id) => fin(G[id]));
    return { value: all.rate, num: all.num, den: all.den, all, groups: IDS.map((id) => G[id]), K, none, miss, ctx: x };
  }

  const needText = (g) => (g.need === 'all' ? '종료된 필수교육 전부' : `${g.need}개 이상`);
  const ruleText = () => { const c = config(); return IDS.map((id) => `${id}:${c.groups[id].need}`).join(','); };
  const ruleLabel = () => { const c = config(); return IDS.map((id) => `${id} ${needText(c.groups[id])}`).join(' · '); };

  /* ---------------- 3. 그래프 (1개 이상 · 2개 이상 · 3개 이상 … 를 한 그래프로) ---------------- */
  function chartHTML(S) {
    const series = S.groups.filter((g) => g.den).concat(S.all.den ? [S.all] : []);
    if (!series.length) return '<div class="empty-hint">필수교육이 지정된 그룹이 없습니다. 아래에서 그룹별 필수교육을 지정해 주세요.</div>';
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
        if (v === null) { g += `<text x="${cx}" y="${top + ph - 6}" text-anchor="middle" font-size="11" fill="#64748b">–<title>${esc(s.name)} 그룹은 필수교육이 ${s.total}개입니다</title></text>`; return; }
        const h = (v / max) * ph; const r = Math.min(4, h); const yt = top + ph - h; const std = s.need === k + 1;
        const nm = s.id === 'T' ? '전체' : `${s.id} ${s.name}`;
        g += `<g><title>${esc(nm)} · 필수교육 ${k + 1}개 이상 수료: ${s.cum[k].toLocaleString()} / ${s.den.toLocaleString()}명 (${v}%)${std ? ' — 이 그룹의 이수 기준' : ''}</title>
          <rect x="${x}" y="${top}" width="${bw}" height="${ph}" fill="transparent"/>
          ${h > 0 ? `<path d="M${x},${top + ph} V${yt + r} Q${x},${yt} ${x + r},${yt} H${x + bw - r} Q${x + bw},${yt} ${x + bw},${yt + r} V${top + ph} Z" fill="${COLOR[s.id]}"/>` : ''}
          <text x="${cx}" y="${yt - 5}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#0f172a">${v}%</text>
          ${std ? `<text x="${cx}" y="${yt - 19}" text-anchor="middle" font-size="11" font-weight="700" fill="#0f172a">★기준</text>` : ''}</g>`;
      });
      g += `<text x="${L + gw * k + gw / 2}" y="${H - 12}" text-anchor="middle" font-size="13" font-weight="700" fill="#334155">${k + 1}개 이상</text>`;
    }
    g += `<line x1="${L}" x2="${W - 10}" y1="${top + ph}" y2="${top + ph}" stroke="#94a3b8"/>`;
    return `<div class="gx-req-legend">${series.map((s) => `<span><i style="background:${COLOR[s.id]}"></i>${s.id === 'T' ? '전체' : `${s.id} ${esc(s.name)}`} <small>${s.den.toLocaleString()}명</small></span>`).join('')}<span>★ 그룹별 이수 기준</span></div>
      <div class="lc-scroll"><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="필수교육 수료 개수별 이수율">${g}</svg></div>`;
  }
  function tableHTML(S) {
    const row = (s) => `<tr><td><strong>${s.id === 'T' ? '전체' : `${s.id} ${esc(s.name)}`}</strong></td><td>${(s.id === 'T' ? s.den : s.people).toLocaleString()}명</td><td>${s.id === 'T' ? '-' : `${s.total}개`}</td><td>${s.id === 'T' ? '그룹별 기준' : s.den ? `${s.need}개 이상` : '대상 아님'}</td><td><strong>${s.rate === null ? '-' : `${s.rate}%`}</strong> <small class="text-muted">${s.den ? `${s.num.toLocaleString()} / ${s.den.toLocaleString()}명` : ''}</small></td>${s.steps.map((v, k) => `<td>${v === null ? '-' : `${v}% <small class="text-muted">${s.cum[k].toLocaleString()}명</small>`}</td>`).join('')}</tr>`;
    return `<div class="table-wrap mt-12"><table class="data-table compact"><thead><tr><th>그룹</th><th>인원</th><th>필수교육</th><th>이수 기준</th><th>이수율</th>${Array.from({ length: S.K }, (_, k) => `<th>${k + 1}개 이상</th>`).join('')}</tr></thead><tbody>${S.groups.map(row).join('')}${row(S.all)}</tbody></table></div>`;
  }
  function cardHTML(emps, completions) {
    const S = stat(emps, completions);
    return `<div class="card mb-16"><div class="card-header"><div><h3>필수교육 수료 개수별 이수율</h3><small class="text-muted">2개 이상 수료한 직원은 「1개 이상」에도 포함됩니다 · 같은 교육의 1기·2기는 1개로 셉니다</small></div></div>${chartHTML(S)}${tableHTML(S)}${S.none ? `<small class="text-muted">그룹이 없는 직원 ${S.none.toLocaleString()}명은 제외했습니다.</small>` : ''}</div>`;
  }

  /* ---------------- 4. 화면 : 분석 · 보고 › 필수교육 이수 ---------------- */
  let orgSel = ''; let source = 'all';
  function render(c) {
    const d = DB(); const M = window.AI360Metrics; const cfg = config();
    const emps = Store.filterEmployeesByScope(orgSel ? { org: orgSel } : {});
    const S = stat(emps, M.pick(d.completions, source));
    const ALL = tracks(d.courses.slice().sort((a, b) => a.date.localeCompare(b.date)));
    const short = IDS.filter((id) => S.ctx.need[id] > S.ctx.T[id].length && S.ctx.T[id].length);
    const cnt = {}; d.employees.forEach((e) => { const g = groupOf(e, cfg).id; cnt[g] = (cnt[g] || 0) + 1; });
    const direct = d.employees.filter((e) => !groupOf(e, cfg).auto).length;
    c.innerHTML = `
      <div class="page-head"><div><span class="section-eyebrow">그룹별 기준</span><h1 class="page-title">필수교육 이수</h1><p class="page-desc">그룹마다 필수교육과 이수 기준을 다르게 적용합니다</p></div><div class="head-actions"><button class="btn btn-outline" id="rq-xlsx">📥 미이수자 엑셀 (${S.miss.length.toLocaleString()}명)</button></div></div>
      <div class="gx-filters mb-12"><select id="rq-org" class="form-select select-xs" aria-label="소속기관"><option value="">모든 소속기관</option>${d.orgs.map((o) => `<option ${o.name === orgSel ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select><div class="gx-src"><button class="filter-pill ${source === 'all' ? 'active' : ''}" data-rq-src="all">전체 (가상 포함)</button><button class="filter-pill ${source === 'actual' ? 'active' : ''}" data-rq-src="actual">화면 입력분만</button></div></div>
      ${short.length ? `<div class="gx-note">⚠ ${short.join(' · ')} 그룹은 필수교육 수보다 이수 기준이 커서 아무도 이수할 수 없습니다. 아래에서 기준이나 필수교육을 고쳐 주세요.</div>` : ''}
      <div class="kpi-grid kpi-grid-4 mb-16">${[S.all].concat(S.groups).map((g) => `<div class="kpi-card ${g.id === 'T' ? 'highlight' : ''}"><div class="kpi-label">${g.id === 'T' ? '전체 필수교육 이수율' : `${g.id} ${esc(g.name)}`}</div><div class="kpi-value">${g.rate === null ? '-' : `${g.rate}%`}</div><div class="kpi-sub">${g.den ? `${g.num.toLocaleString()} / ${g.den.toLocaleString()}명${g.id === 'T' ? ' · 각자 그룹 기준 충족' : ` · 필수 ${g.total}개 중 ${g.need}개 이상`}` : '필수교육 미지정'}</div></div>`).join('')}</div>
      <div class="card mb-16"><div class="card-header"><div><h3>필수교육 수료 개수별 이수율</h3><small class="text-muted">2개 이상 수료한 직원은 「1개 이상」에도 포함됩니다 · 같은 교육의 1기·2기는 1개로 셉니다</small></div></div>${chartHTML(S)}${tableHTML(S)}${S.none ? `<small class="text-muted">그룹이 없는 직원 ${S.none.toLocaleString()}명은 제외했습니다.</small>` : ''}</div>
      <form class="card" id="rq-form"><div class="card-header"><div><h3>그룹과 이수 기준 설정</h3><small class="text-muted">저장하면 모든 화면과 보고서의 필수교육 이수율에 적용됩니다</small></div></div>
        <h4 class="sub-heading">1. 그룹 이름과 이수 기준</h4>
        <div class="table-wrap mb-16"><table class="data-table compact"><thead><tr><th>그룹</th><th>이름</th><th>현재 인원</th><th>이수 기준</th></tr></thead><tbody>${IDS.map((id) => { const g = cfg.groups[id]; const mx = Math.max(S.ctx.T[id].length, 5, g.need === 'all' ? 0 : g.need); return `<tr><td><strong>${id}</strong></td><td><input name="name${id}" class="form-input" maxlength="20" required value="${esc(g.name)}" aria-label="${id} 그룹 이름"></td><td>${(cnt[id] || 0).toLocaleString()}명</td><td><select name="need${id}" class="form-select" aria-label="${id} 그룹 이수 기준">${Array.from({ length: mx }, (_, i) => `<option value="${i + 1}" ${g.need === i + 1 ? 'selected' : ''}>${i + 1}개 이상 수료</option>`).join('')}<option value="all" ${g.need === 'all' ? 'selected' : ''}>종료된 필수교육 전부</option></select></td></tr>`; }).join('')}</tbody></table></div>
        <h4 class="sub-heading">2. 직급별 자동 배정</h4>
        <div class="gx-rank mb-8">${RANKS.map((rk) => `<label>${rk}<select name="rank_${rk}" class="form-select">${IDS.map((id) => `<option value="${id}" ${cfg.ranks[rk] === id ? 'selected' : ''}>${id}</option>`).join('')}<option value="" ${IDS.includes(cfg.ranks[rk]) ? '' : 'selected'}>제외</option></select></label>`).join('')}</div>
        <p class="text-muted mb-16">직급과 다르게 배정할 사람은 <button type="button" class="link-btn" id="rq-roster"><strong>교육생 명단</strong></button>에서 한 명씩 고르거나 엑셀 「그룹」 열로 한꺼번에 올리세요. 현재 직접 지정 ${direct.toLocaleString()}명.</p>
        <h4 class="sub-heading">3. 그룹별 필수교육</h4>
        <div class="table-wrap"><table class="data-table compact"><thead><tr><th>교육</th><th>신청 대상</th>${IDS.map((id) => `<th class="text-center">${id}</th>`).join('')}</tr></thead><tbody>${ALL.map((t, i) => { const on = new Set(t.courses.flatMap((x) => reqGroupsOf(x, cfg))); return `<tr><td>${esc(t.title)} <small class="text-muted">${t.courses.map((x) => esc(x.date)).join(', ')}</small></td><td><small>${esc([...new Set(t.courses.map((x) => x.targetType))].join(', '))}</small></td>${IDS.map((id) => { const can = t.courses.some((x) => defaultGroups(x, cfg).includes(id)); return `<td class="text-center"><label class="gx-chk"><input type="checkbox" name="t${i}" value="${id}" ${on.has(id) ? 'checked' : ''} aria-label="${esc(t.title)} — ${id} 그룹 필수"></label>${can ? '' : '<small class="gx-warn">신청 대상 아님</small>'}</td>`; }).join('')}</tr>`; }).join('')}</tbody></table></div>
        <p class="text-muted">체크를 모두 풀면 선택교육이 됩니다. 1기·2기는 함께 적용됩니다.</p>
        <button class="btn btn-primary" type="submit">설정 저장</button></form>`;
    c.querySelector('#rq-org').addEventListener('change', (e) => { orgSel = e.target.value; render(c); });
    c.querySelectorAll('[data-rq-src]').forEach((b) => b.addEventListener('click', () => { source = b.dataset.rqSrc; render(c); }));
    c.querySelector('#rq-roster').addEventListener('click', () => { Store.setActiveMenu('admin-roster'); window.scrollTo({ top: 0 }); });
    c.querySelector('#rq-xlsx').addEventListener('click', () => downloadExcel('AI360_필수교육_미이수자.xlsx', '미이수자', [['소속기관', '실·국', '부서', '직급', '이름', '그룹', '그룹 이름', '이수 기준(개)', '수료한 필수교육(개)', '더 들어야 할 수(개)']].concat(S.miss.map(({ emp: e, s }) => [e.org, e.bureau, e.dept, e.rank, e.name, s.group, cfg.groups[s.group].name, s.need, s.done, s.need - s.done]))));
    c.querySelector('#rq-form').addEventListener('submit', (e) => {
      e.preventDefault(); const fd = new FormData(e.target);
      const pick = ALL.map((_, i) => fd.getAll(`t${i}`)); const groups = {}; const err = [];
      IDS.forEach((id) => {
        const need = fd.get(`need${id}`) === 'all' ? 'all' : Number(fd.get(`need${id}`)); const total = pick.filter((p) => p.includes(id)).length;
        groups[id] = { id, name: String(fd.get(`name${id}`)).trim() || id, need };
        if (need !== 'all' && total > 0 && need > total) err.push(`${id} 그룹: 필수교육 ${total}개인데 기준이 ${need}개`);
      });
      if (err.length) { showToast(`${err.join(' / ')} — 필수교육을 더 지정하거나 기준을 낮춰 주세요.`, 'warning'); return; }
      const ranks = {}; RANKS.forEach((rk) => { ranks[rk] = fd.get(`rank_${rk}`) || ''; });
      ALL.forEach((t, i) => t.courses.forEach((x) => { x.required = pick[i].length > 0; x.reqGroups = pick[i].slice(); }));
      save({ groups, ranks }, IDS.map((id) => `${id}(${groups[id].name}) ${needText(groups[id])}`).join(' · '));
      Store.saveDB(true); showToast('그룹별 필수교육 기준을 저장했습니다.', 'success');
    });
  }

  /* ---------------- 5. 교육 만들기 · 수정 화면의 그룹 선택 ---------------- */
  function pickerHTML(selected, name) {
    const c = config();
    return `<div class="gx-pick" role="group" aria-label="필수 대상 그룹"><span>필수 대상</span>${IDS.map((id) => `<label><input type="checkbox" name="${name}" value="${id}" ${selected.includes(id) ? 'checked' : ''}> ${id} ${esc(c.groups[id].name)}</label>`).join('')}</div>`;
  }
  const readPicker = (root, name) => [...root.querySelectorAll(`input[name="${name}"]:checked`)].map((x) => x.value);

  window.AI360Req = { IDS, config, groupOf, setMembers, reqGroupsOf, defaultGroups, context, status, isReqFor, stat, needText, ruleText, ruleLabel, chartHTML, cardHTML, render, pickerHTML, readPicker };
})();
