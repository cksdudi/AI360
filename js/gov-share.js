/**
 * AI 360 — 범정부 공동활용 (로드맵 6단계)
 *  - 기관 정보 설정 (코드 수정 없이 화면에서 이식)
 *  - 표준 교환자료(ai360-exchange/1.0) 내보내기 · 가져오기 : 조직 합계와 공개 동의한 사례만, 개인 기록은 포함하지 않음
 *  - 같은 산식 버전으로 기관 간 비교
 *  규격: data/ai360-exchange.schema.json
 */
(function () {
  'use strict';

  const Store = window.AI360Store;
  const M = window.AI360Metrics;
  const G = window.AI360Growth;
  const { esc, showToast, downloadExcel } = window.AI360Utils;
  const { ASSESSMENT_ITEMS } = window.AI360Seed;
  const SCHEMA = 'ai360-exchange/1.0';
  const TYPES = ['중앙행정기관', '지방자치단체', '공공기관', '교육기관', '기타'];
  const DB = () => Store.getDB();
  let srcMode = 'all';

  function buildPackage(source) {
    const cfg = M.config(); const min = cfg.minGroup; const P = M.orgProfile();
    const ix = M.index(source || 'all'); const R = M.compute({}, { index: ix });
    const metrics = {};
    M.DEFS.forEach((x) => {
      const m = R.metrics[x.id]; const small = m.den !== null && m.den < min;
      metrics[x.id] = small ? { value: null, unit: x.unit, suppressed: true } : { value: m.value, unit: x.unit, num: m.num, den: m.den };
    });
    const pool = [].concat(ix.enr, ix.comp, ix.sat, Object.values(ix.latest), Object.values(ix.pulse), ix.cases);
    return {
      schema: SCHEMA, metricVersion: M.VERSION, generatedAt: Store.nowStr(), dataNature: M.nature(pool),
      org: { code: P.code, name: P.name, type: P.type, headcount: R.headcount },
      criteria: { reqRule: window.AI360Req.ruleText(), rateBasis: cfg.rateBasis, minGroup: min },
      metrics,
      domains: R.domains.map((x) => (x.n < min ? { id: x.id, name: x.domain, score: null, suppressed: true } : { id: x.id, name: x.domain, score: x.score, n: x.n })),
      cases: ix.cases.filter((c) => c.share && c.status === '확인' && !G.findPII([c.title, c.desc, c.prompt].join(' ')).length).slice(0, 100)
        .map((c) => ({ title: c.title, area: c.area, type: c.type, tool: c.tool, desc: c.desc, prompt: c.prompt, beforeMin: c.beforeMin, afterMin: c.afterMin, perMonth: c.perMonth })),
      definitions: M.DEFS.map((x) => ({ id: x.id, name: x.name, unit: x.unit, numerator: M.txt(x.num), denominator: x.den ? M.txt(x.den) : null, exception: x.except }))
    };
  }

  // 외부 파일은 정해진 항목만 골라 형식을 확인한 뒤 저장
  function parsePackage(text) {
    if (String(text).length > 2000000) return { ok: false, message: '파일이 너무 큽니다 (2MB 이하만 가능).' };
    let j;
    try { j = JSON.parse(String(text).replace(/^\uFEFF/, '')); } catch (e) { return { ok: false, message: 'JSON 형식이 아닙니다.' }; }
    if (!j || j.schema !== SCHEMA) return { ok: false, message: `표준 교환자료(${SCHEMA})가 아닙니다.` };
    const s = (v, n) => (typeof v === 'string' ? v : '').trim().slice(0, n);
    const f = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
    const o = j.org || {};
    const org = { code: s(o.code, 30), name: s(o.name, 60), type: s(o.type, 20), headcount: f(o.headcount, 0, 10000000) };
    if (!org.code || !org.name) return { ok: false, message: '기관 코드 또는 기관명이 없습니다.' };
    const metrics = {};
    M.DEFS.forEach((x) => {
      const m = (j.metrics || {})[x.id] || {}; const hi = x.unit === '%' ? 100 : 1e9;
      metrics[x.id] = { value: f(m.value, x.id === 'M07' ? -100 : 0, hi), num: f(m.num, -1e9, 1e9), den: f(m.den, 0, 1e9), suppressed: m.suppressed === true };
    });
    if (!Object.values(metrics).some((m) => m.value !== null)) return { ok: false, message: '읽을 수 있는 지표 값이 없습니다.' };
    const doms = Array.isArray(j.domains) ? j.domains : [];
    const domains = ASSESSMENT_ITEMS.map((it) => { const x = doms.find((y) => y && y.id === it.id) || {}; return { id: it.id, score: f(x.score, 0, 100) }; });
    const cases = (Array.isArray(j.cases) ? j.cases : []).slice(0, 100)
      .filter((c) => c && s(c.title, 80) && !G.findPII([c.title, c.desc, c.prompt].join(' ')).length)
      .map((c) => ({ title: s(c.title, 80), area: s(c.area, 20), type: s(c.type, 20), tool: s(c.tool, 40), desc: s(c.desc, 500), prompt: s(c.prompt, 1500), beforeMin: f(c.beforeMin, 0, 4800) || 0, afterMin: f(c.afterMin, 0, 4800) || 0, perMonth: f(c.perMonth, 0, 2000) || 0 }));
    const cr = j.criteria || {};
    return { ok: true, pkg: { org, metricVersion: s(j.metricVersion, 10), generatedAt: s(j.generatedAt, 20), dataNature: ['sample', 'mixed', 'actual', 'none'].includes(j.dataNature) ? j.dataNature : 'mixed', criteria: { reqRule: s(cr.reqRule, 60), rateBasis: s(cr.rateBasis, 5) }, metrics, domains, cases, importedAt: Store.nowStr() } };
  }

  function importPackage(text) {
    const r = parsePackage(text);
    if (!r.ok) return r;
    if (r.pkg.org.code === M.orgProfile().code) return { ok: false, message: '우리 기관과 기관 코드가 같습니다. 코드를 확인해 주세요.' };
    const d = DB(); const i = d.peer_orgs.findIndex((p) => p.org.code === r.pkg.org.code);
    if (i >= 0) d.peer_orgs[i] = r.pkg; else d.peer_orgs.push(r.pkg);
    Store.addAuditLog('공동활용 자료 가져오기', `${r.pkg.org.name} (${r.pkg.org.code}) · 사례 ${r.pkg.cases.length}건`);
    Store.saveDB(true);
    return { ok: true, message: `${r.pkg.org.name} 자료를 ${i >= 0 ? '새 자료로 바꿨습니다' : '가져왔습니다'}. (사례 ${r.pkg.cases.length}건)` };
  }

  // 그대로 비교하면 안 되는 이유
  function warnings(p) {
    const c = M.config(); const w = [];
    if (p.metricVersion !== M.VERSION) w.push('지표 정의 버전이 다름');
    if (p.criteria.reqRule !== window.AI360Req.ruleText()) w.push('필수교육 기준이 다름');
    if (p.criteria.rateBasis !== c.rateBasis) w.push('수료율 분모가 다름');
    if (p.dataNature === 'sample') w.push('가상데이터'); else if (p.dataNature === 'mixed') w.push('가상 일부 포함');
    return w;
  }

  function exampleText() {
    const base = buildPackage('all');
    base.org = { code: 'EXAMPLE-A', name: '예시기관 (가상)', type: '공공기관', headcount: 420 }; base.dataNature = 'sample'; base.cases = [];
    Object.keys(base.metrics).forEach((k, i) => {
      const m = base.metrics[k]; if (m.value === null) return;
      const count = ['M09', 'M10', 'M11'].includes(k) ? 0.42 : 1;
      m.value = M.r1(Math.min(m.unit === '%' ? 100 : 1e6, m.value * count * (0.8 + (i % 4) * 0.08))); m.num = null; m.den = null;
      if (['M09', 'M11'].includes(k)) m.value = Math.round(m.value);
    });
    base.domains.forEach((x, i) => { if (x.score !== null) x.score = M.r1(Math.min(100, x.score * (0.9 + (i % 4) * 0.07))); });
    return JSON.stringify(base);
  }

  function render(c) {
    const P = M.orgProfile(); const peers = DB().peer_orgs; const me = buildPackage(srcMode);
    const mineWarn = me.dataNature === 'actual' ? [] : [M.NATURE_LABEL[me.dataNature]];
    const all = [{ mine: true, org: me.org, metrics: me.metrics, domains: me.domains, warn: mineWarn }].concat(peers.map((p) => Object.assign({ warn: warnings(p) }, p)));
    const val = (o, x) => { const m = o.metrics[x.id]; return m.value === null ? (m.suppressed ? '비공개' : '-') : `${Number(m.value).toLocaleString()}${x.unit}`; };
    const per = (o, x) => { const v = o.metrics[x.id].value; return v === null || !o.org.headcount ? '-' : `${M.r1((v / o.org.headcount) * 100).toLocaleString()}${x.unit}`; };
    const head = (o) => `<th>${esc(o.org.name)}${o.mine ? ' (우리 기관)' : ` <button class="btn btn-xs btn-ghost" data-gv-del="${esc(o.org.code)}" aria-label="${esc(o.org.name)} 삭제">✕</button>`}<small class="gx-warn">${o.warn.map((w) => `⚠ ${esc(w)}`).join('<br>')}</small></th>`;
    const rows = M.DEFS.map((x) => `<tr><td>${esc(x.name)}</td>${all.map((o) => `<td>${val(o, x)}</td>`).join('')}</tr>${['M09', 'M10'].includes(x.id) ? `<tr><td>└ 직원 100명당</td>${all.map((o) => `<td>${per(o, x)}</td>`).join('')}</tr>` : ''}`).join('');
    const drows = ASSESSMENT_ITEMS.map((it) => `<tr><td>${esc(it.domain)} 평균</td>${all.map((o) => { const x = o.domains.find((y) => y.id === it.id); return `<td>${x && x.score !== null ? x.score + '점' : '-'}</td>`; }).join('')}</tr>`).join('');
    c.innerHTML = `
      <div class="page-head"><div><span class="section-eyebrow">설정 · 목록</span><h1 class="page-title">범정부 공동활용</h1><p class="page-desc">다른 기관이 같은 기준으로 쓰고, 합계 자료와 사례를 주고받습니다</p></div></div>
      <div class="grid-2-cols mb-16">
        <form class="card gx-form" id="gv-org"><div class="card-header"><h3>1. 우리 기관 정보</h3></div>
          <label><span class="form-label">기관명 *</span><input name="name" class="form-input" maxlength="60" required value="${esc(P.name)}"></label>
          <label><span class="form-label">총괄 범위</span><input name="scope" class="form-input" maxlength="100" value="${esc(P.scope)}"></label>
          <div class="form-grid-2"><label><span class="form-label">기관 코드 *</span><input name="code" class="form-input" maxlength="30" required value="${esc(P.code)}" placeholder="행정표준코드 등"></label><label><span class="form-label">기관 유형</span><select name="type" class="form-select">${TYPES.map((t) => `<option ${t === P.type ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
          <div><button class="btn btn-primary btn-sm" type="submit">저장</button></div>
          <small class="text-muted">보고서 · 안내문 · AI 지시문의 기관명이 함께 바뀝니다. 이미 만든 계획서 · 안내문은 그대로입니다. 명단 · 조직도는 「교육생」 탭에서 엑셀로 교체하세요.</small></form>
        <div class="card"><div class="card-header"><h3>2. 자료 주고받기</h3></div>
          <p>기관 전체 합계 지표 ${M.DEFS.length}개, 영역별 평균, 공개 동의한 사례 ${me.cases.length}건을 표준 파일(JSON)로 만듭니다.</p>
          <p class="text-muted">성명 · 부서 · 개인별 점수는 넣지 않으며, ${M.config().minGroup}명 미만 자료는 비공개 처리합니다. 사례 문장은 내보내기 전에 한 번 더 읽어 주세요.</p>
          <label class="form-label" for="gv-src">내보낼 자료</label><select id="gv-src" class="form-select mb-10"><option value="all" ${srcMode === 'all' ? 'selected' : ''}>전체 (가상데이터 포함 — 시험용)</option><option value="actual" ${srcMode === 'actual' ? 'selected' : ''}>화면 입력분만</option></select>
          <div class="btn-row"><button class="btn btn-primary btn-sm" id="gv-exp">📤 표준 파일 내보내기</button><label class="btn btn-outline btn-sm">📥 다른 기관 파일 가져오기<input type="file" id="gv-imp" accept=".json,application/json" hidden></label><button class="btn btn-ghost btn-sm" id="gv-ex">예시 기관 넣어 보기</button></div></div>
      </div>
      <div class="card mb-16"><div class="card-header"><h3>3. 기관 비교</h3><button class="btn btn-sm btn-outline" id="gv-xlsx">📥 엑셀</button></div>
        <div class="table-wrap"><table class="data-table compact"><thead><tr><th>지표</th>${all.map(head).join('')}</tr></thead><tbody>
          <tr><td>인원</td>${all.map((o) => `<td>${o.org.headcount === null ? '-' : Number(o.org.headcount).toLocaleString() + '명'}</td>`).join('')}</tr>${rows}${drows}</tbody></table></div>
        <small class="text-muted">${peers.length ? '건수와 절감시간은 기관 규모에 따라 달라지므로 100명당 값으로 비교하세요. ⚠ 표시가 있으면 직접 비교하지 마세요.' : '다른 기관 파일을 가져오면 옆에 나란히 표시됩니다.'}</small></div>
      <div class="card"><h3 class="mb-8">실제 기관 간 운영에 필요한 것</h3><p class="text-muted mb-0">지금은 파일로 주고받는 단계입니다. 자동 연계는 중앙 서버 · 기관 인증(SSO) · 접근권한 통제와 자료 제공 협의가 끝난 뒤 가능합니다. 교환 규격은 data/ai360-exchange.schema.json 에 있습니다.</p></div>`;
    bind(c, P, all);
  }

  function bind(c, P, all) {
    c.querySelector('#gv-org').addEventListener('submit', (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target).entries()); Object.keys(f).forEach((k) => { f[k] = f[k].trim(); });
      if (!f.name || !/^[A-Za-z0-9_-]+$/.test(f.code)) { showToast('기관명을 입력하고, 기관 코드는 영문 · 숫자로 입력해 주세요.', 'warning'); return; }
      DB().orgProfile = { name: f.name, scope: f.scope || f.name, code: f.code, type: f.type }; M.applyOrgProfile();
      Store.addAuditLog('기관 정보 변경', `${f.name} (${f.code})`); Store.saveDB(true); showToast('기관 정보를 저장했습니다.', 'success');
    });
    c.querySelector('#gv-src').addEventListener('change', (e) => { srcMode = e.target.value; render(c); });
    c.querySelector('#gv-exp').addEventListener('click', () => {
      if (!P.code) { showToast('먼저 기관 코드를 저장해 주세요.', 'warning'); return; }
      const url = URL.createObjectURL(new Blob([JSON.stringify(buildPackage(srcMode), null, 2)], { type: 'application/json' }));
      const a = document.createElement('a'); a.href = url; a.download = `ai360_${P.code}_${Store.nowStr().slice(0, 10)}.json`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      Store.addAuditLog('공동활용 자료 내보내기', srcMode === 'all' ? '전체(가상 포함)' : '화면 입력분만'); Store.saveDB(false); showToast('표준 파일을 저장했습니다.', 'success');
    });
    c.querySelector('#gv-imp').addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      if (f.size > 2000000) { showToast('파일이 너무 큽니다 (2MB 이하만 가능).', 'error'); return; }
      const r = importPackage(await f.text()); showToast(r.message, r.ok ? 'success' : 'error');
    });
    c.querySelector('#gv-ex').addEventListener('click', () => { const r = importPackage(exampleText()); showToast(r.message, r.ok ? 'success' : 'error'); });
    c.querySelectorAll('[data-gv-del]').forEach((b) => b.addEventListener('click', () => {
      if (!confirm('이 기관의 자료를 비교표에서 삭제할까요?')) return;
      DB().peer_orgs = DB().peer_orgs.filter((p) => p.org.code !== b.dataset.gvDel); Store.saveDB(true);
    }));
    c.querySelector('#gv-xlsx').addEventListener('click', () => downloadExcel('AI360_기관비교.xlsx', '기관비교', [['지표', ...all.map((o) => o.org.name)], ['인원', ...all.map((o) => o.org.headcount ?? '')]].concat(M.DEFS.map((x) => [`${x.name}(${x.unit})`, ...all.map((o) => o.metrics[x.id].value ?? '')]), [['주의', ...all.map((o) => o.warn.join(', '))]])));
  }

  window.AI360Share = { SCHEMA, buildPackage, parsePackage, importPackage, exampleText, render };
})();
