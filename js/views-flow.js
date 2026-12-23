/**
 * AI 360 — v8 업무 흐름 화면 (홈 · 분석·보고 · 연간 업무 · 설정·목록) + 마무리 확정 처리
 *  - 홈      : 오늘 할 일 3개 + 진행 중 교육(4단계 한 줄) + 새 교육 만들기
 *  - 나머지  : 기존 화면을 탭으로 묶어 「필요할 때만 열어보는」 구조로 제공
 *  - 확정    : 결과보고 확정 한 번에 수료 확정 · e사람 반영 · 수료자 안내 · 강사 간이 평가
 */
(function () {
  'use strict';

  const Store = window.AI360Store;
  const F = window.AI360Flow;
  const { esc, showToast } = window.AI360Utils;
  const db = () => Store.getDB();
  const Ext = () => window.AI360Ext;

  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
  const DAY = 86400000;
  const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const dday = (s) => Math.round((new Date(s + 'T00:00:00') - new Date(todayStr() + 'T00:00:00')) / DAY);

  /* =========================================================================
   * 탭으로 묶은 화면 (분석·보고 / 연간 업무 / 설정·목록)
   * ========================================================================= */
  const SUBTABS = {
    'admin-analysis': {
      key: 'analysisTab', def: 'edu', eyebrow: '분석 · 보고',
      tabs: [['edu', '🔎 AI 분석가 · 교육 현황'], ['report', '📄 현황보고 (기간 · 프로그램별)'], ['perf', '🏛️ 기관별 성과'], ['req', '✅ 필수교육 이수'], ['heat', '🗺️ 역량 히트맵'], ['ax', '🚀 AX 성과'], ['trust', '🧾 지표 기준 · 데이터 점검']]
    },
    'admin-annual': {
      key: 'annualTab', def: 'round', eyebrow: '연간 업무',
      tabs: [['round', '🧭 역량진단 회차 운영'], ['coach', '🧑‍🏫 AI 역량 코치']]
    },
    'admin-settings': {
      key: 'settingsTab', def: 'roster', eyebrow: '설정 · 목록',
      tabs: [['roster', '🗂️ 교육생'], ['courses', '📋 교육과정 · 교재'], ['completions', '🎓 수료생'], ['esaram', '🔗 e사람 연계'], ['ai', '🧠 AI 모델 연결'], ['managers', '🛡️ 담당자 지정'], ['share', '🏛️ 범정부 공동활용']]
    }
  };

  function renderSub(menuId, tab, sub, session) {
    const A = window.AI360AdminViews;
    const X = window.AI360AdminExtraViews;
    const V5 = window.AI360V5;
    const AIV = window.AI360AIViews;
    switch (menuId + ':' + tab) {
      case 'admin-analysis:edu':
        A.renderAdminMenu(session.scrollAna ? 'admin-ai-report' : 'admin-edu-status', sub);
        session.scrollAna = false;
        break;
      case 'admin-analysis:report': V5.renderMenu('perf-annual', sub); break;
      case 'admin-analysis:perf': X.renderAdminExtraMenu('admin-analytics', sub); break;
      case 'admin-annual:round': X.renderAdminExtraMenu('admin-assessments', sub); break;
      case 'admin-annual:coach': window.AI360Dash.renderCompetencyDashboard(sub); break;
      case 'admin-settings:roster': X.renderAdminExtraMenu('admin-roster', sub); break;
      case 'admin-settings:courses': V5.renderMenu('list-courses', sub); break;
      case 'admin-settings:completions': V5.renderMenu('list-completions', sub); break;
      case 'admin-settings:esaram': AIV.renderAdminAIMenu('admin-esaram', sub); break;
      case 'admin-settings:ai': AIV.renderAdminAIMenu('admin-ai-settings', sub); break;
      case 'admin-settings:managers': X.renderAdminExtraMenu('admin-managers', sub); break;
      case 'admin-analysis:req': window.AI360Req.render(sub); break;
      case 'admin-analysis:heat': window.AI360AX.renderHeat(sub); break;
      case 'admin-analysis:ax': window.AI360AX.renderAX(sub); break;
      case 'admin-analysis:trust': window.AI360AX.renderTrust(sub); break;
      case 'admin-settings:share': window.AI360Share.render(sub); break;
      default: sub.innerHTML = '<div class="card empty-hint">준비 중인 화면입니다.</div>';
    }
  }

  function renderTabbed(menuId, container) {
    const cfg = SUBTABS[menuId];
    const s = Store.getSession();
    let tab = s[cfg.key];
    if (!cfg.tabs.some((t) => t[0] === tab)) tab = cfg.def;
    container.innerHTML = `
      <div class="flow-tabs" role="tablist" aria-label="${esc(cfg.eyebrow)}">
        <span class="flow-tabs-label">${esc(cfg.eyebrow)}</span>
        ${cfg.tabs.map(([k, l]) => `<button class="flow-tab ${k === tab ? 'active' : ''}" role="tab" data-flow-tab="${k}">${esc(l)}</button>`).join('')}
      </div>
      <div class="flow-sub" id="flow-sub"></div>`;
    container.querySelectorAll('[data-flow-tab]').forEach((b) => b.addEventListener('click', () => {
      Store.setActiveMenu(menuId, { [cfg.key]: b.dataset.flowTab });
    }));
    renderSub(menuId, tab, container.querySelector('#flow-sub'), s);
  }

  /* =========================================================================
   * 홈 — 오늘 할 일
   * ========================================================================= */
  let homeFilter = 'active';

  function stepStates(c) {
    const cur = F.stepIndex(F.stepOfStatus(c.status));
    const done = c.status === '결과보고 완료';
    return F.STEPS.map((st, i) => (done || i < cur ? 'done' : i === cur ? 'cur' : 'todo'));
  }

  // 교육 1건의 「지금 해야 할 일」 하나
  function nextAction(c) {
    const d = db();
    const s = Store.getCourseSummary(c.id);
    const step = F.stepOfStatus(c.status);
    const enr = s.enrollList.length;
    const att = s.attendList.length;
    const sat = s.satList.length;
    if (step === 'edu-demand') {
      const rate = pct(enr, c.capacity);
      const left = dday(c.applyEnd || c.date);
      if (!c.noticeSent) return { lv: 'red', t: '안내 미발송', d: '기본 안내 문안이 이미 작성되어 있습니다 — 버튼 한 번으로 발송', btn: '안내 발송', menu: step };
      if (rate < 60 && left <= 7) return { lv: 'red', t: `신청 마감 ${left >= 0 ? 'D-' + left : '경과'} · 신청률 ${rate}%`, d: `정원까지 ${Math.max(0, c.capacity - enr)}명 — 미신청자 재안내`, btn: '재안내', menu: step };
      if (rate < 80) return { lv: 'amber', t: `신청률 ${rate}% (정원 ${c.capacity}명)`, d: `교육일 ${c.date} · 추이를 보고 재안내`, btn: '신청 현황', menu: step };
      return { lv: 'green', t: `신청 순조 ${rate}%`, d: '교육 당일 출석 QR만 준비하면 됩니다', btn: '신청 현황', menu: step };
    }
    if (step === 'edu-attend') return { lv: 'amber', t: `교육 당일 · 출석 ${att}/${enr}명`, d: '출석 QR을 띄우세요. 교육이 끝나면 [마무리로]', btn: '출석 QR 열기', menu: step };
    if (c.status === '만족도 조사') {
      return { lv: sat < att * 0.5 ? 'red' : 'amber', t: `결과보고 확정 대기 · 만족도 ${sat}/${att}명 응답`, d: 'AI가 만족도 요약과 보고서 초안을 준비해 두었습니다 — 검토 후 확정', btn: '마무리', menu: step };
    }
    const comps = d.completions.filter((x) => x.courseId === c.id);
    const wait = comps.filter((x) => !(d.esaram && d.esaram.transferred[x.id])).length;
    if (wait) return { lv: 'amber', t: `e사람 미반영 ${wait}건`, d: '버튼 한 번으로 반영 + 수료자 안내', btn: '지금 반영', menu: step, tab: 'esaram' };
    return { lv: 'done', t: '완료', d: '모든 단계가 끝났습니다', btn: '결과 보기', menu: step };
  }

  function buildTodos(courses) {
    const d = db();
    const items = [];
    courses.filter((c) => c.status !== '결과보고 완료' || nextAction(c).lv !== 'done').forEach((c) => {
      const n = nextAction(c);
      if (n.lv === 'done' || n.lv === 'green') return;
      items.push(Object.assign({ title: c.title, cid: c.id, no: F.stepIndex(F.stepOfStatus(c.status)) + 1 }, n));
    });
    const waitRct = (d.recruitments || []).filter((r) => !r.courseId && Ext() && Ext().RECRUIT_STAGES.indexOf(r.stage) >= 2 && !['강의 완료', '평가 완료'].includes(r.stage));
    if (waitRct.length) items.push({ lv: 'amber', title: '교육 만들기', no: 1, t: `섭외가 끝난 강사 ${waitRct.length}명 — 교육 등록 대기`, d: '교육명 · 일자만 확인하면 계획서와 QR이 자동 생성됩니다', btn: '교육 만들기', menu: 'edu-plan', rct: waitRct[0].id });
    const matReq = (d.materials || []).filter((m) => m.status === '요청' && d.courses.some((c) => c.id === m.courseId && c.status !== '결과보고 완료')).length;
    if (matReq) items.push({ lv: 'amber', title: '교재', t: `강사 교재 회신 대기 ${matReq}건`, d: '교육과정 목록 › 교재에서 접수 · 공개', btn: '교재 접수', menu: 'list-courses' });
    const order = { red: 0, amber: 1 };
    return items.sort((a, b) => (order[a.lv] ?? 2) - (order[b.lv] ?? 2));
  }

  function annualLineHTML() {
    const d = db();
    const r = Store.getActiveRound && Store.getActiveRound();
    if (!r) return '';
    const total = d.employees.length || 1;
    const n = d.assessment_responses.filter((x) => x.roundId === r.id).length;
    return `
      <div class="home-annual">
        <span>🧭 <strong>연간 업무</strong> · ${esc(r.title)} <small class="text-muted">(${r.status === 'open' ? '진행 중' : '마감'})</small> — 응답 ${n.toLocaleString()}명 (${pct(n, total)}%)</span>
        <button class="btn btn-xs btn-outline" data-home-go="admin-assessments">역량진단 열기 →</button>
      </div>`;
  }

  function renderHome(container) {
    const d = db();
    Store.autoAdvanceStatuses(false);
    const all = d.courses.slice().sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const active = all.filter((c) => c.status !== '결과보고 완료' || nextAction(c).lv !== 'done');
    const done = all.filter((c) => !active.includes(c));
    const list = homeFilter === 'done' ? done : homeFilter === 'all' ? all : active;
    const todos = buildTodos(all);
    const red = todos.filter((t) => t.lv === 'red').length;
    const dt = new Date();
    const wk = '일월화수목금토'[dt.getDay()];
    const A = window.AI360Assistant;

    const row = (t, i) => `
      <div class="home-todo lv-${t.lv}">
        <span class="home-todo-no">${i + 1}</span>
        <span class="home-todo-body"><small>${t.no ? `${t.no}단계 · ` : ''}${esc(t.title)}</small><strong>${esc(t.t)}</strong><em>${esc(t.d)}</em></span>
        <button class="btn btn-sm ${t.lv === 'red' ? 'btn-primary' : 'btn-outline'}" data-home-go="${esc(t.menu)}" ${t.cid ? `data-cid="${esc(t.cid)}"` : ''} ${t.tab ? `data-tab="${esc(t.tab)}"` : ''} ${t.rct ? `data-rct="${esc(t.rct)}"` : ''}>${esc(t.btn)} →</button>
      </div>`;

    container.innerHTML = `
      <div class="page-head">
        <div>
          <span class="section-eyebrow">홈</span>
          <h1 class="page-title">오늘 할 일</h1>
          <p class="page-desc">교육 1건은 4단계면 끝납니다 — 지금 처리할 일만 먼저 보여 드립니다</p>
        </div>
        <div class="head-actions">
          <button class="btn btn-ai" id="home-ask">🤖 AI 업무비서에게 시키기</button>
          <button class="btn btn-primary btn-lg" data-home-go="edu-plan" data-new="1">+ 새 교육 만들기</button>
        </div>
      </div>

      <div class="home-top">
      <div class="home-brief">
        <div class="home-brief-kicker">🤖 AI 업무 브리핑 <span>${dt.getMonth() + 1}월 ${dt.getDate()}일 (${wk})</span></div>
        <div class="home-stats">
          <div class="home-stat s-on"><i aria-hidden="true">🎓</i><span>진행 중인 교육</span><b>${active.length}<small>건</small></b></div>
          <div class="home-stat s-red"><i aria-hidden="true">🔔</i><span>지금 처리</span><b>${red}<small>건</small></b></div>
          <div class="home-stat s-amb"><i aria-hidden="true">🔎</i><span>확인 필요</span><b>${todos.length - red}<small>건</small></b></div>
        </div>
        ${todos.length ? '' : '<p>밀린 일이 없습니다 👍</p>'}
      </div>

      <div class="card home-todo-card">
        <div class="card-header"><h3 class="mb-0">지금 처리할 일</h3><span class="text-muted">${todos.length}건</span></div>
        <div class="home-todos">
          ${todos.slice(0, 3).map(row).join('') || '<p class="text-muted p-12">밀린 일이 없습니다.</p>'}
        </div>
        ${todos.length > 3 ? `<details class="home-more"><summary>나머지 ${todos.length - 3}건 더 보기</summary><div class="home-todos">${todos.slice(3).map((t, i) => row(t, i + 3)).join('')}</div></details>` : ''}
      </div>

      <div class="home-side">
        <img class="home-art" src="assets/home-today.webp?v=3" width="1248" height="832" alt="오늘의 할 일 — 교육 운영 및 관리, 콘텐츠 업데이트, 안내 및 홍보, 성과 점검. 오늘도 교육으로 더 나은 내일을 만들어가요!">
      <div class="card home-ask-card">
        <h3 class="mb-8">🤖 말로 시켜 보세요</h3>
        <div class="asst-chips">${((A && A.SUGGEST) || []).slice(0, 6).map((c) => `<button class="asst-chip" data-home-ask="${esc(c)}">${esc(c)}</button>`).join('')}</div>
      </div>
      </div>
      </div>

      <div class="card mb-16">
        <div class="card-header">
          <div><h3 class="mb-0">교육별 진행 현황</h3><span class="text-muted">단계를 누르면 해당 화면으로 · ${F.STEPS.map((s) => `${s.no}.${s.short}`).join(' → ')}</span></div>
          <div class="status-filter-pills">
            ${[['active', '진행 중', active.length], ['done', '완료', done.length], ['all', '전체', all.length]].map(([k, l, n]) => `<button class="filter-pill ${homeFilter === k ? 'active' : ''}" data-home-filter="${k}">${l} (${n})</button>`).join('')}
          </div>
        </div>
        <div class="home-rows">
          ${list.map((c) => {
            const n = nextAction(c);
            const st = stepStates(c);
            return `
              <div class="home-row">
                <div class="home-row-title"><strong>${esc(c.title)}</strong><small>${esc(c.date)} · ${esc(c.topic)}${c.required ? ' · 필수' : ''} · ${esc(Store.statusLabel(c.status))}</small></div>
                <div class="mini-steps">${F.STEPS.map((s, i) => `<button class="mini-step st-${st[i]}" data-home-go="${s.id}" data-cid="${esc(c.id)}" title="${s.no}. ${esc(s.label)}"><i>${st[i] === 'done' ? '✓' : s.no}</i><span>${esc(s.short)}</span></button>`).join('<b class="mini-arrow">›</b>')}</div>
                <div class="home-row-next lv-${n.lv}"><small>${esc(n.t)}</small>${n.lv === 'done' ? '' : `<button class="btn btn-xs btn-outline" data-home-go="${esc(n.menu)}" data-cid="${esc(c.id)}" ${n.tab ? `data-tab="${esc(n.tab)}"` : ''}>${esc(n.btn)} →</button>`}</div>
              </div>`;
          }).join('') || '<p class="text-muted p-12">해당하는 교육이 없습니다.</p>'}
        </div>
      </div>

      ${annualLineHTML()}
    `;

    container.querySelectorAll('[data-home-go]').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      const patch = {};
      if (b.dataset.cid) patch.selectedCourseId = b.dataset.cid;
      if (b.dataset.tab) patch.wsTab = b.dataset.tab;
      if (b.dataset.rct) { patch.createRct = b.dataset.rct; }
      Store.setActiveMenu(b.dataset.homeGo, patch);
      window.scrollTo({ top: 0 });
    }));
    container.querySelectorAll('[data-home-filter]').forEach((b) => b.addEventListener('click', () => { homeFilter = b.dataset.homeFilter; renderHome(container); }));
    const ask = (q) => { if (!A) return; A.open(); if (q) setTimeout(() => A.ask(q), 120); };
    container.querySelector('#home-ask')?.addEventListener('click', () => ask('오늘 할 일 알려줘'));
    container.querySelectorAll('[data-home-ask]').forEach((b) => b.addEventListener('click', () => ask(b.dataset.homeAsk)));
    const s = Store.getSession();
    if (s.openAssistant) { s.openAssistant = false; setTimeout(() => A && A.open(), 60); }
  }

  /* =========================================================================
   * 마무리 — 확정 한 번에 e사람 반영 · 수료자 안내 · 강사 간이 평가
   * ========================================================================= */
  function instructorOf(course) {
    const d = db();
    const rec = (d.recruitments || []).find((r) => r.courseId === course.id);
    if (rec) { const ins = Ext().getInstructorById(rec.instructorId); if (ins) return { ins, rec }; }
    const ins = (d.instructors || []).find((i) => i.name === course.instructorName);
    return ins ? { ins, rec: null } : null;
  }

  function instructorQuickEvalHTML(course) {
    const hit = instructorOf(course);
    if (!hit) return '';
    const done = hit.ins.evaluations.some((e) => e.courseId === course.id);
    if (done) return `<div class="quick-eval done">⭐ ${esc(hit.ins.name)} 강사 평가가 이미 입력되었습니다.</div>`;
    return `
      <div class="quick-eval">
        <strong>⭐ 강사 평가 (간단)</strong>
        <label>별점 <select id="qe-score" class="form-select select-xs">${[5, 4, 3, 2, 1].map((v) => `<option value="${v}">${'★'.repeat(v)} ${v}점</option>`).join('')}</select></label>
        <label class="toggle-inline"><input type="checkbox" id="qe-rehire" checked> <span>재초빙 의향</span></label>
        <small class="text-muted">${esc(hit.ins.name)} 강사 · 확정 시 함께 저장되어 다음 AI 강사 추천에 반영됩니다</small>
      </div>`;
  }

  function saveQuickEval(container, course) {
    const sel = container.querySelector('#qe-score');
    const hit = instructorOf(course);
    if (!sel || !hit) return false;
    const v = Number(sel.value) || 5;
    Ext().addInstructorEvaluation(hit.ins.id, {
      courseId: course.id, prep: v, delivery: v, punctual: v,
      rehire: !!container.querySelector('#qe-rehire')?.checked, note: '마무리 단계 간이 평가'
    });
    if (hit.rec) {
      const idx = Ext().RECRUIT_STAGES.indexOf(hit.rec.stage);
      if (idx < Ext().RECRUIT_STAGES.indexOf('평가 완료')) Ext().advanceRecruitment(hit.rec.id, '평가 완료');
    }
    return true;
  }

  // 수료자 전원의 e사람 반영 + 수료자 안내(직접 등록 항목 포함)
  function finalizeCourse(courseId) {
    const d = db();
    const ids = d.completions.filter((c) => c.courseId === courseId && !(d.esaram && d.esaram.transferred[c.id])).map((c) => c.id);
    if (!ids.length) return { ok: false, message: '반영할 수료 실적이 없습니다 (이미 반영되었거나 수료자가 없습니다).' };
    const r = Ext().transferToEsaram(ids);
    const n = Ext().notifyLearningRegistered(ids);
    return { ok: true, message: `수료 ${r.count}건(${r.hours}시간) e사람 반영 · 수료자 ${n}명 안내 발송` };
  }

  // 단계 화면이 그려진 뒤 자동으로 해 두는 일 (결과보고서 AI 초안)
  function bindWorkspaceExtras(container, summary) {
    if (!container.querySelector('#btn-complete-report') && !container.querySelector('#btn-ai-report-draft')) return;
    const course = summary.course;
    if (course.status === '결과보고 완료') return;
    const rep = summary.docBundle && summary.docBundle.report;
    if (rep && !rep.aiDrafted && course.status === '만족도 조사') {
      rep.aiDrafted = true;
      Store.saveDB(false);
      setTimeout(() => window.AI360AIViews.draftReport(container, summary), 80);
    }
  }

  /* =========================================================================
   * 교육생 · 담당자 — 사이드 메뉴에서 뺀 보조 화면을 화면 안 탭으로 연결
   * ========================================================================= */
  const STUDENT_SUBS = [['student-assessment', '🧭 AI 역량 진단'], ['student-skill', '📝 지식 · 실전 평가'], ['student-growth', '🪪 AI 성장 여권'], ['student-cases', '💡 AI 활용사례'], ['student-materials', '📘 교재 확인']];
  const MGR_TABS = [['mgr-overview', '📊 우리 단위 현황'], ['mgr-members', '👥 소속 구성원 목록'], ['mgr-reminders', '📣 미이수 · 미응답 독려'], ['mgr-ax', '🗺️ 역량 히트맵 · AX 성과']];

  function decorate(session, container) {
    if (!container) return;
    const menu = session.activeMenu;
    const personal = session.role === 'student' || session.viewMode === 'personal';
    let items = null; let label = '';
    if (personal && (menu === 'student-dashboard' || STUDENT_SUBS.some((s) => s[0] === menu))) {
      items = [['student-dashboard', '🏠 나의 홈']].concat(STUDENT_SUBS); label = '나의 화면';
    } else if (!personal && session.role !== 'admin' && MGR_TABS.some((s) => s[0] === menu)) {
      items = MGR_TABS; label = '조직 현황';
    }
    if (!items) return;
    const bar = document.createElement('div');
    bar.className = 'flow-tabs minor';
    bar.innerHTML = `<span class="flow-tabs-label">${esc(label)}</span>${items.map(([k, l]) => `<button class="flow-tab ${k === menu ? 'active' : ''}" data-deco-go="${k}">${esc(l)}</button>`).join('')}`;
    container.prepend(bar);
    bar.querySelectorAll('[data-deco-go]').forEach((b) => b.addEventListener('click', () => { Store.setActiveMenu(b.dataset.decoGo); window.scrollTo({ top: 0 }); }));
  }

  function render(menuId, container) {
    if (menuId === 'admin-home') return renderHome(container);
    return renderTabbed(menuId, container);
  }

  window.AI360FlowViews = { render, decorate, renderHome, nextAction, instructorQuickEvalHTML, saveQuickEval, finalizeCourse, bindWorkspaceExtras };
})();
