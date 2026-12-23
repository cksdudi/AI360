/**
 * AI 360 — 생성형 AI 기반 신규 화면 (v4)
 *  [담당자] 7. 강사 섭외·관리(AI 추천·섭외 파이프라인·강사평가)  8. AI 보고 비서(기관장 보고 초안)
 *           9. e사람 연계(상시학습 자동 반영)                    10. AI 모델 연결 설정
 *  [교육생] AI 학습 코치(진단 해석·맞춤 학습경로·상시학습 80시간 계획)
 *  [교육 워크스페이스 연동] 결과보고서 AI 초안
 */
(function () {
  'use strict';

  const { esc, showToast, copyText, downloadExcel } = window.AI360Utils;
  const { TOPICS, ASSESSMENT_ITEMS, isEmployeeEligibleForCourse, getGradeInfo } = window.AI360Seed;
  const Store = window.AI360Store;
  const Ext = window.AI360Ext;
  const AI = window.AI360AI;

  // 화면 재렌더링 시에도 유지되는 상태 · AI 결과 캐시
  const state = {
    esTab: 'direct',
    direct: null,
    insTab: 'pool', // pool | pipeline  (강사추천 AI는 강사풀 안에서 열림)
    recOpen: false,
    poolSel: [],
    insPage: 'recruit', // recruit(1. 강사섭외) | plan(2. 교육계획 수립)
    recPick: null,
    create: null,        // (v8) ① 교육 만들기 입력값
    createText: '',      // 자동 작성된 계획서
    createAI: null,
    createBusy: false,
    createEdited: false,
    createFailed: false,
    insMoreOpen: false,  // [강사 더보기] 펼침
    plan: { rctId: null, form: null, ai: null, text: '' },
    recForm: { topic: '바이브코딩', courseId: '', month: '12월', budget: 'ANY', keyword: '' },
    recResult: null,
    recAI: null,
    reportPeriod: 'year',
    reportAI: null,
    compare: { presetB: 'ollama-exaone', a: null, b: null },
    coach: {},       // empId -> AI 결과
    letterAI: null
  };

  const db = () => Store.getDB();
  const ensure = () => { Ext.ensureExtensions(); if (!state.create) state.create = createDefaults(); };

  /* =========================================================================
   * 메뉴 디스패처
   * ========================================================================= */
  function renderAdminAIMenu(menuId, container) {
    ensure();
    switch (menuId) {
      case 'admin-instructors': state.insPage = 'recruit'; if (!['pool', 'pipeline'].includes(state.insTab)) state.insTab = 'pool'; renderInstructors(container); break;
      case 'edu-plan': state.insPage = 'plan'; renderInstructors(container); break;
      case 'admin-ai-report': renderAIReport(container); break;
      case 'admin-esaram': renderEsaram(container); window.AI360V5.prependFlowNav(container, menuId); break;
      case 'admin-ai-settings': renderAISettings(container); break;
      default: renderInstructors(container);
    }
  }

  function aiModeChip() {
    const llm = AI.isLLMMode();
    return `<button class="ai-mode-chip ${llm ? 'llm' : ''}" data-goto-ai-settings title="AI 모델 연결 설정으로 이동">
      ${llm ? '🤖' : '⚙️'} AI 엔진: <strong>${esc(AI.modeLabel())}</strong> <span>변경</span>
    </button>`;
  }

  function bindCommon(container) {
    container.querySelectorAll('[data-goto-ai-settings]').forEach((b) =>
      b.addEventListener('click', () => {
        const s = Store.getSession();
        if (s.role === 'admin') Store.setActiveMenu('admin-ai-settings');
        else showToast('AI 모델 설정은 총괄 관리자 메뉴에서 변경할 수 있습니다.', 'info');
      })
    );
  }

  /* =========================================================================
   * 7. 강사 섭외 · 관리  — ① 강사풀  ② 강사추천 AI  ③ 섭외 진행현황  ④ 교육계획서 초안
   * ========================================================================= */
  const INS_TABS = [
    ['pool', '1. 강사풀'],
    ['pipeline', '2. 섭외 진행현황']
  ];
  const DEPT_NAME = '정보관리담당관';
  const TARGET_TYPES = ['전직원', '간부(과장급 이상)', '리더(팀장·서기관급)', '실무자(사무관·주무관)'];
  const DEPT_CONTACT = '044-000-0000 (시연용)';

  function renderInstructors(container) {
    if (state.insPage === 'plan') return renderPlanPage(container);
    const d = db();
    const pool = d.instructors || [];
    const shared = pool.filter((x) => x.sharedPool).length;
    const inProg = d.recruitments.filter((r) => !['강의 완료', '평가 완료'].includes(r.stage)).length;
    const allEvals = pool.flatMap((x) => x.evaluations);
    const rehire = allEvals.length ? Math.round((allEvals.filter((e) => e.rehire).length / allEvals.length) * 100) : 0;
    const s2 = d.satisfaction_responses.length
      ? (d.satisfaction_responses.reduce((a, s) => a + s.scores.S2, 0) / d.satisfaction_responses.length).toFixed(2)
      : '-';
    const counts = { pool: pool.length, recommend: '', pipeline: inProg, plan: '' };

    container.innerHTML = `
      <div class="page-head">
        <div>
          <span class="section-eyebrow">교육관리 1단계 · AI</span>
          <h1 class="page-title">강사섭외</h1>
          <p class="page-desc">강사 선택 → 섭외 요청 → 수락 → 확정 → 「2. 교육계획」</p>
        </div>
        <div class="head-actions">${aiModeChip()}</div>
      </div>

      <div class="kpi-grid kpi-grid-4 mb-16">
        <div class="kpi-card"><div class="kpi-label">강사풀 등록 강사</div><div class="kpi-value">${pool.length}<small>명</small></div><div class="kpi-sub">범정부 공유 후보 ${shared}명 포함</div></div>
        <div class="kpi-card"><div class="kpi-label">진행 중 섭외</div><div class="kpi-value">${inProg}<small>건</small></div><div class="kpi-sub">요청·수락·확정 단계</div></div>
        <div class="kpi-card"><div class="kpi-label">강사 전문성 만족도(S2)</div><div class="kpi-value">${s2}<small>/5</small></div><div class="kpi-sub">전체 과정 수강생 응답 평균</div></div>
        <div class="kpi-card"><div class="kpi-label">담당자 재초빙 의향</div><div class="kpi-value">${rehire}<small>%</small></div><div class="kpi-sub">강의 후 평가 ${allEvals.length}건 기준</div></div>
      </div>

      <div class="ws-tabs-bar">
        ${INS_TABS.map(([k, l]) => `<button class="ws-tab ${state.insTab === k ? 'active' : ''}" data-ins-tab="${k}">${l}${counts[k] !== '' ? ` (${counts[k]})` : ''}</button>`).join('')}
      </div>
      <div class="card ws-tab-body" id="ins-tab-body">
        ${state.insTab === 'pipeline' ? pipelineTabHTML() : poolTabHTML()}
      </div>
    `;

    bindCommon(container);
    container.querySelectorAll('[data-ins-tab]').forEach((b) =>
      b.addEventListener('click', () => { state.insTab = b.dataset.insTab; renderInstructors(container); })
    );
    if (state.insTab === 'pipeline') bindPipeline(container);
    else { bindPool(container); if (state.recOpen) bindRecommend(container); }
    window.AI360V5.prependFlowNav(container, 'admin-instructors');
  }

  /* (v8) ① 교육 만들기 — 교육명 · 일자 · 강사만 정하면 계획서 · QR · 안내문까지 한 번에
   *  강사 섭외는 별도 단계가 아니라 이 화면의 「강사」 칸에서 고르고, 섭외 이력은 [강사 더보기]에 접어 둠 */
  function createDefaults() {
    const d = new Date(Date.now() + 14 * 86400000);
    const pad = (n) => String(n).padStart(2, '0');
    return {
      title: '', date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, insId: '', insFree: '', confirmed: false,
      topic: TOPICS[0], startTime: '14:00', endTime: '17:00', place: `정부세종청사 ${window.AI360Config.ORG_NAME} 대회의실`,
      capacity: 40, target: '전직원', hasMaterials: false, required: false, rctId: ''
    };
  }

  function openRecs() {
    return (db().recruitments || []).filter((r) => !r.courseId && !['강의 완료', '평가 완료'].includes(r.stage));
  }

  function loadFromRecruitment(rctId) {
    const r = db().recruitments.find((x) => x.id === rctId);
    if (state.create.courseId) resetCreate();
    const c = state.create;
    if (!r) { c.rctId = ''; return; }
    const ins = Ext.getInstructorById(r.instructorId);
    c.rctId = r.id;
    c.title = (r.courseTitle || '').replace(/^\(가칭\)\s*/, '');
    if (r.topic) { c.topic = r.topic; c.topicTouched = true; }
    c.date = r.proposedDate || c.date;
    c.insId = ins ? ins.id : '';
    c.confirmed = Ext.RECRUIT_STAGES.indexOf(r.stage) >= 2;
    state.createText = ''; state.createAI = null; state.createEdited = false; state.createFailed = false;
  }

  function createInsInput(f) {
    const ins = f.insId ? Ext.getInstructorById(f.insId) : null;
    return ins ? `${ins.name} (${ins.org})` : (f.insFree || '');
  }

  function createInsLabel(f) {
    const ins = f.insId ? Ext.getInstructorById(f.insId) : null;
    return ins ? `${ins.name} ${ins.title} (${ins.org})` : (f.insFree || '');
  }

  /* 오른쪽 전체 강의 목록 — 방금 등록한 교육이 실제로 저장됐는지 바로 확인 */
  function createdBoxHTML() {
    const jc = state.justCreated;
    const d = db();
    const c = jc ? d.courses.find((x) => x.id === jc.id) : null;
    if (!c) return '';
    const qr = (d.qr_codes || []).filter((x) => x.courseId === c.id).length;
    const rep = (d.course_reports || []).some((x) => x.courseId === c.id);
    const line = (ok, t) => `<li class="${ok ? 'ok' : 'no'}">${ok ? '✓' : '–'} ${t}</li>`;
    return `
      <div class="crl-done" role="status">
        <div class="flex-between"><strong>✅ 교육이 만들어졌습니다</strong><button type="button" class="crl-x" id="crl-close" aria-label="확인 상자 닫기">✕</button></div>
        <p>「${esc(c.title)}」 <small>${esc(c.id)} · ${esc(c.date)}</small></p>
        <ul>
          ${line(true, '강의 목록에 등록')}
          ${line(qr >= 3, `신청 · 출석 · 만족도 QR ${qr}종`)}
          ${line(rep && !!c.messengerText, '안내문 · 결과보고서 틀')}
          ${line(c.noticeSent, c.noticeSent ? `안내 발송${jc.sent ? ` (${jc.sent.toLocaleString()}명)` : ''}` : '안내는 아직 보내지 않음')}
        </ul>
        <button type="button" class="btn btn-sm btn-primary btn-block" data-crl-go="${esc(c.id)}">② 신청받기로 이동 →</button>
      </div>`;
  }

  function courseSideHTML() {
    const jc = state.justCreated;
    const isNew = (c) => !!jc && jc.id === c.id;
    const list = db().courses.slice().sort((a, b) => (isNew(b) - isNew(a)) || b.date.localeCompare(a.date));
    return `
      <aside class="card crl" id="crl" aria-label="전체 강의 목록">
        <div class="flex-between mb-6"><h3>📚 전체 강의 <span class="crl-n">${list.length}</span></h3><button type="button" class="btn btn-xs btn-outline" id="crl-all">목록 화면 →</button></div>
        ${createdBoxHTML()}
        <input type="search" id="crl-q" class="form-input" placeholder="교육명 · 강사 · 주제 검색" aria-label="강의 검색" value="${esc(state.crlQ || '')}">
        <ul class="crl-list" id="crl-list">
          ${list.map((c) => {
            const n = Store.getCourseSummary(c.id).enrollList.length;
            return `<li class="crl-item ${isNew(c) ? 'new' : ''}" data-key="${esc(`${c.title} ${c.instructorName} ${c.topic} ${c.date}`.toLowerCase())}">
              <button type="button" class="crl-main" data-crl-go="${esc(c.id)}" title="이 교육의 진행 화면으로 이동">
                <span class="crl-top"><span>${esc(c.date)}</span><span class="crl-st">${esc(Store.statusLabel(c.status))}</span>${c.required ? '<span class="req-badge">필수</span>' : ''}${isNew(c) ? '<span class="crl-new">방금 등록</span>' : ''}</span>
                <strong>${esc(c.title)}</strong>
                <small>${esc(c.instructorName)} · 신청 ${n}/${c.capacity}명</small>
              </button>
              <button type="button" class="btn btn-xs btn-outline" data-crl-edit="${esc(c.id)}" aria-label="${esc(c.title)} 정보 수정">수정</button>
            </li>`;
          }).join('')}
        </ul>
        <p class="empty-hint hidden" id="crl-none">검색 결과가 없습니다.</p>
      </aside>`;
  }

  function bindCourseSide(container) {
    const q = (s) => container.querySelector(s);
    container.querySelectorAll('[data-crl-go]').forEach((b) => b.addEventListener('click', () => {
      const c = db().courses.find((x) => x.id === b.dataset.crlGo);
      if (!c) return;
      readCreateForm(container);
      Store.setActiveMenu(window.AI360V5.stageMenuForCourse(c), { selectedCourseId: c.id });
      window.scrollTo({ top: 0 });
    }));
    container.querySelectorAll('[data-crl-edit]').forEach((b) => b.addEventListener('click', () => { readCreateForm(container); window.AI360AdminViews.openCourseEditModal(b.dataset.crlEdit); }));
    q('#crl-all')?.addEventListener('click', () => { readCreateForm(container); Store.setActiveMenu('list-courses'); window.scrollTo({ top: 0 }); });
    q('#crl-close')?.addEventListener('click', () => { state.justCreated = null; readCreateForm(container); renderInstructors(container); });
    const box = q('#crl-q');
    const filter = () => {
      state.crlQ = box.value; const k = box.value.trim().toLowerCase(); let n = 0;
      container.querySelectorAll('.crl-item').forEach((li) => { const on = !k || li.dataset.key.includes(k); li.classList.toggle('hidden', !on); if (on) n++; });
      q('#crl-none').classList.toggle('hidden', n > 0);
    };
    box?.addEventListener('input', filter);
    if (state.crlQ) filter();
  }

  function renderPlanPage(container) {
    const s = Store.getSession();
    if (s.createRct) { loadFromRecruitment(s.createRct); s.createRct = null; }
    if (s.insMore) { state.insMoreOpen = true; s.insMore = false; }
    // 역량 히트맵의 [이 주제로 교육 만들기] — 주제를 미리 채움
    if (s.createTopic) { if (state.create.courseId) resetCreate(); state.create.topic = s.createTopic; state.create.topicTouched = true; s.createTopic = null; }
    syncCreated();
    const f = state.create;
    const done = createdCourse();
    const pool = db().instructors || [];
    const recs = done ? [] : openRecs();
    const ins = f.insId ? Ext.getInstructorById(f.insId) : null;
    const insStat = ins ? Ext.getInstructorStats(ins) : null;
    const insSat = ins ? satScoreOf(ins, insStat) : null;
    const ready = createReady(f);
    container.innerHTML = `
      <div class="page-head">
        <div>
          <span class="section-eyebrow">① 교육 만들기</span>
          <h1 class="page-title">교육 만들기</h1>
          <p class="page-desc">교육명 · 일자 · 강사를 정하고 [교육등록] · [교육계획서 초안] · [안내발송]을 필요한 만큼 누르세요</p>
        </div>
        <div class="head-actions">${aiModeChip()}</div>
      </div>

      <div class="crl-wrap mb-16">
      <div class="card">
        <div class="plan-layout">
          <div class="plan-form">
            <fieldset class="cr-fields" ${done ? 'disabled' : ''}>
            ${recs.length ? `<label><span class="form-label">섭외 중인 강사에서 불러오기 (선택)</span>
              <select id="cr-rct" class="form-select"><option value="">— 새로 만들기 —</option>
              ${recs.map((x) => { const xi = Ext.getInstructorById(x.instructorId); return `<option value="${esc(x.id)}" ${x.id === f.rctId ? 'selected' : ''}>[${esc(x.stage)}] ${esc(x.courseTitle)} · ${esc(xi ? xi.name : '')}</option>`; }).join('')}
              </select></label>` : ''}
            <label><span class="form-label">교육명 <b class="req-star">*</b></span><input id="cr-title" class="form-input" value="${esc(f.title)}" placeholder="예: 현업 보고서 자동화를 위한 생성형 AI 실전 과정"></label>
            <label><span class="form-label">일자 <b class="req-star">*</b></span><input id="cr-date" type="date" class="form-input" value="${esc(f.date)}"></label>
            <div>
              <span class="form-label">필수교육 여부</span>
              <label class="gx-req-chk"><input type="checkbox" name="cr-required" ${f.required ? 'checked' : ''}> 📌 해당 (필수교육)</label>
              ${f.required ? window.AI360Req.pickerHTML(f.reqGroups && f.reqGroups.length ? f.reqGroups : window.AI360Req.defaultGroups({ targetType: f.target }), 'cr-reqg') : ''}
              <small class="text-muted">${f.required ? '고른 구분에 해당하는 직원의 이수율에만 반영됩니다.' : '필수교육이면 체크하세요. 체크하면 교육대상 구분을 고를 수 있습니다.'}</small>
            </div>
            <div>
              <span class="form-label">강사 <b class="req-star">*</b></span>
              <input id="cr-ins" class="form-input" list="cr-ins-list" value="${esc(createInsInput(f))}" placeholder="이름을 입력하거나 오른쪽 버튼으로 고르세요" autocomplete="off">
              <datalist id="cr-ins-list">${pool.map((x) => `<option value="${esc(x.name)} (${esc(x.org)})">`).join('')}</datalist>
              <div class="btn-row mt-6">
                <button type="button" class="btn btn-sm btn-ai" id="cr-btn-rec">🤖 AI 강사 추천</button>
                <button type="button" class="btn btn-sm btn-outline" id="cr-btn-pool">🎤 강사풀에서 고르기</button>
              </div>
              ${ins ? `<div class="ins-chip">👤 <strong>${esc(ins.name)}</strong> ${esc(ins.title)} · ${esc(ins.org)} ${insSat ? `· ${starsView(insSat.v)} <strong>${insSat.v.toFixed(2)}</strong> <small>(${esc(insSat.src)})</small>` : '<small class="text-muted">· 평가 이력 없음</small>'}</div>` : (f.insFree ? '<div class="ins-chip free">✍️ 강사풀에 없는 강사 — 이름만 기록됩니다</div>' : '')}
            </div>
            </fieldset>
            <div class="cr-defaults"><strong>${done ? '등록된 설정' : '기본 설정'}</strong> ${esc(f.topic)} · ${esc(f.target)} · ${esc(f.startTime)}~${esc(f.endTime)} · ${esc(f.place)} · 정원 ${esc(f.capacity)}명<br><small>${done ? '바꾸려면 오른쪽 「전체 강의」에서 [수정]을 누르세요.' : '등록한 뒤 오른쪽 「전체 강의」의 [수정]에서 바꿀 수 있습니다.'}</small></div>
            ${done ? `<div class="cr-done-bar"><span>✓ <strong>등록된 교육</strong> <small>${esc(done.id)}</small></span><span class="btn-row"><button type="button" class="btn btn-xs btn-outline" id="cr-modify">정보 수정</button><button type="button" class="btn btn-xs btn-outline" id="cr-new">+ 새 교육 입력</button></span></div>` : ''}
            <div class="cr-actions">
              <button type="button" class="btn btn-primary" id="cr-register" ${ready && !done ? '' : 'disabled'}>${done ? '✓ 등록됨' : '교육등록'}</button>
              <button type="button" class="btn btn-ai" id="cr-draft" ${ready && !state.createBusy ? '' : 'disabled'}>${state.createBusy ? '작성 중…' : '교육계획서 초안'}</button>
              <button type="button" class="btn btn-primary" id="cr-send" ${done && !done.noticeSent ? '' : 'disabled'}>${done && done.noticeSent ? '✓ 발송됨' : '안내발송'}</button>
            </div>
            <p class="text-muted mt-6">${!ready ? '교육명 · 일자 · 강사를 입력하면 버튼을 누를 수 있습니다.'
              : !done ? '[교육등록]을 누르면 QR 3종 · 안내문이 만들어집니다. [안내발송]은 등록한 뒤에 누를 수 있습니다.'
              : done.noticeSent ? '안내를 보냈습니다. 신청 현황은 「② 신청받기」에서 확인하세요.'
              : '등록했습니다. 시간 · 장소 · 정원을 바꿀 것이 있으면 [수정]에서 먼저 고친 뒤 [안내발송]을 누르세요.'}</p>
          </div>
          <div class="plan-out">
            <div class="flex-between mb-6">
              <div class="sub-heading mb-0">교육계획서 <small class="text-muted">AI 초안 · 수정 가능</small></div>
              <div class="btn-row">
                <button class="btn btn-sm btn-outline" id="cr-print" ${state.createText ? '' : 'disabled'}>🖨️ A4</button>
              </div>
            </div>
            ${state.createAI ? `<div class="ai-result-head mb-6"><span class="ai-badge ${state.createAI.mode === 'llm' ? 'llm' : 'builtin'}">${state.createAI.mode === 'llm' ? '🤖 LLM' : '⚙️ 내장 엔진'} · ${esc(state.createAI.model)}</span><span class="ai-meta">${(state.createAI.ms / 1000).toFixed(1)}초</span></div>` : ''}
            ${state.createStale && state.createText && !state.createBusy ? '<div class="info-Banner warn mb-6">입력한 내용이 바뀌었습니다. 초안에도 반영하려면 [교육계획서 초안]을 다시 누르세요.</div>' : ''}
            <div id="plan-mount">${state.createBusy ? AI.loadingHTML('교육계획서 초안') : (state.createText ? '' : '<div class="empty-hint">[교육계획서 초안]을 누르면 AI가 이곳에 초안을 작성합니다.</div>')}</div>
            <textarea id="plan-edit" rows="26" class="form-textarea ${state.createText && !state.createBusy ? '' : 'hidden'}">${esc(state.createText)}</textarea>
            ${state.createAI ? `<details class="ai-evidence"><summary>🔎 AI에 전달한 근거 데이터 보기</summary><pre>${esc(JSON.stringify(state.createAI.context, null, 1))}</pre></details>` : ''}
          </div>
        </div>
      </div>
      ${courseSideHTML()}
      </div>

      <details class="card ins-more" id="ins-more" ${state.insMoreOpen ? 'open' : ''}>
        <summary>🎤 강사 더보기 — 강사풀 · AI 강사 추천 · 섭외 진행현황 <small class="text-muted">(필요할 때만 여세요)</small></summary>
        <div class="ws-tabs-bar mt-8">
          ${INS_TABS.map(([k, l]) => `<button class="ws-tab ${state.insTab === k ? 'active' : ''}" data-ins-tab="${k}">${l}${k === 'pipeline' ? ` (${db().recruitments.filter((r) => !['강의 완료', '평가 완료'].includes(r.stage)).length})` : ''}</button>`).join('')}
        </div>
        <div class="ws-tab-body" id="ins-tab-body">${state.insTab === 'pipeline' ? pipelineTabHTML() : poolTabHTML()}</div>
      </details>
    `;
    bindCommon(container);
    bindCreate(container);
    bindCourseSide(container);
    container.querySelector('#ins-more')?.addEventListener('toggle', (e) => { state.insMoreOpen = e.currentTarget.open; });
    container.querySelectorAll('[data-ins-tab]').forEach((b) => b.addEventListener('click', () => { state.insTab = b.dataset.insTab; state.insMoreOpen = true; renderInstructors(container); }));
    if (state.insTab === 'pipeline') bindPipeline(container);
    else { bindPool(container); if (state.recOpen) bindRecommend(container); }
    window.AI360V5.prependFlowNav(container, 'edu-plan');
  }

  // 교육계획 대상: 수락 이상 단계의 섭외 건
  function planRecs() {
    return (db().recruitments || []).filter((r) => Ext.RECRUIT_STAGES.indexOf(r.stage) >= 2);
  }

  function openCoursesForLink() {
    return db().courses.filter((c) => ['등록', '안내', '신청 중', '신청 마감'].includes(c.status));
  }

  // 강사 만족도 점수 (본 기관 S2 우선, 없으면 범정부 공유 평가)
  function satScoreOf(ins, st) {
    if (st.satCount) return { v: st.s2Avg, src: '본 기관 수강생 평가' };
    if (ins.external) return { v: ins.external.rating, src: `범정부 공유 평가(${ins.external.orgs}개 기관)` };
    return null;
  }

  function starsView(v) {
    const n = Math.round(v);
    return `<span class="star-view" title="${v.toFixed(2)}점">${'★'.repeat(n)}<span class="off">${'★'.repeat(5 - n)}</span></span>`;
  }

  /* ---------------- 1. 강사풀 ---------------- */
  function poolTabHTML() {
    const pool = db().instructors || [];
    return `
      <div class="card-header">
        <div>
          <h3>강사풀</h3>
          <p class="text-muted">체크 후 [선택] → 섭외 진행현황(섭외 요청)으로 등록 · 잘 모르면 🤖 강사추천 AI</p>
        </div>
        <div class="btn-row">
          <button class="btn btn-outline" id="btn-dl-pool">📥 엑셀</button>
          <button class="btn btn-outline" id="btn-add-ins">+ 강사 등록</button>
          <button class="btn ${state.recOpen ? 'btn-outline' : 'btn-ai'}" id="btn-goto-rec">${state.recOpen ? '✕ 추천 닫기' : '🤖 강사추천 AI'}</button>
        </div>
      </div>
      ${state.recOpen ? `<div class="rec-panel mb-16">${recommendTabHTML()}</div>` : ''}
      <div class="pool-select-bar ${state.poolSel.length ? 'on' : ''}">
        <span id="pool-sel-label">${state.poolSel.length ? `<strong>${state.poolSel.length}명</strong> 선택됨` : '섭외할 강사를 체크하세요'}</span>
        <button class="btn btn-primary" id="btn-pool-select" ${state.poolSel.length ? '' : 'disabled'}>선택</button>
      </div>
      <div class="table-wrap" style="max-height:540px;overflow:auto">
        <table class="data-table">
          <thead><tr><th class="chk-col"></th><th>강사</th><th>소속 / 직함</th><th>강의 분야</th><th>본 기관 출강</th><th>강사 만족도(S2)</th><th>담당자 평가</th><th>재초빙</th><th>공유 평가</th><th></th></tr></thead>
          <tbody>
            ${pool.map((ins) => {
              const st = Ext.getInstructorStats(ins);
              return `<tr class="${state.poolSel.includes(ins.id) ? 'row-picked' : ''}">
                <td class="chk-col"><input type="checkbox" class="pool-chk" value="${esc(ins.id)}" ${state.poolSel.includes(ins.id) ? 'checked' : ''}></td>
                <td><strong>${esc(ins.name)}</strong>${ins.sharedPool ? ' <span class="shared-tag">공유</span>' : ''}</td>
                <td>${esc(ins.org)}<br><small class="text-muted">${esc(ins.title)}</small></td>
                <td>${ins.topics.map((t) => `<span class="topic-chip-xs">${esc(t)}</span>`).join(' ')}</td>
                <td class="text-center">${st.courses.length}회</td>
                <td class="text-center">${st.satCount ? st.s2Avg.toFixed(2) : '-'}</td>
                <td class="text-center">${st.evalAvg ? st.evalAvg.toFixed(2) : '-'}</td>
                <td class="text-center">${st.rehireRate === null ? '-' : Math.round(st.rehireRate * 100) + '%'}</td>
                <td class="text-center">${ins.external ? `${ins.external.rating.toFixed(2)} <small>(${ins.external.orgs}기관)</small>` : '-'}</td>
                <td><button class="btn btn-xs btn-outline" data-ins-detail="${esc(ins.id)}">상세</button></td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function bindPool(container) {
    container.querySelectorAll('[data-ins-detail]').forEach((b) => b.addEventListener('click', () => openInstructorDetail(b.dataset.insDetail)));
    container.querySelector('#btn-goto-rec')?.addEventListener('click', () => { state.recOpen = !state.recOpen; renderInstructors(container); });
    container.querySelectorAll('.pool-chk').forEach((cb) => cb.addEventListener('change', () => {
      state.poolSel = [...container.querySelectorAll('.pool-chk:checked')].map((x) => x.value);
      cb.closest('tr').classList.toggle('row-picked', cb.checked);
      const bar = container.querySelector('.pool-select-bar');
      bar.classList.toggle('on', state.poolSel.length > 0);
      container.querySelector('#pool-sel-label').innerHTML = state.poolSel.length ? `<strong>${state.poolSel.length}명</strong> 선택됨` : '섭외할 강사를 체크하세요';
      container.querySelector('#btn-pool-select').disabled = !state.poolSel.length;
    }));
    container.querySelector('#btn-pool-select')?.addEventListener('click', () => openSelectInstructors(state.poolSel, container));
    container.querySelector('#btn-dl-pool')?.addEventListener('click', () => {
      const rows = [['강사ID', '성명', '소속', '직함', '강의분야', '강의방식', '지역', '본기관출강', '강사만족도S2', '담당자평가', '재초빙의향', '공유평가']];
      db().instructors.forEach((ins) => {
        const st = Ext.getInstructorStats(ins);
        rows.push([ins.id, ins.name, ins.org, ins.title, ins.topics.join(', '), ins.style, ins.region, st.courses.length, st.s2Avg || '', st.evalAvg || '', st.rehireRate === null ? '' : Math.round(st.rehireRate * 100) + '%', ins.external ? ins.external.rating : '']);
      });
      downloadExcel(`AI360_강사풀_${new Date().toISOString().slice(0, 10)}.xlsx`, '강사풀', rows);
    });
    container.querySelector('#btn-add-ins')?.addEventListener('click', () => {
      const modal = window.AI360App.openModal(`
        <div class="modal-header"><h3>+ 강사 등록</h3><button class="modal-close-btn" data-close-modal>✕</button></div>
        <div class="modal-body">
          <div class="form-grid-2">
            <label><span class="form-label">성명 *</span><input id="ni-name" class="form-input"></label>
            <label><span class="form-label">소속 *</span><input id="ni-org" class="form-input"></label>
            <label><span class="form-label">직함</span><input id="ni-title" class="form-input"></label>
            <label><span class="form-label">이메일</span><input id="ni-email" class="form-input" placeholder="name@example.com"></label>
          </div>
          <span class="form-label mt-8">강의 분야 (복수 선택, 첫 선택이 주 전공)</span>
          <div class="btn-row mb-10">${TOPICS.map((t) => `<label class="target-check-pill"><input type="checkbox" value="${esc(t)}" class="ni-topic"> ${esc(t)}</label>`).join('')}</div>
          <label><span class="form-label">주요 경력</span><textarea id="ni-career" rows="2" class="form-textarea"></textarea></label>
        </div>
        <div class="modal-footer-bar"><button class="btn btn-primary" id="ni-save">등록</button></div>
      `, 'modal-lg');
      modal.querySelector('#ni-save').addEventListener('click', () => {
        const name = modal.querySelector('#ni-name').value.trim();
        const org = modal.querySelector('#ni-org').value.trim();
        if (!name || !org) { showToast('성명과 소속을 입력하세요.', 'warning'); return; }
        Ext.addInstructor({
          name, org,
          title: modal.querySelector('#ni-title').value.trim(),
          email: modal.querySelector('#ni-email').value.trim() || '-',
          topics: [...modal.querySelectorAll('.ni-topic:checked')].map((x) => x.value),
          career: modal.querySelector('#ni-career').value.trim()
        });
        window.AI360App.closeModal();
        showToast(`${name} 강사가 강사풀에 등록되었습니다.`, 'success');
      });
    });
  }

  /* ---------------- 2. 강사추천 AI ---------------- */
  function recommendTabHTML() {
    const f = state.recForm;
    const courses = openCoursesForLink();
    return `
      <div class="card-header">
        <div>
          <h3>🤖 강사추천 AI</h3>
          <p class="text-muted">조건 선택 → 실행 → 추천 순위에서 고르고 [선택]</p>
        </div>
      </div>
      <div class="rec-form-grid">
        <label><span class="form-label">교육 주제</span>
          <select id="rf-topic" class="form-select">${TOPICS.map((t) => `<option ${t === f.topic ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
        </label>
        <label><span class="form-label">연결할 과정 (선택)</span>
          <select id="rf-course" class="form-select">
            <option value="">신규 과정(가칭)으로 섭외</option>
            ${courses.map((c) => `<option value="${esc(c.id)}" ${c.id === f.courseId ? 'selected' : ''}>${esc(c.date)} · ${esc(c.title)}</option>`).join('')}
          </select>
        </label>
        <label><span class="form-label">희망 시기</span>
          <select id="rf-month" class="form-select">${['11월', '12월', '1월'].map((m) => `<option ${m === f.month ? 'selected' : ''}>${m}</option>`).join('')}</select>
        </label>
        <label><span class="form-label">강사료 예산 등급</span>
          <select id="rf-budget" class="form-select">
            ${[['ANY', '제한 없음'], ['A', 'A(특급)까지'], ['B', 'B(1급)까지'], ['C', 'C(2급)']].map(([v, l]) => `<option value="${v}" ${v === f.budget ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
        </label>
        <label class="col-span-2"><span class="form-label">요구 키워드 (선택)</span>
          <input id="rf-keyword" class="form-input" placeholder="예: 비개발자, 보고서, 제조현장" value="${esc(f.keyword)}">
        </label>
        <div class="rec-form-btn"><button id="btn-run-recommend" class="btn btn-primary btn-lg btn-block">🤖 AI 강사추천 실행</button></div>
      </div>

      ${state.recResult ? `
        <div class="mt-16">
          <div class="sub-heading">🤖 AI 추천 의견</div>
          <div id="rec-ai-mount">${state.recAI ? AI.resultPanelHTML(state.recAI) : AI.loadingHTML('AI 강사 추천 의견')}</div>
        </div>
        <div class="mt-16">
          <div class="flex-between mb-6">
            <div class="sub-heading mb-0">추천 순위</div>
            <details class="score-rule"><summary>점수 산정 기준</summary>주제 적합 40 + 강의 품질 30(본 기관 만족도·범정부 공유 평가) + 재초빙 신뢰 15 + 일정 가용 10 + 비용 5</details>
          </div>
          <div class="rec-rank-list">
            ${state.recResult.map((r, i) => rankRowHTML(r, i)).join('')}
          </div>
          <div class="rec-action-bar ${state.recPick ? '' : 'disabled'}" id="rec-action-bar">
            <span id="rec-pick-label">${state.recPick ? `선택: <strong>${esc(Ext.getInstructorById(state.recPick).name)}</strong> 강사` : '순위에서 강사를 선택하세요'}</span>
            <button class="btn btn-primary" id="btn-rec-select" ${state.recPick ? '' : 'disabled'}>선택</button>
          </div>
        </div>
      ` : `<div class="empty-hint mt-16">조건을 고르고 [AI 강사추천 실행]을 누르세요. 예) 주제 「바이브코딩」 · 12월 · 키워드 "비개발자"</div>`}
    `;
  }

  function rankRowHTML(r, i) {
    const sat = satScoreOf(r.ins, r.stats);
    return `
      <label class="rank-row ${state.recPick === r.ins.id ? 'picked' : ''}">
        <input type="radio" name="rec-pick" value="${esc(r.ins.id)}" ${state.recPick === r.ins.id ? 'checked' : ''}>
        <span class="rank-no">${i + 1}</span>
        <span class="rank-name"><strong>${esc(r.ins.name)}</strong> <small>${esc(r.ins.title)} · ${esc(r.ins.org)}</small>${r.ins.sharedPool ? ' <span class="shared-tag">공유</span>' : ''}</span>
        <span class="rank-sat">${sat ? `${starsView(sat.v)} <strong>${sat.v.toFixed(2)}</strong><small> / 5 · ${esc(sat.src)}</small>` : '<small class="text-muted">평가 이력 없음</small>'}</span>
      </label>
    `;
  }

  function bindRecommend(container) {
    const readForm = () => {
      state.recForm = {
        topic: container.querySelector('#rf-topic').value,
        courseId: container.querySelector('#rf-course').value,
        month: container.querySelector('#rf-month').value,
        budget: container.querySelector('#rf-budget').value,
        keyword: container.querySelector('#rf-keyword').value
      };
    };
    container.querySelector('#rf-course')?.addEventListener('change', (e) => {
      const c = db().courses.find((x) => x.id === e.target.value);
      if (c) container.querySelector('#rf-topic').value = c.topic;
    });
    container.querySelector('#btn-run-recommend')?.addEventListener('click', async () => {
      readForm();
      state.recResult = Ext.recommendInstructors(state.recForm);
      state.recAI = null;
      state.recPick = null;
      renderInstructors(container);
      const mount = container.querySelector('#rec-ai-mount');
      const ctx = {
        topic: state.recForm.topic,
        month: state.recForm.month,
        budget: state.recForm.budget,
        keyword: state.recForm.keyword,
        scoring: '주제 적합 40 + 강의 품질 30 + 재초빙 신뢰 15 + 일정 가용 10 + 비용 5',
        candidates: state.recResult.map((r) => ({
          name: r.ins.name, org: r.ins.org, total: r.total, breakdown: r.breakdown, evidence: r.evidence,
          sharedPool: r.ins.sharedPool, style: r.ins.style, career: r.ins.career
        }))
      };
      state.recAI = await AI.runInto(mount, 'instructor_rationale', ctx);
    });
    container.querySelectorAll('input[name="rec-pick"]').forEach((rb) => rb.addEventListener('change', () => {
      state.recPick = rb.value;
      container.querySelectorAll('.rank-row').forEach((row) => row.classList.toggle('picked', row.querySelector('input').checked));
      const bar = container.querySelector('#rec-action-bar');
      bar.classList.remove('disabled');
      bar.querySelectorAll('button').forEach((b) => { b.disabled = false; });
      container.querySelector('#rec-pick-label').innerHTML = `선택: <strong>${esc(Ext.getInstructorById(rb.value).name)}</strong> 강사`;
    }));
    container.querySelector('#btn-rec-select')?.addEventListener('click', () => openSelectInstructors([state.recPick], container));
  }

  // [선택] — 강사풀 체크 또는 AI 추천에서 고른 강사를 '섭외 요청' 단계로 섭외 진행현황에 등록
  function openSelectInstructors(ids, container) {
    ids = (ids || []).filter(Boolean);
    if (!ids.length) { showToast('강사를 먼저 선택하세요.', 'warning'); return; }
    // (v8) 교육 만들기 화면에서는 모달 없이 「강사」 칸에 바로 채웁니다
    if (state.insPage === 'plan') {
      const ins = Ext.getInstructorById(ids[0]);
      if (state.create.courseId) resetCreate();
      const c = state.create;
      c.insId = ins.id; c.insFree = '';
      if (state.recForm.topic && state.recOpen && state.recResult) { c.topic = state.recForm.topic; c.topicTouched = true; } else if (!c.topicTouched) c.topic = guessTopic(c.title) || ins.topics[0] || c.topic;
      state.poolSel = []; state.recPick = null; state.recOpen = false;
      if (state.createText) state.createStale = true;
      showToast(`${ins.name} 강사를 선택했습니다. 일자 · 교육명을 확인하고 등록하세요.`, 'success');
      renderInstructors(container);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const f = state.recForm;
    const course = f.courseId ? db().courses.find((c) => c.id === f.courseId) : null;
    const first = Ext.getInstructorById(ids[0]);
    const topic = course ? course.topic : (state.recOpen && state.recResult ? f.topic : (first.topics[0] || f.topic));
    const date = course ? course.date : (f.month === '1월' ? '2027-01-14' : f.month === '11월' ? '2026-11-27' : '2026-12-16');
    const modal = window.AI360App.openModal(`
      <div class="modal-header"><h3>강사 선택 → 섭외 요청</h3><button class="modal-close-btn" data-close-modal>✕</button></div>
      <div class="modal-body">
        <div class="sel-ins-chips mb-10">${ids.map((id) => { const x = Ext.getInstructorById(id); return `<span class="topic-chip">👤 ${esc(x.name)} <small>${esc(x.org)}</small></span>`; }).join(' ')}</div>
        <div class="form-grid-2">
          <label class="col-span-2"><span class="form-label">교육명 (가칭)</span><input id="si-title" class="form-input" value="${esc(course ? course.title : `(가칭) ${topic} 실무 과정`)}"></label>
          <label><span class="form-label">교육 주제</span><select id="si-topic" class="form-select">${TOPICS.map((t) => `<option ${t === topic ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
          <label><span class="form-label">희망 일자</span><input id="si-date" type="date" class="form-input" value="${esc(date)}"></label>
        </div>
      </div>
      <div class="modal-footer-bar"><button class="btn btn-primary" id="si-ok">섭외 진행현황에 등록</button></div>
    `);
    modal.querySelector('#si-ok').addEventListener('click', () => {
      const title = modal.querySelector('#si-title').value.trim() || `(가칭) ${modal.querySelector('#si-topic').value} 과정`;
      ids.forEach((id) => {
        const dup = db().recruitments.find((r) => r.instructorId === id && r.courseTitle === title && !['강의 완료', '평가 완료'].includes(r.stage));
        if (!dup) Ext.createRecruitment({ topic: modal.querySelector('#si-topic').value, courseTitle: title, courseId: course ? course.id : null, instructorId: id, proposedDate: modal.querySelector('#si-date').value });
      });
      window.AI360App.closeModal();
      state.poolSel = []; state.recPick = null; state.insTab = 'pipeline';
      showToast(`${ids.length}명 → 섭외 진행현황 「섭외 요청」 단계로 등록되었습니다.`, 'success');
      Store.setActiveMenu('admin-instructors');
    });
  }

  function recruitContext(ins, courseTitle, date, course) {
    const rec = (state.recResult || []).find((r) => r.ins.id === ins.id);
    return {
      instructorName: ins.name,
      instructorTitle: ins.title,
      instructorOrg: ins.org,
      topic: state.recForm.topic,
      courseTitle,
      proposedDate: course ? `${course.date} ${course.startTime}~${course.endTime}` : date,
      target: course ? window.AI360Seed.formatTargetSummary(course) : `${window.AI360Config.ORG_NAME} 및 소속기관 직원`,
      place: course ? course.place : '',
      feeGrade: ins.feeGrade,
      deptName: DEPT_NAME,
      contact: DEPT_CONTACT,
      replyBy: '요청일로부터 5일 이내',
      reasonShort: rec ? rec.evidence.slice(1, 2).join(', ') : '우수한 강의 평가'
    };
  }

  // 공통 발송 모달 (메일·문자) — 시연 환경: 메일은 기본 메일 앱으로 열기 + 발송 기록, 문자는 문구 복사 + 발송 기록
  function openSendModal(opts) {
    const isMail = opts.channel === 'mail';
    const CH = isMail ? '공직자 통합메일' : '행정망 메신저';
    const modal = window.AI360App.openModal(`
      <div class="modal-header">
        <h3>${isMail ? '✉️' : '💬'} ${esc(opts.title)}</h3>
        <button class="modal-close-btn" data-close-modal>✕</button>
      </div>
      <div class="modal-body">
        ${opts.extraTop || ''}
        <div class="form-grid-2 mb-10">
          <label><span class="form-label">받는 사람</span><input id="sd-to" class="form-input" value="${esc(opts.to)}"></label>
          ${isMail ? `<label><span class="form-label">제목</span><input id="sd-subject" class="form-input" value=""></label>` : `<label><span class="form-label">글자 수</span><input id="sd-len" class="form-input" value="" readonly></label>`}
        </div>
        <div class="flex-between mb-6"><span class="form-label mb-0">🤖 AI 작성 ${CH} 안내 문구 (수정 가능)</span><span class="ai-meta">${esc(AI.modeLabel())}</span></div>
        <textarea id="sd-body" rows="${isMail ? 15 : 8}" class="form-textarea">AI가 작성하고 있습니다…</textarea>
        <p class="text-muted mt-6">[복사]해서 ${CH}에 붙여 넣고 보낸 뒤 [발송 기록]을 누르세요. (시연: 실제 발송 없음)</p>
      </div>
      <div class="modal-footer-bar">
        <button class="btn btn-outline" id="sd-copy">📋 복사</button>
        <button class="btn btn-primary" id="sd-send">${isMail ? '✉️' : '💬'} 발송 기록</button>
      </div>
    `, 'modal-lg');
    (async () => {
      const r = await AI.run(opts.task, opts.ctx);
      let text = r.text;
      if (isMail) {
        const m = text.match(/^제목\s*:\s*(.+)\n/);
        modal.querySelector('#sd-subject').value = m ? m[1].trim() : opts.defaultSubject || '';
        if (m) text = text.slice(m[0].length).replace(/^\n+/, '');
      }
      const ta = modal.querySelector('#sd-body');
      ta.value = text;
      const upd = () => { const l = modal.querySelector('#sd-len'); if (l) l.value = `${ta.value.length}자`; };
      upd(); ta.addEventListener('input', upd);
    })();
    modal.querySelector('#sd-copy').addEventListener('click', () => copyText((isMail ? modal.querySelector('#sd-subject').value + '\n\n' : '') + modal.querySelector('#sd-body').value, '내용이 복사되었습니다.'));
    modal.querySelector('#sd-mailto')?.addEventListener('click', () => {
      const href = `mailto:${encodeURIComponent(modal.querySelector('#sd-to').value)}?subject=${encodeURIComponent(modal.querySelector('#sd-subject').value)}&body=${encodeURIComponent(modal.querySelector('#sd-body').value)}`;
      window.location.href = href;
    });
    modal.querySelector('#sd-send').addEventListener('click', () => {
      opts.onSend({
        to: modal.querySelector('#sd-to').value,
        subject: isMail ? modal.querySelector('#sd-subject').value : '',
        body: modal.querySelector('#sd-body').value,
        modal
      });
    });
    return modal;
  }

  function openRecruitSend(insId, channel) {
    if (!insId) { showToast('강사를 먼저 선택하세요.', 'warning'); return; }
    const ins = Ext.getInstructorById(insId);
    const f = state.recForm;
    const course = f.courseId ? db().courses.find((c) => c.id === f.courseId) : null;
    const courseTitle = course ? course.title : `(가칭) ${f.topic} 실무 과정`;
    const date = course ? course.date : (f.month === '1월' ? '2027-01-14' : f.month === '11월' ? '2026-11-27' : '2026-12-16');
    const mobile = ins.contact || '-';
    openSendModal({
      channel,
      title: `섭외 요청 ${channel === 'mail' ? '메일' : '문자'} — ${ins.name} ${ins.title}`,
      to: channel === 'mail' ? ins.email : `${ins.name} ${mobile}`,
      task: channel === 'mail' ? 'recruit_letter' : 'recruit_sms',
      ctx: recruitContext(ins, courseTitle, date, course),
      extraTop: `<div class="form-grid-2 mb-10">
          <label><span class="form-label">교육명</span><input id="rc-title" class="form-input" value="${esc(courseTitle)}"></label>
          <label><span class="form-label">희망 일자</span><input id="rc-date" type="date" class="form-input" value="${esc(date)}"></label>
        </div>`,
      onSend: ({ to, subject, body, modal }) => {
        const title = modal.querySelector('#rc-title').value;
        const existing = db().recruitments.find((r) => r.instructorId === ins.id && r.courseTitle === title && !['강의 완료', '평가 완료'].includes(r.stage));
        const rec = existing || Ext.createRecruitment({
          topic: f.topic,
          courseTitle: title,
          courseId: course ? course.id : null,
          instructorId: ins.id,
          proposedDate: modal.querySelector('#rc-date').value,
          message: body
        });
        Ext.logRecruitMessage(rec.id, { kind: '섭외 요청', channel: channel === 'mail' ? '메일' : '문자', to, subject, body });
        window.AI360App.closeModal();
        state.insTab = 'pipeline';
        showToast(`${ins.name} 강사에게 섭외 요청 ${channel === 'mail' ? '메일' : '문자'} 발송이 기록되었습니다.`, 'success');
        Store.setActiveMenu('admin-instructors');
      }
    });
  }

  // 「안내 문구」 — 행정망 메신저 · 공직자 통합메일 문구를 한 창에서 (섭외 요청 / 확정 안내)
  function openDualGuide(rctId, kind) {
    const r = db().recruitments.find((x) => x.id === rctId);
    const ins = Ext.getInstructorById(r.instructorId);
    const course = r.courseId ? db().courses.find((c) => c.id === r.courseId) : null;
    const isReq = kind === 'request';
    const ctx = isReq ? Object.assign(recruitContext(ins, r.courseTitle, r.proposedDate, course), { topic: r.topic }) : guideContext(r);
    const tasks = isReq ? ['recruit_sms', 'recruit_letter'] : ['guide_sms', 'guide_notice'];
    const label = isReq ? '섭외 요청' : '확정 안내';
    const modal = window.AI360App.openModal(`
      <div class="modal-header"><h3>📝 ${label} 안내 문구 — ${esc(ins.name)} ${esc(ins.title)}</h3><button class="modal-close-btn" data-close-modal>✕</button></div>
      <div class="modal-body">
        <div class="dual-guide">
          <div>
            <div class="flex-between mb-6"><span class="form-label mb-0">💬 행정망 메신저</span><button class="btn btn-xs btn-outline" data-dg-copy="dg-msg">📋 복사</button></div>
            <textarea id="dg-msg" rows="12" class="form-textarea">AI가 작성하고 있습니다…</textarea>
          </div>
          <div>
            <div class="flex-between mb-6"><span class="form-label mb-0">✉️ 공직자 통합메일 <small class="text-muted">받는 사람 ${esc(ins.email || '-')}</small></span><button class="btn btn-xs btn-outline" data-dg-copy="dg-mail">📋 복사</button></div>
            <textarea id="dg-mail" rows="12" class="form-textarea">AI가 작성하고 있습니다…</textarea>
          </div>
        </div>
        <p class="text-muted mt-6">복사해서 보낸 뒤 [발송 기록]을 누르세요. (시연: 실제 발송 없음) · ${esc(AI.modeLabel())}</p>
      </div>
      <div class="modal-footer-bar"><button class="btn btn-primary" id="dg-send">발송 기록</button></div>
    `, 'modal-lg');
    (async () => {
      const [a, b] = await Promise.all(tasks.map((t) => AI.run(t, ctx)));
      modal.querySelector('#dg-msg').value = a.text;
      modal.querySelector('#dg-mail').value = b.text;
    })();
    modal.querySelectorAll('[data-dg-copy]').forEach((btn) => btn.addEventListener('click', () => copyText(modal.querySelector('#' + btn.dataset.dgCopy).value, '복사되었습니다.')));
    modal.querySelector('#dg-send').addEventListener('click', () => {
      const mail = modal.querySelector('#dg-mail').value;
      const m = mail.match(/^제목\s*:\s*(.+)\n/);
      Ext.logRecruitMessage(r.id, { kind: label, channel: '메신저', to: ins.name, subject: '', body: modal.querySelector('#dg-msg').value });
      Ext.logRecruitMessage(r.id, { kind: label, channel: '통합메일', to: ins.email, subject: m ? m[1].trim() : '', body: m ? mail.slice(m[0].length).trim() : mail });
      window.AI360App.closeModal();
      showToast(`${ins.name} 강사 ${label} 발송이 기록되었습니다.`, 'success');
    });
  }

  // (예전) 섭외 요청 단계: 채널별 안내 문구
  function openRequestSend(rctId, channel) {
    const r = db().recruitments.find((x) => x.id === rctId);
    const ins = Ext.getInstructorById(r.instructorId);
    const course = r.courseId ? db().courses.find((c) => c.id === r.courseId) : null;
    const ctx = Object.assign(recruitContext(ins, r.courseTitle, r.proposedDate, course), { topic: r.topic });
    const CH = channel === 'mail' ? '통합메일' : '메신저';
    openSendModal({
      channel,
      title: `섭외 요청 ${channel === 'mail' ? '공직자 통합메일' : '행정망 메신저'} — ${ins.name} ${ins.title}`,
      to: channel === 'mail' ? ins.email : `${ins.name} ${ins.contact || ''}`.trim(),
      task: channel === 'mail' ? 'recruit_letter' : 'recruit_sms',
      ctx,
      onSend: ({ to, subject, body }) => {
        Ext.logRecruitMessage(r.id, { kind: '섭외 요청', channel: CH, to, subject, body });
        window.AI360App.closeModal();
        showToast(`${ins.name} 강사 섭외 요청 ${CH} 발송이 기록되었습니다.`, 'success');
      }
    });
  }

  /* ---------------- 2. 섭외 진행현황 (교육명칭별) ---------------- */
  function pipelineTabHTML() {
    const d = db();
    const stages = Ext.RECRUIT_STAGES.slice(1); // 섭외 요청 ~ 평가 완료
    const rows = d.recruitments.slice().sort((a, b) => (a.proposedDate || '').localeCompare(b.proposedDate || ''));
    return `
      <div class="card-header">
        <div>
          <h3>섭외 진행현황</h3>
          <p class="text-muted">섭외 요청 → 수락 → 확정 → 「2. 교육계획」</p>
        </div>
        <button class="btn btn-outline" id="btn-goto-recommend">+ 강사 선택 (1. 강사풀)</button>
      </div>
      <div class="pipe-table">
        <div class="pipe-head">
          <span>교육명 / 강사</span>
          ${stages.map((s) => `<span>${esc(s)}</span>`).join('')}
          <span>다음 할 일</span>
        </div>
        ${rows.map((r) => {
          const ins = Ext.getInstructorById(r.instructorId);
          const idx = Ext.RECRUIT_STAGES.indexOf(r.stage);
          const next = Ext.RECRUIT_STAGES[idx + 1];
          const confirmed = idx >= Ext.RECRUIT_STAGES.indexOf('확정(과정 배정)');
          const guideSent = (r.messages || []).some((m) => m.kind === '확정 안내');
          const stageAt = (s) => (r.history.find((h) => h.stage === s) || {}).at;
          return `
            <div class="pipe-row">
              <div class="pipe-title">
                <strong>${esc(r.courseTitle)}</strong>
                <small>👤 ${esc(ins ? ins.name : '-')} · ${esc(ins ? ins.org : '')}</small>
                <small>📅 ${esc(r.proposedDate || '일정 협의')} · <span class="topic-chip-xs">${esc(r.topic)}</span> ${r.courseId ? '· 🔗 과정 연결' : ''}</small>
                ${(r.messages || []).length ? `<small class="pipe-msgs">✉️ 발송 ${(r.messages || []).length}건 <a href="#" data-view-msgs="${esc(r.id)}">이력</a></small>` : ''}
              </div>
              ${stages.map((s) => {
                const si = Ext.RECRUIT_STAGES.indexOf(s);
                const cls = si < idx ? 'done' : si === idx ? 'now' : '';
                const at = stageAt(s);
                return `<div class="pipe-step ${cls}"><span class="dot">${si < idx ? '✓' : si === idx ? '●' : ''}</span>${at ? `<small>${esc(at.slice(5, 16))}</small>` : ''}</div>`;
              }).join('')}
              <div class="pipe-actions">
                ${r.stage === '강의 완료'
                  ? `<button class="btn btn-xs btn-primary" data-eval-rct="${esc(r.id)}">⭐ 강사 평가</button>`
                  : r.stage !== '평가 완료' && !r.courseId && Ext.RECRUIT_STAGES.indexOf(r.stage) >= 2
                    ? `<button class="btn btn-xs btn-primary" data-plan-rct="${esc(r.id)}">🗒️ 교육 만들기 →</button>`
                    : next ? `<button class="btn btn-xs btn-primary" data-advance="${esc(r.id)}" data-next="${esc(next)}">→ ${esc(next === '확정(과정 배정)' ? '확정' : next)}</button>` : '<span class="enrolled-chip">완료</span>'}
                ${r.stage === '섭외 요청' ? `<button class="btn btn-xs btn-outline" data-req-guide="${esc(r.id)}">📝 안내 문구</button>` : ''}
                ${confirmed && r.stage !== '평가 완료' ? `<button class="btn btn-xs ${guideSent ? 'btn-outline' : 'btn-ai'}" data-confirm-guide="${esc(r.id)}">📝 확정 안내 문구</button>` : ''}
                ${idx < 3 ? `<button class="btn btn-xs btn-ghost" data-cancel-rct="${esc(r.id)}">취소</button>` : ''}
              </div>
            </div>
          `;
        }).join('') || '<div class="empty-hint">진행 중인 섭외가 없습니다. 「1. 강사풀」에서 강사를 선택하세요.</div>'}
      </div>
    `;
  }

  function guideContext(r) {
    const ins = Ext.getInstructorById(r.instructorId);
    const course = r.courseId ? db().courses.find((c) => c.id === r.courseId) : null;
    return {
      instructorName: ins.name,
      instructorTitle: ins.title,
      courseTitle: r.courseTitle,
      date: course ? `${course.date} ${course.startTime}~${course.endTime}` : (r.proposedDate || '확정 일정'),
      place: course ? course.place : `정부세종청사 ${window.AI360Config.ORG_NAME} 교육장 (동·호수 확정 후 재안내)`,
      arrive: '강의 시작 30분 전',
      syllabusDue: '교육 7일 전',
      deptName: DEPT_NAME,
      contact: DEPT_CONTACT
    };
  }

  function openGuideSend(rctId, channel) {
    const r = db().recruitments.find((x) => x.id === rctId);
    const ins = Ext.getInstructorById(r.instructorId);
    openSendModal({
      channel,
      title: `확정 안내 ${channel === 'mail' ? '공직자 통합메일' : '행정망 메신저'} — ${ins.name} ${ins.title}`,
      to: channel === 'mail' ? ins.email : `${ins.name} ${ins.contact || '-'}`,
      task: channel === 'mail' ? 'guide_notice' : 'guide_sms',
      ctx: guideContext(r),
      onSend: ({ to, subject, body }) => {
        Ext.logRecruitMessage(r.id, { kind: '확정 안내', channel: channel === 'mail' ? '통합메일' : '메신저', to, subject, body });
        window.AI360App.closeModal();
        showToast(`${ins.name} 강사에게 확정 안내 ${channel === 'mail' ? '통합메일' : '메신저'} 발송이 기록되었습니다.`, 'success');
      }
    });
  }

  function bindPipeline(container) {
    container.querySelector('#btn-goto-recommend')?.addEventListener('click', () => { state.insTab = 'pool'; renderInstructors(container); });
    container.querySelectorAll('[data-req-guide]').forEach((b) => b.addEventListener('click', () => openDualGuide(b.dataset.reqGuide, 'request')));
    container.querySelectorAll('[data-confirm-guide]').forEach((b) => b.addEventListener('click', () => openDualGuide(b.dataset.confirmGuide, 'confirm')));
    container.querySelectorAll('[data-advance]').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.advance;
      const next = b.dataset.next;
      Ext.advanceRecruitment(id, next);
      showToast(`섭외 단계가 「${next}」(으)로 변경되었습니다.`, 'success');
      if (next === '확정(과정 배정)') setTimeout(() => openDualGuide(id, 'confirm'), 250);
    }));
    container.querySelectorAll('[data-guide-mail]').forEach((b) => b.addEventListener('click', () => openGuideSend(b.dataset.guideMail, 'mail')));
    container.querySelectorAll('[data-guide-sms]').forEach((b) => b.addEventListener('click', () => openGuideSend(b.dataset.guideSms, 'sms')));
    container.querySelectorAll('[data-plan-rct]').forEach((b) => b.addEventListener('click', () => {
      loadFromRecruitment(b.dataset.planRct);
      state.insMoreOpen = false;
      Store.setActiveMenu('edu-plan');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }));
    container.querySelectorAll('[data-cancel-rct]').forEach((b) => b.addEventListener('click', () => {
      if (!confirm('이 섭외 건을 취소하시겠습니까?')) return;
      Ext.cancelRecruitment(b.dataset.cancelRct);
    }));
    container.querySelectorAll('[data-view-msgs]').forEach((a) => a.addEventListener('click', (e) => {
      e.preventDefault();
      const r = db().recruitments.find((x) => x.id === a.dataset.viewMsgs);
      window.AI360App.openModal(`<div class="modal-header"><h3>발송 이력 — ${esc(r.courseTitle)}</h3><button class="modal-close-btn" data-close-modal>✕</button></div>
        <div class="modal-body">${(r.messages || []).map((m) => `
          <div class="msg-log"><div><strong>${esc(m.kind)}</strong> · ${esc(m.channel)} · ${esc(m.at)} · 받는 사람: ${esc(m.to)}</div>
          ${m.subject ? `<div class="text-muted">제목: ${esc(m.subject)}</div>` : ''}<pre class="letter-pre">${esc(m.body)}</pre></div>`).join('')}</div>`, 'modal-lg');
    }));
    container.querySelectorAll('[data-eval-rct]').forEach((b) => b.addEventListener('click', () => openEvalModal(b.dataset.evalRct)));
  }

  function starInputHTML(id, label) {
    return `<div class="star-field"><span class="form-label">${esc(label)}</span>
      <div class="star-input" data-star="${id}" data-value="5">${[1, 2, 3, 4, 5].map((v) => `<button type="button" class="star on" data-v="${v}" aria-label="${v}점">★</button>`).join('')}<span class="star-num">5점</span></div></div>`;
  }

  function openEvalModal(rctId) {
    const r = db().recruitments.find((x) => x.id === rctId);
    const ins = Ext.getInstructorById(r.instructorId);
    const modal = window.AI360App.openModal(`
      <div class="modal-header"><h3>⭐ 강의 후 강사 평가 — ${esc(ins.name)}</h3><button class="modal-close-btn" data-close-modal>✕</button></div>
      <div class="modal-body">
        <div class="star-grid mb-10">
          ${starInputHTML('prep', '강의 준비도')}
          ${starInputHTML('delivery', '전달력')}
          ${starInputHTML('punctual', '시간 준수 · 협조')}
        </div>
        <label class="toggle-inline mb-10"><input type="checkbox" id="ev-rehire" checked> <span>재초빙 의향 있음</span></label>
        <label><span class="form-label">담당자 메모</span><textarea id="ev-note" rows="3" class="form-textarea" placeholder="예: 실습 준비 철저, 다음 기수 재초빙 희망"></textarea></label>
        <p class="text-muted mt-6">평가는 다음 AI 강사 추천에 반영됩니다.</p>
      </div>
      <div class="modal-footer-bar"><button class="btn btn-primary" id="ev-save">평가 저장</button></div>
    `);
    modal.querySelectorAll('.star-input').forEach((box) => {
      const paint = (v) => {
        box.querySelectorAll('.star').forEach((s) => s.classList.toggle('on', Number(s.dataset.v) <= v));
        box.querySelector('.star-num').textContent = `${v}점`;
      };
      box.querySelectorAll('.star').forEach((s) => {
        s.addEventListener('click', () => { box.dataset.value = s.dataset.v; paint(Number(s.dataset.v)); });
        s.addEventListener('mouseenter', () => paint(Number(s.dataset.v)));
      });
      box.addEventListener('mouseleave', () => paint(Number(box.dataset.value)));
    });
    const val = (k) => Number(modal.querySelector(`[data-star="${k}"]`).dataset.value);
    modal.querySelector('#ev-save').addEventListener('click', () => {
      Ext.addInstructorEvaluation(ins.id, {
        courseId: r.courseId,
        prep: val('prep'),
        delivery: val('delivery'),
        punctual: val('punctual'),
        rehire: modal.querySelector('#ev-rehire').checked,
        note: modal.querySelector('#ev-note').value
      });
      Ext.advanceRecruitment(r.id, '평가 완료');
      window.AI360App.closeModal();
      showToast('강사 평가가 저장되어 강사풀에 누적되었습니다.', 'success');
    });
  }

  /* ---------------- 4. 교육계획서 초안 (① 교육 만들기에 내장) ---------------- */
  const TOPIC_HINTS = [['바이브', '바이브코딩'], ['프롬프트', '프롬프트 엔지니어링'], ['에이전트', 'AI 에이전트'], ['자동화', 'AI 업무 자동화'], ['데이터', '데이터 분석'], ['리더십', '관리자 AI 리더십'],
    ['관리자', '관리자 AI 리더십'], ['제조', '산업 AI·제조 AX'], ['생성형', '생성형 AI 활용'], ['정책', 'AI 정책·전략'], ['윤리', 'AI 입문'], ['입문', 'AI 입문']];
  function guessTopic(title) {
    const x = String(title || '');
    const hit = TOPICS.find((k) => x.includes(k)) || (TOPIC_HINTS.find(([k]) => x.includes(k)) || [])[1];
    return TOPICS.includes(hit) ? hit : '';
  }

  function readCreateForm(container) {
    const q = (s) => container.querySelector(s);
    const c = state.create;
    if (c.courseId || !q('#cr-title')) return c; // 등록한 뒤에는 저장된 교육 정보를 그대로 씀
    c.title = q('#cr-title').value;
    c.date = q('#cr-date').value;
    const rq = container.querySelector('input[name="cr-required"]');
    if (rq) c.required = rq.checked;
    if (container.querySelector('input[name="cr-reqg"]')) c.reqGroups = window.AI360Req.readPicker(container, 'cr-reqg');
    // 강사 칸: 강사풀과 일치하면 연결, 아니면 자유 입력
    const raw = q('#cr-ins').value.trim();
    const hit = (db().instructors || []).find((x) => raw === `${x.name} (${x.org})` || raw === x.name);
    if (hit) { c.insId = hit.id; c.insFree = ''; }
    else { c.insId = ''; c.insFree = raw; }
    // 교육 주제: 교육명에 드러나면 그것으로, 아니면 강사의 주 전공으로 (등록 후 [수정]에서 변경)
    if (!c.topicTouched) c.topic = guessTopic(c.title) || (hit && hit.topics[0]) || TOPICS[0];
    return c;
  }

  function planContext(form, ins) {
    const d = db();
    const stats = Store.getWholeStats();
    const topicDomains = ASSESSMENT_ITEMS.filter((it) => (it.mappedTopics || []).includes(form.topic)).map((it) => it.domain);
    const domainScores = stats.domainAverages.filter((x) => topicDomains.includes(x.domain));
    const prevCourses = d.courses.filter((c) => c.topic === form.topic && c.status === '결과보고 완료').map((c) => {
      const s = Store.getCourseSummary(c.id);
      return { title: c.title, satAvg: s.satOverallAvg, completionRate: s.completionRate };
    });
    const sats = d.satisfaction_responses.filter((s) => d.courses.some((c) => c.id === s.courseId && c.topic === form.topic) && s.comment);
    const { bads } = AI.analyzeComments(sats.map((s) => s.comment));
    return {
      courseTitle: form.title,
      topic: form.topic,
      date: form.date,
      time: `${form.startTime}~${form.endTime}`,
      hours: Math.max(1, Math.round(((Number(form.endTime.slice(0, 2)) * 60 + Number(form.endTime.slice(3))) - (Number(form.startTime.slice(0, 2)) * 60 + Number(form.startTime.slice(3)))) / 6) / 10),
      place: form.place,
      capacity: form.capacity,
      target: form.target,
      instructor: createInsLabel(form),
      instructorStyle: ins ? ins.style : '',
      instructorCareer: ins ? ins.career : '',
      relatedDomains: domainScores.map((x) => ({ domain: x.domain, orgAvgScore: Math.round(x.score * 10) / 10 })),
      orgAvgScore: stats.avgCompetencyScore,
      previousSameTopic: prevCourses,
      lessonsFromFeedback: bads.slice(0, 3).map(([k, v]) => ({ issue: k, count: v.neg })),
      deptName: DEPT_NAME
    };
  }

  /* ① 교육등록 · ② 교육계획서 초안 · ③ 안내발송 — 버튼마다 그 일만 실행 (자동 실행 없음)
   *  등록하면 입력값은 화면에 남기고 잠급니다(state.create.courseId). 초안 · 안내는 그 교육에 대해 실행됩니다. */
  const createReady = (f) => !!(f.title.trim() && f.date && createInsLabel(f).trim());
  const createdCourse = () => (state.create && state.create.courseId ? db().courses.find((c) => c.id === state.create.courseId) || null : null);

  function resetCreate() {
    state.create = createDefaults();
    state.createText = ''; state.createAI = null; state.createBusy = false; state.createEdited = false; state.createFailed = false; state.createStale = false;
    state.createJob = (state.createJob || 0) + 1; // 작성 중이던 초안이 새 입력칸에 들어오지 않도록
  }

  function courseToForm(c) {
    const ins = (db().instructors || []).find((x) => x.name === c.instructorName && x.org === c.instructorOrg);
    return { title: c.title, date: c.date, topic: c.topic, target: c.targetType, startTime: c.startTime, endTime: c.endTime, place: c.place, capacity: c.capacity,
      required: !!c.required, reqGroups: (c.reqGroups || []).slice(), insId: ins ? ins.id : '', insFree: ins ? '' : c.instructorName };
  }

  /* 「전체 강의」 [수정] 창에서 쓰는 기능 — 강사 섭외 확정 · 교재 공개 · 계획서 초안 */
  const recOfCourse = (id) => (db().recruitments || []).find((x) => x.courseId === id);
  const matsOfCourse = (id) => (db().materials || []).filter((m) => m.courseId === id);

  function courseExtras(id) {
    const c = db().courses.find((x) => x.id === id); const rec = recOfCourse(id); const mats = matsOfCourse(id);
    return {
      confirmed: typeof c.instructorConfirmed === 'boolean' ? c.instructorConfirmed : (rec ? Ext.RECRUIT_STAGES.indexOf(rec.stage) >= 2 : true),
      materials: c.hasMaterials === true || mats.length > 0,
      materialsLocked: mats.some((m) => m.status !== '요청'), // 이미 받은 교재가 있으면 끌 수 없음
      planText: (((db().course_reports || []).find((r) => r.courseId === id) || {}).plan || {}).aiText || ''
    };
  }

  function saveCourseExtras(id, next) {
    const c = db().courses.find((x) => x.id === id); const now = courseExtras(id); const changed = [];
    if (next.confirmed !== now.confirmed) {
      c.instructorConfirmed = next.confirmed; changed.push('강사 섭외 확정');
      let rec = recOfCourse(id); const S = Ext.RECRUIT_STAGES;
      if (rec && next.confirmed) { // 강사를 바꾼 경우 섭외 기록도 새 강사로 (예전 강사 이름으로 되돌아가지 않게)
        const cur = (db().instructors || []).find((x) => x.name === c.instructorName && x.org === c.instructorOrg);
        if (cur) rec.instructorId = cur.id; else rec = null;
      }
      if (rec && next.confirmed) ['수락', '확정(과정 배정)'].forEach((st) => { if (S.indexOf(rec.stage) < S.indexOf(st)) Ext.advanceRecruitment(rec.id, st); });
      if (rec && !next.confirmed && ['수락', '확정(과정 배정)'].includes(rec.stage)) { rec.stage = '섭외 요청'; (rec.history = rec.history || []).push({ stage: '섭외 요청', at: Store.nowStr() }); }
    }
    if (next.materials !== now.materials && !now.materialsLocked) {
      const d = db(); c.hasMaterials = next.materials; changed.push('교재 공개');
      if (!Array.isArray(d.materials)) d.materials = [];
      if (next.materials) d.materials.push(materialRequest(c));
      else d.materials = d.materials.filter((m) => m.courseId !== id);
    }
    if (changed.length) { Store.addAuditLog('교육 정보 수정', `관리자 — 「${c.title}」(${c.id}) ${changed.join('·')} 수정`); Store.saveDB(true); }
    return changed;
  }

  const materialRequest = (c) => ({ id: `MAT-${c.id}-1`, courseId: c.id, title: `${c.title} 강의교안`, fileName: '', size: 0, source: `${c.instructorName} 강사`, status: '요청', requestedAt: Store.nowStr(), receivedAt: null, publishedAt: null, dataURL: null });

  function setCoursePlanText(id, text) {
    savePlanText(id, text);
    if (state.create && state.create.courseId === id) { state.createText = text; state.createEdited = true; state.createStale = false; }
  }

  async function draftPlanForCourse(id) {
    const f = courseToForm(db().courses.find((x) => x.id === id));
    const r = await AI.run('course_plan', planContext(f, f.insId ? Ext.getInstructorById(f.insId) : null));
    setCoursePlanText(id, r.text);
    if (state.create && state.create.courseId === id) { state.createAI = r; state.createEdited = false; }
    return r;
  }

  // 등록한 교육을 [정보 수정]으로 고쳤거나 삭제했을 때 화면을 맞춤
  function syncCreated() {
    const f = state.create;
    if (!f.courseId) return;
    const c = createdCourse();
    if (!c) { resetCreate(); return; }
    Object.assign(f, courseToForm(c));
  }

  function savePlanText(courseId, text) {
    const rep = (db().course_reports || []).find((r) => r.courseId === courseId);
    if (!rep) return;
    rep.plan.aiText = text || '';
    Store.saveDB(false);
  }

  const purposeOf = (text, topic) => ((text || '').split('\n').find((l) => l.trim().startsWith('○')) || `${topic} 실무 역량 강화`).replace(/^\s*○\s*/, '');

  // ② 교육계획서 초안
  async function draftPlan(container) {
    const f = readCreateForm(container);
    if (!createReady(f)) { showToast('교육명 · 일자 · 강사를 입력하세요.', 'warning'); return; }
    if (state.createBusy) return;
    if (state.createText && state.createEdited && !window.confirm('직접 고친 계획서가 있습니다. 새 초안으로 바꿀까요?')) return;
    state.createBusy = true; state.createFailed = false;
    const job = state.createJob = (state.createJob || 0) + 1;
    const inputKey = () => [f.title, f.date, f.topic, f.target, f.startTime, f.endTime, f.place, f.capacity, createInsLabel(f)].join('|');
    const keyAtStart = inputKey();
    renderInstructors(container);
    const ins = f.insId ? Ext.getInstructorById(f.insId) : null;
    try {
      const r = await AI.run('course_plan', planContext(f, ins));
      if (f.courseId) savePlanText(f.courseId, r.text); // 등록한 교육이면 계획서를 그 교육에 저장
      if (job !== state.createJob) return; // 그사이 새 교육 입력을 시작했거나 다른 화면으로 이동함
      state.createAI = r; state.createText = r.text; state.createEdited = false; state.createStale = inputKey() !== keyAtStart;
      showToast('교육계획서 초안을 작성했습니다. 오른쪽에서 확인하고 고칠 수 있습니다.', 'success');
    } catch (e) {
      if (job !== state.createJob) return;
      state.createFailed = true;
      showToast('계획서 초안 작성에 실패했습니다. [교육계획서 초안]을 다시 눌러 주세요.', 'warning');
    }
    state.createBusy = false;
    const now = document.querySelector('#cr-title') ? container : null;
    if (now && now.isConnected) redrawCreate(now);
  }

  // ① 교육등록 — 등록만 하고 안내는 보내지 않음
  function registerCreated(container) {
    const f = readCreateForm(container);
    if (f.courseId) return;
    if (!createReady(f)) { showToast('교육명 · 일자 · 강사를 입력하세요.', 'warning'); return; }
    const ins = f.insId ? Ext.getInstructorById(f.insId) : null;
    const text = state.createText;
    const course = Store.registerCourse({
      title: f.title, purpose: purposeOf(text, f.topic), targetType: f.target, topic: f.topic,
      instructorName: ins ? ins.name : f.insFree, instructorOrg: ins ? ins.org : '', instructorTitle: ins ? ins.title : '전문강사',
      date: f.date, startTime: f.startTime, endTime: f.endTime, place: f.place, capacity: f.capacity,
      applyStart: Store.nowStr().slice(0, 10), applyEnd: f.date, required: !!f.required, reqGroups: f.reqGroups || [], allowWalkIn: true, hasMaterials: false
    });
    course.instructorConfirmed = !!f.confirmed;
    // 섭외 이력 연결 — 별도 단계 없이 교육 등록과 함께 기록
    let rec = f.rctId ? db().recruitments.find((x) => x.id === f.rctId) : null;
    if (!rec && ins) rec = Ext.createRecruitment({ topic: f.topic, courseTitle: course.title, courseId: course.id, instructorId: ins.id, proposedDate: f.date });
    if (rec) {
      rec.courseId = course.id; rec.courseTitle = course.title;
      if (f.confirmed) {
        ['수락', '확정(과정 배정)'].forEach((st) => { if (Ext.RECRUIT_STAGES.indexOf(rec.stage) < Ext.RECRUIT_STAGES.indexOf(st)) Ext.advanceRecruitment(rec.id, st); });
      }
    }
    f.courseId = course.id;
    if (text) savePlanText(course.id, text);
    state.justCreated = { id: course.id, sent: 0 }; state.crlQ = '';
    Store.saveDB(false);
    showToast(`「${course.title}」 교육을 등록했습니다 (${course.id}). 안내는 아직 보내지 않았습니다.`, 'success');
    Store.setActiveMenu('edu-plan', { selectedCourseId: course.id });
  }

  // ③ 안내발송 — 등록한 교육의 대상자에게 발송
  function sendCreated() {
    const c = createdCourse();
    if (!c) { showToast('먼저 [교육등록]을 눌러 주세요.', 'warning'); return; }
    if (c.noticeSent) return;
    state.justCreated = { id: c.id, sent: 0 };
    const r = Store.sendCourseNotice(c.id);
    if (!r.ok) { showToast(r.message, 'error'); return; }
    state.justCreated.sent = r.eligibleCount;
    showToast(`「${c.title}」 대상자 ${r.eligibleCount.toLocaleString()}명에게 안내를 발송했습니다.`, 'success');
    Store.setActiveMenu('edu-plan', { selectedCourseId: c.id });
  }

  // 등록을 마친 뒤 다른 화면으로 가면, 다음에 들어올 때 빈 입력칸으로 시작
  Store.subscribe(() => {
    const s = Store.getSession();
    if (state.create && state.create.courseId && !(s.activeMenu === 'admin-work' && s.workStep === 'edu-plan')) resetCreate();
  });

  // 입력 칸에서 바로 버튼을 누르면 화면을 다시 그리느라 첫 클릭이 사라지던 문제 방지 — 누르고 있는 동안에는 기다렸다가 그림
  let pointerDown = false;
  document.addEventListener('pointerdown', () => { pointerDown = true; }, true);
  ['pointerup', 'pointercancel'].forEach((ev) => document.addEventListener(ev, () => { setTimeout(() => { pointerDown = false; }, 0); }, true));
  async function afterPointer() {
    await new Promise((r) => setTimeout(r, 0)); // 다음 칸으로 커서가 옮겨진 뒤에
    for (let i = 0; pointerDown && i < 100; i++) await new Promise((r) => setTimeout(r, 20));
  }

  // 다시 그려도 지금 쓰고 있는 칸의 글자와 커서가 그대로 남게 함
  function redrawCreate(container) {
    const a = document.activeElement; const id = a && container.contains(a) ? a.id : '';
    let pos = null; try { pos = id ? [a.selectionStart, a.selectionEnd] : null; } catch (e) { pos = null; }
    readCreateForm(container);
    const y = window.scrollY;
    renderInstructors(container);
    const n = id ? document.getElementById(id) : null;
    if (n && !n.disabled) { n.focus({ preventScroll: true }); try { if (pos && pos[0] != null) n.setSelectionRange(pos[0], pos[1]); } catch (e) { /* 날짜 칸 등은 커서 위치가 없음 */ } }
    if (window.scrollY !== y) window.scrollTo({ top: y, behavior: 'instant' });
  }

  function bindCreate(container) {
    const q = (s) => container.querySelector(s);
    const rerender = () => renderInstructors(container);
    // 세 칸이 채워지는 즉시 버튼을 켬 (다른 칸을 누르지 않아도)
    const live = () => {
      if (state.create.courseId) return;
      const okNow = !!(q('#cr-title').value.trim() && q('#cr-date').value && q('#cr-ins').value.trim());
      q('#cr-register').disabled = !okNow;
      q('#cr-draft').disabled = !okNow || state.createBusy;
    };
    ['#cr-title', '#cr-date', '#cr-ins'].forEach((id) => q(id)?.addEventListener('input', live));
    // 값이 바뀌는 순간(포커스를 옮길 때) 저장
    const pk = container.querySelector('.gx-pick'); if (pk) window.AI360Req.bindExclusive(pk);
    container.querySelectorAll('input[name="cr-required"]').forEach((r) => r.addEventListener('change', () => { readCreateForm(container); rerender(); }));
    ['#cr-title', '#cr-date', '#cr-ins'].forEach((id) => {
      q(id)?.addEventListener('change', async () => {
        readCreateForm(container);
        state.createFailed = false;
        if (state.createText) state.createStale = true;
        await afterPointer();
        if (!container.isConnected || !q('#cr-title')) return; // 그사이 다른 화면으로 이동함
        redrawCreate(container);
      });
    });
    q('#cr-rct')?.addEventListener('change', (e) => {
      if (e.target.value) loadFromRecruitment(e.target.value); else resetCreate();
      rerender();
    });
    q('#plan-edit')?.addEventListener('input', () => { state.createText = q('#plan-edit').value; state.createEdited = true; });
    q('#plan-edit')?.addEventListener('change', () => { if (state.create.courseId) savePlanText(state.create.courseId, state.createText); });
    q('#cr-btn-rec')?.addEventListener('click', () => { readCreateForm(container); state.recOpen = true; state.insTab = 'pool'; state.insMoreOpen = true; state.recForm.topic = state.create.topic; rerender(); container.querySelector('#ins-more')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    q('#cr-btn-pool')?.addEventListener('click', () => { readCreateForm(container); state.recOpen = false; state.insTab = 'pool'; state.insMoreOpen = true; rerender(); container.querySelector('#ins-more')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    const sheet = () => {
      const lines = (q('#plan-edit').value || '').split('\n');
      return `
        <div class="official-doc-sheet">
          <div class="doc-sample-watermark">[시연용 샘플 · AI 초안 기반]</div>
          <div class="doc-header-org">${window.AI360Config.ORG_NAME.split('').join(' ')}</div>
          <div class="doc-sub-meta"><span>작성: ${DEPT_NAME}</span><span>작성일: ${esc(Store.nowStr().slice(0, 10))}</span></div>
          <h1 class="doc-main-title">${esc(lines[0] || '교육계획서')}</h1>
          <div class="ai-doc-body">${AI.renderText(lines.slice(1).join('\n'))}</div>
        </div>`;
    };
    q('#cr-print')?.addEventListener('click', () => window.AI360App.printA4Document(sheet()));
    q('#cr-register')?.addEventListener('click', () => registerCreated(container));
    q('#cr-draft')?.addEventListener('click', () => draftPlan(container));
    q('#cr-send')?.addEventListener('click', sendCreated);
    q('#cr-new')?.addEventListener('click', () => { resetCreate(); rerender(); container.querySelector('#cr-title')?.focus(); });
    q('#cr-modify')?.addEventListener('click', () => window.AI360AdminViews.openCourseEditModal(state.create.courseId));
  }

  function openInstructorDetail(insId) {
    const ins = Ext.getInstructorById(insId);
    const st = Ext.getInstructorStats(ins);
    window.AI360App.openModal(`
      <div class="modal-header"><h3>👤 ${esc(ins.name)} ${esc(ins.title)} <small class="text-muted">${esc(ins.org)}</small></h3><button class="modal-close-btn" data-close-modal>✕</button></div>
      <div class="modal-body">
        <p><strong>강의 분야:</strong> ${ins.topics.map((t) => `<span class="topic-chip-xs">${esc(t)}</span>`).join(' ')} · <strong>방식:</strong> ${esc(ins.style)} · <strong>지역:</strong> ${esc(ins.region)} · <strong>강사료:</strong> ${esc(ins.feeGrade)}등급</p>
        <p class="text-muted">${esc(ins.career)}</p>
        <div class="mini-stat-strip mb-12">
          <div class="mini-stat-chip"><strong>본 기관 출강</strong><span>${st.courses.length}회 · 수료 ${st.trainees}명</span></div>
          <div class="mini-stat-chip"><strong>강사 만족도(S2)</strong><span>${st.satCount ? st.s2Avg.toFixed(2) + ' / 5' : '-'}</span></div>
          <div class="mini-stat-chip"><strong>과정 종합 만족도</strong><span>${st.satCount ? st.overallAvg.toFixed(2) + ' / 5' : '-'}</span></div>
          <div class="mini-stat-chip"><strong>재초빙 의향</strong><span>${st.rehireRate === null ? '-' : Math.round(st.rehireRate * 100) + '%'}</span></div>
          ${ins.external ? `<div class="mini-stat-chip"><strong>범정부 공유 평가</strong><span>${ins.external.rating.toFixed(2)} (${ins.external.orgs}개 기관 ${ins.external.count}회)</span></div>` : ''}
        </div>
        <h4 class="sub-heading">강의 이력</h4>
        ${st.courses.length ? `<ul>${st.courses.map((c) => `<li>${esc(c.date)} 「${esc(c.title)}」 — ${esc(Store.statusLabel(c.status))}</li>`).join('')}</ul>` : '<p class="text-muted">본 기관 출강 이력 없음</p>'}
        <h4 class="sub-heading">담당자 강의 후 평가</h4>
        ${ins.evaluations.length ? `<ul>${ins.evaluations.map((e) => `<li>${esc(e.evaluatedAt)} · 준비 ${e.prep} / 전달 ${e.delivery} / 협조 ${e.punctual} · ${e.rehire ? '재초빙 희망' : '재초빙 보류'} — ${esc(e.note || '')}</li>`).join('')}</ul>` : '<p class="text-muted">평가 이력 없음</p>'}
        ${st.comments.length ? `<h4 class="sub-heading">수강생 의견 (최근 ${Math.min(4, st.comments.length)}건)</h4><ul>${st.comments.slice(0, 4).map((c) => `<li>"${esc(c)}"</li>`).join('')}</ul>` : ''}
      </div>
    `, 'modal-lg');
  }

  /* =========================================================================
   * 8. AI 보고 비서 — 기관장 보고 초안
   * ========================================================================= */
  const PERIODS = {
    year: { label: '2026년 연간', start: '2026-01-01', end: '2026-12-31' },
    h1: { label: '2026년 상반기', start: '2026-01-01', end: '2026-06-30' },
    h2: { label: '2026년 하반기', start: '2026-07-01', end: '2026-12-31' },
    q4: { label: '최근 3개월(9~11월)', start: '2026-09-01', end: '2026-11-30' }
  };

  function buildExecContext(periodKey) {
    const d = db();
    const p = PERIODS[periodKey];
    const stats = Store.getWholeStats();
    const courses = d.courses.filter((c) => c.date >= p.start && c.date <= p.end);
    const ids = new Set(courses.map((c) => c.id));
    const sats = d.satisfaction_responses.filter((s) => ids.has(s.courseId));
    const satAvg = sats.length ? sats.reduce((a, s) => a + (s.scores.S1 + s.scores.S2 + s.scores.S3 + s.scores.S4 + s.scores.S5) / 5, 0) / sats.length : 0;
    const orgScores = d.orgs.map((o) => ({ name: o.name, score: Store.computeUnitAnalytics({ org: o.name }).avgCompetencyScore })).filter((o) => o.score > 0).sort((a, b) => b.score - a.score);
    const weakDomain = stats.domainAverages.slice().sort((a, b) => a.score - b.score)[0];
    // 상·하반기 동일 응답자 점수 변화
    const h1 = new Map(d.assessment_responses.filter((r) => r.roundId === 'RND-2026-H1').map((r) => [r.employeeId, r.totalScore]));
    const pairs = d.assessment_responses.filter((r) => r.roundId === 'RND-2026-H2' && h1.has(r.employeeId));
    const growth = pairs.length ? Math.round((pairs.reduce((a, r) => a + (r.totalScore - h1.get(r.employeeId)), 0) / pairs.length) * 10) / 10 : null;
    const pending = Ext.getPendingTransfers().length;
    return {
      period: p.label,
      courseCount: courses.length,
      stats: {
        headcount: stats.headcount,
        totalCompletions: stats.totalCompletions,
        totalHours: stats.totalHours,
        completedUniqueCount: stats.completedUniqueCount,
        empCompletionRate: stats.empCompletionRate,
        reqCompletionRate: stats.reqCompletionRate,
        avgCompetencyScore: stats.avgCompetencyScore,
        avgGradeInfo: { grade: stats.avgGradeInfo.grade },
        gradeCounts: stats.gradeCounts,
        domainAverages: stats.domainAverages
      },
      satAvg: Math.round(satAvg * 100) / 100,
      growth,
      growthSample: pairs.length,
      growthIsSample: pairs.some((r) => r.source !== 'actual'),
      topOrg: orgScores[0] || null,
      lowOrg: orgScores[orgScores.length - 1] || null,
      weakDomain,
      esaram: { transferredCount: Object.keys(d.esaram.transferred).length, pendingCount: pending },
      recruitInProgress: d.recruitments.filter((r) => !['강의 완료', '평가 완료'].includes(r.stage)).length,
      savedHoursPerCourse: 6,
      savedHoursNote: '과정당 명단 취합·서명부·만족도 수기 집계·보고서 작성 등 약 6시간 절감 가정(추정치)'
    };
  }

  function buildPerfContext(ids) {
    const d = db();
    const V5 = window.AI360V5;
    const rows = d.courses.filter((c) => ids.has(c.id)).sort((a, b) => a.date.localeCompare(b.date)).map(V5.courseMetrics);
    const comments = d.satisfaction_responses.filter((s) => ids.has(s.courseId) && s.comment).map((s) => s.comment);
    const items = {};
    d.satisfaction_responses.filter((s) => ids.has(s.courseId)).forEach((s) => Object.entries(s.scores).forEach(([k, v]) => { (items[k] = items[k] || []).push(v); }));
    const itemAvgs = Object.entries(items).map(([k, arr]) => ({ id: k, avg: Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 100) / 100 }));
    const stats = Store.getWholeStats();
    return {
      courseCount: rows.length,
      period: rows.length ? `${rows[0].date} ~ ${rows[rows.length - 1].date}` : '',
      courses: rows.map((r) => ({ title: r.title, date: r.date, topic: r.topic, required: r.required, eligible: r.eligible, enrolled: r.enrolled, completed: r.completed, completionRate: r.completionRate, participationRate: r.participationRate, satAvg: r.satCount ? r.satAvg : null })),
      satItemAvgs: itemAvgs,
      itemLabels: { S1: '교육 내용 만족', S2: '강사 전문성', S3: '업무 활용도', S4: '교육 장소·환경', S5: '추천 의향' },
      comments,
      domainAverages: stats.domainAverages,
      orgAvgScore: stats.avgCompetencyScore
    };
  }

  function renderAIReport(container) {
    const d = db();
    const V5 = window.AI360V5;
    const courses = d.courses.slice().sort((a, b) => a.date.localeCompare(b.date));
    if (!state.perfSel) state.perfSel = new Set(courses.filter((c) => ['결과보고 완료', '만족도 조사'].includes(c.status)).map((c) => c.id));
    const type = state.reportType || 'perf';
    const ai = type === 'perf' ? state.perfAI : state.reportAI;
    container.innerHTML = `
      <div class="page-head">
        <div>
          <span class="section-eyebrow">성과관리 3 · AI</span>
          <h1 class="page-title">AI 교육성과 보고비서</h1>
          <p class="page-desc">여러 과정을 묶어 비교 · 시사점 · 개선점 보고서 작성</p>
        </div>
        <div class="head-actions">${aiModeChip()}</div>
      </div>
      <div class="card mb-16">
        <div class="seg-group mb-12">
          <button class="seg-btn ${type === 'perf' ? 'active' : ''}" data-rtype="perf">📊 교육성과 종합 보고서 (선택 과정 비교분석)</button>
          <button class="seg-btn ${type === 'exec' ? 'active' : ''}" data-rtype="exec">📝 기관장 1페이지 보고</button>
        </div>
        ${type === 'perf' ? V5.coursePickerHTML(courses, state.perfSel, 'perf') : `<div class="btn-row">${Object.entries(PERIODS).map(([k, v]) => `<button class="filter-pill ${state.reportPeriod === k ? 'active' : ''}" data-rp="${k}">${esc(v.label)}</button>`).join('')}</div>`}
        <div class="mt-12"><button id="btn-run-exec" class="btn btn-ai btn-lg" ${type === 'perf' && !state.perfSel.size ? 'disabled' : ''}>🤖 ${type === 'perf' ? `선택한 ${state.perfSel.size}개 과정 성과 보고서 작성` : '기관장 보고 초안 생성'}</button></div>
      </div>
      <div class="card mb-16">
        <div class="grid-2-cols">
          <div>
            <div class="sub-heading">AI 생성 결과</div>
            <div id="exec-ai-mount">${ai ? AI.resultPanelHTML(ai) : '<div class="empty-hint">과정을 선택하고 실행하세요.</div>'}</div>
          </div>
          <div>
            <div class="flex-between mb-6">
              <div class="sub-heading mb-0">담당자 검토 · 수정 (보고용 문서)</div>
              <div class="btn-row">
                <button class="btn btn-sm btn-outline" id="btn-exec-print">🖨️ A4 인쇄</button>
                <button class="btn btn-sm btn-primary" id="btn-exec-pdf">⬇ PDF 저장</button>
              </div>
            </div>
            <textarea id="exec-edit" rows="26" class="form-textarea">${esc(ai ? ai.text : '')}</textarea>
            <p class="text-muted mt-6">※ AI 초안은 사실관계 확인 후 보고</p>
          </div>
        </div>
      </div>
    `;
    bindCommon(container);
    container.querySelectorAll('[data-rtype]').forEach((b) => b.addEventListener('click', () => { state.reportType = b.dataset.rtype; renderAIReport(container); }));
    container.querySelectorAll('[data-rp]').forEach((b) => b.addEventListener('click', () => { state.reportPeriod = b.dataset.rp; renderAIReport(container); }));
    if (type === 'perf') V5.bindPicker(container, 'perf', courses, state.perfSel, () => renderAIReport(container));
    container.querySelector('#btn-run-exec').addEventListener('click', async () => {
      const mount = container.querySelector('#exec-ai-mount');
      if (type === 'perf') state.perfAI = await AI.runInto(mount, 'perf_report', buildPerfContext(state.perfSel));
      else state.reportAI = await AI.runInto(mount, 'exec_brief', buildExecContext(state.reportPeriod));
      container.querySelector('#exec-edit').value = (type === 'perf' ? state.perfAI : state.reportAI).text;
    });
    const sheet = () => {
      const txt = container.querySelector('#exec-edit').value || '';
      const lines = txt.split('\n');
      const title = lines[0] || 'AI 역량강화 교육 성과 보고';
      return `
        <div class="official-doc-sheet">
          <div class="doc-sample-watermark">[시연용 샘플 · AI 초안 기반 · 가상 수치]</div>
          <div class="doc-header-org">${window.AI360Config.ORG_NAME.split('').join(' ')}</div>
          <div class="doc-sub-meta"><span>작성: 정보관리담당관</span><span>작성일: ${esc(Store.nowStr().slice(0, 10))}</span></div>
          <h1 class="doc-main-title">${esc(title)}</h1>
          <div class="ai-doc-body">${AI.renderText(lines.slice(1).join('\n'))}</div>
        </div>`;
    };
    container.querySelector('#btn-exec-print').addEventListener('click', () => window.AI360App.printA4Document(sheet()));
    container.querySelector('#btn-exec-pdf').addEventListener('click', () => window.AI360App.downloadHTMLAsPDF(sheet(), `AI360_${type === 'perf' ? '교육성과보고' : '기관장보고'}.pdf`));
  }

  /* =========================================================================
   * 9. e사람 연계 — 상시학습 이수실적 자동 반영 (모의 API)
   * ========================================================================= */
  function aggregateLearning() {
    const d = db();
    const map = {};
    d.completions.forEach((c) => { map[c.employeeId] = (map[c.employeeId] || 0) + Number(c.hours || 0); });
    let achieved = 0;
    let sum = 0;
    const buckets = [0, 0, 0, 0]; // <40, 40~60, 60~80, 80+
    d.employees.forEach((e) => {
      const t = (map[e.id] || 0) + (d.esaram.externalHours[e.id] || 0);
      sum += t;
      if (t >= Ext.ANNUAL_TARGET_HOURS) achieved++;
      buckets[t < 40 ? 0 : t < 60 ? 1 : t < 80 ? 2 : 3]++;
    });
    return { avg: Math.round((sum / d.employees.length) * 10) / 10, achieved, rate: Math.round((achieved / d.employees.length) * 1000) / 10, buckets };
  }

  /* 상시학습 ① 직접 등록 안내 — 교육생이 e사람에 직접 입력할 항목을 안내 */
  const EDU_FORMS = ['집합', '사이버', '집합+사이버'];
  function directCourses() {
    const d = db();
    const ids = new Set(d.completions.map((c) => c.courseId));
    return d.courses.filter((c) => ids.has(c.id)).sort((a, b) => b.date.localeCompare(a.date));
  }
  function directDefaults(courseId) {
    const c = db().courses.find((x) => x.id === courseId);
    return { courseId, title: c ? c.title : '', date: c ? c.date : '', hours: c ? c.hours : 3, org: `${window.AI360Config.ORG_NAME} ${DEPT_NAME}`, form: '집합', topic: c ? c.topic : TOPICS[0] };
  }
  function directText(f) {
    return `[상시학습 직접 등록 안내]\n「${f.title || '교육명'}」 수료자께서는 e사람 상시학습 실적 등록 화면에서 아래 내용으로 직접 등록해 주시기 바랍니다.\n\n○ 교육날짜: ${f.date || '-'}\n○ 이수시간: ${f.hours}시간\n○ 교육주관기관: ${f.org}\n○ 교육형태: ${f.form}\n○ 교육주제: ${f.topic}\n\n※ 증빙: AI 360 수료 확인(교육생 화면) 또는 참석자 명부\n※ 문의: ${DEPT_NAME} ${DEPT_CONTACT}`;
  }
  function directLearningHTML() {
    const list = directCourses();
    if (!state.direct || !list.some((c) => c.id === state.direct.courseId)) state.direct = directDefaults(list[0] ? list[0].id : '');
    const f = state.direct;
    const n = db().completions.filter((c) => c.courseId === f.courseId).length;
    return `
      <div class="card ws-tab-body">
        <div class="card-header"><div><h3>① 직접 등록 안내</h3></div></div>
        <div class="direct-grid">
          <div class="plan-form">
            <label><span class="form-label">교육과정</span>
              <select id="dl-course" class="form-select">${list.map((c) => `<option value="${esc(c.id)}" ${c.id === f.courseId ? 'selected' : ''}>${esc(c.date)} · ${esc(c.title)}</option>`).join('')}</select>
            </label>
            <div class="form-grid-2">
              <label><span class="form-label">① 교육날짜</span><input id="dl-date" type="date" class="form-input" value="${esc(f.date)}"></label>
              <label><span class="form-label">② 이수시간</span><input id="dl-hours" type="number" min="0.5" step="0.5" class="form-input" value="${esc(f.hours)}"></label>
            </div>
            <label><span class="form-label">③ 교육주관기관</span><input id="dl-org" class="form-input" value="${esc(f.org)}"></label>
            <div class="form-grid-2">
              <label><span class="form-label">④ 교육형태</span><select id="dl-form" class="form-select">${EDU_FORMS.map((x) => `<option ${x === f.form ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
              <label><span class="form-label">⑤ 교육주제</span><select id="dl-topic" class="form-select">${TOPICS.map((t) => `<option ${t === f.topic ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
            </div>
          </div>
          <div>
            <div class="flex-between mb-6"><span class="form-label mb-0">안내 문구 (수정 가능)</span><button class="btn btn-xs btn-outline" id="dl-copy">📋 복사</button></div>
            <textarea id="dl-text" rows="13" class="form-textarea">${esc(directText(f))}</textarea>
            <button class="btn btn-primary btn-block mt-8" id="dl-send" ${n ? '' : 'disabled'}>🔔 수료자 ${n}명에게 안내 발송</button>
          </div>
        </div>
      </div>`;
  }
  function bindDirectLearning(container) {
    const q = (id) => container.querySelector(id);
    const read = () => Object.assign(state.direct, { date: q('#dl-date').value, hours: Number(q('#dl-hours').value) || 0, org: q('#dl-org').value, form: q('#dl-form').value, topic: q('#dl-topic').value });
    ['#dl-date', '#dl-hours', '#dl-org', '#dl-form', '#dl-topic'].forEach((id) => q(id)?.addEventListener('input', () => { read(); q('#dl-text').value = directText(state.direct); }));
    q('#dl-course')?.addEventListener('change', (e) => { state.direct = directDefaults(e.target.value); renderEsaram(container); window.AI360V5.prependFlowNav(container, 'admin-esaram'); });
    q('#dl-copy')?.addEventListener('click', () => copyText(q('#dl-text').value, '안내 문구가 복사되었습니다.'));
    q('#dl-send')?.addEventListener('click', () => {
      const d = db(); const f = state.direct;
      const emps = [...new Set(d.completions.filter((c) => c.courseId === f.courseId).map((c) => c.employeeId))];
      d.notices.unshift({ id: `NTC-DLRN-${f.courseId}-${Date.now()}`, type: 'learning', courseId: f.courseId, employeeIds: emps,
        title: `[상시학습] 「${f.title}」 직접 등록 안내`, body: q('#dl-text').value, targetType: null, createdAt: Store.nowStr(), readBy: [] });
      if (!Array.isArray(d.esaram.noticeLog)) d.esaram.noticeLog = [];
      d.esaram.noticeLog.unshift({ at: Store.nowStr(), course: `${f.title} (직접 등록 안내)`, count: emps.length });
      Store.addAuditLog('상시학습 직접 등록 안내', `「${f.title}」 수료자 ${emps.length}명`);
      Store.saveDB(false);
      showToast(`수료자 ${emps.length}명 알림함에 직접 등록 안내가 발송되었습니다.`, 'success');
    });
  }

  function renderEsaram(container) {
    const d = db();
    const agg = aggregateLearning();
    const pending = Ext.getPendingTransfers();
    const pendingHours = Math.round(pending.reduce((a, c) => a + Number(c.hours || 0), 0) * 10) / 10;
    const sample = pending[0] ? Ext.toEsaramRecord(pending[0]) : null;
    const maxB = Math.max(...agg.buckets, 1);
    container.innerHTML = `
      <div class="page-head">
        <div>
          <span class="section-eyebrow">교육관리 7 · 행정망 연계</span>
          <h1 class="page-title">상시학습</h1>
          <p class="page-desc">등록 방법 2가지 — ① 교육생 직접 등록(안내) · ② e사람 자동 연계 <span class="warn-chip">모의 API</span></p>
        </div>
      </div>

      <div class="ws-tabs-bar">
        <button class="ws-tab ${state.esTab === 'direct' ? 'active' : ''}" data-es-tab="direct">① 직접 등록 안내</button>
        <button class="ws-tab ${state.esTab === 'auto' ? 'active' : ''}" data-es-tab="auto">② e사람 연계 (자동)</button>
      </div>
      ${state.esTab === 'direct' ? directLearningHTML() : `<div class="es-auto">
      <div class="mb-16">
        <div class="card">
          <h3 class="mb-8">연계 구조</h3>
          <div class="flow-diagram">
            <div class="flow-node">e사람<small>인사정보 · 상시학습</small></div>
            <div class="flow-arrows"><span>① 인사정보 조회 (GET) →</span><span>← ② 이수실적 등록 (POST)</span></div>
            <div class="flow-node accent">AI 360<small>QR 출석 · 수료 인증</small></div>
          </div>
          <ul class="ai-bullets mt-12">
            <li>① 조직·직급·전보 정보를 매일 새벽 동기화 → 엑셀 명단 업로드 불필요</li>
            <li>② 수료 확정 즉시 이수실적 전송 → 교육생·담당자 <strong>수기 입력 0건</strong></li>
            <li>근거: QR 출석 인증 로그(일시·장소)를 함께 전송하여 감사 대응</li>
          </ul>
          <div class="btn-row mt-12">
            <button class="btn btn-outline" id="btn-esaram-sync">🔄 인사정보 동기화 (모의)</button>
            <span class="text-muted">최근 동기화: ${esc(d.esaram.lastEmployeeSync)}</span>
          </div>
        </div>
      </div>

      <div class="card mb-16">
        <div class="card-header">
          <div>
            <h3>상시학습 등록 자동 안내</h3>
          </div>
        </div>
        <div class="grid-2-cols">
          <div class="notice-preview">
            <div class="np-title">🔔 [상시학습] 「(과정명)」 3시간 등록 완료</div>
            <div class="np-body">AI 360 수료 실적이 e사람 상시학습에 자동 반영되었습니다. 별도로 입력하지 않으셔도 됩니다.</div>
            <small class="text-muted">교육생 화면 「나의 AI 대시보드」 알림함에 표시</small>
          </div>
          <div class="table-wrap" style="max-height:180px;overflow:auto"><table class="data-table">
            <thead><tr><th>발송일시</th><th>과정</th><th>안내 인원</th></tr></thead>
            <tbody>${(d.esaram.noticeLog || []).slice(0, 10).map((l) => `<tr><td>${esc(l.at)}</td><td>${esc(l.course)}</td><td class="text-center">${l.count}명</td></tr>`).join('') || '<tr><td colspan="3" class="text-center text-muted">아직 발송 이력이 없습니다. 아래 [일괄 전송] 시 자동 발송됩니다.</td></tr>'}</tbody>
          </table></div>
        </div>
      </div>

      <div class="card mb-16">
        <div class="card-header">
          <div>
            <h3>이수실적 전송 대기 (${pending.length}건)</h3>
          </div>
          <button class="btn btn-primary btn-lg" id="btn-esaram-send" ${pending.length ? '' : 'disabled'}>📤 e사람으로 일괄 전송 (${pending.length}건)</button>
        </div>
        <div class="grid-2-cols">
          <div class="table-wrap" style="max-height:300px;overflow:auto">
            <table class="data-table">
              <thead><tr><th>교육과정</th><th>소속 / 직급</th><th>인정시간</th><th>수료일시</th></tr></thead>
              <tbody>
                ${pending.slice(0, 40).map((c) => {
                  const emp = Store.getEmployeeById(c.employeeId);
                  const course = d.courses.find((x) => x.id === c.courseId);
                  return `<tr><td>${esc(course ? course.title : c.courseId)}</td><td>${esc(emp ? emp.dept : '')} · ${esc(emp ? emp.rank : '')}</td><td class="text-center">${c.hours}h</td><td>${esc(c.completedAt)}</td></tr>`;
                }).join('') || '<tr><td colspan="4" class="text-center text-muted">전송 대기 실적이 없습니다.</td></tr>'}
              </tbody>
            </table>
            ${pending.length > 40 ? `<div class="table-more-note">외 ${pending.length - 40}건</div>` : ''}
          </div>
          <div>
            <div class="sub-heading">전송 레코드 예시 (API 명세 제안안)</div>
            <pre class="code-pre">${sample ? esc(JSON.stringify(sample, null, 2)) : '-'}</pre>
          </div>
        </div>
      </div>

      <div class="grid-2-cols">
        <div class="card">
          <h3 class="mb-8">연계 API 명세 (제안)</h3>
          <table class="data-table">
            <thead><tr><th>메서드</th><th>엔드포인트</th><th>용도</th></tr></thead>
            <tbody>
              <tr><td>GET</td><td><code>/employees?orgCode=&amp;changedSince=</code></td><td>조직·직급·전보 변경분 조회</td></tr>
              <tr><td>GET</td><td><code>/employees/{no}/learning-hours?year=</code></td><td>개인 상시학습 누적시간 조회</td></tr>
              <tr><td>POST</td><td><code>/training-records</code></td><td>수료 실적 등록(일괄 지원)</td></tr>
              <tr><td>DELETE</td><td><code>/training-records/{id}</code></td><td>수료 취소 시 실적 회수</td></tr>
            </tbody>
          </table>
          <p class="text-muted mt-8">※ e사람 연계는 모의 구현 (정식 연계 시 확정)</p>
        </div>
        <div class="card">
          <h3 class="mb-8">연계 로그</h3>
          <div class="table-wrap" style="max-height:260px;overflow:auto">
            <table class="data-table">
              <thead><tr><th>일시</th><th>구분</th><th>엔드포인트</th><th>결과</th></tr></thead>
              <tbody>${d.esaram.logs.slice(0, 20).map((l) => `<tr><td>${esc(l.at)}</td><td>${esc(l.type)}</td><td><code>${esc(l.endpoint)}</code></td><td>${esc(l.result)}</td></tr>`).join('')}</tbody>
            </table>
          </div>
        </div>
      </div>
      </div>`}
    `;
    container.querySelectorAll('[data-es-tab]').forEach((b) => b.addEventListener('click', () => { state.esTab = b.dataset.esTab; renderEsaram(container); window.AI360V5.prependFlowNav(container, 'admin-esaram'); }));
    if (state.esTab === 'direct') bindDirectLearning(container);
    container.querySelector('#btn-esaram-sync')?.addEventListener('click', () => {
      const r = Ext.syncEmployeesFromEsaram();
      showToast(`e사람 인사정보 ${r.count.toLocaleString()}명 동기화 완료 (모의)`, 'success');
    });
    container.querySelector('#btn-esaram-send')?.addEventListener('click', () => {
      const ids = pending.map((c) => c.id);
      const r = Ext.transferToEsaram(ids);
      const n = Ext.notifyLearningRegistered(ids);
      showToast(`수료 실적 ${r.count}건 · ${r.hours}시간이 e사람에 반영되고, 수료자 ${n}명에게 상시학습 등록 안내가 자동 발송되었습니다 (모의).`, 'success');
    });
  }

  /* =========================================================================
   * 10. AI 모델 연결 설정 (모델 비종속 · 이식성 검증)
   * ========================================================================= */
  function compareContext() {
    const d = db();
    const course = d.courses.find((c) => c.id === 'CRS-002') || d.courses[0];
    return satisfactionContext(Store.getCourseSummary(course.id));
  }

  // 프리셋별 설치 · 연결 방법 (AI 모델 연결 설정 화면 오른쪽) — steps 는 화면에 그대로 넣는 고정 문구
  const cmd = (c) => `<span class="gx-cmd"><code>${esc(c)}</code><button type="button" class="btn btn-xs btn-outline" data-copy-cmd="${esc(c)}">복사</button></span>`;
  const link = (u, t) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`;
  const ollamaGuide = (name, model, spec, note) => ({
    title: `${name} 설치 방법`, tag: '내 PC에 설치 · 무료 · 키 불필요', spec,
    steps: [
      `${link('https://ollama.com/download', 'ollama.com')}에서 Ollama를 내려받아 설치`,
      `명령 프롬프트(시작 › <strong>cmd</strong>)에서 모델 내려받기 ${cmd(`ollama pull ${model}`)}`,
      `AI 360 폴더의 <strong>ollama-connect.bat</strong>를 두 번 클릭 — 브라우저 접속을 허용하고 Ollama를 다시 켭니다<br><small class="text-muted">파일이 없으면 ${cmd('setx OLLAMA_ORIGINS "*"')} 실행 후, 작업표시줄의 Ollama를 종료하고 다시 실행</small>`,
      '왼쪽 [연결 테스트]로 확인한 뒤 [저장 · 적용]'
    ],
    note: `${note ? note + '<br>' : ''}시험이 끝나면 ${cmd('setx OLLAMA_ORIGINS ""')}로 접속 허용을 해제하세요.`
  });
  const CORS_NOTE = '키가 맞는데도 「Failed to fetch」로 실패하면 브라우저에서 직접 호출하는 것이 막힌 경우입니다. 이때는 기관 서버를 거쳐 호출해야 합니다.';
  const AI_GUIDES = {
    builtin: {
      title: '내장 엔진 사용 방법', tag: '설치 불필요 · 오프라인', spec: '',
      steps: ['설치할 것이 없습니다. 왼쪽에서 [저장 · 적용]만 누르면 됩니다', '다른 AI 연결이 끊겨도 자동으로 이 엔진이 대신 동작합니다'],
      note: '정해진 규칙과 문장 틀로 만드는 방식이라, 자유로운 질문에 대한 답변은 AI 모델을 연결했을 때 더 자연스럽습니다.'
    },
    'ollama-exaone': ollamaGuide('EXAONE 3.5', 'exaone3.5:7.8b', '내려받기 약 4.8GB', '⚠ <strong>라이선스 확인 필요</strong>: EXAONE 3.5는 연구 목적 · 비상업용(EXAONE License 1.1-NC)으로 공개된 모델입니다. 기관 업무에 정식으로 쓰기 전에 LG AI연구원에 이용 가능 여부를 확인하세요.'),
    'ollama-gemma': ollamaGuide('Gemma 3', 'gemma3:4b', '내려받기 약 3.3GB · Ollama 0.6 이상', '세 로컬 모델 중 용량이 가장 작아 일반 업무용 PC에서 먼저 시험해 보기 좋습니다.'),
    'ollama-gptoss': ollamaGuide('GPT-OSS', 'gpt-oss:20b', '내려받기 약 14GB · 메모리 16GB 이상', '메모리가 부족하면 매우 느리거나 실행되지 않습니다. 그때는 Gemma 3를 쓰세요.'),
    solar: {
      title: 'Solar Pro 4 연결 방법', tag: '설치 불필요 · API 키 필요 · 유료', spec: '사용한 만큼 요금 부과',
      steps: [
        `${link('https://console.upstage.ai/api-keys', 'Upstage 콘솔')}에 가입하고 로그인`,
        '[Create new key]로 API 키를 만들어 복사',
        '왼쪽 <strong>API 키</strong> 칸에 붙여넣기 (주소와 모델명은 자동 입력됨)',
        '[연결 테스트]로 확인한 뒤 [저장 · 적용]'
      ],
      ext: true, note: CORS_NOTE
    },
    hcx: {
      title: 'HyperCLOVA X 연결 방법', tag: '설치 불필요 · API 키 필요 · 유료', spec: '사용한 만큼 요금 부과',
      steps: [
        `${link('https://www.ncloud.com', '네이버 클라우드 플랫폼')}에 가입하고 콘솔에 로그인`,
        '콘솔 메뉴에서 <strong>AI Services › CLOVA Studio</strong>로 이동',
        'CLOVA Studio의 <strong>[API 키]</strong> 메뉴에서 테스트 또는 서비스 API 키 발급',
        '왼쪽 <strong>API 키</strong> 칸에 붙여넣기 (주소와 모델명은 자동 입력됨)',
        '[연결 테스트]로 확인한 뒤 [저장 · 적용]'
      ],
      ext: true, note: `${link('https://api.ncloud-docs.com/docs/clovastudio-openaicompatibility', '공식 안내: OpenAI 호환 API')}<br>${CORS_NOTE}`
    },
    'gov-common': {
      title: '행안부 AI 공통기반 연결 방법', tag: '기관 신청 필요 · 연결 정보 확보 후 사용', spec: '',
      steps: [
        '기관 정보화 부서를 통해 AI 공통기반 이용 신청과 API 제공 여부를 확인',
        '안내받은 <strong>API 주소 · 모델명 · 키</strong>를 왼쪽에 입력',
        '[연결 테스트]로 확인한 뒤 [저장 · 적용]'
      ],
      note: 'OpenAI 호환 방식(/v1/chat/completions)으로 제공될 때 바로 연결됩니다. 다른 방식이면 연결 프로그램을 따로 만들어야 합니다. 행정망에서만 접속될 수 있습니다.'
    },
    custom: {
      title: '직접 입력 연결 방법', tag: 'vLLM · LM Studio · 사내 게이트웨이', spec: '',
      steps: [
        '사용할 서버를 켜고 <strong>OpenAI 호환 주소</strong>를 확인 — 보통 <code>/v1</code>로 끝납니다',
        `왼쪽에 주소 입력 — 예: LM Studio ${cmd('http://localhost:1234/v1')} vLLM ${cmd('http://localhost:8000/v1')}`,
        '서버에 올린 모델 이름을 그대로 입력하고, 서버가 요구하면 API 키도 입력',
        '서버 설정에서 브라우저 접속(CORS)을 허용',
        '[연결 테스트]로 확인한 뒤 [저장 · 적용]'
      ],
      note: '외부 회사가 운영하는 주소라면 입력 내용이 기관 밖으로 전송됩니다. 보안 담당 부서와 먼저 협의하세요.'
    }
  };
  function aiGuideHTML(presetId) {
    const g = AI_GUIDES[presetId] || AI_GUIDES.custom;
    return `<h3 class="mb-8">${g.title}</h3>
      <p class="gx-guide-tags"><span class="badge-subtle">${g.tag}</span>${g.spec ? `<span class="badge-subtle">${g.spec}</span>` : ''}</p>
      <ol class="ai-bullets gx-guide">${g.steps.map((x) => `<li>${x}</li>`).join('')}</ol>
      ${g.ext ? '<div class="gx-note">⚠ 외부 서비스입니다. 입력한 내용이 기관 밖으로 전송되므로, 실제 업무 자료를 쓰기 전에 보안 담당 부서와 협의하세요. API 키는 이 브라우저에 저장되니 공용 PC에서는 입력하지 마세요.</div>' : ''}
      ${g.note ? `<p class="text-muted gx-guide-note">${g.note}</p>` : ''}`;
  }
  function bindGuideCopy(root) {
    root.querySelectorAll('[data-copy-cmd]').forEach((b) => b.addEventListener('click', () => window.AI360Utils.copyText(b.dataset.copyCmd)));
  }

  function renderAISettings(container) {
    const cfg = AI.getConfig();
    const logs = (db().ai_logs || []).slice(0, 15);
    container.innerHTML = `
      <div class="page-head">
        <div>
          <span class="section-eyebrow">모델 비종속 구조</span>
          <h1 class="page-title">AI 모델 연결 설정</h1>
          <p class="page-desc">주소와 모델명만 바꿔 모델 교체 (OpenAI 호환)</p>
        </div>
      </div>
      <div class="grid-2-cols mb-16">
        <div class="card">
          <h3 class="mb-8">현재 연결</h3>
          <label><span class="form-label">연결 프리셋</span>
            <select id="ai-preset" class="form-select">${AI.PRESETS.map((p) => `<option value="${p.id}" ${p.id === cfg.presetId ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}</select>
          </label>
          <p class="text-muted mt-6" id="ai-preset-note">${esc((AI.PRESETS.find((p) => p.id === cfg.presetId) || {}).note || '')}</p>
          <div class="form-grid-2 mt-8">
            <label><span class="form-label">API 주소 (Base URL)</span><input id="ai-base" class="form-input" value="${esc(cfg.baseUrl)}" placeholder="http://localhost:11434/v1"></label>
            <label><span class="form-label">모델명</span><input id="ai-model" class="form-input" value="${esc(cfg.model)}" placeholder="gemma3:4b"></label>
            <label><span class="form-label">API 키 (필요 시)</span><input id="ai-key" type="password" class="form-input" value="${esc(cfg.apiKey)}" placeholder="이 브라우저에만 저장됩니다"></label>
            <label><span class="form-label">Temperature</span><input id="ai-temp" type="number" min="0" max="1" step="0.1" class="form-input" value="${esc(cfg.temperature)}"></label>
          </div>
          <div class="btn-row mt-12">
            <button class="btn btn-primary" id="ai-save">💾 저장 · 적용</button>
            <button class="btn btn-outline" id="ai-test">🔌 연결 테스트</button>
            <button class="btn btn-outline" id="ai-auto">🔍 내 PC의 AI 자동 찾기</button>
          </div>
          <div id="ai-test-result" class="mt-8"></div>
        </div>
        <div class="card">
          <div id="ai-guide" aria-live="polite">${aiGuideHTML(cfg.presetId)}</div>
          <div class="info-Banner mt-8">🔐 개인정보 보호: AI에는 성명·사번·연락처를 보내지 않고 직급·소속·점수만 전달합니다. 모든 생성 결과에는 전달한 근거 데이터가 함께 표시됩니다.</div>
        </div>
      </div>

      <div class="card mb-16">
        <div class="card-header">
          <div>
            <h3>모델 비교 실행 — 이식성 검증</h3>
            <p class="text-muted">같은 근거 데이터로 두 모델 결과 비교</p>
          </div>
          <div class="btn-row">
            <span>A: <strong>${esc(AI.modeLabel())}</strong></span>
            <span>vs B:</span>
            <select id="cmp-b" class="form-select" style="width:auto">${AI.PRESETS.map((p) => `<option value="${p.id}" ${p.id === state.compare.presetB ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}</select>
            <button class="btn btn-primary" id="cmp-run">▶ 비교 실행</button>
          </div>
        </div>
        <div class="grid-2-cols">
          <div id="cmp-a">${state.compare.a ? AI.resultPanelHTML(state.compare.a) : '<div class="empty-hint">A 결과</div>'}</div>
          <div id="cmp-b-mount">${state.compare.b ? AI.resultPanelHTML(state.compare.b) : '<div class="empty-hint">B 결과</div>'}</div>
        </div>
      </div>

      <div class="card">
        <h3 class="mb-8">AI 사용 이력 (최근 15건)</h3>
        <div class="table-wrap"><table class="data-table">
          <thead><tr><th>일시</th><th>업무</th><th>엔진</th><th>모델</th><th>소요</th><th>비고</th></tr></thead>
          <tbody>${logs.map((l) => `<tr><td>${esc(l.at)}</td><td>${esc(l.task)}</td><td>${l.mode === 'llm' ? 'LLM' : '내장'}</td><td>${esc(l.model)}</td><td>${(l.ms / 1000).toFixed(1)}초</td><td>${esc(l.warning)}</td></tr>`).join('') || '<tr><td colspan="6" class="text-center text-muted">아직 사용 이력이 없습니다.</td></tr>'}</tbody>
        </table></div>
      </div>
    `;

    const presetSel = container.querySelector('#ai-preset');
    bindGuideCopy(container.querySelector('#ai-guide'));
    presetSel.addEventListener('change', () => {
      const p = AI.PRESETS.find((x) => x.id === presetSel.value);
      container.querySelector('#ai-base').value = p.baseUrl;
      container.querySelector('#ai-model').value = p.model;
      container.querySelector('#ai-preset-note').textContent = p.note;
      // 다른 회사의 API 키가 새 주소로 전송되지 않도록 비움 (저장된 프리셋으로 돌아오면 복원)
      container.querySelector('#ai-key').value = p.id === cfg.presetId ? cfg.apiKey : '';
      container.querySelector('#ai-test-result').innerHTML = '';
      const guide = container.querySelector('#ai-guide');
      guide.innerHTML = aiGuideHTML(p.id);
      bindGuideCopy(guide);
    });
    const readCfg = () => ({
      presetId: presetSel.value,
      baseUrl: container.querySelector('#ai-base').value.trim(),
      model: container.querySelector('#ai-model').value.trim(),
      apiKey: container.querySelector('#ai-key').value.trim(),
      temperature: Number(container.querySelector('#ai-temp').value) || 0.3,
      timeoutSec: 60
    });
    container.querySelector('#ai-save').addEventListener('click', () => {
      AI.saveConfig(readCfg());
      showToast(`AI 엔진이 「${AI.modeLabel()}」(으)로 설정되었습니다.`, 'success');
      renderAISettings(container);
    });
    container.querySelector('#ai-auto').addEventListener('click', async () => {
      const out = container.querySelector('#ai-test-result');
      out.innerHTML = AI.loadingHTML('내 PC의 AI 찾기');
      const r = await AI.autoConnect(true);
      if (r.model) { showToast(`로컬 AI 「${r.model}」에 연결했습니다.`, 'success'); renderAISettings(container); return; }
      out.innerHTML = `<div class="info-Banner warn">${r.reason === 'no-chat-model' ? 'Ollama는 켜져 있지만 대화용 모델이 없습니다. <code>ollama pull exaone3.5:7.8b</code>를 실행하세요.' : 'Ollama를 찾지 못했습니다. 설치·실행 여부와 OLLAMA_ORIGINS 설정을 확인하세요. 그동안은 내장 엔진으로 동작합니다.'}</div>`;
    });
    container.querySelector('#ai-test').addEventListener('click', async () => {
      const out = container.querySelector('#ai-test-result');
      const c = readCfg();
      if (!AI.isLLMMode(c)) { out.innerHTML = '<div class="info-Banner ok">✓ 내장 엔진은 항상 사용 가능합니다 (네트워크 불필요).</div>'; return; }
      out.innerHTML = AI.loadingHTML('연결 테스트');
      try {
        const r = await AI.testConnection(c);
        out.innerHTML = `<div class="info-Banner ok">✓ 연결 성공 (${r.ms}ms) — 응답: "${esc(r.text)}"</div>`;
      } catch (e) {
        out.innerHTML = `<div class="info-Banner danger">✕ 연결 실패: ${esc(e.message || String(e))}<br><small>Ollama는 실행 중인지, OLLAMA_ORIGINS 설정이 되었는지 확인하세요. 실패 시에도 각 기능은 내장 엔진으로 동작합니다.</small></div>`;
      }
    });
    container.querySelector('#cmp-run').addEventListener('click', async () => {
      state.compare.presetB = container.querySelector('#cmp-b').value;
      const pB = AI.PRESETS.find((x) => x.id === state.compare.presetB);
      const cfgB = Object.assign({}, AI.getConfig(), { presetId: pB.id, baseUrl: pB.baseUrl, model: pB.model });
      const ctx = compareContext();
      const mA = container.querySelector('#cmp-a');
      const mB = container.querySelector('#cmp-b-mount');
      mA.innerHTML = AI.loadingHTML('모델 A');
      mB.innerHTML = AI.loadingHTML('모델 B');
      const [a, b] = await Promise.all([AI.run('satisfaction_summary', ctx), AI.run('satisfaction_summary', ctx, { cfg: cfgB })]);
      state.compare.a = a; state.compare.b = b;
      mA.innerHTML = AI.resultPanelHTML(a);
      mB.innerHTML = AI.resultPanelHTML(b);
    });
  }

  /* =========================================================================
   * 만족도 응답을 AI 모델 비교용 자료로 정리
   * ========================================================================= */
  function satisfactionContext(summary) {
    return {
      course: summary.course.title,
      topic: summary.course.topic,
      responseCount: summary.satList.length,
      overallAvg: summary.satOverallAvg,
      itemAvgs: summary.satItemAvgs.map((x) => ({ id: x.id, text: x.text, avg: x.avg })),
      comments: summary.satList.map((s) => s.comment).filter((c) => c && c.trim())
    };
  }

  /* =========================================================================
   * [교육 워크스페이스 연동] 결과보고서 AI 초안
   * ========================================================================= */
  async function draftReport(container, summary) {
    const btn = container.querySelector('#btn-ai-report-draft');
    if (btn) { btn.disabled = true; btn.textContent = '🤖 AI 초안 작성 중…'; }
    const typed = () => ['#rep-ach', '#rep-imp', '#rep-fut'].map((s) => container.querySelector(s)?.value || '').join('|');
    const before = typed();
    const best = summary.satItemAvgs.slice().sort((a, b) => b.avg - a.avg)[0];
    const ctx = {
      course: summary.course.title,
      topic: summary.course.topic,
      hours: summary.course.hours,
      eligible: summary.eligibleList.length,
      enrolled: summary.enrollList.length,
      enrollRateOfCap: summary.enrollRateOfCap,
      completed: summary.completeList.length,
      completionRate: summary.completionRate,
      satAvg: summary.satOverallAvg,
      satResponseRate: summary.satResponseRate,
      bestItem: best ? best.text : '-',
      itemAvgs: summary.satItemAvgs.map((x) => ({ id: x.id, avg: x.avg })),
      comments: summary.satList.map((s) => s.comment).filter((c) => c && c.trim())
    };
    const r = await AI.run('report_draft', ctx);
    // 초안을 기다리는 동안 직접 고친 내용은 덮어쓰지 않음
    if (Store.getSession().selectedCourseId === summary.course.id && container.querySelector('#rep-ach') && typed() !== before) {
      if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = '🤖 AI 초안 다시 작성'; }
      showToast('작성을 기다리는 동안 직접 고친 내용이 있어 AI 초안을 넣지 않았습니다. 필요하면 저장 후 [AI 초안 다시 작성]을 누르세요.', 'warning');
      return;
    }
    const p = r.parsed || {};
    const patch = {
      achievements: p.achievements || summary.docBundle.report.achievements,
      implications: p.implications || summary.docBundle.report.implications,
      futurePlan: p.futurePlan || summary.docBundle.report.futurePlan
    };
    Store.saveReportDoc(summary.course.id, patch);
    showToast(`결과보고서 초안이 ${r.mode === 'llm' ? 'LLM(' + r.model + ')' : '내장 엔진'}으로 작성되었습니다. 검토 후 저장하세요.`, r.warning ? 'warning' : 'success');
  }

  /* =========================================================================
   * [교육생] AI 학습 코치
   * ========================================================================= */
  function buildLearningPath(profile) {
    if (window.AI360Curate) return window.AI360Curate.path(profile);
    const d = db();
    const emp = profile.emp;
    const done = new Set(profile.myCompletions.map((c) => c.courseId));
    const open = d.courses
      .filter((c) => !['결과보고 완료', '만족도 조사'].includes(c.status) && !done.has(c.id) && isEmployeeEligibleForCourse(emp, c))
      .sort((a, b) => a.date.localeCompare(b.date));
    const used = new Set();
    const path = [];
    const pickFor = (topics) => {
      const c = open.find((x) => topics.includes(x.topic) && !used.has(x.id));
      if (c) used.add(c.id);
      return c;
    };
    (profile.weaknesses || []).forEach((w) => {
      const c = pickFor(w.mappedTopics);
      path.push(c
        ? { courseId: c.id, title: c.title, date: c.date, hours: c.hours, topic: c.topic, why: `보완 영역 「${w.domain}」(${Math.round(w.score)}점) 연계` }
        : { courseId: null, title: `${w.mappedTopics[0]} 과정 (차기 개설 예정)`, date: '', hours: 3, topic: w.mappedTopics[0], why: `보완 영역 「${w.domain}」 연계 — 개설 시 자동 알림` });
    });
    // 3단계: 심화(강점 확장) — 과장은 리더십, 그 외 에이전트/바이브코딩
    const advTopics = emp.rank === '과장' ? ['관리자 AI 리더십', 'AI 정책·전략'] : ['AI 에이전트', '바이브코딩', '데이터 분석'];
    const adv = pickFor(advTopics);
    path.push(adv
      ? { courseId: adv.id, title: adv.title, date: adv.date, hours: adv.hours, topic: adv.topic, why: '강점을 살린 심화·확산 단계' }
      : { courseId: null, title: `${advTopics[0]} 심화 과정 (차기 개설 예정)`, date: '', hours: 3, topic: advTopics[0], why: '강점을 살린 심화·확산 단계' });
    if (!profile.latestAssessment) {
      const intro = open.find((x) => x.topic === 'AI 입문');
      if (intro) path.unshift({ courseId: intro.id, title: intro.title, date: intro.date, hours: intro.hours, topic: intro.topic, why: '진단 전 기본 필수 과정' });
    }
    return path.slice(0, 3);
  }

  function coachContext(profile, path) {
    const emp = profile.emp;
    const toDomain = (a) => ASSESSMENT_ITEMS.map((it) => ({ domain: it.domain, score: Math.round(a.domainScores[it.id] || 0) }));
    const prev = profile.latestAssessment && profile.h1 && profile.latestAssessment.id !== profile.h1.id ? profile.h1 : null;
    return {
      rank: emp.rank,
      org: emp.org,
      latest: profile.latestAssessment ? { totalScore: profile.latestAssessment.totalScore, grade: profile.latestAssessment.grade, domains: toDomain(profile.latestAssessment) } : null,
      previous: prev ? { totalScore: prev.totalScore, grade: prev.grade } : null,
      orgAvg: Store.computeUnitAnalytics({ org: emp.org }).avgCompetencyScore,
      strengths: profile.strengths.map((s) => ({ domain: s.domain, score: s.score })),
      weaknesses: profile.weaknesses.map((w) => ({ domain: w.domain, score: w.score, mappedTopics: w.mappedTopics })),
      completedCourses: profile.myCompletions.map((c) => (db().courses.find((x) => x.id === c.courseId) || {}).title).filter(Boolean),
      learning: Ext.getLearningStatus(emp.id),
      path: path.map((p) => ({ title: p.title, date: p.date, hours: p.hours, topic: p.topic, why: p.why })),
      openCourses: path.filter((p) => p.courseId).map((p) => ({ title: p.title, date: p.date, hours: p.hours }))
    };
  }

  function renderStudentCoach(profile, container) {
    ensure();
    const emp = profile.emp;
    const path = buildLearningPath(profile);
    const ls = Ext.getLearningStatus(emp.id);
    const a = profile.latestAssessment;
    const g = a ? getGradeInfo(a.totalScore) : null;
    const cached = state.coach[emp.id];
    const enrolledIds = new Set(profile.myEnrollments.map((e) => e.courseId));

    container.innerHTML = `
      <div class="page-head">
        <div>
          <span class="section-eyebrow">진단 → 교육 → 피드백 · AI</span>
          <h1 class="page-title">AI 학습 코치</h1>
          <p class="page-desc">진단 결과로 3단계 맞춤 학습경로 · 상시학습 ${ls.target}시간 계획</p>
        </div>
        <div class="head-actions">${aiModeChip()}</div>
      </div>

      <div class="kpi-grid kpi-grid-4 mb-16">
        <div class="kpi-card"><div class="kpi-label">최근 진단 종합</div><div class="kpi-value">${a ? a.totalScore : '-'}<small>점</small></div><div class="kpi-sub">${a ? `<span class="grade-pill-sm" style="background:${g.bg};color:${g.color}">${esc(a.grade)}</span>` : '진단 전'}</div></div>
        <div class="kpi-card"><div class="kpi-label">보완 영역</div><div class="kpi-value sm">${profile.weaknesses.map((w) => esc(w.domain)).join(', ') || '-'}</div><div class="kpi-sub">최근 진단 하위 2개</div></div>
        <div class="kpi-card col-span-2">
          <div class="kpi-label">상시학습 ${ls.target}시간 달성률 (e사람 연계)</div>
          <div class="progress-80"><span style="width:${ls.rate}%"></span></div>
          <div class="kpi-sub">현재 ${ls.total}시간 (AI 360 ${ls.ai360Hours}h + 기타 ${ls.externalHours}h) · 남은 ${ls.remain}시간 · e사람 미반영 ${ls.pendingHours}h</div>
        </div>
      </div>

      <div class="card mb-16">
        <h3 class="mb-8">🧭 나의 3단계 맞춤 학습경로</h3>
        <div class="path-timeline">
          ${path.map((p, i) => `
            <div class="path-step">
              <div class="path-dot">${i + 1}</div>
              <div class="path-body">
                <div class="path-when">${['1단계 · 이번 달', '2단계 · 3개월 내', '3단계 · 6개월 내'][i] || ''}</div>
                <div class="path-title">${esc(p.title)}</div>
                <div class="path-meta">${p.date ? `📅 ${esc(p.date)} · ` : ''}${p.hours ? `${p.hours}시간 · ` : ''}<span class="topic-chip-xs">${esc(p.topic)}</span></div>
                <div class="path-why">${esc(p.why)}</div>
                ${p.courseId ? (enrolledIds.has(p.courseId) ? '<span class="enrolled-chip">신청 완료</span>' : `<button class="btn btn-xs btn-primary" data-path-enroll="${esc(p.courseId)}">바로 신청</button>`) : '<span class="badge-subtle">개설 시 알림</span>'}
              </div>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="card">
        <div class="flex-between mb-8">
          <h3 class="mb-0">🤖 AI 코칭 리포트</h3>
          <button class="btn btn-primary" id="btn-run-coach">${cached ? '다시 생성' : 'AI 코칭 받기'}</button>
        </div>
        <div id="coach-mount">${cached ? AI.resultPanelHTML(cached) : '<div class="empty-hint">[AI 코칭 받기]를 누르면 진단 해석과 학습 계획이 생성됩니다.</div>'}</div>
      </div>
    `;
    bindCommon(container);
    container.querySelectorAll('[data-path-enroll]').forEach((b) => b.addEventListener('click', () => {
      const r = Store.enrollCourse(b.dataset.pathEnroll, emp.id, 'AI 학습코치');
      showToast(r && r.message ? r.message : '교육 신청이 완료되었습니다.', r && r.ok === false ? 'warning' : 'success');
    }));
    container.querySelector('#btn-run-coach').addEventListener('click', async () => {
      const mount = container.querySelector('#coach-mount');
      state.coach[emp.id] = await AI.runInto(mount, 'diagnosis_coach', coachContext(profile, path));
    });
  }

  // 교육생 대시보드 상단 AI 코치 배너
  function studentCoachBannerHTML(profile) {
    const ls = Ext.getLearningStatus(profile.emp.id);
    return `
      <div class="ai-coach-banner">
        <div>
          <strong>🤖 AI 학습 코치</strong>
          <span>${profile.weaknesses.length ? `보완 영역 「${esc(profile.weaknesses[0].domain)}」 중심 3단계 학습경로가 준비되었습니다.` : '진단을 완료하면 맞춤 학습경로가 생성됩니다.'} · 상시학습 ${ls.total}/${ls.target}시간</span>
        </div>
        <button class="btn btn-sm btn-primary" data-goto-coach>코칭 보기 →</button>
      </div>
    `;
  }

  function injectStudentCoachBanner(container, profile) {
    ensure();
    const head = container.querySelector('.page-head');
    const wrap = document.createElement('div');
    wrap.innerHTML = studentCoachBannerHTML(profile);
    const el = wrap.firstElementChild;
    if (head && head.parentNode) head.parentNode.insertBefore(el, head.nextSibling);
    else container.prepend(el);
    el.querySelector('[data-goto-coach]').addEventListener('click', () => Store.setActiveMenu('student-ai-coach'));
  }

  window.AI360AIViews = {
    openPipeline: () => { state.insTab = 'pipeline'; Store.setActiveMenu('admin-instructors'); },
    openGuideSend,
    courseExtras,
    saveCourseExtras,
    setCoursePlanText,
    draftPlanForCourse,
    renderAdminAIMenu,
    renderStudentCoach,
    injectStudentCoachBanner,
    draftReport,
    buildExecContext,
    satisfactionContext
  };
})();
