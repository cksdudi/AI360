/**
 * AI 360 — 생성형 AI 기반 신규 화면 (v4)
 *  [담당자] 7. 강사 섭외·관리(AI 추천·섭외 파이프라인·강사평가)  8. AI 보고 비서(기관장 보고 초안)
 *           9. e사람 연계(상시학습 자동 반영)                    10. AI 모델 연결 설정
 *  [교육생] AI 학습 코치(진단 해석·맞춤 학습경로·상시학습 80시간 계획)
 *  [교육 워크스페이스 연동] 만족도 자유의견 AI 요약 · 결과보고서 AI 초안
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
    insTab: 'recommend', // recommend | pipeline | pool
    recForm: { topic: '바이브코딩', courseId: '', month: '12월', budget: 'ANY', keyword: '' },
    recResult: null,
    recAI: null,
    reportPeriod: 'year',
    reportAI: null,
    compare: { presetB: 'ollama-exaone', a: null, b: null },
    coach: {},       // empId -> AI 결과
    satAI: {},       // courseId -> AI 결과
    letterAI: null
  };

  const db = () => Store.getDB();
  const ensure = () => Ext.ensureExtensions();

  /* =========================================================================
   * 메뉴 디스패처
   * ========================================================================= */
  function renderAdminAIMenu(menuId, container) {
    ensure();
    switch (menuId) {
      case 'admin-instructors': renderInstructors(container); break;
      case 'admin-ai-report': renderAIReport(container); break;
      case 'admin-esaram': renderEsaram(container); break;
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
   * 7. 강사 섭외 · 관리
   * ========================================================================= */
  function renderInstructors(container) {
    const d = db();
    const pool = d.instructors || [];
    const shared = pool.filter((x) => x.sharedPool).length;
    const inProg = d.recruitments.filter((r) => !['강의 완료', '평가 완료'].includes(r.stage)).length;
    const allEvals = pool.flatMap((x) => x.evaluations);
    const rehire = allEvals.length ? Math.round((allEvals.filter((e) => e.rehire).length / allEvals.length) * 100) : 0;
    const s2 = d.satisfaction_responses.length
      ? (d.satisfaction_responses.reduce((a, s) => a + s.scores.S2, 0) / d.satisfaction_responses.length).toFixed(2)
      : '-';

    container.innerHTML = `
      <div class="page-head">
        <div>
          <span class="section-eyebrow">교육 담당자 핵심 업무 · AI</span>
          <h1 class="page-title">강사 섭외 · 관리</h1>
          <p class="page-desc">교육 주제만 입력하면 AI가 강사풀에서 후보를 골라 <strong>추천 근거</strong>와 함께 제시하고, 섭외 요청문 작성 → 확정 → 강의 후 평가까지 한 화면에서 관리합니다.</p>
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
        <button class="ws-tab ${state.insTab === 'recommend' ? 'active' : ''}" data-ins-tab="recommend">① AI 강사 추천</button>
        <button class="ws-tab ${state.insTab === 'pipeline' ? 'active' : ''}" data-ins-tab="pipeline">② 섭외 진행 현황 (${inProg})</button>
        <button class="ws-tab ${state.insTab === 'pool' ? 'active' : ''}" data-ins-tab="pool">③ 강사풀 · 강의 평가 (${pool.length})</button>
      </div>
      <div class="card ws-tab-body" id="ins-tab-body">
        ${state.insTab === 'recommend' ? recommendTabHTML() : state.insTab === 'pipeline' ? pipelineTabHTML() : poolTabHTML()}
      </div>
    `;

    bindCommon(container);
    container.querySelectorAll('[data-ins-tab]').forEach((b) =>
      b.addEventListener('click', () => { state.insTab = b.dataset.insTab; renderInstructors(container); })
    );
    if (state.insTab === 'recommend') bindRecommend(container);
    if (state.insTab === 'pipeline') bindPipeline(container);
    if (state.insTab === 'pool') bindPool(container);
  }

  function openCoursesForLink() {
    return db().courses.filter((c) => ['등록', '안내', '신청 중', '신청 마감'].includes(c.status));
  }

  function recommendTabHTML() {
    const f = state.recForm;
    const courses = openCoursesForLink();
    return `
      <div class="card-header">
        <div>
          <h3>교육 주제 → AI 강사 후보 추천</h3>
          <p class="text-muted">점수(100점) = 주제 적합 40 + 강의 품질 30(본 기관 만족도·범정부 공유 평가) + 재초빙 신뢰 15 + 일정 가용 10 + 비용 5</p>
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
        <div class="rec-form-btn"><button id="btn-run-recommend" class="btn btn-primary btn-lg btn-block">🤖 AI 강사 추천 실행</button></div>
      </div>

      ${state.recResult ? `
        <div class="ins-rec-layout mt-16">
          <div class="ins-rec-list">
            ${state.recResult.map((r, i) => candidateCardHTML(r, i)).join('')}
          </div>
          <div class="ins-rec-ai">
            <div class="sub-heading">🤖 AI 추천 의견</div>
            <div id="rec-ai-mount">${state.recAI ? AI.resultPanelHTML(state.recAI) : AI.loadingHTML('AI 강사 추천 사유')}</div>
          </div>
        </div>
      ` : `<div class="empty-hint mt-16">조건을 고르고 [AI 강사 추천 실행]을 누르세요. 예) 주제 「바이브코딩」 · 12월 · 키워드 "비개발자"</div>`}
    `;
  }

  function candidateCardHTML(r, i) {
    const b = r.breakdown;
    const seg = (v, max, cls, lbl) => `<span class="score-seg ${cls}" style="width:${v}%" title="${lbl} ${v}/${max}"></span>`;
    return `
      <div class="ins-card ${i === 0 ? 'top' : ''}">
        <div class="ins-card-top">
          <div class="ins-rank">${i + 1}</div>
          <div class="ins-id">
            <div class="ins-name">${esc(r.ins.name)} <span>${esc(r.ins.title)}</span> ${r.ins.sharedPool ? '<span class="shared-tag">범정부 공유풀</span>' : ''}</div>
            <div class="ins-org">${esc(r.ins.org)} · ${esc(r.ins.style)} · ${esc(r.ins.region)} · 강사료 ${esc(r.ins.feeGrade)}등급</div>
          </div>
          <div class="ins-total"><strong>${r.total}</strong><small>점</small></div>
        </div>
        <div class="score-bar">
          ${seg(b.topic, 40, 's-topic', '주제 적합')}${seg(b.quality, 30, 's-quality', '강의 품질')}${seg(b.trust, 15, 's-trust', '재초빙 신뢰')}${seg(b.avail, 10, 's-avail', '일정 가용')}${seg(b.cost, 5, 's-cost', '비용')}
        </div>
        <div class="score-legend">주제 ${b.topic} · 품질 ${b.quality} · 신뢰 ${b.trust} · 일정 ${b.avail} · 비용 ${b.cost}</div>
        <ul class="ins-evidence">${r.evidence.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>
        <div class="btn-row">
          <button class="btn btn-sm btn-primary" data-recruit="${esc(r.ins.id)}">✉️ 섭외 요청문 AI 작성</button>
          <button class="btn btn-sm btn-outline" data-ins-detail="${esc(r.ins.id)}">강의 이력·평가 보기</button>
        </div>
      </div>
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
    container.querySelectorAll('[data-recruit]').forEach((b) =>
      b.addEventListener('click', () => openRecruitModal(b.dataset.recruit, container))
    );
    container.querySelectorAll('[data-ins-detail]').forEach((b) =>
      b.addEventListener('click', () => openInstructorDetail(b.dataset.insDetail))
    );
  }

  async function openRecruitModal(insId, container) {
    const ins = Ext.getInstructorById(insId);
    const f = state.recForm;
    const course = f.courseId ? db().courses.find((c) => c.id === f.courseId) : null;
    const courseTitle = course ? course.title : `(가칭) ${f.topic} 실무 과정`;
    const rec = (state.recResult || []).find((r) => r.ins.id === insId);
    const html = `
      <div class="modal-header">
        <h3>✉️ 강사 섭외 요청 — ${esc(ins.name)} ${esc(ins.title)}</h3>
        <button class="modal-close-btn" data-close-modal>✕</button>
      </div>
      <div class="modal-body">
        <div class="form-grid-2 mb-10">
          <label><span class="form-label">교육명</span><input id="rc-title" class="form-input" value="${esc(courseTitle)}"></label>
          <label><span class="form-label">희망 일자</span><input id="rc-date" type="date" class="form-input" value="${esc(course ? course.date : (f.month === '1월' ? '2027-01-14' : f.month === '11월' ? '2026-11-27' : '2026-12-16'))}"></label>
        </div>
        <div class="flex-between mb-6"><span class="form-label mb-0">🤖 AI 섭외 요청문 초안 (수정 가능)</span><span class="ai-meta">${esc(AI.modeLabel())}</span></div>
        <textarea id="rc-letter" rows="16" class="form-textarea">AI가 초안을 작성하고 있습니다…</textarea>
        <p class="text-muted mt-6">※ 시연 환경에서는 실제 메일을 발송하지 않습니다. [섭외 요청 등록] 시 섭외 진행 현황에 기록되고, 문구는 복사해 메일·공문에 사용할 수 있습니다.</p>
      </div>
      <div class="modal-footer-bar">
        <button class="btn btn-outline" id="rc-copy">📋 요청문 복사</button>
        <button class="btn btn-primary" id="rc-submit">섭외 요청 등록</button>
      </div>
    `;
    const modal = window.AI360App.openModal(html, 'modal-lg');
    const ctx = {
      instructorName: ins.name,
      instructorTitle: ins.title,
      instructorOrg: ins.org,
      topic: f.topic,
      courseTitle,
      proposedDate: course ? `${course.date} ${course.startTime}~${course.endTime}` : modal.querySelector('#rc-date').value,
      target: course ? (window.AI360Seed.formatTargetSummary(course)) : '산업통상부 및 소속기관 직원',
      place: course ? course.place : '',
      feeGrade: ins.feeGrade,
      deptName: '정보관리담당관',
      replyBy: '요청일로부터 5일 이내',
      reasonShort: rec ? rec.evidence.slice(1, 2).join(', ') : '우수한 강의 평가'
    };
    const r = await AI.run('recruit_letter', ctx);
    const ta = modal.querySelector('#rc-letter');
    if (ta) ta.value = r.text;
    modal.querySelector('#rc-copy')?.addEventListener('click', () => copyText(modal.querySelector('#rc-letter').value, '섭외 요청문이 복사되었습니다.'));
    modal.querySelector('#rc-submit')?.addEventListener('click', () => {
      Ext.createRecruitment({
        topic: f.topic,
        courseTitle: modal.querySelector('#rc-title').value,
        courseId: course ? course.id : null,
        instructorId: ins.id,
        proposedDate: modal.querySelector('#rc-date').value,
        message: modal.querySelector('#rc-letter').value
      });
      window.AI360App.closeModal();
      state.insTab = 'pipeline';
      showToast(`${ins.name} 강사 섭외 요청이 등록되었습니다.`, 'success');
      Store.setActiveMenu('admin-instructors');
    });
  }

  function pipelineTabHTML() {
    const d = db();
    const stages = Ext.RECRUIT_STAGES.slice(1); // 후보 검토 제외
    return `
      <div class="card-header">
        <div>
          <h3>섭외 진행 현황 (칸반)</h3>
          <p class="text-muted">카드의 [다음 단계]로 진행 상태를 갱신합니다. 「확정」 시 연결된 교육 과정의 강사 정보가 자동 반영되고, 「강의 완료」 후 평가를 등록하면 강사풀 추천 점수에 누적됩니다.</p>
        </div>
        <button class="btn btn-outline" id="btn-goto-recommend">+ 새 섭외 (AI 추천)</button>
      </div>
      <div class="kanban">
        ${stages.map((st) => {
          const items = d.recruitments.filter((r) => r.stage === st);
          return `
            <div class="kanban-col">
              <div class="kanban-col-head">${esc(st)} <span>${items.length}</span></div>
              ${items.map((r) => {
                const ins = Ext.getInstructorById(r.instructorId);
                const idx = Ext.RECRUIT_STAGES.indexOf(r.stage);
                const next = Ext.RECRUIT_STAGES[idx + 1];
                return `
                  <div class="kanban-card">
                    <div class="kc-title">${esc(r.courseTitle)}</div>
                    <div class="kc-meta">👤 ${esc(ins ? ins.name : '-')} · ${esc(ins ? ins.org : '')}</div>
                    <div class="kc-meta">📅 ${esc(r.proposedDate || '일정 협의')} · <span class="topic-chip-xs">${esc(r.topic)}</span></div>
                    <div class="kc-meta">${r.courseId ? '🔗 개설 과정 연결됨' : '🆕 신규 과정(가칭)'}</div>
                    <div class="kc-actions">
                      ${r.stage === '강의 완료'
                        ? `<button class="btn btn-xs btn-primary" data-eval-rct="${esc(r.id)}">⭐ 강사 평가 입력</button>`
                        : next ? `<button class="btn btn-xs btn-primary" data-advance="${esc(r.id)}" data-next="${esc(next)}">다음 단계 → ${esc(next)}</button>` : '<span class="enrolled-chip">완료</span>'}
                      ${r.message ? `<button class="btn btn-xs btn-outline" data-view-letter="${esc(r.id)}">요청문</button>` : ''}
                      ${idx < 3 ? `<button class="btn btn-xs btn-ghost" data-cancel-rct="${esc(r.id)}">취소</button>` : ''}
                    </div>
                  </div>
                `;
              }).join('') || '<div class="kanban-empty">-</div>'}
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function bindPipeline(container) {
    container.querySelector('#btn-goto-recommend')?.addEventListener('click', () => { state.insTab = 'recommend'; renderInstructors(container); });
    container.querySelectorAll('[data-advance]').forEach((b) => b.addEventListener('click', () => {
      Ext.advanceRecruitment(b.dataset.advance, b.dataset.next);
      showToast(`섭외 단계가 「${b.dataset.next}」(으)로 변경되었습니다.`, 'success');
    }));
    container.querySelectorAll('[data-cancel-rct]').forEach((b) => b.addEventListener('click', () => {
      if (!confirm('이 섭외 건을 취소하시겠습니까?')) return;
      Ext.cancelRecruitment(b.dataset.cancelRct);
    }));
    container.querySelectorAll('[data-view-letter]').forEach((b) => b.addEventListener('click', () => {
      const r = db().recruitments.find((x) => x.id === b.dataset.viewLetter);
      window.AI360App.openModal(`<div class="modal-header"><h3>섭외 요청문</h3><button class="modal-close-btn" data-close-modal>✕</button></div>
        <div class="modal-body"><pre class="letter-pre">${esc(r.message)}</pre></div>`, 'modal-lg');
    }));
    container.querySelectorAll('[data-eval-rct]').forEach((b) => b.addEventListener('click', () => openEvalModal(b.dataset.evalRct)));
  }

  function openEvalModal(rctId) {
    const r = db().recruitments.find((x) => x.id === rctId);
    const ins = Ext.getInstructorById(r.instructorId);
    const sel = (id) => `<select id="${id}" class="form-select">${[5, 4, 3, 2, 1].map((v) => `<option>${v}</option>`).join('')}</select>`;
    const modal = window.AI360App.openModal(`
      <div class="modal-header"><h3>⭐ 강의 후 강사 평가 — ${esc(ins.name)}</h3><button class="modal-close-btn" data-close-modal>✕</button></div>
      <div class="modal-body">
        <div class="form-grid-3 mb-10">
          <label><span class="form-label">강의 준비도</span>${sel('ev-prep')}</label>
          <label><span class="form-label">전달력</span>${sel('ev-delivery')}</label>
          <label><span class="form-label">시간 준수·협조</span>${sel('ev-punctual')}</label>
        </div>
        <label class="toggle-inline mb-10"><input type="checkbox" id="ev-rehire" checked> <span>재초빙 의향 있음</span></label>
        <label><span class="form-label">담당자 메모</span><textarea id="ev-note" rows="3" class="form-textarea" placeholder="예: 실습 준비 철저, 다음 기수 재초빙 희망"></textarea></label>
        <p class="text-muted mt-6">평가는 강사풀에 누적되어 다음 AI 추천 시 「재초빙 신뢰」 점수 근거로 사용됩니다.</p>
      </div>
      <div class="modal-footer-bar"><button class="btn btn-primary" id="ev-save">평가 저장</button></div>
    `);
    modal.querySelector('#ev-save').addEventListener('click', () => {
      Ext.addInstructorEvaluation(ins.id, {
        courseId: r.courseId,
        prep: Number(modal.querySelector('#ev-prep').value),
        delivery: Number(modal.querySelector('#ev-delivery').value),
        punctual: Number(modal.querySelector('#ev-punctual').value),
        rehire: modal.querySelector('#ev-rehire').checked,
        note: modal.querySelector('#ev-note').value
      });
      Ext.advanceRecruitment(r.id, '평가 완료');
      window.AI360App.closeModal();
      showToast('강사 평가가 저장되어 강사풀에 누적되었습니다.', 'success');
    });
  }

  function poolTabHTML() {
    const pool = db().instructors || [];
    return `
      <div class="card-header">
        <div>
          <h3>강사풀 DB · 강의 이력 · 평가 누적</h3>
          <p class="text-muted">본 기관 출강 이력과 수강생 만족도(S2 강사 전문성)·담당자 평가가 자동 누적됩니다. 「범정부 공유풀」은 타 기관 평가를 공유받는 확장 모델(가정)입니다.</p>
        </div>
        <div class="btn-row">
          <button class="btn btn-outline" id="btn-dl-pool">📥 강사풀 엑셀</button>
          <button class="btn btn-primary" id="btn-add-ins">+ 강사 등록</button>
        </div>
      </div>
      <div class="table-wrap" style="max-height:520px;overflow:auto">
        <table class="data-table">
          <thead><tr><th>강사</th><th>소속 / 직함</th><th>강의 분야</th><th>본 기관 출강</th><th>강사 만족도(S2)</th><th>담당자 평가</th><th>재초빙</th><th>공유 평가</th><th>강사료</th><th></th></tr></thead>
          <tbody>
            ${pool.map((ins) => {
              const st = Ext.getInstructorStats(ins);
              return `<tr>
                <td><strong>${esc(ins.name)}</strong>${ins.sharedPool ? ' <span class="shared-tag">공유</span>' : ''}</td>
                <td>${esc(ins.org)}<br><small class="text-muted">${esc(ins.title)}</small></td>
                <td>${ins.topics.map((t) => `<span class="topic-chip-xs">${esc(t)}</span>`).join(' ')}</td>
                <td class="text-center">${st.courses.length}회</td>
                <td class="text-center">${st.satCount ? st.s2Avg.toFixed(2) : '-'}</td>
                <td class="text-center">${st.evalAvg ? st.evalAvg.toFixed(2) : '-'}</td>
                <td class="text-center">${st.rehireRate === null ? '-' : Math.round(st.rehireRate * 100) + '%'}</td>
                <td class="text-center">${ins.external ? `${ins.external.rating.toFixed(2)} <small>(${ins.external.orgs}기관)</small>` : '-'}</td>
                <td class="text-center">${esc(ins.feeGrade)}</td>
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
    container.querySelector('#btn-dl-pool')?.addEventListener('click', () => {
      const rows = [['강사ID', '성명', '소속', '직함', '강의분야', '강의방식', '지역', '강사료등급', '본기관출강', '강사만족도S2', '담당자평가', '재초빙의향', '공유평가']];
      db().instructors.forEach((ins) => {
        const st = Ext.getInstructorStats(ins);
        rows.push([ins.id, ins.name, ins.org, ins.title, ins.topics.join(', '), ins.style, ins.region, ins.feeGrade, st.courses.length, st.s2Avg || '', st.evalAvg || '', st.rehireRate === null ? '' : Math.round(st.rehireRate * 100) + '%', ins.external ? ins.external.rating : '']);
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
            <label><span class="form-label">강사료 등급</span><select id="ni-fee" class="form-select"><option>A</option><option selected>B</option><option>C</option></select></label>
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
          feeGrade: modal.querySelector('#ni-fee').value,
          topics: [...modal.querySelectorAll('.ni-topic:checked')].map((x) => x.value),
          career: modal.querySelector('#ni-career').value.trim()
        });
        window.AI360App.closeModal();
        showToast(`${name} 강사가 강사풀에 등록되었습니다.`, 'success');
      });
    });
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
        ${st.courses.length ? `<ul>${st.courses.map((c) => `<li>${esc(c.date)} 「${esc(c.title)}」 — ${esc(c.status)}</li>`).join('')}</ul>` : '<p class="text-muted">본 기관 출강 이력 없음</p>'}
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
      topOrg: orgScores[0] || null,
      lowOrg: orgScores[orgScores.length - 1] || null,
      weakDomain,
      esaram: { transferredCount: Object.keys(d.esaram.transferred).length, pendingCount: pending },
      recruitInProgress: d.recruitments.filter((r) => !['강의 완료', '평가 완료'].includes(r.stage)).length,
      savedHoursPerCourse: 6,
      savedHoursNote: '과정당 명단 취합·서명부·만족도 수기 집계·보고서 작성 등 약 6시간 절감 가정(추정치)'
    };
  }

  function renderAIReport(container) {
    container.innerHTML = `
      <div class="page-head">
        <div>
          <span class="section-eyebrow">보고 체계 자동화 · AI</span>
          <h1 class="page-title">AI 보고 비서 — 기관장 보고 초안</h1>
          <p class="page-desc">플랫폼에 쌓인 교육·진단·만족도·e사람 전송 실적을 근거로 AI가 <strong>1페이지 보고 초안</strong>을 작성합니다. 담당자는 검토·수정 후 A4로 인쇄하거나 PDF로 저장하면 됩니다.</p>
        </div>
        <div class="head-actions">${aiModeChip()}</div>
      </div>
      <div class="card mb-16">
        <div class="card-header">
          <div class="btn-row">
            ${Object.entries(PERIODS).map(([k, v]) => `<button class="filter-pill ${state.reportPeriod === k ? 'active' : ''}" data-rp="${k}">${esc(v.label)}</button>`).join('')}
          </div>
          <button id="btn-run-exec" class="btn btn-primary btn-lg">🤖 기관장 보고 초안 생성</button>
        </div>
        <div class="grid-2-cols">
          <div>
            <div class="sub-heading">AI 생성 결과</div>
            <div id="exec-ai-mount">${state.reportAI ? AI.resultPanelHTML(state.reportAI) : '<div class="empty-hint">기간을 선택하고 [기관장 보고 초안 생성]을 누르세요.</div>'}</div>
          </div>
          <div>
            <div class="flex-between mb-6">
              <div class="sub-heading mb-0">담당자 검토 · 수정</div>
              <div class="btn-row">
                <button class="btn btn-sm btn-outline" id="btn-exec-print">🖨️ A4 인쇄</button>
                <button class="btn btn-sm btn-primary" id="btn-exec-pdf">⬇ PDF 저장</button>
              </div>
            </div>
            <textarea id="exec-edit" rows="24" class="form-textarea">${esc(state.reportAI ? state.reportAI.text : '')}</textarea>
            <p class="text-muted mt-6">※ AI 초안은 반드시 담당자가 사실관계를 확인한 뒤 보고하십시오. (근거 데이터는 왼쪽 패널에서 확인)</p>
          </div>
        </div>
      </div>
    `;
    bindCommon(container);
    container.querySelectorAll('[data-rp]').forEach((b) => b.addEventListener('click', () => { state.reportPeriod = b.dataset.rp; renderAIReport(container); }));
    container.querySelector('#btn-run-exec').addEventListener('click', async () => {
      const mount = container.querySelector('#exec-ai-mount');
      state.reportAI = await AI.runInto(mount, 'exec_brief', buildExecContext(state.reportPeriod));
      container.querySelector('#exec-edit').value = state.reportAI.text;
    });
    const sheet = () => {
      const txt = container.querySelector('#exec-edit').value || '';
      const lines = txt.split('\n');
      const title = lines[0] || 'AI 역량강화 교육 추진 현황 보고';
      return `
        <div class="official-doc-sheet">
          <div class="doc-sample-watermark">[시연용 샘플 · AI 초안 기반 · 가상 수치]</div>
          <div class="doc-header-org">산 업 통 상 부</div>
          <div class="doc-sub-meta"><span>작성: 정보관리담당관</span><span>작성일: ${esc(Store.nowStr().slice(0, 10))}</span></div>
          <h1 class="doc-main-title">${esc(title)}</h1>
          <div class="ai-doc-body">${AI.renderText(lines.slice(1).join('\n'))}</div>
        </div>`;
    };
    container.querySelector('#btn-exec-print').addEventListener('click', () => window.AI360App.printA4Document(sheet()));
    container.querySelector('#btn-exec-pdf').addEventListener('click', () => window.AI360App.downloadHTMLAsPDF(sheet(), `AI360_기관장보고_${PERIODS[state.reportPeriod].label}.pdf`));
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
          <span class="section-eyebrow">행정망 연계 · 확산</span>
          <h1 class="page-title">e사람 연계 — 상시학습 이수실적 자동 반영</h1>
          <p class="page-desc">AI 360의 <strong>QR 출석 인증 수료 실적</strong>을 e사람 상시학습(연 ${Ext.ANNUAL_TARGET_HOURS}시간)에 자동 전송하고, e사람 인사정보로 대상자 명단을 동기화하는 연계 구조입니다. <span class="warn-chip">현재는 모의 API</span></p>
        </div>
      </div>

      <div class="kpi-grid kpi-grid-4 mb-16">
        <div class="kpi-card"><div class="kpi-label">상시학습 연간 기준</div><div class="kpi-value">${Ext.ANNUAL_TARGET_HOURS}<small>시간</small></div><div class="kpi-sub">기관별 설정 가능</div></div>
        <div class="kpi-card"><div class="kpi-label">직원 평균 이수시간</div><div class="kpi-value">${agg.avg}<small>시간</small></div><div class="kpi-sub">AI 360 + e사람 기타 실적</div></div>
        <div class="kpi-card"><div class="kpi-label">연간 기준 달성자</div><div class="kpi-value">${agg.rate}<small>%</small></div><div class="kpi-sub">${agg.achieved.toLocaleString()}명 / ${d.employees.length.toLocaleString()}명</div></div>
        <div class="kpi-card highlight"><div class="kpi-label">e사람 미전송 실적</div><div class="kpi-value">${pending.length}<small>건</small></div><div class="kpi-sub">${pendingHours}시간 · 수기 입력 대기분</div></div>
      </div>

      <div class="grid-2-cols mb-16">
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
        <div class="card">
          <h3 class="mb-8">상시학습 이수시간 분포 (전 직원)</h3>
          <div class="hbar-list">
            ${[['40시간 미만', 0], ['40~60시간', 1], ['60~80시간', 2], ['80시간 이상(달성)', 3]].map(([l, i]) => `
              <div class="hbar-row"><span class="hbar-label">${l}</span><span class="hbar-track"><span class="hbar-fill ${i === 3 ? 'ok' : ''}" style="width:${(agg.buckets[i] / maxB) * 100}%"></span></span><span class="hbar-val">${agg.buckets[i].toLocaleString()}명</span></div>
            `).join('')}
          </div>
          <p class="text-muted mt-8">※ e사람 기타 실적(사이버교육 등)은 시연용 가상 수치입니다.</p>
        </div>
      </div>

      <div class="card mb-16">
        <div class="card-header">
          <div>
            <h3>이수실적 전송 대기 (${pending.length}건)</h3>
            <p class="text-muted">수료가 확정되었지만 아직 e사람에 반영되지 않은 실적입니다. 실제 운영 시에는 수료 확정과 동시에 자동 전송됩니다.</p>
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
          <p class="text-muted mt-8">※ 실제 e사람 API는 정식 연계 협의 시 확정하며, 본 화면은 연계 구조 검증용 모의 구현입니다.</p>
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
    `;
    container.querySelector('#btn-esaram-sync').addEventListener('click', () => {
      const r = Ext.syncEmployeesFromEsaram();
      showToast(`e사람 인사정보 ${r.count.toLocaleString()}명 동기화 완료 (모의)`, 'success');
    });
    container.querySelector('#btn-esaram-send')?.addEventListener('click', () => {
      const r = Ext.transferToEsaram(pending.map((c) => c.id));
      showToast(`수료 실적 ${r.count}건 · ${r.hours}시간이 e사람 상시학습에 반영되었습니다 (모의).`, 'success');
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

  function renderAISettings(container) {
    const cfg = AI.getConfig();
    const logs = (db().ai_logs || []).slice(0, 15);
    container.innerHTML = `
      <div class="page-head">
        <div>
          <span class="section-eyebrow">모델 비종속 구조</span>
          <h1 class="page-title">AI 모델 연결 설정</h1>
          <p class="page-desc">OpenAI 호환 규격(<code>/v1/chat/completions</code>) 하나로 Gemma · EXAONE · GPT-OSS · HyperCLOVA X · Solar 등 어떤 모델이든 <strong>주소와 모델명만 바꿔</strong> 교체합니다. 연결이 없거나 실패하면 내장 엔진이 자동으로 대신 생성하므로 서비스가 멈추지 않습니다.</p>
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
          </div>
          <div id="ai-test-result" class="mt-8"></div>
        </div>
        <div class="card">
          <h3 class="mb-8">로컬 모델 연결 방법 (Ollama 예시)</h3>
          <ol class="ai-bullets">
            <li><a href="https://ollama.com" target="_blank" rel="noopener">ollama.com</a>에서 Ollama 설치</li>
            <li>명령 프롬프트: <code>ollama pull gemma3:4b</code> / <code>ollama pull exaone3.5:7.8b</code></li>
            <li>브라우저 접근 허용: <code>setx OLLAMA_ORIGINS "*"</code> 실행 후 Ollama 재시작</li>
            <li>위에서 「Gemma 3 (Ollama 로컬)」 선택 → 저장 → 연결 테스트</li>
          </ol>
          <div class="info-Banner mt-8">🔐 개인정보 보호: AI에는 성명·사번·연락처를 보내지 않고 직급·소속·점수만 전달합니다. 모든 생성 결과에는 전달한 근거 데이터가 함께 표시됩니다.</div>
        </div>
      </div>

      <div class="card mb-16">
        <div class="card-header">
          <div>
            <h3>모델 비교 실행 — 이식성 검증</h3>
            <p class="text-muted">같은 근거 데이터(「${esc((db().courses.find((c) => c.id === 'CRS-002') || {}).title || '')}」 만족도 의견 요약)를 두 모델에 동시에 보내 결과를 비교합니다.</p>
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
    presetSel.addEventListener('change', () => {
      const p = AI.PRESETS.find((x) => x.id === presetSel.value);
      container.querySelector('#ai-base').value = p.baseUrl;
      container.querySelector('#ai-model').value = p.model;
      container.querySelector('#ai-preset-note').textContent = p.note;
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
   * [교육 워크스페이스 연동] 만족도 자유의견 AI 요약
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

  function satisfactionPanelHTML(summary) {
    const cached = state.satAI[summary.course.id];
    return `
      <div class="ai-inline-box mb-16">
        <div class="flex-between mb-8">
          <div><strong>🤖 AI 자유의견 요약</strong> <span class="text-muted">— 자유의견 ${summary.satList.filter((s) => s.comment).length}건을 잘된 점·개선 요청·조치 제안으로 정리</span></div>
          <button class="btn btn-sm btn-primary" id="btn-ai-sat-summary">${cached ? '다시 요약' : 'AI 요약 실행'}</button>
        </div>
        <div id="ai-sat-mount">${cached ? AI.resultPanelHTML(cached) : ''}</div>
      </div>
    `;
  }

  function bindSatisfactionPanel(container, summary) {
    container.querySelector('#btn-ai-sat-summary')?.addEventListener('click', async () => {
      const mount = container.querySelector('#ai-sat-mount');
      state.satAI[summary.course.id] = await AI.runInto(mount, 'satisfaction_summary', satisfactionContext(summary));
    });
  }

  /* =========================================================================
   * [교육 워크스페이스 연동] 결과보고서 AI 초안
   * ========================================================================= */
  async function draftReport(container, summary) {
    const btn = container.querySelector('#btn-ai-report-draft');
    if (btn) { btn.disabled = true; btn.textContent = '🤖 AI 초안 작성 중…'; }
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
          <p class="page-desc">나의 역량 진단 결과를 AI가 해석하고, 지금 신청할 수 있는 과정으로 <strong>3단계 맞춤 학습경로</strong>와 상시학습 ${ls.target}시간 달성 계획을 제시합니다.</p>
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
    renderAdminAIMenu,
    renderStudentCoach,
    injectStudentCoachBanner,
    satisfactionPanelHTML,
    bindSatisfactionPanel,
    draftReport,
    buildExecContext,
    satisfactionContext
  };
})();
