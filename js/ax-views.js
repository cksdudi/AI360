/**
 * AI 360 — 조직 분석 화면 (로드맵 3 · 5단계)
 *  - 지표 기준 · 데이터 점검 (분석·보고 › 지표 기준)
 *  - 역량 히트맵 + 취약 분야 자동 찾기 → 교육 만들기 연결
 *  - AX 성과 (교육 투입 → 역량 → 활용 → 업무혁신 → 생산성 → 확산 → 조직 변화) · 기관장 1쪽 보고
 *  - 부서 · 실국 · 기관 담당자는 자기 단위 범위만 표시 + 활용사례 확인
 */
(function () {
  'use strict';

  const Store = window.AI360Store;
  const M = window.AI360Metrics;
  const G = window.AI360Growth;
  const { esc, showToast, downloadExcel } = window.AI360Utils;
  const { ASSESSMENT_ITEMS } = window.AI360Seed;
  const r1 = M.r1;
  const sg = (v) => (v === null || v === undefined ? '-' : `${v > 0 ? '+' : ''}${r1(v)}`);
  const num = (v) => (v === null || v === undefined ? '-' : Number(v).toLocaleString());
  let source = 'all';
  let heatLevel = 'bureau';
  let heatOrg = '';

  const srcToggle = () => `<div class="gx-src" role="group" aria-label="자료 범위"><button class="filter-pill ${source === 'all' ? 'active' : ''}" data-src="all">전체 (가상 포함)</button><button class="filter-pill ${source === 'actual' ? 'active' : ''}" data-src="actual">화면 입력분만</button></div>`;
  function bindSrc(c, re) { c.querySelectorAll('[data-src]').forEach((b) => b.addEventListener('click', () => { source = b.dataset.src; re(); })); }
  const sampleNote = () => (source === 'all' ? '<div class="gx-note">시연용 가상데이터가 포함된 수치입니다. 보고서에 인용하려면 [화면 입력분만]으로 확인하세요.</div>' : '');

  /* ---------------- 1. 교육 전후 비교 카드 ---------------- */
  function effectHTML(src) {
    const E = M.effect(src || 'all');
    if (!E) return '<div class="card mb-16"><h3>교육 전후 역량 변화</h3><div class="empty-hint">두 회차 진단에 모두 응답한 직원이 없어 비교할 수 없습니다.</div></div>';
    const ic = { sample: '⚠', small: '⏸', none: '—', diff: '▲' }[E.verdict.lv];
    return `<div class="card mb-16"><div class="card-header"><div><h3>교육 전후 역량 변화 — 비교집단 대비</h3><small class="text-muted">${esc(E.pre.title)} → ${esc(E.post.title)} · 같은 사람 · 같은 문항</small></div></div>
      <div class="gx-verdict ${E.verdict.lv}"><strong>${ic} ${esc(E.verdict.t)}</strong><span>${esc(E.verdict.d)}</span></div>
      <div class="table-wrap"><table class="data-table compact"><thead><tr><th>구분</th><th>인원</th><th>교육 전</th><th>교육 후</th><th>변화</th></tr></thead><tbody>${E.rows.map((r) => `<tr><td><strong>${esc(r.label)}</strong></td><td>${num(r.n)}명</td><td>${r.n ? r.before + '점' : '-'}</td><td>${r.n ? r.after + '점' : '-'}</td><td>${r.n ? sg(r.delta) + '점' : '-'}</td></tr>`).join('')}</tbody></table></div>
      <div class="kpi-grid kpi-grid-4 mt-12">
        <div class="kpi-card"><div class="kpi-label">단순 차이</div><div class="kpi-value">${sg(E.naive)}점</div><div class="kpi-sub">수료군 변화 − 비교집단 변화</div></div>
        <div class="kpi-card"><div class="kpi-label">조건을 맞춘 차이</div><div class="kpi-value">${sg(E.adj)}점</div><div class="kpi-sub">교육 전 점수대 · 직급군이 같은 직원끼리</div></div>
        <div class="kpi-card"><div class="kpi-label">95% 신뢰구간</div><div class="kpi-value sm">${E.lo === null ? '-' : `${sg(E.lo)} ~ ${sg(E.hi)}점`}</div><div class="kpi-sub">0을 포함하면 차이를 확인하지 못한 것</div></div>
        <div class="kpi-card"><div class="kpi-label">추적 응답률</div><div class="kpi-value">${E.followRate === null ? '-' : E.followRate + '%'}</div><div class="kpi-sub">교육 전 응답자 중 재응답 ${num(E.pairN)}명</div></div>
      </div>
      <details class="mt-12"><summary>영역별 변화와 계산 방법</summary><div class="table-wrap mt-8"><table class="data-table compact"><thead><tr><th>영역</th><th>수료군</th><th>비교집단</th></tr></thead><tbody>${E.domains.map((d) => `<tr><td>${esc(d.domain)}</td><td>${sg(d.t)}점</td><td>${sg(d.c)}점</td></tr>`).join('')}</tbody></table></div>
        <p class="text-muted">두 회차 응답 사이에 수료한 교육만 인정합니다. 교육 전 점수대(4구간)와 직급군(과장·서기관 / 사무관·주무관)이 같은 직원끼리 차이를 구해 수료군 인원으로 가중평균했습니다. 비교 가능한 수료자 ${num(E.matchedN)}명 / 전체 수료자 ${num(E.trainedN)}명. 점수는 자기진단이므로 지식 · 실전 평가 결과를 함께 확인하세요.</p></details></div>`;
  }

  /* ---------------- 2. 지표 기준 · 데이터 점검 ---------------- */
  function renderTrust(c) {
    const cfg = M.config(); const Q = M.quality(); const whole = M.compute({}, { source });
    const d = Store.getDB(); const bad = Q.filter((q) => q.n > 0);
    const ix = M.index(source);
    const lat = {}; M.pick(d.skill_checks, source).filter((x) => x.kind === 'quiz').forEach((x) => { lat[x.employeeId] = x; });
    const both = Object.keys(lat).map((id) => ({ q: lat[id], a: ix.latest[id] })).filter((x) => x.a);
    const av = (f) => r1(both.reduce((s, x) => s + f(x), 0) / both.length);
    c.innerHTML = `
      <div class="page-head"><div><span class="section-eyebrow">교육 · 진단 데이터 신뢰성</span><h1 class="page-title">지표 기준 · 데이터 점검</h1><p class="page-desc">모든 수치의 분모 · 분자와 자료 상태를 한 곳에서 확인합니다</p></div><div class="head-actions">${srcToggle()}</div></div>
      <div class="grid-2-cols mb-16">
        <div class="card"><div class="card-header"><h3>자료 출처</h3></div><div class="table-wrap"><table class="data-table compact"><thead><tr><th>자료</th><th>전체</th><th>화면 입력</th><th>가상</th></tr></thead><tbody>${M.sourceSummary().map((s) => `<tr><td>${s.name}</td><td>${num(s.total)}</td><td><strong>${num(s.actual)}</strong></td><td>${num(s.total - s.actual)}</td></tr>`).join('')}</tbody></table></div><small class="text-muted">출처 표시가 없는 이전 기록은 가상으로 분류합니다.</small></div>
        <form class="card gx-form" id="tr-cfg"><div class="card-header"><h3>집계 기준</h3></div>
          <div><span class="form-label">필수교육 이수 기준 (교육대상 구분별)</span><p class="mb-8">${esc(window.AI360Req.ruleLabel())}</p><button type="button" class="btn btn-sm btn-outline" id="tr-req">구분 · 기준 바꾸기</button></div>
          <label><span class="form-label">수료율 분모</span><select name="rateBasis" class="form-select"><option value="all" ${cfg.rateBasis === 'all' ? 'selected' : ''}>전체 신청 (진행 전 과정 포함)</option><option value="ended" ${cfg.rateBasis === 'ended' ? 'selected' : ''}>교육이 끝난 과정의 신청만</option></select></label>
          <label><span class="form-label">점수 비공개 기준 (이 인원 미만은 표시 안 함)</span><input name="minGroup" type="number" min="3" max="30" value="${cfg.minGroup}" class="form-input"></label>
          <div><button class="btn btn-primary btn-sm" type="submit">기준 저장</button></div>
          <small class="text-muted">수료율 기준은 현황 · 보고서 · 공동활용 자료에, 비공개 기준은 히트맵 · AX 성과 · 공동활용 자료에 적용됩니다. 변경 이력은 감사 로그에 남습니다.</small></form>
      </div>
      <div class="card mb-16"><div class="card-header"><h3>데이터 점검</h3><span class="badge-subtle">${bad.length ? `확인할 항목 ${bad.length}개` : '이상 없음'}</span></div><div class="table-wrap"><table class="data-table compact"><thead><tr><th>항목</th><th>상태</th><th>건수</th><th>왜 문제인가</th><th>조치</th></tr></thead><tbody>${Q.map((q) => `<tr><td><strong>${esc(q.name)}</strong></td><td><span class="gx-st ${q.lv}">${q.lv === 'ok' ? '✓ 정상' : q.lv === 'bad' ? '✕ 조치 필요' : '! 확인'}</span></td><td>${num(q.n)} / ${num(q.total)}</td><td>${esc(q.why)}</td><td>${q.n ? esc(q.fix) : '-'}</td></tr>`).join('')}</tbody></table></div></div>
      ${effectHTML(source)}
      <div class="card mb-16"><div class="card-header"><h3>자기진단과 지식평가 비교</h3><span class="badge-subtle">두 가지 모두 응답 ${num(both.length)}명</span></div>${both.length < cfg.minGroup ? '<div class="empty-hint">응답자가 비공개 기준보다 적어 표시하지 않습니다.</div>' : `<div class="table-wrap"><table class="data-table compact"><thead><tr><th>영역</th><th>자기진단 평균</th><th>지식평가 평균</th><th>차이</th></tr></thead><tbody>${ASSESSMENT_ITEMS.map((it) => { const a = av((x) => Number(x.a.domainScores[it.id] || 0)); const b = av((x) => Number(x.q.domain[it.id] || 0)); return `<tr><td>${esc(it.domain)}</td><td>${a}점</td><td>${b}점</td><td>${sg(a - b)}점</td></tr>`; }).join('')}</tbody></table></div><small class="text-muted">+ 는 스스로 평가한 수준이 지식평가보다 높다는 뜻입니다.${source === 'all' ? ' 가상데이터가 포함되어 있습니다.' : ''}</small>`}</div>
      <div class="card"><div class="card-header"><h3>지표 정의서 <small class="text-muted">v${M.VERSION}</small></h3><button class="btn btn-sm btn-outline" id="tr-xlsx">📥 정의서 엑셀</button></div><div class="table-wrap"><table class="data-table compact gx-def"><thead><tr><th>지표</th><th>현재 값</th><th>분자</th><th>분모</th><th>기준일</th><th>예외처리</th></tr></thead><tbody>${M.DEFS.map((x) => { const m = whole.metrics[x.id]; return `<tr><td><strong>${esc(x.name)}</strong><small>${esc(x.group)}</small></td><td>${m.value === null ? '-' : num(m.value) + x.unit}</td><td>${esc(M.txt(x.num))}<small>${num(m.num)}</small></td><td>${x.den ? `${esc(M.txt(x.den))}<small>${num(m.den)}</small>` : '-'}</td><td>${esc(x.basis)}</td><td>${esc(x.except)}</td></tr>`; }).join('')}</tbody></table></div></div>`;
    bindSrc(c, () => renderTrust(c));
    c.querySelector('#tr-cfg').addEventListener('submit', (e) => { e.preventDefault(); M.saveConfig(Object.fromEntries(new FormData(e.target).entries())); showToast('집계 기준을 저장했습니다.', 'success'); });
    c.querySelector('#tr-req').addEventListener('click', () => { Store.setActiveMenu('admin-required'); window.scrollTo({ top: 0 }); });
    c.querySelector('#tr-xlsx').addEventListener('click', () => downloadExcel('AI360_지표정의서.xlsx', '지표정의', [['지표', '구분', '단위', '현재 값', '분자 정의', '분자 값', '분모 정의', '분모 값', '기준일', '예외처리', '자료 범위']].concat(M.DEFS.map((x) => { const m = whole.metrics[x.id]; return [x.name, x.group, x.unit, m.value ?? '', M.txt(x.num), m.num ?? '', x.den ? M.txt(x.den) : '', m.den ?? '', x.basis, x.except, source === 'all' ? '전체(가상 포함)' : '화면 입력분만']; }))));
  }

  /* ---------------- 3. 역량 히트맵 ---------------- */
  // 한 색상(파랑)의 밝기로 크기 표시: 40점 이하 가장 밝게, 75점 이상 가장 진하게. 글자색은 대비가 큰 쪽을 선택
  function shade(v) {
    const t = Math.max(0, Math.min(1, (v - 40) / 35)); const a = [234, 243, 252]; const b = [24, 79, 149];
    const c = a.map((x, i) => Math.round(x + (b[i] - x) * t));
    const lum = c.map((x) => { const y = x / 255; return y <= 0.03928 ? y / 12.92 : Math.pow((y + 0.055) / 1.055, 2.4); });
    const L = 0.2126 * lum[0] + 0.7152 * lum[1] + 0.0722 * lum[2];
    return { bg: `rgb(${c.join(',')})`, fg: 1.05 / (L + 0.05) >= (L + 0.05) / 0.058 ? '#fff' : '#0f172a' };
  }
  function heatRow(u, ix) {
    const as = u.emps.map((e) => ix.latest[e.id]).filter(Boolean); const n = as.length; const min = M.config().minGroup;
    const f = (g) => (n >= min ? r1(as.reduce((s, r) => s + Number(g(r) || 0), 0) / n) : null);
    // 「(기관 직속)」은 어느 기관인지 알 수 있게 표시
    if (u.label === '(기관 직속)') u = Object.assign({}, u, { label: `${u.group} 직속` });
    return { u, n, total: f((r) => r.totalScore), dom: ASSESSMENT_ITEMS.map((it) => f((r) => r.domainScores[it.id])) };
  }
  function heatTable(rows, whole) {
    const cell = (v, title) => {
      if (v === null) return '<td class="gx-heat-na" title="응답 인원이 적어 표시하지 않음">비공개</td>';
      const s = shade(v); return `<td class="gx-heat" style="background:${s.bg};color:${s.fg}" title="${esc(title)}: ${v}점" tabindex="0">${v}</td>`;
    };
    const tr = (r, cls) => `<tr class="${cls || ''}"><th scope="row">${esc(r.u.label)}<small>${r.u.group ? `${esc(r.u.group)} · ` : ''}응답 ${r.n}명</small></th>${cell(r.total, `${r.u.label} 종합`)}${r.dom.map((v, i) => cell(v, `${r.u.label} ${ASSESSMENT_ITEMS[i].domain}`)).join('')}</tr>`;
    return `<div class="table-wrap gx-heat-wrap"><table class="gx-heat-table"><thead><tr><th>조직</th><th>종합</th>${ASSESSMENT_ITEMS.map((it) => `<th>${esc(it.domain)}</th>`).join('')}</tr></thead><tbody>${tr(whole, 'whole')}${rows.map((r) => tr(r)).join('')}</tbody></table></div>
      <div class="gx-scale"><span>40점 이하</span><i></i><span>75점 이상</span><small>개인별 최근 자기진단 평균 · 응답 ${M.config().minGroup}명 미만은 비공개</small></div>`;
  }
  function weakSpots(rows, whole) {
    const out = [];
    rows.forEach((r) => r.dom.forEach((v, i) => { if (v !== null && whole.dom[i] !== null && whole.dom[i] - v >= 3) out.push({ r, it: ASSESSMENT_ITEMS[i], v, gap: r1(whole.dom[i] - v) }); }));
    return out.sort((a, b) => b.gap - a.gap);
  }
  function weakHTML(rows, whole, canCreate) {
    const w = weakSpots(rows, whole); const seen = {};
    const list = w.filter((x) => { seen[x.r.u.key] = (seen[x.r.u.key] || 0) + 1; return seen[x.r.u.key] <= 2; }).slice(0, 8);
    return `<div class="card"><div class="card-header"><h3>취약 분야 — 전체 평균보다 3점 이상 낮은 곳</h3><span class="badge-subtle">${w.length}곳 중 ${list.length}곳 표시</span></div>${list.length ? `<div class="table-wrap"><table class="data-table compact"><thead><tr><th>조직</th><th>영역</th><th>점수</th><th>전체 평균 대비</th><th>추천 교육 주제</th>${canCreate ? '<th></th>' : ''}</tr></thead><tbody>${list.map((x) => `<tr><td><strong>${esc(x.r.u.label)}</strong> <small class="text-muted">${x.r.n}명</small></td><td>${esc(x.it.domain)}</td><td>${x.v}점</td><td>−${x.gap}점</td><td><span class="topic-chip">${esc(x.it.mappedTopics[0])}</span></td>${canCreate ? `<td><button class="btn btn-xs btn-outline" data-mk-topic="${esc(x.it.mappedTopics[0])}">이 주제로 교육 만들기</button></td>` : ''}</tr>`).join('')}</tbody></table></div><small class="text-muted">응답 인원이 적은 부서는 몇 명의 점수로도 크게 달라집니다. 부서 간 순위보다 필요한 교육을 정하는 데 쓰세요.</small>` : '<div class="empty-hint">전체 평균보다 3점 이상 낮은 영역이 없습니다.</div>'}</div>`;
  }
  function bindCreate(c) {
    c.querySelectorAll('[data-mk-topic]').forEach((b) => b.addEventListener('click', () => { Store.setActiveMenu('edu-plan', { createTopic: b.dataset.mkTopic }); window.scrollTo({ top: 0 }); }));
  }

  function renderHeat(c) {
    const U = window.AI360Dash.units(); const ix = M.index(source);
    const base = { org: U.orgs, bureau: U.bureaus, dept: U.depts }[heatLevel];
    const units = base.filter((u) => !heatOrg || (u.group || u.label) === heatOrg);
    const whole = heatRow({ label: '전체', key: '*', emps: U.all }, ix); const rows = units.map((u) => heatRow(u, ix));
    c.innerHTML = `
      <div class="page-head"><div><span class="section-eyebrow">조직별 AI 역량</span><h1 class="page-title">역량 히트맵</h1><p class="page-desc">색이 옅을수록 보완이 필요한 영역입니다</p></div><div class="head-actions"><button class="btn btn-outline" id="ht-xlsx">📥 엑셀</button></div></div>
      <div class="gx-filters mb-12"><div class="gx-src">${[['org', '소속기관'], ['bureau', '실·국'], ['dept', '부서']].map(([k, l]) => `<button class="filter-pill ${heatLevel === k ? 'active' : ''}" data-ht-level="${k}">${l}</button>`).join('')}</div><select class="form-select select-xs" id="ht-org" aria-label="소속기관"><option value="">모든 소속기관</option>${U.orgs.map((o) => `<option ${o.label === heatOrg ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>${srcToggle()}</div>
      ${sampleNote()}<div class="card mb-16">${heatTable(rows, whole)}</div>${weakHTML(rows, whole, true)}`;
    const re = () => renderHeat(c); bindSrc(c, re); bindCreate(c);
    c.querySelectorAll('[data-ht-level]').forEach((b) => b.addEventListener('click', () => { heatLevel = b.dataset.htLevel; re(); }));
    c.querySelector('#ht-org').addEventListener('change', (e) => { heatOrg = e.target.value; re(); });
    c.querySelector('#ht-xlsx').addEventListener('click', () => downloadExcel('AI360_역량히트맵.xlsx', '역량히트맵', [['소속', '조직', '응답 인원', '종합', ...ASSESSMENT_ITEMS.map((i) => i.domain)]].concat([whole, ...rows].map((r) => [r.u.group || '', r.u.label, r.n, r.total ?? '비공개', ...r.dom.map((v) => v ?? '비공개')]))));
  }

  /* ---------------- 4. AX 성과 ---------------- */
  const show = (R, id) => {
    const x = M.def(id); const m = R.metrics[id]; const small = m.den !== null && m.den < M.config().minGroup;
    return { x, m, small, v: small || m.value === null ? '-' : `${num(m.value)}${x.unit}` };
  };
  const HEAD = [['교육 투입', 'M01', 'M02'], ['역량 향상', 'M07', 'M06'], ['AI 활용', 'M08', null], ['업무 혁신', 'M09', null], ['업무 생산성', 'M10', null], ['성과 확산', 'M11', null], ['조직 변화', 'M12', 'M13']];
  function axCards(R) {
    return `<div class="gx-ax">${HEAD.map(([g, a, b], i) => { const x = show(R, a); const y = b ? show(R, b) : null; return `<div class="kpi-card"><div class="kpi-label">${i + 1}. ${g}</div><div class="kpi-value">${x.v}</div><div class="kpi-sub"><strong>${esc(x.x.name)}</strong>${y ? `<br>${esc(y.x.name)} ${y.v}` : ''}${a === 'M07' && R.compare !== null ? `<br>비교집단 ${sg(R.compare)}점` : ''}${a === 'M09' && x.m.pending ? `<br>미확인 ${num(x.m.pending)}건 제외` : ''}</div></div>`; }).join('')}</div>`;
  }
  const COLS = ['M01', 'M06', 'M08', 'M09', 'M10', 'M11', 'M12'];
  function unitTable(list, ix) {
    return `<div class="table-wrap"><table class="data-table compact"><thead><tr><th>조직</th><th>인원</th>${COLS.map((id) => `<th>${esc(M.def(id).name)}</th>`).join('')}</tr></thead><tbody>${list.map((u) => { const R = M.compute(null, { emps: u.emps, index: ix }); return `<tr><td><strong>${esc(u.label)}</strong></td><td>${num(R.headcount)}명</td>${COLS.map((id) => `<td>${show(R, id).v}</td>`).join('')}</tr>`; }).join('')}</tbody></table></div>`;
  }
  function savedBars(emps, ix) {
    const ids = new Set(emps.map((e) => e.id)); const by = {};
    ix.cases.filter((c) => c.status === '확인' && ids.has(c.employeeId)).forEach((c) => { by[c.area] = (by[c.area] || 0) + M.caseSavedHours(c); });
    const l = Object.entries(by).sort((a, b) => b[1] - a[1]); const max = l.length ? l[0][1] || 1 : 1;
    return l.length ? `<div class="gx-bars">${l.map(([k, v]) => `<div title="${esc(k)}: 월 ${r1(v)}시간"><span>${esc(k)}</span><div><i style="width:${Math.max(1, (v / max) * 100)}%"></i></div><strong>${r1(v)}시간</strong></div>`).join('')}</div>` : '<div class="empty-hint">확인된 활용사례가 없습니다.</div>';
  }
  function usageTrend(emps) {
    const ids = new Set(emps.map((e) => e.id)); const by = {}; const min = M.config().minGroup;
    M.pick(Store.getDB().pulses, source).filter((p) => ids.has(p.employeeId)).forEach((p) => { (by[p.month] = by[p.month] || []).push(p); });
    const k = Object.keys(by).sort().slice(-6);
    return k.length ? `<div class="table-wrap"><table class="data-table compact"><thead><tr><th>월</th><th>응답</th><th>주 3일 이상 사용</th><th>업무 도움도</th><th>활용문화</th></tr></thead><tbody>${k.map((m) => { const a = by[m]; const f = (g) => (a.reduce((s, p) => s + g(p), 0) / a.length); return `<tr><td>${esc(m)}</td><td>${num(a.length)}명</td>${a.length < min ? '<td colspan="3">응답이 적어 비공개</td>' : `<td>${r1(f((p) => (p.freq >= 3 ? 100 : 0)))}%</td><td>${f((p) => p.help).toFixed(2)}점</td><td>${f((p) => p.culture).toFixed(2)}점</td>`}</tr>`; }).join('')}</tbody></table></div><small class="text-muted">5점 만점 · 응답자 구성이 달마다 달라 작은 변화는 의미가 없을 수 있습니다.</small>` : '<div class="empty-hint">활용 체크 응답이 없습니다.</div>';
  }
  function reviewHTML(ids) {
    const l = Store.getDB().ax_cases.filter((c) => c.status === '제출' && ids.has(c.employeeId) && G.canReview(c));
    const item = (c) => {
      const e = Store.getEmployeeById(c.employeeId) || {};
      return `<div><div><strong>${esc(c.title)}</strong>${c.source === 'sample' ? ' <span class="gx-tag sample">가상데이터</span>' : ''}<small>${esc(e.dept || '')} ${esc(e.name || '')} · 건당 ${c.beforeMin}→${c.afterMin}분 · 월 ${c.perMonth}건 = 월 ${G.caseHours(c)}시간</small><p>${esc(c.desc)}</p>${c.prompt ? `<details><summary>지시문 확인</summary><p class="gx-quote">${esc(c.prompt)}</p></details>` : ''}</div><div class="btn-row"><button class="btn btn-xs btn-primary" data-rv-ok="${esc(c.id)}">확인</button><button class="btn btn-xs btn-outline" data-rv-no="${esc(c.id)}">보완 요청</button></div></div>`;
    };
    return `<div class="card mb-16"><div class="card-header"><h3>확인할 활용사례 <span class="count-pill">${l.length}건</span></h3><small class="text-muted">확인한 사례만 성과에 집계됩니다</small></div>${l.length ? `<div class="gx-review-list">${l.slice(0, 6).map(item).join('')}</div>${l.length > 6 ? `<small class="text-muted">처리하면 나머지 ${l.length - 6}건이 이어서 표시됩니다.</small>` : ''}` : '<div class="empty-hint">확인할 사례가 없습니다.</div>'}</div>`;
  }
  function bindReview(c) {
    const f = (id, ok) => { const r = G.reviewCase(id, ok); showToast(r.message, r.ok ? 'success' : 'warning'); };
    c.querySelectorAll('[data-rv-ok]').forEach((b) => b.addEventListener('click', () => f(b.dataset.rvOk, true)));
    c.querySelectorAll('[data-rv-no]').forEach((b) => b.addEventListener('click', () => f(b.dataset.rvNo, false)));
  }

  function renderAX(c) {
    const U = window.AI360Dash.units(); const ix = M.index(source); const R = M.compute({}, { index: ix });
    c.innerHTML = `
      <div class="page-head"><div><span class="section-eyebrow">기관장 보고</span><h1 class="page-title">AX 성과</h1><p class="page-desc">교육 실적부터 업무 변화까지 한 화면에서 봅니다</p></div><div class="head-actions">${srcToggle()}<button class="btn btn-primary" id="ax-print">🖨️ 1쪽 보고서</button></div></div>
      ${sampleNote()}${axCards(R)}
      <div class="grid-2-cols mb-16"><div class="card"><div class="card-header"><h3>업무 분야별 월 절감시간</h3><small class="text-muted">확인된 사례 · 본인 입력 기준</small></div>${savedBars(U.all, ix)}</div><div class="card"><div class="card-header"><h3>월별 AI 활용</h3></div>${usageTrend(U.all)}</div></div>
      <div class="card mb-16"><div class="card-header"><h3>소속기관별 성과</h3><small class="text-muted">산식은 「지표 기준」 탭에서 확인</small></div>${unitTable(U.orgs, ix)}</div>
      ${reviewHTML(new Set(U.all.map((e) => e.id)))}`;
    bindSrc(c, () => renderAX(c)); bindReview(c);
    c.querySelector('#ax-print').addEventListener('click', () => window.AI360App.printA4Document(axSheet()));
  }

  function axSheet() {
    const U = window.AI360Dash.units(); const ix = M.index(source); const R = M.compute({}, { index: ix }); const E = M.effect(source);
    const whole = heatRow({ label: '전체', key: '*', emps: U.all }, ix); const weak = weakSpots(U.bureaus.map((u) => heatRow(u, ix)), whole).slice(0, 3);
    return `<div class="official-doc-sheet exec-summary-sheet"><div class="doc-header-org">${esc(window.AI360Config.ORG_NAME)} · AI 360</div><h1 class="doc-main-title">AI 전환(AX) 성과 보고</h1><div class="doc-sub-meta"><span>기준일 ${Store.nowStr().slice(0, 10)} · 대상 ${num(R.headcount)}명</span><span>자료: ${source === 'all' ? '시연용 가상데이터 포함 — 대외 인용 불가' : '화면 입력분만'}</span></div>
      <div class="doc-section"><div class="doc-sec-title">1. 성과지표</div><table class="doc-table compact"><thead><tr><th>구분</th><th>지표</th><th>값</th><th>분자 / 분모</th></tr></thead><tbody>${M.DEFS.map((x) => { const s = show(R, x.id); return `<tr><td>${x.group}</td><td>${esc(x.name)}</td><td class="text-center"><strong>${s.v}</strong></td><td class="text-center">${s.small ? '비공개' : `${num(s.m.num)}${s.m.den === null ? '' : ` / ${num(s.m.den)}`}`}</td></tr>`; }).join('')}</tbody></table></div>
      <div class="doc-section"><div class="doc-sec-title">2. 소속기관별</div>${unitTable(U.orgs, ix).replace('<table class="data-table compact">', '<table class="doc-table compact" style="table-layout:fixed">').replace('<th>조직</th>', '<th style="width:24%">조직</th>')}</div>
      <div class="doc-section"><div class="doc-sec-title">3. 해석과 과제</div><div class="doc-pre">○ 교육 전후 비교: ${E ? `${esc(E.verdict.t)}${E.adj === null ? '' : ` (조건을 맞춘 차이 ${sg(E.adj)}점, 95% 신뢰구간 ${sg(E.lo)}~${sg(E.hi)}점)`}` : '비교할 자료 부족'}
○ 우선 보완 분야(실·국): ${weak.map((w) => `${esc(w.r.u.label)} 「${esc(w.it.domain)}」 ${w.v}점(전체 평균 −${w.gap})`).join(', ') || '해당 없음'}
○ 절감시간은 담당자가 확인한 사례의 본인 입력값을 합한 추정치임</div></div></div>`;
  }

  /* ---------------- 5. 부서 · 실국 · 기관 담당자 ---------------- */
  function renderManager(unit, c) {
    const emps = Store.filterEmployeesByScope(unit); const ids = new Set(emps.map((e) => e.id)); const ix = M.index(source);
    const U = window.AI360Dash.units();
    const inUnit = (u) => u.emps.length && u.emps.every((e) => ids.has(e.id));
    const subs = unit.level === 'org' ? U.bureaus.filter(inUnit) : unit.level === 'bureau' ? U.depts.filter(inUnit) : [];
    const self = heatRow({ label: unit.dept || unit.bureau || unit.org, key: 'self', emps }, ix);
    const whole = heatRow({ label: '전체 평균', key: '*', emps: U.all }, ix); const rows = [self].concat(subs.map((u) => heatRow(u, ix)));
    c.innerHTML = `
      <div class="page-head"><div><span class="section-eyebrow">${esc(unit.label)}</span><h1 class="page-title">우리 단위 역량 · AX 성과</h1><p class="page-desc">맡은 단위의 자료와 전체 평균만 표시합니다</p></div><div class="head-actions">${srcToggle()}</div></div>
      ${sampleNote()}${axCards(M.compute(null, { emps, index: ix }))}${window.AI360Req.cardHTML(emps, M.pick(Store.getDB().completions, source))}<div class="card mb-16"><div class="card-header"><h3>역량 히트맵</h3></div>${heatTable(rows, whole)}</div>${reviewHTML(ids)}${weakHTML(rows, whole, false)}`;
    bindSrc(c, () => renderManager(unit, c)); bindReview(c);
  }

  window.AI360AX = { effectHTML, renderTrust, renderHeat, renderAX, renderManager, axSheet };
})();
