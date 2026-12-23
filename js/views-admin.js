(function () {
  'use strict';

  /* =========================================================================
   * 집합교육 개설 목록 엑셀 다운로드
   * ========================================================================= */
  function exportAdminCoursesToExcel() {
    const db = Store.getDB();
    const headers = [
      '연번', '과정코드', '과정명', 'AI 핵심주제', '필수여부', '진행상태',
      '교육일시', '교육시간(h)', '교육장소', '초빙강사', '대상직급', '대상기관',
      '정원', '신청인원', '신청률(%)', '출석수료인원', '수료율(%)', '만족도응답수', '평균만족도'
    ];
    const aoa = [headers];
    db.courses.forEach((c, idx) => {
      const summary = Store.getCourseSummary(c.id);
      aoa.push([
        idx + 1,
        c.code,
        c.title,
        c.topic,
        c.required ? '필수' : '선택',
        c.status,
        `${c.date} ${c.startTime}~${c.endTime}`,
        c.hours,
        c.place,
        `${c.instructorName} (${c.instructorOrg || '-'})`,
        (c.targetRanks || []).join(', '),
        (c.targetOrgs || []).join(', '),
        c.capacity,
        summary.enrollList.length,
        summary.enrollRateOfCap + '%',
        summary.completeList.length,
        summary.completionRate + '%',
        summary.satList.length,
        summary.satOverallAvg || '-'
      ]);
    });
    downloadExcel(`AI360_개설_집합교육목록_${new Date().toISOString().slice(0, 10)}.xlsx`, '개설교육목록', aoa);
    showToast(`개설 집합교육 ${db.courses.length}개 과정 목록이 엑셀로 다운로드되었습니다.`, 'success');
  }

  const {
    esc,
    calcDurationHours,
    renderQRSVG,
    downloadQRPng,
    downloadExcel,
    createSamplePhotoDataURL,
    copyText,
    showToast
  } = window.AI360Utils;
  const { TOPICS, COURSE_STATUS_ORDER, ASSESSMENT_ITEMS, formatTargetSummary } = window.AI360Seed;
  const Store = window.AI360Store;
  const Charts = window.AI360Charts;

  // 대시보드 드릴다운 상태 (전체 -> 기관 -> 실국 -> 부서)
  let adminDrill = { org: null, bureau: null, dept: null };
  let adminCourseFilter = 'ALL';
  let rankMetric = 'score'; // (v5) 직급별 비교 지표
  let eduCourseSel = null;   // 교육관리 대시보드 과정 선택 (null = 전체)
  let eduMetric = 'completed'; // 조직 계층별 지표: completed | rate
  let activeWorkspaceTab = 'qr'; // 'qr' | 'plan' | 'notice' | 'roster' | 'satisfaction' | 'report'
  let rosterSubTab = 'enrolled'; // 'enrolled' | 'unapplied' | 'completed' | 'absent'
  let accScrollTo = false;
  let wsMoreOpen = false;    // (v8) [더보기] 탭 줄 펼침
  let stageCfg = null; // v5: 교육관리 단계별 화면(신청받기·교육 당일·마무리) 설정
  let lastStageMenu = null;
  let lastEvidence = '';
  let keepReportText = () => {}; // 다른 화면으로 옮기기 전에 고치던 결과보고서 글을 저장
  const courseMenuId = () => (stageCfg ? stageCfg.menuId : 'admin-courses');

  // (v8) 교육 진행 — 4단계 중 현재 단계 화면
  function renderWork(container) {
    const s = Store.getSession();
    const F = window.AI360Flow;
    Store.autoAdvanceStatuses(false);
    let step = s.workStep;
    if (!step || !F.stepById(step)) {
      const c = Store.getDB().courses.find((x) => x.id === s.selectedCourseId);
      step = c ? F.stepOfStatus(c.status) : 'edu-plan';
    }
    if (step === 'edu-plan') {
      stageCfg = null;
      window.AI360AIViews.renderAdminAIMenu('edu-plan', container);
      return;
    }
    renderStage(step, container);
  }

  function renderStage(menuId, container) {
    stageCfg = window.AI360V5.STAGES[menuId];
    const s = Store.getSession();
    const allTabs = stageCfg.tabs.concat(stageCfg.more || []);
    if (lastStageMenu !== menuId) { wsMoreOpen = false; }
    if (s.wsTab) { // 예전 메뉴(만족도·교재 등)에서 넘어온 경우 해당 화면을 바로 연다
      if (allTabs.some((t) => t[0] === s.wsTab)) { activeWorkspaceTab = s.wsTab; wsMoreOpen = !stageCfg.tabs.some((t) => t[0] === s.wsTab); }
      s.wsTab = null;
    } else if (lastStageMenu !== menuId || !allTabs.some((t) => t[0] === activeWorkspaceTab)) {
      activeWorkspaceTab = stageCfg.tabs[0][0]; wsMoreOpen = false;
    }
    // 마무리 목록의 숫자(신청 · 출석수료 · 만족도)를 누르면 근거 화면, 뒤로가기로 원래 화면
    const evi = menuId === 'edu-report' ? (s.evidence || '') : '';
    if (evi !== lastEvidence) {
      if (evi) { activeWorkspaceTab = evi === 'satisfaction' ? 'satisfaction' : 'roster'; wsMoreOpen = true; if (evi !== 'satisfaction') rosterSubTab = evi; }
      else if (menuId === 'edu-report' && lastStageMenu === menuId) { activeWorkspaceTab = 'report'; wsMoreOpen = false; }
      lastEvidence = evi;
    }
    lastStageMenu = menuId;
    renderAdminCourses(container);
    window.AI360V5.prependFlowNav(container, menuId);
  }

  function renderAdminMenu(menuId, container) {
    switch (menuId) {
      case 'admin-courses':
        stageCfg = null;
        renderAdminCourses(container);
        break;
      case 'admin-work':
        renderWork(container);
        break;
      case 'admin-home':
      case 'admin-analysis':
      case 'admin-annual':
      case 'admin-settings':
        window.AI360FlowViews.render(menuId, container);
        break;
      case 'edu-demand':
      case 'edu-attend':
      case 'edu-satisfaction':
      case 'edu-report':
      case 'edu-materials':
        renderStage(menuId, container);
        break;
      case 'perf-annual':
      case 'list-courses':
      case 'list-completions':
        window.AI360V5.renderMenu(menuId, container);
        break;
      case 'admin-assessments':
      case 'admin-roster':
      case 'admin-managers':
      case 'admin-analytics':
        window.AI360AdminExtraViews.renderAdminExtraMenu(menuId, container);
        break;
      case 'admin-instructors':
      case 'edu-plan':
      case 'admin-esaram':
      case 'admin-ai-settings':
        window.AI360AIViews.renderAdminAIMenu(menuId, container);
        break;
      case 'admin-assistant':
      case 'admin-dashboard':
        window.AI360Ace.renderAce(container, menuId === 'admin-assistant');
        break;
      case 'admin-ai-report':
        renderAdminDashboard(container);
        setTimeout(() => container.querySelector('#ana-mount')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
        break;
      case 'admin-comp-status':
        window.AI360Dash.renderCompetencyDashboard(container);
        break;
      case 'admin-edu-status':
      default:
        renderAdminDashboard(container);
        break;
    }
  }

  /* =========================================================================
   * 1. 총괄 관리자 — 통합 대시보드 (전체 KPI + 조직 드릴다운 + 월별/주제별 현황)
   * ========================================================================= */
  function renderAdminDashboard(container) {
    const db = Store.getDB();
    const D = window.AI360Dash;
    const allCourses = db.courses.slice().sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    if (eduCourseSel) eduCourseSel = new Set([...eduCourseSel].filter((id) => db.courses.some((c) => c.id === id)));
    if (eduCourseSel && !eduCourseSel.size) eduCourseSel = null;
    const courses = eduCourseSel ? allCourses.filter((c) => eduCourseSel.has(c.id)) : allCourses;
    const cIds = new Set(courses.map((c) => c.id));
    const sums = courses.map((c) => Store.getCourseSummary(c.id));
    const sum = (f) => sums.reduce((a, s) => a + f(s), 0);
    const capacity = courses.reduce((a, c) => a + Number(c.capacity || 0), 0);
    const enrolled = sum((s) => s.enrollList.length);
    const attended = sum((s) => s.attendList.length);
    const completed = sum((s) => s.completeList.length);
    const sats = db.satisfaction_responses.filter((s) => cIds.has(s.courseId));
    const avgSat = sats.length ? (sats.reduce((a, s) => a + (s.scores.S1 + s.scores.S2 + s.scores.S3 + s.scores.S4 + s.scores.S5) / 5, 0) / sats.length).toFixed(2) : '-';
    const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
    const selLabel = eduCourseSel ? `선택 과정 ${courses.length}개 기준` : `전체 ${allCourses.length}개 과정 기준`;

    // 월별 수료 및 만족도 추이 (선택 과정)
    const months = ['03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];
    const monthlyItems = months.map((m) => {
      const mIds = new Set(courses.filter((c) => c.date.slice(5, 7) === m).map((c) => c.id));
      const mComp = db.completions.filter((cp) => mIds.has(cp.courseId)).length;
      const mSats = db.satisfaction_responses.filter((s) => mIds.has(s.courseId));
      const sAvg = mSats.length ? mSats.reduce((a, r) => a + (r.scores.S1 + r.scores.S2 + r.scores.S3 + r.scores.S4 + r.scores.S5) / 5, 0) / mSats.length : 0;
      return { month: `${Number(m)}월`, completions: mComp, avgSat: Math.round(sAvg * 100) / 100 };
    });

    // 할 일 요약
    const todoUnsent = db.courses.filter((c) => ['등록', '안내', '신청 중'].includes(c.status) && !c.noticeSent).length;
    const todoUnreported = db.courses.filter((c) => c.status === '만족도 조사').length;
    const unassignedMgrs = db.org_managers.filter((m) => !m.employeeId).length;

    // 조직 계층별 · 직급별 수료 (클릭 없이 전체)
    const U = D.units(); const calc = D.eduCalc(cIds);
    const whole = calc(U.all);
    const EM = {
      completed: { label: '수료 인원', unit: '명', color: '#2563eb' },
      rate: { label: '수료율', unit: '%', color: '#0d9488', max: 100, avg: whole.rate, avgLabel: '전체' }
    };
    const em = EM[eduMetric] ? eduMetric : 'completed';

    container.innerHTML = `
      <div class="page-head">
        <div>
          <span class="section-eyebrow">업무비서 2 · AI</span>
          <h1 class="page-title">AI 분석가</h1>
          <p class="page-desc">신청 → 출석 → 수료 → 만족도를 실시간 집계하고, 묻는 대로 분석 · 보고서까지 <span class="badge-subtle">${esc(selLabel)}</span></p>
        </div>
        <div class="head-actions">
          <button id="btn-dash-new-course" class="btn btn-primary">+ 신규 집합교육 등록</button>
          <button class="btn btn-outline" data-admin-go="admin-analytics">📄 기관장 1페이지 보고서</button>
          <button id="btn-dash-download" class="btn btn-accent">📥 대시보드 다운로드</button>
        </div>
      </div>

      <div class="todo-strip">
        <span class="todo-strip-label">⚡ 다음 할 일:</span>
        <button class="todo-pill warn" data-jump-course-filter="등록">안내 미발송 교육 <strong>${todoUnsent}건</strong></button>
        <button class="todo-pill primary" data-jump-course-filter="교육 당일(출석 인증)">당일 출석 인증 중 <strong>${db.courses.filter((c) => c.status === '교육 당일(출석 인증)').length}건</strong></button>
        <button class="todo-pill warn" data-jump-course-filter="만족도 조사">결과보고 미작성 <strong>${todoUnreported}건</strong></button>
        ${unassignedMgrs > 0 ? `<button class="todo-pill danger" data-admin-go="admin-managers">담당자 미지정 단위 <strong>${unassignedMgrs}곳</strong></button>` : `<span class="todo-pill ok">조직 담당자 전 단위 지정 완료</span>`}
      </div>

      <!-- 핵심 지표 5종 (업무 순서) -->
      <div class="kpi-grid kpi-grid-5">
        <div class="kpi-card kcp">
          <div class="kpi-label">개설 집합교육 과정 <button type="button" class="kcp-toggle" aria-expanded="false" title="과정 선택">▾</button></div>
          <div class="kpi-value">${courses.length}개</div>
          <div class="kpi-sub">${eduCourseSel ? `전체 ${allCourses.length}개 중 선택` : `완료 ${allCourses.filter((c) => c.status === '결과보고 완료').length} · 진행/예정 ${allCourses.filter((c) => c.status !== '결과보고 완료').length}`}</div>
          <div class="kcp-panel" hidden>
            <div class="kcp-head"><strong>과정 선택</strong><span><button type="button" class="btn btn-xs btn-outline" data-kcp-all="1">전체</button> <button type="button" class="btn btn-xs btn-outline" data-kcp-all="0">해제</button></span></div>
            <div class="kcp-list">
              ${allCourses.map((c) => `<label class="kcp-item"><input type="checkbox" value="${esc(c.id)}" ${!eduCourseSel || eduCourseSel.has(c.id) ? 'checked' : ''}><span><small>${esc(c.date)}</small> ${esc(c.title)}</span></label>`).join('')}
            </div>
            <button type="button" class="btn btn-sm btn-primary btn-block" data-kcp-apply>적용</button>
          </div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">수요조사 현황</div>
          <div class="kpi-value">${enrolled.toLocaleString()}명</div>
          <div class="kpi-sub">정원 ${capacity.toLocaleString()}명 대비 ${pct(enrolled, capacity)}%</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">출석체크율</div>
          <div class="kpi-value">${pct(attended, enrolled)}%</div>
          <div class="kpi-sub">출석 ${attended.toLocaleString()} / 신청 ${enrolled.toLocaleString()}명</div>
        </div>
        <div class="kpi-card highlight">
          <div class="kpi-label">교육 수료 인원</div>
          <div class="kpi-value">${completed.toLocaleString()}명</div>
          <div class="kpi-sub">수료율 ${pct(completed, enrolled)}% · 실인원 ${whole.people.toLocaleString()}명</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">평균 만족도</div>
          <div class="kpi-value">${avgSat} <small>/ 5.0</small></div>
          <div class="kpi-sub">응답 ${sats.length.toLocaleString()}건</div>
        </div>
      </div>

      <div class="card mb-16 ana-card" id="ana-mount"></div>

      <!-- 10대 주제별 교육 운영 현황 -->
      <div class="card mb-16">
        <div class="card-header">
          <h3>주제별 과정 운영 현황</h3>
          <button class="btn btn-xs btn-outline" data-admin-go="admin-courses">집합교육 관리</button>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>교육 주제</th>
                <th>개설 과정 수</th>
                <th>총 정원</th>
                <th>신청 인원</th>
                <th>수료 인원 (수료율)</th>
                <th>평균 만족도</th>
              </tr>
            </thead>
            <tbody>
              ${TOPICS.map((topic) => {
                const tCourses = courses.filter((c) => c.topic === topic);
                if (!tCourses.length) return '';
                const tIds = new Set(tCourses.map((c) => c.id));
                const cap = tCourses.reduce((a, c) => a + c.capacity, 0);
                const enr = db.enrollments.filter((e) => e.status === 'active' && tIds.has(e.courseId)).length;
                const cmp = db.completions.filter((c) => tIds.has(c.courseId)).length;
                const tS = db.satisfaction_responses.filter((s) => tIds.has(s.courseId));
                const sAvg = tS.length ? (tS.reduce((a, r) => a + (r.scores.S1 + r.scores.S2 + r.scores.S3 + r.scores.S4 + r.scores.S5) / 5, 0) / tS.length).toFixed(2) + '점' : '-';
                return `
                  <tr class="topic-row-clickable" data-drill-topic="${esc(topic)}">
                    <td><span class="topic-chip">${esc(topic)}</span></td>
                    <td><strong class="kpi-num-link">${tCourses.length}개</strong></td>
                    <td>${cap}명</td>
                    <td>${enr}명</td>
                    <td><strong>${cmp}명</strong> ${enr > 0 ? `(${((cmp / enr) * 100).toFixed(1)}%)` : ''}</td>
                    <td>${sAvg}</td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <!-- 교육 수료현황(by소속) -->
      <div class="card mb-16">
        <div class="card-header">
          <div><h3>교육 수료현황(by소속)</h3><small class="text-muted">전체 기관 ${whole.completed.toLocaleString()}명 (연인원) · 점 위에 올리면 상세</small></div>
          <div class="drill-crumbs-inline">
            ${Object.entries(EM).map(([k, v]) => `<button class="crumb-btn ${k === em ? 'active' : ''}" data-edu-metric="${k}">${v.label}</button>`).join('')}
            <button class="btn btn-xs btn-accent" data-edu-xlsx>📥 엑셀 원시데이터</button>
          </div>
        </div>
        ${D.hierarchyHTML(U, calc, em, EM[em])}
      </div>

      <div class="card mb-16">
        <div class="card-header">
          <div><h3>교육 수료현황(by직급)</h3><small class="text-muted">직급 탭을 고르면 소속기관 · 실·국 · 부서별 수료 인원(막대)과 수료율(선)</small></div>
        </div>
        ${D.rankGroupHTML(U, calc)}
      </div>

      <div class="card mb-16">
        <div class="card-header">
          <h3>월별 수료 인원 및 만족도 추이</h3>
          <span class="badge-subtle">2026년 3월 ~ 12월</span>
        </div>
        <div class="chart-box">
          ${Charts.renderMonthlyTrendSVG(monthlyItems)}
        </div>
      </div>

    `;

    // 과정 선택 (▾)
    const kcpBtn = container.querySelector('.kcp-toggle');
    const kcpPanel = container.querySelector('.kcp-panel');
    kcpBtn?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const open = kcpBtn.getAttribute('aria-expanded') !== 'true';
      kcpBtn.setAttribute('aria-expanded', String(open));
      kcpPanel.hidden = !open;
    });
    kcpPanel?.addEventListener('click', (ev) => ev.stopPropagation());
    container.querySelectorAll('[data-kcp-all]').forEach((b) => b.addEventListener('click', () => {
      kcpPanel.querySelectorAll('input[type=checkbox]').forEach((cb) => { cb.checked = b.dataset.kcpAll === '1'; });
    }));
    container.querySelector('[data-kcp-apply]')?.addEventListener('click', () => {
      const ids = [...kcpPanel.querySelectorAll('input[type=checkbox]:checked')].map((cb) => cb.value);
      if (!ids.length) { showToast('과정을 1개 이상 선택하세요.', 'warn'); return; }
      eduCourseSel = ids.length === allCourses.length ? null : new Set(ids);
      renderAdminDashboard(container);
    });
    container.querySelectorAll('[data-edu-metric]').forEach((b) => b.addEventListener('click', () => { eduMetric = b.dataset.eduMetric; renderAdminDashboard(container); }));
    container.querySelector('[data-edu-xlsx]')?.addEventListener('click', () => D.exportEdu(cIds));
    container.querySelectorAll('[data-rg-xlsx]').forEach((b) => b.addEventListener('click', () => D.exportRankGroup(cIds, b.dataset.rgXlsx)));
    D.bindTabs(container);
    if (window.AI360Ace) window.AI360Ace.mountAnalyst(container.querySelector('#ana-mount'), { courseIds: cIds, label: selLabel });

    container.querySelector('#btn-dash-new-course')?.addEventListener('click', () => {
      openCourseRegisterModal();
    });
    container.querySelector('#btn-dash-download')?.addEventListener('click', () => {
      window.AI360App.openReportDownloadModal('dashboard');
    });
    // 집계 숫자 클릭 시 해당 출처 데이터 화면으로 이동
    container.querySelectorAll('.kpi-num-link[data-drill-target]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        Store.setActiveMenu(el.dataset.drillTarget);
      });
    });

    // 10대 주제별 행 클릭 시 해당 주제 과정으로 이동
    container.querySelectorAll('.topic-row-clickable').forEach((tr) => {
      tr.addEventListener('click', () => {
        const topic = tr.dataset.drillTopic;
        const matched = Store.getDB().courses.find((c) => c.topic === topic);
        Store.setActiveMenu(matched ? window.AI360V5.stageMenuForCourse(matched) : 'list-courses', matched ? { selectedCourseId: matched.id } : {});
      });
    });

    container.querySelectorAll('[data-admin-go]').forEach((b) => {
      b.addEventListener('click', () => Store.setActiveMenu(b.dataset.adminGo));
    });
    container.querySelectorAll('[data-jump-course-filter]').forEach((b) => {
      b.addEventListener('click', () => {
        adminCourseFilter = b.dataset.jumpCourseFilter;
        const firstMatch = Store.getDB().courses.find((c) => c.status === adminCourseFilter);
        Store.setActiveMenu(firstMatch ? window.AI360V5.stageMenuForCourse(firstMatch) : 'list-courses', firstMatch ? { selectedCourseId: firstMatch.id } : {});
      });
    });
    container.querySelectorAll('[data-drill-key]').forEach((bar) => {
      bar.addEventListener('click', () => {
        const [kind, val] = bar.dataset.drillKey.split(':');
        if (kind === 'emp') {
          if (window.AI360App && window.AI360App.openEmployeeDetailModal) window.AI360App.openEmployeeDetailModal(val);
          return;
        }
        if (kind === 'org') adminDrill = { org: val, bureau: null, dept: null };
        else if (kind === 'bureau') adminDrill = { org: adminDrill.org, bureau: val, dept: null };
        else if (kind === 'dept') adminDrill = { org: adminDrill.org, bureau: adminDrill.bureau, dept: val };
        renderAdminDashboard(container);
      });
    });
    container.querySelectorAll('[data-adm-crumb]').forEach((b) => {
      b.addEventListener('click', () => {
        const k = b.dataset.admCrumb;
        if (k === 'all') adminDrill = { org: null, bureau: null, dept: null };
        else if (k === 'org') adminDrill = { org: adminDrill.org, bureau: null, dept: null };
        else if (k === 'bureau') adminDrill = { org: adminDrill.org, bureau: adminDrill.bureau, dept: null };
        renderAdminDashboard(container);
      });
    });
    container.querySelectorAll('[data-rank-metric]').forEach((b) => {
      b.addEventListener('click', () => {
        rankMetric = b.dataset.rankMetric;
        renderAdminDashboard(container);
      });
    });
  }

  /* =========================================================================
   * 2. 총괄 관리자 — 집합교육 전주기 자동화 관리 (Section 3 핵심!)
   * ========================================================================= */
  function rerenderCourses(container) {
    renderAdminCourses(container);
    if (stageCfg) window.AI360V5.prependFlowNav(container, stageCfg.menuId);
  }

  function renderAdminCourses(container) {
    const db = Store.getDB();
    const session = Store.getSession();

    const focus = stageCfg && stageCfg.focus;
    const L = Store.statusLabel;
    // v5.2: 단계 화면은 해당 단계 상태의 과정만 표시 (상태 단어 = 업무 흐름 단어)
    const pool = focus ? db.courses.filter((c) => focus.includes(c.status)) : db.courses;
    const pillLabels = focus ? [...new Set(focus.map(L))] : ['신청 중', '교육 당일', '마무리 중', '완료'];
    if (adminCourseFilter !== 'ALL' && !pillLabels.includes(adminCourseFilter)) adminCourseFilter = 'ALL';
    const filteredCourses = pool.filter((c) => adminCourseFilter === 'ALL' || L(c.status) === adminCourseFilter)
      .slice().sort((a, b) => a.date.localeCompare(b.date));

    let selectedId = session.selectedCourseId;
    if (!filteredCourses.some((c) => c.id === selectedId)) {
      const firstOpen = filteredCourses.find((c) => c.status !== '결과보고 완료') || filteredCourses[0];
      selectedId = firstOpen ? firstOpen.id : (db.courses[0]?.id || null);
      if (selectedId && filteredCourses.length) session.selectedCourseId = selectedId;
    }

    const summary = selectedId ? Store.getCourseSummary(selectedId) : null;
    // 마무리 단계 목록에는 교육별 신청 · 출석수료 · 만족도를 함께 표시
    const showStats = !!stageCfg && stageCfg.menuId === 'edu-report';
    const on = (c, k) => c.id === selectedId && (activeWorkspaceTab === 'satisfaction' ? k === 'satisfaction' : activeWorkspaceTab === 'roster' && rosterSubTab === k);
    const statCells = (c) => {
      const x = c.id === selectedId && summary ? summary : Store.getCourseSummary(c.id);
      const cell = (k, label, val, tip) => `<button type="button" class="cs-stat ${on(c, k) ? 'on' : ''}" data-evidence="${k}" data-cid="${esc(c.id)}" title="${tip}" aria-label="${esc(c.title)} ${label} ${val} — ${tip}"><small>${label}</small><b>${val}</b></button>`;
      return `<span class="cs-stats">${cell('enrolled', '신청', `${x.enrollList.length}명`, '신청자 명단 보기')}${cell('completed', '출석·수료', `${x.completeList.length}명`, '출석·수료자 명단 보기')}${cell('satisfaction', '만족도', x.satList.length ? `${Number(x.satOverallAvg).toFixed(2)}점` : '-', '만족도 응답 결과 보기')}</span>`;
    };

    container.innerHTML = `
      <div class="page-head">
        <div>
          <span class="section-eyebrow">${stageCfg ? esc(stageCfg.eyebrow) : '집합교육 운영'}</span>
          <h1 class="page-title">${stageCfg ? esc(stageCfg.title) : '교육과정 상세 (전체 단계)'}</h1>
          <p class="page-desc">${stageCfg ? stageCfg.desc : '등록부터 결과보고까지 한 화면에서'}</p>
        </div>
        <div class="head-actions">
          ${stageCfg ? '' : `<button id="btn-export-courses-excel" class="btn btn-outline btn-lg">📥 개설 교육 목록 엑셀 다운로드</button>
          <button id="btn-open-register-course" class="btn btn-primary btn-lg">+ 신규 집합교육 등록</button>`}
        </div>
      </div>

      <!-- 왼쪽 교육 목록 — 하나를 누르면 오른쪽에 상세 내용이 열림 (좁은 화면은 아래로) -->
      <div class="cs-split ${showStats ? 'has-stats' : ''}">
        <div class="card cs-list">
          <div class="cs-list-head">
            <span class="pane-title">교육 목록 (${filteredCourses.length}건)</span>
            <div class="status-filter-pills">
              <button class="filter-pill ${adminCourseFilter === 'ALL' ? 'active' : ''}" data-crs-filter="ALL">전체 (${pool.length})</button>
              ${pillLabels.map((lb) => {
                const cnt = pool.filter((c) => L(c.status) === lb).length;
                return `<button class="filter-pill ${adminCourseFilter === lb ? 'active' : ''}" data-crs-filter="${esc(lb)}">${esc(lb)} (${cnt})</button>`;
              }).join('')}
            </div>
          </div>
          <div class="cs-items">
          ${filteredCourses.map((c) => {
            const todo = Store.getCourseNextTodo(c);
            const picked = c.id === selectedId;
            const tags = `<span class="cs-tags"><span class="status-chip">${esc(L(c.status))}</span>${todo.text !== L(c.status) ? `<span class="todo-badge tone-${todo.tone}">${esc(todo.text)}</span>` : ''}</span>`;
            const pick = `data-select-course="${esc(c.id)}" ${picked ? 'aria-current="true"' : ''}`;
            // 마무리: 교육명을 누르면 결과보고서, 숫자를 누르면 그 숫자의 근거(명단 · 만족도 결과)
            if (showStats) return `
              <div class="cs-item ${picked ? 'on' : ''}">
                <button type="button" class="cs-pick" ${pick}><strong>${esc(c.title)}</strong><span class="cs-meta">📅 ${esc(c.date)} · 👤 ${esc(c.instructorName)}</span>${tags}</button>
                ${statCells(c)}
              </div>`;
            return `
              <button type="button" class="cs-item ${picked ? 'on' : ''}" ${pick}>
                <strong>${esc(c.title)}</strong>
                <span class="cs-meta">📅 ${esc(c.date)} ${esc(c.startTime)}~${esc(c.endTime)}</span>
                <span class="cs-meta">📍 ${esc(c.place)} · 👤 ${esc(c.instructorName)}</span>
                ${tags}
              </button>`;
          }).join('') || `<div class="empty-hint">이 단계에 해당하는 교육이 없습니다.${stageCfg && stageCfg.menuId === 'edu-demand' ? ' 「① 교육 만들기」에서 새 교육을 만드세요.' : ''}</div>`}
          </div>
        </div>
        <div class="cs-detail">
          ${summary && filteredCourses.length ? `<div class="card cs-detail-card"><h2 class="cs-title">${esc(summary.course.title)}</h2>${renderCourseWorkspaceHTML(summary, null, true)}</div>` : ''}
        </div>
      </div>
    `;

    if (accScrollTo) {
      const box = container.querySelector('.cs-detail');
      // 상세가 화면 위로 지나가 있거나(긴 보고서를 보던 중) 아래에 놓이는 좁은 화면이면 상세의 처음으로 이동
      if (box && (box.getBoundingClientRect().top < 70 || window.innerWidth <= 1180)) { box.scrollIntoView({ block: 'start' }); window.scrollBy(0, -80); }
      accScrollTo = false;
    }
    container.querySelector('#btn-export-courses-excel')?.addEventListener('click', exportAdminCoursesToExcel);
    container.querySelector('#btn-open-register-course')?.addEventListener('click', openCourseRegisterModal);

    container.querySelectorAll('[data-crs-filter]').forEach((b) => {
      b.addEventListener('click', () => {
        adminCourseFilter = b.dataset.crsFilter;
        rerenderCourses(container);
      });
    });

    container.querySelectorAll('[data-select-course]').forEach((el) => {
      el.addEventListener('click', () => {
        const id = el.dataset.selectCourse;
        if (id === selectedId && window.innerWidth > 1180 && !(showStats && activeWorkspaceTab !== 'report')) return;
        keepReportText();
        accScrollTo = true;
        Store.setActiveMenu(courseMenuId(), { selectedCourseId: id });
      });
    });

    container.querySelectorAll('[data-evidence]').forEach((el) => {
      el.addEventListener('click', () => {
        keepReportText();
        accScrollTo = true;
        Store.setActiveMenu('edu-report', { selectedCourseId: el.dataset.cid, evidence: el.dataset.evidence });
      });
    });

    keepReportText = () => {};
    if (summary && filteredCourses.some((c) => c.id === selectedId)) {
      bindWorkspaceEvents(container, summary);
    }
  }

  function renderCourseWorkspaceHTML(summary, stripHTML, compact) {
    const { course } = summary;
    const dbx = Store.getDB();
    const L = Store.statusLabel;
    const compIds = dbx.completions.filter((c) => c.courseId === course.id).map((c) => c.id);
    const esaramDone = course.status === '결과보고 완료' && compIds.length > 0 && compIds.every((id) => dbx.esaram && dbx.esaram.transferred[id]);
    // v5.2 상태 흐름 = 업무 흐름 단어 (교육계획 → 신청 중 → 신청 완료 → 출석체크 → 만족도 → 결과보고 → 상시학습)
    const LIFE = [['교육계획', null], ['신청 중', '신청 중'], ['신청 완료', '신청 마감'], ['출석체크', '교육 당일(출석 인증)'], ['만족도', '만족도 조사'], ['결과보고', '결과보고 완료'], ['상시학습', '__esaram']];
    const stepIdx = esaramDone ? 7 : LIFE.findIndex((x) => x[0] === L(course.status));

    return `
      <!-- 상단: 선택 과정 헤더 (+ 전체 화면에서만 상태 흐름) -->
      <div class="${compact ? 'acc-head' : 'card'} mb-16">
        ${compact ? `<div class="acc-head-row">
          <div class="btn-row">
            <span class="topic-chip">${esc(course.topic)}</span>
            ${course.required ? '<span class="req-badge">필수교육</span>' : '<span class="opt-badge">선택교육</span>'}
            <span class="text-muted">🎯 ${esc(formatTargetSummary(course))} · 정원 ${course.capacity}명</span>
          </div>
          <div class="ws-head-actions-row">
            ${stageCfg && stageCfg.menuId === 'edu-report' ? '' : `<div class="ws-quick-stats">
              <div><small>신청</small><strong>${summary.enrollList.length}명</strong></div>
              <div><small>출석·수료</small><strong>${summary.completeList.length}명</strong></div>
              <div><small>만족도</small><strong>${summary.satOverallAvg || '-'}점</strong></div>
            </div>`}
            <button id="btn-edit-course" class="btn btn-sm btn-outline" title="교육명 · 필수교육 여부 · 일자 · 시간 · 장소 · 정원 · 강사 수정">✏️ 정보 수정</button>
            <button id="btn-delete-course" class="btn btn-sm btn-danger-outline">🗑️ 과정 삭제</button>
          </div>
        </div>` : ''}
        ${compact ? '' : `<div class="ws-course-head">
          <div>
            <div class="btn-row mb-6">
              <span class="topic-chip">${esc(course.topic)}</span>
              ${course.required ? '<span class="req-badge">필수교육</span>' : '<span class="opt-badge">선택교육</span>'}
              <span class="todo-badge tone-${summary.nextTodo.tone}">다음 할 일: ${esc(summary.nextTodo.text)}</span>
            </div>
            <h2 class="ws-title">${esc(course.title)}</h2>
            <p class="ws-meta">
              📅 ${esc(course.date)} ${esc(course.startTime)}~${esc(course.endTime)} (<strong>${course.hours}시간</strong>) ·
              📍 ${esc(course.place)} ·
              👤 강사: ${esc(course.instructorName)} (${esc(course.instructorOrg)}) ·
              🎯 대상: ${esc(formatTargetSummary(course))} (정원 ${course.capacity}명)
            </p>
          </div>
          <div class="ws-head-actions-row">
            <div class="ws-quick-stats">
              <div><small>신청</small><strong>${summary.enrollList.length}명</strong><span>(${summary.enrollRateOfCap}%)</span></div>
              <div><small>출석·수료</small><strong>${summary.completeList.length}명</strong><span>(${summary.completionRate}%)</span></div>
              <div><small>만족도</small><strong>${summary.satOverallAvg || '-'}점</strong><span>(${summary.satList.length}명)</span></div>
            </div>
            <button id="btn-edit-course" class="btn btn-sm btn-outline" title="교육명 · 필수교육 여부 · 일자 · 시간 · 장소 · 정원 · 강사 수정">✏️ 정보 수정</button>
            <button id="btn-delete-course" class="btn btn-sm btn-danger-outline" title="등록된 교육 과정 및 연관 데이터를 안전하게 삭제합니다.">🗑️ 과정 삭제</button>
          </div>
        </div>

        <!-- 7단계 상태 흐름 바 (클릭하여 시연 단계 즉시 전환 가능) -->
        <div class="lifecycle-stepper">
          ${LIFE.map(([lb, st], idx) => `
            <button class="step-node ${idx < stepIdx ? 'done' : idx === stepIdx ? 'current' : ''}" ${st === '__esaram' ? 'data-flow-go="admin-esaram"' : st ? `data-set-course-status="${esc(st)}"` : 'disabled'} title="${st === '__esaram' ? '7. 상시학습으로 이동' : st ? '시연용 상태 전환' : '등록 완료'}">
              <span class="step-num">${idx < stepIdx ? '✓' : idx + 1}</span>
              <span class="step-label">${esc(lb)}</span>
            </button>
          `).join('')}
        </div>`}
      </div>

      <!-- 워크스페이스 기능 탭 (v5: 단계 화면은 해당 단계 탭만 표시) -->
      ${stageCfg ? wsTabsBarHTML(summary) : `<div class="ws-tabs-bar">
        <button class="ws-tab ${activeWorkspaceTab === 'qr' ? 'active' : ''}" data-ws-tab="qr">① QR 코드</button>
        <button class="ws-tab ${activeWorkspaceTab === 'plan' ? 'active' : ''}" data-ws-tab="plan">② 계획서</button>
        <button class="ws-tab ${activeWorkspaceTab === 'notice' ? 'active' : ''}" data-ws-tab="notice">③ 안내 발송</button>
        <button class="ws-tab ${activeWorkspaceTab === 'roster' ? 'active' : ''}" data-ws-tab="roster">④ 출결·수료</button>
        <button class="ws-tab ${activeWorkspaceTab === 'satisfaction' ? 'active' : ''}" data-ws-tab="satisfaction">⑤ 만족도 조사 (${summary.satList.length})</button>
        <button class="ws-tab ${activeWorkspaceTab === 'report' ? 'active' : ''}" data-ws-tab="report">⑥ 결과보고서</button>
      </div>`}

      <div class="card ws-tab-body">
        ${renderWorkspaceTabContent(summary)}
      </div>
    `;
  }

  // (v8) 필수 화면은 바로, 나머지는 [더보기]로 — 단계마다 눈에 보이는 선택지를 줄입니다.
  function moreTabsOf(summary) {
    const dbx = Store.getDB();
    const course = summary.course;
    return (stageCfg.more || []).filter(([k]) => {
      if (k !== 'materials') return true;
      return course.hasMaterials === true || (dbx.materials || []).some((m) => m.courseId === course.id);
    });
  }

  function wsTabsBarHTML(summary) {
    const more = moreTabsOf(summary);
    const inMore = more.some(([k]) => k === activeWorkspaceTab);
    const open = wsMoreOpen || inMore;
    const next = window.AI360V5.nextStageButtonHTML(stageCfg.menuId).replace('data-next-stage=', 'data-ws-next=');
    return `<div class="ws-tabs-bar ws-tabs-v8">
        ${stageCfg.tabs.map(([k, l]) => `<button class="ws-tab ${activeWorkspaceTab === k ? 'active' : ''}" data-ws-tab="${k}">${esc(l)}</button>`).join('')}
        ${more.length ? `<button class="ws-tab ws-more-toggle ${open ? 'on' : ''}" data-ws-more="1" aria-expanded="${open}">${open ? '▾' : '▸'} 더보기 (${more.length})</button>` : ''}
        <span class="ws-tabs-spacer"></span>${next}
      </div>
      ${open && more.length ? `<div class="ws-tabs-more">${more.map(([k, l]) => `<button class="ws-tab sub ${activeWorkspaceTab === k ? 'active' : ''}" data-ws-tab="${k}">${esc(l)}</button>`).join('')}</div>` : ''}`;
  }

  function renderWorkspaceTabContent(summary) {
    const { course, docBundle } = summary;

    // v5 단계 전용 탭 (수요조사 응답자·명부 / 교재 관리)
    const v5tab = window.AI360V5.customTabs[activeWorkspaceTab];
    if (v5tab) return v5tab.html(summary);

    // 탭 1: QR코드 3종
    if (activeWorkspaceTab === 'qr') {
      const qrTypes = stageCfg && stageCfg.qrTypes;
      const qrSpecsAll = [
        { type: 'apply', title: '1. 교육 신청 QR', desc: '안내문 · 포스터용', color: '#1d4ed8' },
        { type: 'attend', title: '2. 현장 출석(장소 인증) QR', desc: '교육장 입구 · 스캔 즉시 수료(' + course.hours + 'h)', color: '#0f766e' },
        { type: 'satisfaction', title: '3. 만족도 조사 QR', desc: '종료 시 게시 · 수료자 1인 1회', color: '#4338ca' }
      ];
      const STAGE_QR_TEXT = {
        apply: { title: '수요조사(참석 희망) QR', desc: '안내문 · 메신저용' },
        attend: { title: '참석 확인 QR', desc: '교육장 입구 · 현장 등록 가능(' + course.hours + 'h)' },
        satisfaction: { title: '만족도 조사 QR', desc: '종료 시 게시 · 출석자 1인 1회' }
      };
      const qrSpecs = qrSpecsAll.filter((q) => !qrTypes || qrTypes.includes(q.type)).map((q) => (qrTypes ? Object.assign({}, q, STAGE_QR_TEXT[q.type]) : q));
      return `
        <div class="card-header">
          <div>
            <h3>${qrTypes ? esc(qrSpecs[0].title) : '등록 즉시 자동 생성된 QR코드 3종'}</h3>
          </div>
          <label class="toggle-inline" ${qrTypes && !qrTypes.includes('attend') ? 'style="display:none"' : ''}>
            <input type="checkbox" id="chk-allow-walkin" ${course.allowWalkIn ? 'checked' : ''}>
            <span>미신청자 현장 출석 QR 스캔 시 <strong>현장 신청 후 출석 허용</strong></span>
          </label>
        </div>

        <div class="qr-3-grid ${qrTypes ? 'qr-single' : ''}">
          ${qrSpecs.map((q) => {
            const urlToken = `${location.origin && location.origin !== 'null' ? location.origin + location.pathname : 'https://ai360.motie.go.kr/'}#qr=${q.type}:${course.id}`;
            return `
              <div class="qr-box-card">
                <div class="qr-box-title">${esc(q.title)}</div>
                <p class="qr-box-desc">${esc(q.desc)}</p>
                <div class="qr-svg-holder">
                  ${renderQRSVG(urlToken, 152, q.color)}
                </div>
                <div class="qr-btn-stack">
                  <button class="btn btn-sm btn-primary btn-block" data-sim-qr="${q.type}">📱 스캔 시뮬레이션 실행</button>
                  <div class="btn-row-even">
                    <button class="btn btn-xs btn-outline" data-dl-qr="${q.type}" data-qr-url="${esc(urlToken)}" data-qr-label="${esc(q.title)}">⬇ 이미지 저장</button>
                    <button class="btn btn-xs btn-outline" data-print-qr="${q.type}" data-qr-url="${esc(urlToken)}" data-qr-label="${esc(q.title)}">🖨️ A4 게시물 인쇄</button>
                  </div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;
    }

    // 탭 2: 교육 계획서 (1페이지 공문서 스타일)
    if (activeWorkspaceTab === 'plan') {
      const plan = docBundle.plan;
      const applyUrl = `https://ai360.motie.go.kr/#qr=apply:${course.id}`;
      return `
        <div class="card-header">
          <div>
            <h3>교육 계획서 (1페이지 자동 작성 · 편집 · A4 인쇄/PDF 저장)</h3>
          </div>
          <div class="btn-row">
            <button id="btn-save-plan" class="btn btn-outline">💾 문구 수정 저장</button>
            <button id="btn-print-plan" class="btn btn-primary">🖨️ 계획서 A4 인쇄 / PDF 저장</button>
          </div>
        </div>

        ${plan.aiText ? `<details class="info-Banner mb-12"><summary><strong>교육 만들기에서 작성한 AI 계획서 초안 보기</strong></summary><div style="white-space:pre-wrap;margin-top:10px">${esc(plan.aiText)}</div></details>` : ''}
        <div class="doc-editor-preview-grid">
          <div class="doc-edit-pane">
            <label class="form-label">문서 제목</label>
            <input id="plan-title" class="form-input mb-10" value="${esc(plan.title)}">
            <label class="form-label">추진 배경 및 목적</label>
            <textarea id="plan-bg" rows="4" class="form-textarea mb-10">${esc(plan.background)}</textarea>
            <label class="form-label">교육 내용 (커리큘럼)</label>
            <textarea id="plan-curr" rows="4" class="form-textarea mb-10">${esc(plan.curriculum)}</textarea>
            <label class="form-label">운영 방법 (QR 신청·출석·만족도)</label>
            <textarea id="plan-method" rows="3" class="form-textarea mb-10">${esc(plan.method)}</textarea>
            <label class="form-label">행정사항</label>
            <textarea id="plan-admin" rows="3" class="form-textarea">${esc(plan.adminNote)}</textarea>
          </div>

          <div class="a4-preview-wrapper">
            ${buildOfficialPlanHTML(course, plan, applyUrl)}
          </div>
        </div>
      `;
    }

    // 탭 3: 교육 안내문 & 대상자 명단
    if (activeWorkspaceTab === 'notice') {
      return `
        <div class="card-header">
          <div>
            <h3>교육 안내문 자동 생성 &amp; 대상자 알림 발송 (대상자 ${summary.eligibleList.length}명)</h3>
          </div>
          <div class="btn-row">
            <button id="btn-dl-target-excel" class="btn btn-outline">📥 대상자 명단 엑셀 다운로드 (${summary.eligibleList.length}명)</button>
            <button id="btn-send-course-notice" class="btn btn-primary">📣 안내 발송 실행 ${course.noticeSent ? '(재발송)' : ''}</button>
          </div>
        </div>

        ${course.noticeSent ? `<div class="info-Banner ok mb-12">✓ 최근 안내 발송 완료 시각: <strong>${esc(course.noticeSentAt)}</strong> — 교육생 알림함에 안내가 게시되었습니다.</div>` : `<div class="info-Banner warn mb-12">⚡ 아직 안내가 발송되지 않은 등록 과정입니다. 우측 상단 [안내 발송 실행]을 눌러 시연해 보세요.</div>`}

        <div class="grid-2-cols">
          <div>
            <div class="flex-between mb-6">
              <label class="form-label mb-0">💬 행정망 메신저(온톡) 안내 문구</label>
              <button class="btn btn-xs btn-outline" id="btn-copy-messenger">📋 문구 복사</button>
            </div>
            <textarea id="notice-messenger-txt" rows="11" class="form-textarea">${esc(course.messengerText)}</textarea>
          </div>
          <div>
            <div class="flex-between mb-6">
              <label class="form-label mb-0">✉️ 공직자 통합메일 안내 문구</label>
              <button class="btn btn-xs btn-outline" id="btn-copy-email">📋 문구 복사</button>
            </div>
            <textarea id="notice-email-txt" rows="11" class="form-textarea">${esc(course.emailText)}</textarea>
          </div>
        </div>
      `;
    }

    // (v8) 교육 당일 — 출석 QR 하나 + 출석 현황. 현장 신청 · 수동 보정은 [예외 처리]로 접어 둠
    if (activeWorkspaceTab === 'day') {
      const dbx = Store.getDB();
      const base = location.origin && location.origin !== 'null' ? location.origin + location.pathname : 'https://ai360.motie.go.kr/';
      const url = `${base}#qr=attend:${course.id}`;
      const enr = summary.enrollList.length;
      const att = summary.attendList.length;
      const rate = enr ? Math.round((att / enr) * 1000) / 10 : 0;
      const recent = summary.attendList.slice(-6).reverse().map((a) => {
        const e = Store.getEmployeeById(a.employeeId);
        return e ? `<li><strong>${esc(e.name)}</strong> <small>${esc(e.dept)} · ${esc((a.checkedAt || '').slice(11))} · ${esc(a.method)}</small></li>` : '';
      }).join('');
      const prevSub = rosterSubTab;
      rosterSubTab = 'absent';
      const absentTable = renderCourseRosterTableHTML(summary, new Map(summary.attendList.map((a) => [a.employeeId, a])));
      rosterSubTab = prevSub;
      return `
        <div class="card-header">
          <div>
            <h3>출석 QR 하나로 끝 — 출석 인증 후 같은 QR에서 만족도까지</h3>
            <p class="text-muted">교육장 입구에 QR을 게시하세요. 스캔하면 출석·수료가 처리되고, 교육이 끝나면 이어서 만족도 응답 화면이 열립니다.</p>
          </div>
        </div>
        <div class="day-grid">
          <div class="qr-box-card day-qr">
            <div class="qr-box-title">출석 · 만족도 통합 QR</div>
            <p class="qr-box-desc">교육장 입구 게시 · 스캔 즉시 수료(${course.hours}h)</p>
            <div class="qr-svg-holder">${renderQRSVG(url, 168, '#0f766e')}</div>
            <div class="qr-btn-stack">
              <button class="btn btn-sm btn-primary btn-block" data-sim-qr="attend">📱 스캔 시뮬레이션 실행</button>
              <div class="btn-row-even">
                <button class="btn btn-xs btn-outline" data-dl-qr="attend" data-qr-url="${esc(url)}" data-qr-label="출석·만족도 QR">⬇ 이미지 저장</button>
                <button class="btn btn-xs btn-outline" data-print-qr="attend" data-qr-url="${esc(url)}" data-qr-label="출석·만족도 QR">🖨️ A4 게시물</button>
              </div>
            </div>
          </div>
          <div class="day-status">
            <div class="kpi-grid kpi-grid-3 mb-12">
              <div class="kpi-card"><div class="kpi-label">신청</div><div class="kpi-value">${enr}<small>명</small></div></div>
              <div class="kpi-card highlight"><div class="kpi-label">출석 · 수료</div><div class="kpi-value">${att}<small>명</small></div><div class="kpi-sub">출석률 ${rate}%</div></div>
              <div class="kpi-card"><div class="kpi-label">아직 출석 전</div><div class="kpi-value">${summary.absentAfterApplyList.length}<small>명</small></div></div>
            </div>
            <div class="day-bar"><i style="width:${Math.min(100, rate)}%"></i></div>
            <div class="sub-heading mt-12">방금 출석한 사람</div>
            <ul class="day-recent">${recent || '<li class="text-muted">아직 출석한 사람이 없습니다. QR을 스캔해 보세요.</li>'}</ul>
            <div class="day-finish">
              <span class="text-muted">교육이 끝났다면 →</span>
              <button class="btn btn-primary" data-ws-next="edu-report">교육 종료 · 마무리로 (만족도 집계 시작) →</button>
            </div>
          </div>
        </div>
        <details class="exception-box" ${summary.absentAfterApplyList.length && course.status !== '교육 당일(출석 인증)' ? '' : ''}>
          <summary>⚠️ 예외 처리 — 현장 신청 허용 · 출석 누락자 수동 수료 (${summary.absentAfterApplyList.length}명)</summary>
          <label class="toggle-inline mt-8 mb-8">
            <input type="checkbox" id="chk-allow-walkin" ${course.allowWalkIn ? 'checked' : ''}>
            <span>미신청자도 QR 스캔 시 <strong>현장 신청 후 출석 허용</strong></span>
          </label>
          <div class="sub-heading">신청했지만 출석 인증이 없는 사람 · 수동 수료 보정</div>
          <div class="table-wrap" style="max-height:300px;overflow:auto">${absentTable}</div>
        </details>
      `;
    }

    // (v8) 마무리 › 상시학습(e사람) 반영 현황 — 결과보고 확정 시 자동 반영, 누락 시에만 수동
    if (activeWorkspaceTab === 'esaram') {
      const dbx = Store.getDB();
      const comps = dbx.completions.filter((c) => c.courseId === course.id);
      const done = comps.filter((c) => dbx.esaram && dbx.esaram.transferred[c.id]).length;
      const wait = comps.length - done;
      return `
        <div class="card-header">
          <div>
            <h3>상시학습(e사람) 반영 현황</h3>
            <p class="text-muted">결과보고를 확정하면 수료 실적이 e사람에 자동 반영되고 수료자에게 안내(직접 등록 항목 포함)가 발송됩니다. 누락이 있을 때만 아래 버튼을 사용하세요.</p>
          </div>
          <div class="btn-row">
            <button class="btn btn-primary" id="btn-esaram-this" ${wait ? '' : 'disabled'}>📤 미반영 ${wait}건 지금 반영 + 안내</button>
            <button class="btn btn-outline" data-goto-esaram="1">연계 설정 · 로그 보기</button>
          </div>
        </div>
        <div class="kpi-grid kpi-grid-3 mb-12">
          <div class="kpi-card"><div class="kpi-label">수료자</div><div class="kpi-value">${comps.length}<small>명</small></div><div class="kpi-sub">1인 ${course.hours}시간 인정</div></div>
          <div class="kpi-card"><div class="kpi-label">e사람 반영</div><div class="kpi-value">${done}<small>건</small></div></div>
          <div class="kpi-card ${wait ? 'highlight' : ''}"><div class="kpi-label">미반영</div><div class="kpi-value">${wait}<small>건</small></div></div>
        </div>
        <div class="notice-preview"><div class="np-title">🔔 [상시학습] 「${esc(course.title)}」 ${course.hours}시간 등록 완료</div>
          <div class="np-body">AI 360 수료 실적이 e사람 상시학습에 자동 반영되었습니다. (자동 반영이 되지 않은 경우 직접 등록: 교육날짜 ${esc(course.date)} · 이수시간 ${course.hours}시간 · 주관기관 ${esc(window.AI360Config.ORG_NAME)} · 교육형태 집합 · 주제 ${esc(course.topic)})</div></div>
      `;
    }

    // 탭 4: 신청자·수료자 자동 집계 및 수동 보정
    if (activeWorkspaceTab === 'roster') {
      const db = Store.getDB();
      const attendedMap = new Map(summary.attendList.map((a) => [a.employeeId, a]));

      // 소속기관별 집계 요약
      const orgBreak = db.orgs.map((o) => {
        const elCnt = summary.eligibleList.filter((e) => e.org === o.name).length;
        const enCnt = summary.enrollList.filter((en) => Store.getEmployeeById(en.employeeId)?.org === o.name).length;
        const cmCnt = summary.completeList.filter((cm) => Store.getEmployeeById(cm.employeeId)?.org === o.name).length;
        return { org: o.name, elCnt, enCnt, cmCnt };
      }).filter((x) => x.elCnt > 0 || x.enCnt > 0);

      return `
        <div class="card-header">
          <div>
            <h3>실시간 신청 · 출석 · 수료 자동 집계 및 관리자 수동 보정</h3>
          </div>
          <button id="btn-dl-course-roster" class="btn btn-outline">📥 현재 탭 목록 엑셀 다운로드</button>
        </div>

        <!-- 소속기관별 요약 미니 테이블 -->
        <div class="mini-stat-strip mb-14">
          ${orgBreak.map((ob) => `
            <div class="mini-stat-chip">
              <strong>${esc(ob.org)}</strong>
              <span>대상 ${ob.elCnt} · 신청 ${ob.enCnt} · 수료 ${ob.cmCnt}</span>
            </div>
          `).join('')}
        </div>

        <div class="seg-group mb-12">
          <button class="seg-btn ${rosterSubTab === 'enrolled' ? 'active' : ''}" data-roster-sub="enrolled">신청자 목록 (${summary.enrollList.length})</button>
          <button class="seg-btn ${rosterSubTab === 'completed' ? 'active' : ''}" data-roster-sub="completed">출석·수료자 목록 (${summary.completeList.length})</button>
          <button class="seg-btn ${rosterSubTab === 'absent' ? 'active' : ''}" data-roster-sub="absent">신청 후 미출석자 · 수동보정 (${summary.absentAfterApplyList.length})</button>
          <button class="seg-btn ${rosterSubTab === 'unapplied' ? 'active' : ''}" data-roster-sub="unapplied">대상 중 미신청자 (${summary.unappliedList.length})</button>
        </div>

        <div class="table-wrap" style="max-height:380px;overflow:auto">
          ${renderCourseRosterTableHTML(summary, attendedMap)}
        </div>
      `;
    }

    // 탭 5: 만족도 조사 결과
    if (activeWorkspaceTab === 'satisfaction') {
      const comments = summary.satList.filter((s) => s.comment && s.comment.trim());
      return `
        <div class="card-header">
          <div>
            <h3>만족도 조사 자동 집계 (5문항 5점 척도 + 자유의견)</h3>
            <p class="text-muted">수료생 ${summary.completeList.length}명 중 <strong>${summary.satList.length}명 응답</strong> (응답률 ${summary.satResponseRate}%) · 전체 평균 <strong>${summary.satOverallAvg || '-'}점 / 5.0점</strong></p>
          </div>
          <button class="btn btn-outline btn-sm" data-sim-qr="satisfaction">📱 만족도 QR 응답 시뮬레이션</button>
        </div>


        ${summary.satList.length === 0 ? `<div class="empty-hint">아직 수집된 만족도 응답이 없습니다. 우측 상단 [만족도 QR 응답 시뮬레이션]으로 테스트해 보세요.</div>` : `
          <div class="sat-bars-box mb-16">
            ${summary.satItemAvgs.map((it) => `
              <div class="sat-bar-row">
                <div class="sat-bar-label"><strong>${esc(it.id)}.</strong> ${esc(it.text)}</div>
                <div class="sat-bar-track">
                  <div class="sat-bar-fill" style="width:${(it.avg / 5) * 100}%"></div>
                </div>
                <div class="sat-bar-val">${it.avg.toFixed(2)}점</div>
              </div>
            `).join('')}
          </div>

          <h4 class="sub-heading">수강생 주요 자유의견 (${comments.length}건)</h4>
          <div class="comment-grid">
            ${comments.length === 0 ? '<div class="text-muted">등록된 자유의견이 없습니다.</div>' :
              comments.slice(0, 12).map((c) => {
                const emp = Store.getEmployeeById(c.employeeId);
                return `<div class="comment-card">
                  <p>"${esc(c.comment)}"</p>
                  <small>${emp ? `${esc(emp.org)} ${esc(emp.dept)} (${esc(emp.rank)})` : '수료생'} · ${esc(c.submittedAt)}</small>
                </div>`;
              }).join('')}
          </div>
        `}
      `;
    }

    // 탭 6: 교육 결과보고서 (자동 작성 + 현장 사진 최대 4장 업로드 + A4 인쇄)
    const report = docBundle.report;
    return `
      <div class="card-header">
        <div>
          <h3>교육 결과보고서</h3>
          <p class="text-muted">참여·만족도 수치와 현장 사진은 자동으로 들어갑니다. 왼쪽 글은 제목·단락명까지 모두 고칠 수 있고, 고치면 오른쪽에 바로 반영됩니다.</p>
        </div>
        <div class="btn-row">
          <button id="btn-ai-report-draft" class="btn btn-outline">🤖 AI 초안 다시 작성</button>
          <button id="btn-save-report" class="btn btn-outline">💾 저장</button>
          <button id="btn-print-report" class="btn btn-primary">🖨️ 인쇄 / PDF</button>
          ${course.status === '결과보고 완료'
            ? '<span class="enrolled-chip">✓ 확정 완료 (수료 · e사람 반영됨)</span>'
            : '<button id="btn-complete-report" class="btn btn-accent btn-lg">✓ 결과보고 확정 → 수료 · e사람 · 안내 자동</button>'}
        </div>
      </div>
      ${summary.satList.length
        ? ''
        : '<div class="info-Banner warn mb-12">아직 만족도 응답이 없습니다. 교육 당일 QR로 응답을 받은 뒤 확정하거나, 응답 없이 확정할 수도 있습니다.</div>'}

      <div class="doc-editor-preview-grid rep-grid">
        <div class="doc-edit-pane">
          ${reportEditorHTML(summary)}

          ${course.status !== '결과보고 완료' ? window.AI360FlowViews.instructorQuickEvalHTML(course) : ''}
          <details class="optional-box" ${report.photos.length > 2 || report.rosterScan ? 'open' : ''}>
            <summary>📎 증빙 첨부 (선택) — 현장 사진 · 서명된 명부 <small class="text-muted">QR 출석 기록이 있으면 서명 명부는 생략할 수 있습니다</small></summary>
          <div class="photo-upload-box">
            <div class="flex-between mb-8">
              <label class="form-label mb-0">📷 교육 현장 사진 첨부 (${report.photos.length} / 4장)</label>
              <button type="button" id="btn-add-sample-photo" class="btn btn-xs btn-ghost">+ 샘플 일러스트 추가</button>
            </div>
            <input type="file" id="rep-photo-input" accept="image/*" multiple class="form-input mb-8" ${report.photos.length >= 4 ? 'disabled' : ''}>
            <div class="photo-thumb-grid">
              ${report.photos.map((src, idx) => `
                <div class="photo-thumb-item">
                  <img src="${src}" alt="현장사진 ${idx + 1}">
                  <button type="button" class="photo-del-btn" data-del-photo="${idx}" title="사진 삭제">✕</button>
                </div>
              `).join('')}
            </div>
          </div>
          ${window.AI360V5.rosterUploadHTML(summary)}
          </details>
        </div>

        <div class="a4-preview-wrapper">
          <div class="rep-paper" id="rep-paper" aria-label="한글 서식 미리보기"><div class="ce-paper-in">${buildOfficialReportHTML(summary)}</div></div>
        </div>
      </div>
    `;
  }

  function renderCourseRosterTableHTML(summary, attendedMap) {
    if (rosterSubTab === 'enrolled') {
      if (!summary.enrollList.length) return '<div class="empty-hint">신청자가 없습니다.</div>';
      return `<div class="table-wrap"><table class="data-table">
        <thead><tr><th>연번</th><th>소속기관</th><th>실·국 / 부서</th><th>직급</th><th>이름</th><th>신청경로</th><th>신청일시</th><th>출석상태</th></tr></thead>
        <tbody>
          ${summary.enrollList.map((en, i) => {
            const emp = Store.getEmployeeById(en.employeeId);
            const att = attendedMap.get(en.employeeId);
            if (!emp) return '';
            return `<tr>
              <td>${i + 1}</td><td>${esc(emp.org)}</td><td>${esc(emp.bureau)} &gt; ${esc(emp.dept)}</td>
              <td>${esc(emp.rank)}</td><td><strong>${esc(emp.name)}</strong></td>
              <td><span class="badge-subtle">${esc(en.channel)}</span></td><td>${esc(en.enrolledAt)}</td>
              <td>${att ? `<span class="enrolled-chip">수료(${esc(att.method)})</span>` : '<span class="text-muted">출석 전</span>'}</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table></div>`;
    }

    if (rosterSubTab === 'completed') {
      if (!summary.attendList.length) return '<div class="empty-hint">아직 출석·수료 인증자가 없습니다.</div>';
      return `<div class="table-wrap"><table class="data-table">
        <thead><tr><th>연번</th><th>소속기관</th><th>실·국 / 부서</th><th>직급</th><th>이름</th><th>인증방식</th><th>인증시각</th><th>수동처리 사유</th></tr></thead>
        <tbody>
          ${summary.attendList.map((att, i) => {
            const emp = Store.getEmployeeById(att.employeeId);
            if (!emp) return '';
            return `<tr>
              <td>${i + 1}</td><td>${esc(emp.org)}</td><td>${esc(emp.bureau)} &gt; ${esc(emp.dept)}</td>
              <td>${esc(emp.rank)}</td><td><strong>${esc(emp.name)}</strong></td>
              <td><span class="enrolled-chip">${esc(att.method)}</span></td><td>${esc(att.checkedAt)}</td>
              <td>${att.manualReason ? esc(att.manualReason) : '-'}</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table></div>`;
    }

    if (rosterSubTab === 'absent') {
      if (!summary.absentAfterApplyList.length) return '<div class="empty-hint">신청 후 미출석 인원이 없습니다.</div>';
      return `<div class="table-wrap"><table class="data-table">
        <thead><tr><th>연번</th><th>소속기관</th><th>부서</th><th>직급</th><th>이름</th><th>신청일시</th><th>관리자 수동 수료 보정 (사유 입력)</th></tr></thead>
        <tbody>
          ${summary.absentAfterApplyList.map(({ enrollment, emp }, i) => `
            <tr>
              <td>${i + 1}</td><td>${esc(emp.org)}</td><td>${esc(emp.dept)}</td><td>${esc(emp.rank)}</td>
              <td><strong>${esc(emp.name)}</strong></td><td>${esc(enrollment.enrolledAt)}</td>
              <td>
                <div class="manual-fix-inline">
                  <input type="text" class="form-input input-xs" placeholder="예: 현장 서명부 대조 확인" data-manual-reason="${esc(emp.id)}" value="휴대폰 미소지로 현장 서명부 출석 확인">
                  <button class="btn btn-xs btn-primary" data-manual-complete="${esc(emp.id)}">수동 수료 처리</button>
                </div>
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table></div>`;
    }

    // unapplied
    return `<div class="table-wrap"><table class="data-table">
      <thead><tr><th>연번</th><th>소속기관</th><th>실·국</th><th>부서</th><th>직급</th><th>이름</th></tr></thead>
      <tbody>
        ${summary.unappliedList.slice(0, 100).map((emp, i) => `
          <tr>
            <td>${i + 1}</td><td>${esc(emp.org)}</td><td>${esc(emp.bureau)}</td>
            <td>${esc(emp.dept)}</td><td>${esc(emp.rank)}</td><td><strong>${esc(emp.name)}</strong></td>
          </tr>
        `).join('')}
      </tbody>
    </table></div>`;
  }

  /* =========================================================================
   * 공문서 스타일 A4 계획서 & 결과보고서 HTML 빌더 (미리보기 + 인쇄 공용!)
   * ========================================================================= */
  function buildOfficialPlanHTML(course, plan, applyUrl) {
    return `
      <div class="official-doc-sheet">
        <div class="doc-sample-watermark">[시연용 샘플 공문서 · 실제 행정문서 아님]</div>
        <div class="doc-header-org">${window.AI360Config.ORG_NAME.split('').join(' ')}</div>
        <div class="doc-sub-meta">
          <span>문서번호: ${esc(plan.docNo)}</span>
          <span>시행일자: ${esc(course.applyStart)}</span>
        </div>
        <h1 class="doc-main-title">${esc(plan.title)}</h1>

        <div class="doc-section">
          <div class="doc-pre">${esc(plan.background)}</div>
        </div>

        <div class="doc-section">
          <div class="doc-sec-title">2. 교육 개요</div>
          <table class="doc-table">
            <tbody>
              <tr>
                <th>교 육 명</th><td colspan="3"><strong>${esc(course.title)}</strong> (${course.required ? '필수교육' : '선택교육'})</td>
              </tr>
              <tr>
                <th>교육주제</th><td>${esc(course.topic)}</td>
                <th>교육대상 / 정원</th><td>${esc(formatTargetSummary(course))} / ${course.capacity}명</td>
              </tr>
              <tr>
                <th>교육일시</th><td>${esc(course.date)} ${esc(course.startTime)}~${esc(course.endTime)} (${course.hours}시간)</td>
                <th>교육장소</th><td>${esc(course.place)}</td>
              </tr>
              <tr>
                <th>초빙강사</th><td>${esc(course.instructorName)} (${esc(course.instructorOrg)} ${esc(course.instructorTitle)})</td>
                <th>수료기준</th><td>${esc(course.completionRule)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="doc-section">
          <div class="doc-sec-title">3. 세부 교육 내용</div>
          <div class="doc-pre">${esc(plan.curriculum)}</div>
        </div>

        <div class="doc-section doc-qr-split">
          <div style="flex:1">
            <div class="doc-sec-title">4. 운영 방법 및 행정사항</div>
            <div class="doc-pre">${esc(plan.method)}\n${esc(plan.adminNote)}</div>
          </div>
          <div class="doc-qr-embed">
            ${renderQRSVG(applyUrl, 96, '#0f2942')}
            <span>모바일 참가 신청 QR</span>
          </div>
        </div>
      </div>
    `;
  }

  // 자동으로 붙은 예전 제목(「… 운영 결과보고」)은 새 서식 제목으로 표시
  const reportTitle = (course, report) => (!report.title || report.title === `${course.title} 운영 결과보고` ? `${course.title} 결과보고서` : report.title);

  /* 교육 결과보고서 A4 — 한글 「교육결과보고서」 서식과 같은 모양 (growth.css .plan-hwp 공용)
   * 참여 · 만족도 수치는 집계에서 바로 채우고, 문장은 왼쪽 입력칸 내용을 사용 */
  const reportLines = (x) => String(x || '').split('\n').map((l) => l.replace(/^\s*(?:[ㅇ○◦●•·-]\s*|o\s+)/, '').trim()).filter(Boolean);

  /* 보고서에 들어갈 자동 문장 — 등록 정보 · 집계 · AI 초안
   *  (report.edits는 칸이 나뉘어 있던 예전 저장본 호환용, 지금은 report.text에 글 전체를 저장) */
  function reportAuto(summary) {
    const { course, docBundle } = summary;
    const report = docBundle.report;
    const m = String(course.date || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const day = m ? `${+m[1]}년 ${+m[2]}월 ${+m[3]}일(${'일월화수목금토'[new Date(+m[1], +m[2] - 1, +m[3]).getDay()]})` : course.date;
    const who = String(course.targetType || '').startsWith('간부') ? '(간부교육)' : course.targetType === 'AI리더' ? '(AI리더교육)' : '';
    const insTitle = course.instructorTitle && course.instructorTitle !== '전문강사' ? ` ${course.instructorTitle}` : '';
    const hasSat = summary.satList.length > 0;
    const best = summary.satItemAvgs.slice().sort((a, b) => b.avg - a.avg)[0];
    const notes = [...(hasSat && best && best.avg ? [`「${best.text}」 문항 최고 평가`] : []), ...reportLines(report.implications)];
    // 위에서 이미 보여 준 참여 · 만족도 수치 문장은 반복하지 않음
    const results = [...reportLines(report.achievements).filter((l) => !/^신청\s*\d+명.*수료/.test(l) && !/^만족도\s*[\d.]+\s*점/.test(l)), ...reportLines(report.futurePlan)];
    return {
      name: course.title + who,
      when: `${day} ${course.startTime}~${course.endTime}`,
      place: course.place,
      ins: `${course.instructorName}${insTitle}${course.instructorOrg ? ` (${course.instructorOrg})` : ''}`,
      join: `신청 ${summary.enrollList.length}명(정원 대비 ${summary.enrollRateOfCap}%), 출석·수료 ${summary.completeList.length}명(수료율 ${summary.completionRate}%), 1인당 ${course.hours}시간 이수 인정`,
      sat: hasSat ? `${Number(summary.satOverallAvg).toFixed(2)}점/5점(응답률 ${summary.satResponseRate}%)` : '응답 없음',
      notes: notes.map((x) => `- ${x}`).join('\n'),
      results: results.map((x) => `ㅇ ${x}`).join('\n')
    };
  }

  /* 결과보고서 글 전체(제목 · 단락명 포함) — 왼쪽 편집칸 하나로 고침
   *  report.text: 고친 글 전체(안 고쳤으면 null) / report.textBase: 고칠 당시의 자동 값
   *  담당자가 손대지 않은 값은 신청 · 만족도 · 교육 정보가 바뀌면 고친 글 안에서도 따라 바뀜 */
  function reportParts(summary) {
    const n = Math.min(4, (summary.docBundle.report.photos || []).length);
    return Object.assign({ title: `${summary.course.title} 결과보고서`, photo: n ? `(${n}매)` : '' }, reportAuto(summary));
  }
  function composeReport(v) {
    const kv = (k, x) => (String(x).trim() ? [`ㅇ ${k} : ${String(x).trim()}`] : []);
    return [
      v.title, '- 정보관리담당관 -', '',
      `□ 교육명 : ${v.name}`, ...kv('일시', v.when), ...kv('장소', v.place), ...kv('강사명', v.ins), '',
      '□ 교육결과', ...kv('교육참여 결과', v.join), ...kv('만족도조사 결과', v.sat), ...(v.notes ? [v.notes] : []),
      ...(v.results ? ['', '□ 교육성과 및 향후 계획', v.results] : []),
      ...(v.photo ? ['', `□ 교육 현장 사진 ${v.photo}`] : [])
    ].join('\n');
  }
  const splitLines = (x) => String(x || '').split('\n');
  const normReport = (x) => splitLines(x).map((l) => l.trim()).filter(Boolean).join('\n');
  // 여러 줄 묶음(세부 의견 · 교육성과)이 글 안에 고치지 않은 그대로 있는 위치 (없으면 -1)
  function blockAt(lines, block) {
    const b = splitLines(block).map((l) => l.trim());
    if (!block) return -1;
    return lines.findIndex((_, i) => b.every((x, k) => (lines[i + k] || '').trim() === x));
  }
  function reportText(summary, now) {
    const report = summary.docBundle.report; const auto = now || reportParts(summary);
    if (report.text === undefined || report.text === null) {
      return composeReport(Object.assign({}, auto, { title: reportTitle(summary.course, report) }, report.edits || {}));
    }
    const base = report.textBase || {}; let lines = splitLines(report.text);
    const valueLine = (val) => (val ? lines.findIndex((l, i) => i > 0 && l.trimEnd().endsWith(val) && l.trimEnd().slice(0, -val.length).trimEnd().endsWith(':')) : -1);
    if (base.title && lines[0].trim() === base.title) lines[0] = auto.title;
    ['name', 'when', 'place', 'ins', 'join', 'sat'].forEach((k) => {
      if (!base[k] || base[k] === auto[k] || !auto[k]) return;
      const i = valueLine(base[k]);
      if (i > 0) lines[i] = lines[i].trimEnd().slice(0, -base[k].length) + auto[k];
    });
    const ph = base.photo ? lines.findIndex((l) => /^\s*□/.test(l) && l.trimEnd().endsWith(base.photo)) : -1;
    if (base.photo !== auto.photo) {
      if (ph >= 0 && auto.photo) lines[ph] = lines[ph].trimEnd().slice(0, -base.photo.length) + auto.photo;
      else if (ph >= 0) lines.splice(ph, 1);
      else if (!base.photo) lines.push('', `□ 교육 현장 사진 ${auto.photo}`);
    }
    ['notes', 'results'].forEach((k) => {
      if ((base[k] || '') === auto[k]) return;
      const at = blockAt(lines, base[k]);
      if (at >= 0) lines.splice(at, splitLines(base[k]).length, ...(auto[k] ? splitLines(auto[k]) : []));
      else if (!base[k] && k === 'notes') { const s = valueLine(auto.sat); if (s > 0) lines.splice(s + 1, 0, ...splitLines(auto.notes)); }
      else if (!base[k]) {
        const p = auto.photo ? lines.findIndex((l) => /^\s*□/.test(l) && l.trimEnd().endsWith(auto.photo)) : -1;
        lines.splice(p >= 0 ? p : lines.length, 0, '□ 교육성과 및 향후 계획', ...splitLines(auto.results), '');
      }
    });
    return lines.join('\n').trimEnd();
  }

  function reportEditorHTML(summary) {
    const auto = composeReport(reportParts(summary)); const text = reportText(summary);
    return `
      <div class="rep-lb"><label for="rep-text">보고서 내용</label><button type="button" class="rep-auto" id="rep-reset" ${normReport(auto) === normReport(text) ? 'hidden' : ''}>↺ 자동 내용으로 되돌리기</button></div>
      <textarea id="rep-text" class="form-textarea rep-ta" rows="20" spellcheck="false" aria-describedby="rep-help">${esc(`\n${text}`)}</textarea>
      <p class="rep-help" id="rep-help">첫 줄은 제목입니다. 줄 앞에 <b>□</b>는 단락명, <b>ㅇ</b>는 항목, <b>-</b>는 점선 상자로 표시됩니다.</p>`;
  }

  /* 교육 결과보고서 A4 — 한글 「교육결과보고서」 서식과 같은 모양 (growth.css .plan-hwp 공용)
   * 왼쪽 글을 줄 단위로 읽어 서식을 입힘. 사진은 항상 맨 끝 */
  function buildOfficialReportHTML(summary, draftText) {
    const photos = (summary.docBundle.report.photos || []).slice(0, 4);
    const lines = splitLines(draftText === undefined ? reportText(summary) : draftText).map((l) => l.trim()).filter(Boolean);
    const out = []; let notes = []; let head = false; let titled = false;
    const flush = () => { if (notes.length) out.push(`<div class="ph-note">${notes.map((x) => `<div><span>-</span><span>${esc(x)}</span></div>`).join('')}</div>`); notes = []; };
    lines.forEach((l) => {
      const isHead = /^[□■▢]/.test(l); const li = l.match(/^(?:[ㅇ○◦●•]\s*|o\s+)(.*)$/);
      if (!head && !isHead && !li) {
        out.push(titled ? `<div class="ph-dept">${esc(l)}</div>` : `<h1 class="ph-title">${esc(l)}</h1>`);
        titled = true; return;
      }
      head = true;
      const nt = l.match(/^[-–]\s*(.*)$/);
      if (nt) { if (nt[1]) notes.push(nt[1]); return; }
      flush();
      if (isHead) {
        const x = l.slice(1).trim(); const i = x.search(/\s*:\s/);
        const k = i > 0 ? x.slice(0, i) : x; const val = i > 0 ? x.slice(i).replace(/^\s*:\s/, '').trim() : '';
        out.push(`<div class="ph-h"><span class="ph-b">□</span><span><b>${esc(k)}</b>${val ? ` : <strong>${esc(val)}</strong>` : ''}</span></div>`);
      } else if (li) { if (li[1]) out.push(`<div class="ph-li"><span class="ph-b">ㅇ</span><span>${esc(li[1])}</span></div>`); }
      else out.push(`<div class="ph-p">${esc(l)}</div>`);
    });
    flush();
    if (photos.length) {
      // 맨 끝 단락명(교육 현장 사진)은 사진과 같은 쪽에 붙여 둠
      const last = /^<div class="ph-h"/.test(out[out.length - 1] || '') ? out.pop() : '';
      out.push(`<div class="ph-photos">${last}<div class="ph-photo-grid">${photos.map((src, i) => `<figure><img src="${src}" alt="교육 현장 사진 ${i + 1}"><figcaption>교육 현장 사진 ${i + 1}</figcaption></figure>`).join('')}</div></div>`);
    }
    return `<div class="official-doc-sheet plan-hwp hwp-report">${out.join('')}</div>`;
  }

  // A4 한 장(너비 794px)을 미리보기 칸 너비에 맞춰 축소
  function fitReportPreview(container) {
    const box = container.querySelector('#rep-paper'); if (!box) return;
    box.firstElementChild.style.zoom = Math.max(0.3, Math.min(1, box.clientWidth / 794));
  }
  window.addEventListener('resize', () => {
    if (!document.querySelector('#rep-paper')) return;
    fitReportPreview(document);
    document.querySelectorAll('.rep-ta').forEach((el) => { el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 2}px`; });
  });

  /* =========================================================================
   * 워크스페이스 이벤트 바인딩 & 신규 교육 등록 모달
   * ========================================================================= */
  function bindWorkspaceEvents(container, summary) {
    const { course, docBundle } = summary;

    container.querySelector('#btn-edit-course')?.addEventListener('click', () => openCourseEditModal(course.id));
    container.querySelector('#btn-delete-course')?.addEventListener('click', () => {
      if (!confirm(`정말 「${course.title}」(${course.code}) 과정을 삭제하시겠습니까?\n\n※ 주의: 이 과정에 등록된 교육생 신청, 출석, 수료 및 만족도 응답 데이터가 모두 함께 삭제됩니다.`)) return;
      const res = Store.deleteCourse(course.id);
      showToast(res.message, res.ok ? 'info' : 'warning');
      if (res.ok) {
        Store.setActiveMenu(courseMenuId());
      }
    });

    // 생성형 AI 연동 (만족도 의견 요약 · 결과보고서 초안)
    container.querySelector('#btn-ai-report-draft')?.addEventListener('click', () => {
      const p = getReportPatch();
      // 세부 의견 · 교육성과가 고치지 않은 그대로면 그 부분만 새 초안으로 바뀌고, 다른 곳에 고친 내용은 유지
      const cur = reportParts(summary); const lines = splitLines(p.text);
      const kept = p.text === null || ['notes', 'results'].every((k) => !cur[k] || blockAt(lines, cur[k]) >= 0);
      if (!kept && !window.confirm('세부 의견 또는 교육성과 부분을 직접 고치셨습니다.\n계속하면 고친 내용이 모두 지워지고 보고서 전체가 새로 작성됩니다. 계속할까요?')) return;
      Store.saveReportDoc(course.id, p, false); // 다른 곳에 고쳐 둔 내용부터 저장
      window.AI360AIViews.draftReport(container, Store.getCourseSummary(course.id), kept ? null : { text: null, textBase: null, title: '' });
    });

    // v5 단계 전용 탭 · 명부 업로드 · 다음 단계 버튼
    const v5tab = window.AI360V5.customTabs[activeWorkspaceTab];
    if (v5tab) v5tab.bind(container, summary);
    window.AI360V5.bindRosterUpload(container, summary);
    window.AI360V5.bindFlowNav(container);

    container.querySelectorAll('[data-ws-tab]').forEach((t) => {
      t.addEventListener('click', () => {
        keepReportText();
        activeWorkspaceTab = t.dataset.wsTab;
        Store.getSession().evidence = ''; lastEvidence = '';
        rerenderCourses(container);
      });
    });
    container.querySelectorAll('[data-ws-more]').forEach((t) => t.addEventListener('click', () => { wsMoreOpen = !wsMoreOpen; rerenderCourses(container); }));
    container.querySelectorAll('[data-open-more]').forEach((t) => t.addEventListener('click', () => { activeWorkspaceTab = t.dataset.openMore; wsMoreOpen = true; rerenderCourses(container); }));
    container.querySelectorAll('[data-goto-esaram]').forEach((t) => t.addEventListener('click', () => Store.setActiveMenu('admin-esaram')));
    container.querySelector('#btn-esaram-this')?.addEventListener('click', () => {
      const r = window.AI360FlowViews.finalizeCourse(course.id);
      showToast(r.message, r.ok ? 'success' : 'info');
    });
    window.AI360FlowViews.bindWorkspaceExtras(container, summary);

    container.querySelectorAll('[data-set-course-status]').forEach((stBtn) => {
      stBtn.addEventListener('click', () => {
        Store.updateCourseStatus(course.id, stBtn.dataset.setCourseStatus);
        showToast(`교육 상태: 「${Store.statusLabel(stBtn.dataset.setCourseStatus)}」`, 'info');
      });
    });
    container.querySelectorAll('.lifecycle-stepper [data-flow-go]').forEach((b) => b.addEventListener('click', () => Store.setActiveMenu(b.dataset.flowGo)));
    // 다음 단계: 같은 과정을 그대로 들고, 필요하면 상태를 다음 단계로 넘김
    container.querySelectorAll('[data-ws-next]').forEach((b) => b.addEventListener('click', () => {
      const next = b.dataset.wsNext;
      const need = { 'edu-attend': '교육 당일(출석 인증)', 'edu-report': '만족도 조사' }[next];
      const ORDER = COURSE_STATUS_ORDER;
      if (need && ORDER.indexOf(course.status) < ORDER.indexOf(need)) {
        Store.updateCourseStatus(course.id, need);
        showToast(`「${course.title}」 → ${Store.statusLabel(need)}`, 'info');
      }
      Store.setActiveMenu(next, { selectedCourseId: course.id });
      window.scrollTo({ top: 0 });
    }));

    // QR 탭 이벤트
    container.querySelector('#chk-allow-walkin')?.addEventListener('change', (e) => {
      Store.updateCourseAllowWalkIn(course.id, e.target.checked);
      showToast(`미신청자 현장 QR 출석 ${e.target.checked ? '허용' : '차단'}으로 설정되었습니다.`, 'info');
    });

    container.querySelectorAll('[data-sim-qr]').forEach((b) => {
      b.addEventListener('click', () => {
        window.AI360App.openQRSimulatorModal(course.id, b.dataset.simQr);
      });
    });

    container.querySelectorAll('[data-dl-qr]').forEach((b) => {
      b.addEventListener('click', () => {
        downloadQRPng(
          b.dataset.qrUrl,
          `AI360_${course.id}_${b.dataset.dlQr}_QR.png`,
          b.dataset.qrLabel,
          `${course.title} (${course.date})`
        );
        showToast('QR 코드 이미지(PNG)가 다운로드되었습니다.', 'success');
      });
    });

    container.querySelectorAll('[data-print-qr]').forEach((b) => {
      b.addEventListener('click', () => {
        const html = `
          <div class="official-doc-sheet qr-poster-sheet">
            <div class="doc-sample-watermark">[시연용 샘플 현장 게시물 · A4 1매 규격]</div>
            <div class="poster-badge">${window.AI360Config.ORG_NAME} AI 360 집합교육 현장 안내</div>
            <h1 class="poster-title">${esc(course.title)}</h1>
            <h2 class="poster-qr-kind">${esc(b.dataset.qrLabel)}</h2>
            <div class="poster-qr-frame">
              ${renderQRSVG(b.dataset.qrUrl, 300, '#0f2942')}
            </div>
            <div class="poster-info-box">
              <div><strong>교육 일시:</strong> ${esc(course.date)} ${esc(course.startTime)} ~ ${esc(course.endTime)} (${course.hours}시간 인정)</div>
              <div><strong>교육 장소:</strong> ${esc(course.place)}</div>
              <div><strong>초빙 강사:</strong> ${esc(course.instructorName)} (${esc(course.instructorOrg)})</div>
            </div>
            <p class="poster-guide">스마트폰 기본 카메라로 위 QR코드를 스캔하면 별도 앱 설치 없이 즉시 처리됩니다.</p>
          </div>
        `;
        window.AI360App.printA4Document(html);
      });
    });

    // 계획서 탭 이벤트
    const getPlanPatch = () => ({
      title: container.querySelector('#plan-title')?.value || docBundle.plan.title,
      background: container.querySelector('#plan-bg')?.value || docBundle.plan.background,
      curriculum: container.querySelector('#plan-curr')?.value || docBundle.plan.curriculum,
      method: container.querySelector('#plan-method')?.value || docBundle.plan.method,
      adminNote: container.querySelector('#plan-admin')?.value || docBundle.plan.adminNote
    });

    container.querySelector('#btn-save-plan')?.addEventListener('click', () => {
      Store.savePlanDoc(course.id, getPlanPatch());
      showToast('교육 계획서 문구가 저장되었습니다.', 'success');
    });

    container.querySelector('#btn-print-plan')?.addEventListener('click', () => {
      const patch = getPlanPatch();
      Store.savePlanDoc(course.id, patch);
      const applyUrl = `https://ai360.motie.go.kr/#qr=apply:${course.id}`;
      window.AI360App.printA4Document(buildOfficialPlanHTML(course, Object.assign({}, docBundle.plan, patch), applyUrl));
    });

    // 안내문 탭 이벤트
    container.querySelector('#btn-copy-messenger')?.addEventListener('click', () => {
      copyText(container.querySelector('#notice-messenger-txt').value, '메신저용 안내 문구가 복사되었습니다.');
    });
    container.querySelector('#btn-copy-email')?.addEventListener('click', () => {
      copyText(container.querySelector('#notice-email-txt').value, '메일용 안내 문구가 복사되었습니다.');
    });
    container.querySelector('#btn-dl-target-excel')?.addEventListener('click', () => {
      const rows = [
        ['연번', '소속기관명', '실국명', '부서명(팀명)', '직급명', '이름', '안내대상과정'],
        ...summary.eligibleList.map((e, i) => [i + 1, e.org, e.bureau, e.dept, e.rank, e.name, course.title])
      ];
      downloadExcel(`AI360_교육대상자명단_${course.id}.xlsx`, '교육대상자', rows);
      showToast('교육 대상자 명단 엑셀 다운로드 완료', 'success');
    });
    container.querySelector('#btn-send-course-notice')?.addEventListener('click', () => {
      const mTxt = container.querySelector('#notice-messenger-txt').value;
      const eTxt = container.querySelector('#notice-email-txt').value;
      const res = Store.sendCourseNotice(course.id, mTxt, eTxt);
      if (res.ok) {
        showToast(`대상자 ${res.eligibleCount}명의 알림함에 교육 안내가 발송되었습니다!`, 'success');
      } else showToast(res.message, 'warning');
    });

    // 신청·수료 명단 탭 이벤트
    container.querySelectorAll('[data-roster-sub]').forEach((b) => {
      b.addEventListener('click', () => {
        rosterSubTab = b.dataset.rosterSub;
        Store.getSession().evidence = ''; lastEvidence = '';
        rerenderCourses(container);
      });
    });

    container.querySelectorAll('[data-manual-complete]').forEach((b) => {
      b.addEventListener('click', () => {
        const empId = b.dataset.manualComplete;
        const reasonInput = container.querySelector(`[data-manual-reason="${empId}"]`);
        const reason = reasonInput ? reasonInput.value : '현장 출석 확인 후 관리자 수동 보정';
        const res = Store.manualCompleteAttendance(course.id, empId, reason);
        showToast(res.message, res.ok ? 'success' : 'warning');
      });
    });

    container.querySelector('#btn-dl-course-roster')?.addEventListener('click', () => {
      let rows = [];
      if (rosterSubTab === 'enrolled') {
        rows = [['연번', '소속기관', '실국', '부서', '직급', '이름', '신청경로', '신청일시']];
        summary.enrollList.forEach((en, i) => {
          const e = Store.getEmployeeById(en.employeeId);
          if (e) rows.push([i + 1, e.org, e.bureau, e.dept, e.rank, e.name, en.channel, en.enrolledAt]);
        });
      } else if (rosterSubTab === 'completed') {
        rows = [['연번', '소속기관', '실국', '부서', '직급', '이름', '인증방식', '인증시각', '수동보정사유']];
        summary.attendList.forEach((at, i) => {
          const e = Store.getEmployeeById(at.employeeId);
          if (e) rows.push([i + 1, e.org, e.bureau, e.dept, e.rank, e.name, at.method, at.checkedAt, at.manualReason || '']);
        });
      } else if (rosterSubTab === 'absent') {
        rows = [['연번', '소속기관', '실국', '부서', '직급', '이름', '신청일시']];
        summary.absentAfterApplyList.forEach(({ enrollment, emp }, i) => {
          rows.push([i + 1, emp.org, emp.bureau, emp.dept, emp.rank, emp.name, enrollment.enrolledAt]);
        });
      } else {
        rows = [['연번', '소속기관', '실국', '부서', '직급', '이름']];
        summary.unappliedList.forEach((e, i) => rows.push([i + 1, e.org, e.bureau, e.dept, e.rank, e.name]));
      }
      downloadExcel(`AI360_${course.id}_${rosterSubTab}_목록.xlsx`, '명단', rows);
      showToast('목록 엑셀 파일이 다운로드되었습니다.', 'success');
    });

    // 결과보고서 탭 이벤트
    const getReportPatch = () => {
      const el = container.querySelector('#rep-text');
      const photos = docBundle.report.photos.slice(0, 4);
      if (!el) return { photos };
      const base = reportParts(summary); const text = el.value.trim();
      if (!text || normReport(text) === normReport(composeReport(base))) return { text: null, textBase: null, title: '', edits: {}, photos };
      return { text, textBase: base, title: splitLines(text)[0].trim(), edits: {}, photos };
    };

    keepReportText = () => {
      const el = container.querySelector('#rep-text');
      if (el && normReport(el.value) !== normReport(reportText(summary))) Store.saveReportDoc(course.id, getReportPatch(), false);
    };

    // 왼쪽 글을 고치면 오른쪽 한글 서식에 바로 반영
    fitReportPreview(container);
    const grow = (el) => { el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 2}px`; }; // 글이 잘리지 않게 칸 높이를 내용에 맞춤
    const repText = container.querySelector('#rep-text');
    const drawReport = () => {
      container.querySelector('#rep-paper .ce-paper-in').innerHTML = buildOfficialReportHTML(summary, repText.value);
      container.querySelector('#rep-reset').hidden = getReportPatch().text === null && !!repText.value.trim();
    };
    if (repText) {
      grow(repText);
      repText.addEventListener('input', () => { grow(repText); drawReport(); });
      container.querySelector('#rep-reset').addEventListener('click', () => {
        if (!window.confirm('고친 내용을 모두 지우고 자동 내용으로 되돌릴까요?')) return;
        repText.value = composeReport(reportParts(summary)); grow(repText); drawReport(); repText.focus();
      });
    }

    container.querySelector('#btn-save-report')?.addEventListener('click', () => {
      Store.saveReportDoc(course.id, getReportPatch(), false);
      showToast('결과보고서 내용이 저장되었습니다.', 'success');
    });

    container.querySelector('#btn-complete-report')?.addEventListener('click', () => {
      // (v8) 확정 한 번에: 강사 평가 저장 → 수료 확정 → e사람 반영 → 수료자 안내
      const patch = getReportPatch(); // 화면이 다시 그려지기 전에 입력값부터 확보
      window.AI360FlowViews.saveQuickEval(container, course);
      const fin = window.AI360FlowViews.finalizeCourse(course.id);
      Store.saveReportDoc(course.id, patch, true);
      showToast(`결과보고 확정! ${fin.message}`, 'success');
    });

    container.querySelector('#btn-print-report')?.addEventListener('click', () => {
      Store.saveReportDoc(course.id, getReportPatch(), false);
      const freshSummary = Store.getCourseSummary(course.id);
      window.AI360App.printA4Document(buildOfficialReportHTML(freshSummary));
    });

    container.querySelector('#rep-photo-input')?.addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      if (!files.length) return;
      const remain = 4 - docBundle.report.photos.length;
      const toRead = files.slice(0, remain);
      const nextPhotos = docBundle.report.photos.slice();
      // 휴대폰 원본 사진도 저장 한도를 넘지 않도록 자동 축소 후 저장
      Promise.all(toRead.map((file) => window.AI360Utils.shrinkImage(file))).then((urls) => {
        urls.forEach((u) => nextPhotos.push(u));
        Store.saveReportDoc(course.id, Object.assign(getReportPatch(), { photos: nextPhotos }), false);
        showToast(`현장 사진 ${urls.length}장이 결과보고서에 자동 배치되었습니다(용량 자동 축소).`, 'success');
      });
    });

    container.querySelector('#btn-add-sample-photo')?.addEventListener('click', () => {
      if (docBundle.report.photos.length >= 4) {
        showToast('현장 사진은 최대 4장까지 첨부 가능합니다.', 'warning');
        return;
      }
      const nextPhotos = docBundle.report.photos.concat([
        createSamplePhotoDataURL(docBundle.report.photos.length + 1, course.title, course.place)
      ]);
      Store.saveReportDoc(course.id, Object.assign(getReportPatch(), { photos: nextPhotos }), false);
      showToast('샘플 현장 일러스트 이미지가 추가되었습니다.', 'info');
    });

    container.querySelectorAll('[data-del-photo]').forEach((b) => {
      b.addEventListener('click', () => {
        const idx = Number(b.dataset.delPhoto);
        const nextPhotos = docBundle.report.photos.filter((_, i) => i !== idx);
        Store.saveReportDoc(course.id, Object.assign(getReportPatch(), { photos: nextPhotos }), false);
      });
    });
  }

  /* =========================================================================
   * 신규 집합교육 등록 모달 (한 화면 입력 -> 등록 즉시 QR·계획서·안내문 생성!)
   * ========================================================================= */
  function openCourseRegisterModal() {
    const db = Store.getDB();
    const html = `
      <div class="modal-header">
        <div>
          <span class="section-eyebrow">한 화면 입력 → 전주기 산출물 자동 생성</span>
          <h3>신규 집합교육 과정 등록</h3>
        </div>
        <div class="btn-row">
          <button type="button" id="btn-autofill-course" class="btn btn-xs btn-outline">✨ 시연용 샘플값 자동 입력</button>
          <button type="button" class="modal-close-btn" data-close-modal="1">✕</button>
        </div>
      </div>
      <form id="course-register-form" class="modal-body form-grid-2">
        <div class="col-span-2">
          <label class="form-label">교육명 *</label>
          <input name="title" required class="form-input" placeholder="예: 현업 보고서 자동화를 위한 생성형 AI·프롬프트 실전 과정">
        </div>
        <div class="col-span-2">
          <label class="form-label">교육 목적 (2~3줄) *</label>
          <textarea name="purpose" required rows="2" class="form-textarea" placeholder="정책 보고서 초안 작성 및 통계 자료 요약 실습을 통해 반복 행정업무 시간을 단축한다."></textarea>
        </div>
        <div>
          <label class="form-label">주제 (10대 교육 분류) *</label>
          <select name="topic" class="form-select">
            ${TOPICS.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="form-label">교육 대상 *</label>
          <select name="targetType" id="reg-target-type" class="form-select">
            <option value="전직원">전직원</option>
            <option value="간부">간부</option>
            <option value="AI리더">AI리더</option>
            <option value="기타">기타</option>
          </select>
        </div>

        <div id="reg-specific-org-wrap" class="col-span-2 hidden-box">
          <div class="form-grid-3">
            <div>
              <label class="form-label">지정 소속기관</label>
              <select name="targetOrg" id="reg-org-sel" class="form-select">
                ${db.orgs.map((o) => `<option value="${esc(o.name)}">${esc(o.name)}</option>`).join('')}
              </select>
            </div>
            <div>
              <label class="form-label">지정 실·국 (선택)</label>
              <input name="targetBureau" class="form-input" placeholder="전체 실·국 (비워두면 기관 전체)">
            </div>
            <div>
              <label class="form-label">지정 부서 (선택)</label>
              <input name="targetDept" class="form-input" placeholder="전체 부서">
            </div>
          </div>
        </div>

        <div>
          <label class="form-label">초빙 강사명 *</label>
          <input name="instructorName" required class="form-input" placeholder="예: 정약용">
        </div>
        <div>
          <label class="form-label">강사 소속 · 직위 *</label>
          <input name="instructorOrg" required class="form-input" placeholder="예: 한국지능정보사회진흥원 수석연구원">
        </div>

        <div>
          <label class="form-label">교육 일자 *</label>
          <input type="date" name="date" value="2026-11-27" required class="form-input">
        </div>
        <div>
          <label class="form-label">시작 ~ 종료 시각 (이수시간 자동 계산) *</label>
          <div class="time-calc-row">
            <input type="time" name="startTime" id="reg-start" value="13:30" required class="form-input">
            <span>~</span>
            <input type="time" name="endTime" id="reg-end" value="17:30" required class="form-input">
            <span id="reg-hours-badge" class="hours-auto-badge">자동 계산: 4시간</span>
          </div>
        </div>

        <div>
          <label class="form-label">교육 장소 *</label>
          <input name="place" required class="form-input" value="세종청사 13동 대회의실">
        </div>
        <div>
          <label class="form-label">정원(명) *</label>
          <input type="number" name="capacity" value="60" min="5" max="1000" required class="form-input">
        </div>

        <div>
          <label class="form-label">신청 시작일 ~ 마감일 *</label>
          <div class="time-calc-row">
            <input type="date" name="applyStart" value="2026-11-02" required class="form-input">
            <span>~</span>
            <input type="date" name="applyEnd" value="2026-11-24" required class="form-input">
          </div>
        </div>
        <div>
          <label class="form-label">필수교육 여부 &amp; 수료 기준</label>
          <div class="time-calc-row">
            <select name="required" class="form-select" style="max-width:140px">
              <option value="no">해당 없음</option>
              <option value="yes">해당 (필수교육)</option>
            </select>
            <input name="completionRule" class="form-input" value="현장 QR 출석 인증">
          </div>
        </div>

        <div class="col-span-2 modal-footer-bar">
          <button type="button" class="btn btn-ghost" data-close-modal="1">취소</button>
          <button type="submit" class="btn btn-primary btn-lg">교육 등록 및 QR·계획서·안내문 즉시 생성</button>
        </div>
      </form>
    `;

    const modalEl = window.AI360App.openModal(html, 'modal-lg');

    const updateHours = () => {
      const st = modalEl.querySelector('#reg-start').value;
      const et = modalEl.querySelector('#reg-end').value;
      const h = calcDurationHours(st, et);
      modalEl.querySelector('#reg-hours-badge').textContent = `자동 계산: ${h}시간`;
    };
    modalEl.querySelector('#reg-start').addEventListener('change', updateHours);
    modalEl.querySelector('#reg-end').addEventListener('change', updateHours);

    modalEl.querySelector('#reg-target-type').addEventListener('change', (e) => {
      const box = modalEl.querySelector('#reg-specific-org-wrap');
      box.style.display = e.target.value === '특정 기관·실국·부서 지정' ? 'block' : 'none';
    });

    modalEl.querySelector('#btn-autofill-course').addEventListener('click', () => {
      const f = modalEl.querySelector('#course-register-form');
      f.elements.title.value = '행정 생산성 2배 향상! 생성형 AI 기안·검토보고서 실전 특강';
      f.elements.purpose.value = '산업·통상 현안 검토보고서 및 보도자료 초안 작성 시 생성형 AI와 구조화 프롬프트를 안전하게 활용하여 반복 행정 시간을 단축한다.';
      f.elements.topic.value = '프롬프트 엔지니어링';
      f.elements.targetType.value = '전직원';
      f.elements.instructorName.value = '최세진';
      f.elements.instructorOrg.value = '공공지능행정혁신센터 수석교수';
      f.elements.place.value = '정부세종청사 13동 대회의실';
      f.elements.capacity.value = '80';
      f.elements.required.value = 'yes';
      updateHours();
      showToast('시연용 샘플 입력값이 채워졌습니다.', 'info');
    });

    modalEl.querySelector('#course-register-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const created = Store.registerCourse({
        title: fd.get('title'),
        purpose: fd.get('purpose'),
        topic: fd.get('topic'),
        targetType: fd.get('targetType'),
        targetOrg: fd.get('targetOrg'),
        targetBureau: fd.get('targetBureau'),
        targetDept: fd.get('targetDept'),
        instructorName: fd.get('instructorName'),
        instructorOrg: fd.get('instructorOrg'),
        date: fd.get('date'),
        startTime: fd.get('startTime'),
        endTime: fd.get('endTime'),
        place: fd.get('place'),
        capacity: Number(fd.get('capacity')),
        applyStart: fd.get('applyStart'),
        applyEnd: fd.get('applyEnd'),
        required: fd.get('required') === 'yes',
        completionRule: fd.get('completionRule')
      });
      adminCourseFilter = 'ALL';
      activeWorkspaceTab = 'qr';
      window.AI360App.closeModal();
      Store.setActiveMenu('edu-demand', { selectedCourseId: created.id });
      showToast(`「${created.title}」 등록 완료! QR 3종·계획서·안내문이 자동 생성되었습니다.`, 'success');
    });
  }

  /* 등록된 교육 정보 수정 */
  function openCourseEditModal(courseId) {
    const db = Store.getDB();
    const c = db.courses.find((x) => x.id === courseId);
    if (!c) return;
    const done = db.completions.filter((x) => x.courseId === c.id).length;
    // 이전 구분으로 만든 교육은 그 값을 그대로 보여 주고(대상이 저절로 바뀌지 않게), 새로 고를 수 있는 것은 4가지
    const targets = window.AI360Seed.TARGET_TYPES.slice();
    const oldTarget = targets.includes(c.targetType) ? '' : c.targetType;
    const V = window.AI360AIViews;
    const ex = V.courseExtras(c.id);
    const canSend = ['등록', '안내', '신청 중', '신청 마감'].includes(c.status);
    const html = `
      <div class="modal-header">
        <div>
          <span class="section-eyebrow">${esc(c.id)} · ${esc(Store.statusLabel(c.status))}</span>
          <h3>교육 정보 수정</h3>
        </div>
        <button type="button" class="modal-close-btn" data-close-modal="1">✕</button>
      </div>
      <form id="course-edit-form" class="modal-body form-grid-2">
        ${c.noticeSent ? '<div class="col-span-2 ce-note">📣 이미 신청 안내를 보낸 교육입니다. 일자·시간·장소를 바꾸면 저장 후 <strong>[안내 발송(재발송)]</strong>으로 다시 알려 주세요.</div>' : ''}
        ${done ? `<div class="col-span-2 ce-note">🎓 수료자 ${done}명이 있습니다. 시간을 바꿔 이수시간이 달라지면 수료자 인정시간도 함께 고쳐집니다.</div>` : ''}
        <div class="col-span-2"><label class="form-label">교육명 *</label><input name="title" required class="form-input" value="${esc(c.title)}"></div>
        <div>
          <span class="form-label">필수교육 여부</span>
          <label class="gx-req-chk"><input type="checkbox" name="required" ${c.required ? 'checked' : ''}> 📌 해당 (필수교육)</label>
          <div id="ce-reqg" ${c.required ? '' : 'hidden'}>${window.AI360Req.pickerHTML(c.required ? window.AI360Req.reqGroupsOf(c) : window.AI360Req.defaultGroups(c), 'reqg')}</div>
        </div>
        <div><label class="form-label">주제</label><select name="topic" class="form-select">${TOPICS.map((t) => `<option ${t === c.topic ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
        <div><label class="form-label">일자 *</label><input type="date" name="date" required class="form-input" value="${esc(c.date)}"></div>
        <div><label class="form-label">교육 시간</label><div class="flex-row gap-8"><input type="time" name="startTime" class="form-input" value="${esc(c.startTime)}"><span>~</span><input type="time" name="endTime" class="form-input" value="${esc(c.endTime)}"></div><small class="text-muted" id="ce-hours">이수시간 ${c.hours}시간</small></div>
        <div><label class="form-label">장소</label><input name="place" class="form-input" value="${esc(c.place)}"></div>
        <div><label class="form-label">정원</label><input type="number" name="capacity" min="1" class="form-input" value="${esc(c.capacity)}"></div>
        <div><label class="form-label">교육 대상</label><select name="targetType" class="form-select">${oldTarget ? `<option value="${esc(oldTarget)}" selected>${esc(oldTarget)} — 이전 구분</option>` : ''}${targets.map((t) => `<option ${t === c.targetType ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select><small class="text-muted" id="ce-target-n"></small></div>
        <div><label class="form-label">신청 기간</label><div class="flex-row gap-8"><input type="date" name="applyStart" class="form-input" value="${esc(c.applyStart || '')}"><span>~</span><input type="date" name="applyEnd" class="form-input" value="${esc(c.applyEnd || '')}"></div></div>
        <div><label class="form-label">강사</label><input name="instructorName" class="form-input" value="${esc(c.instructorName)}"></div>
        <div><label class="form-label">강사 소속</label><input name="instructorOrg" class="form-input" value="${esc(c.instructorOrg)}"></div>
        <div class="col-span-2"><label class="form-label">교육 목적</label><textarea name="purpose" rows="2" class="form-textarea">${esc(c.purpose || '')}</textarea></div>
        <div class="col-span-2 ce-checks">
          <label><input type="checkbox" name="confirmed" ${ex.confirmed ? 'checked' : ''}> <span>강사 <strong>섭외 확정</strong> (수락 받음)</span></label>
          <label><input type="checkbox" name="materials" ${ex.materials ? 'checked' : ''} ${ex.materialsLocked ? 'disabled' : ''}> <span>강사 <strong>교재</strong>를 받아 공개합니다 <small class="text-muted">${ex.materialsLocked ? '(이미 받은 교재가 있어 끌 수 없습니다)' : '(체크하면 교재 요청이 자동 생성)'}</small></span></label>
        </div>
        <div class="col-span-2" id="ce-plan" ${ex.planText ? '' : 'hidden'}><div class="flex-between mb-6"><label class="form-label mb-0" for="ce-plan-text">교육계획서 초안 <small class="text-muted">고칠 수 있습니다</small></label><button type="button" class="btn btn-xs btn-outline" id="ce-print">🖨️ A4</button></div><div id="ce-plan-busy"></div><div class="info-Banner warn mb-6" id="ce-plan-old" hidden>예전 형식으로 작성된 계획서입니다. 아래 [교육계획서 초안]을 다시 누르면 새 한글 서식의 내용으로 바뀝니다.</div><div class="ce-plan-split" id="ce-plan-split"><textarea id="ce-plan-text" class="form-textarea" spellcheck="false">${esc(ex.planText)}</textarea><div class="ce-paper" id="ce-paper" aria-label="한글 서식 미리보기"><div class="ce-paper-in"></div></div></div></div>
        <div class="col-span-2 ce-foot">
          <div class="btn-row">
            <button type="button" class="btn btn-ai" id="ce-draft">교육계획서 초안</button>
            <button type="button" class="btn btn-outline" id="ce-send" ${canSend ? '' : 'disabled title="신청을 받는 중인 교육만 안내를 보낼 수 있습니다"'}>${c.noticeSent ? '안내 재발송' : '안내발송'}</button>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-outline" data-close-modal="1">취소</button>
            <button type="submit" class="btn btn-primary">💾 수정 저장</button>
          </div>
          <small class="text-muted">[교육계획서 초안]과 [안내발송]을 누르면 위에서 고친 내용이 먼저 저장됩니다.</small>
        </div>
      </form>`;
    const modalEl = window.AI360App.openModal(html, 'modal-lg');
    const form = modalEl.querySelector('#course-edit-form');
    form.elements.required.addEventListener('change', () => { form.querySelector('#ce-reqg').hidden = !form.elements.required.checked; });
    window.AI360Req.bindExclusive(form.querySelector('#ce-reqg'));
    const updTarget = () => {
      const v = form.elements.targetType.value;
      const n = db.employees.filter((x) => window.AI360Seed.isEmployeeEligibleForCourse(x, Object.assign({}, c, { targetType: v }))).length;
      const el = form.querySelector('#ce-target-n');
      el.textContent = n ? `해당 직원 ${n.toLocaleString()}명` : `⚠️ 해당 직원이 없습니다. 설정·목록 › 교육생에서 「${v}」를 먼저 체크하세요.`;
    };
    form.elements.targetType.addEventListener('change', updTarget); updTarget();
    const updHours = () => {
      const h = window.AI360Utils.calcDurationHours(form.elements.startTime.value, form.elements.endTime.value);
      const el = form.querySelector('#ce-hours'); if (el) el.textContent = h ? `이수시간 ${h}시간` : '⚠️ 종료 시간이 시작 시간보다 늦어야 합니다';
    };
    form.elements.startTime.addEventListener('change', updHours);
    form.elements.endTime.addEventListener('change', updHours);
    const planBox = form.querySelector('#ce-plan-text');
    let planSaved = planBox.value;
    // 오른쪽 한글 서식 미리보기 — 왼쪽 글을 고치면 바로 반영
    const paper = form.querySelector('#ce-paper');
    const showPaper = () => {
      const open = !form.querySelector('#ce-plan').hidden;
      modalEl.querySelector('.modal-dialog').classList.toggle('ce-wide', open);
      if (!open) return;
      form.querySelector('#ce-plan-old').hidden = !/^\s*■/m.test(planBox.value);
      const page = paper.querySelector('.ce-paper-in');
      page.innerHTML = V.planSheetHTML(planBox.value);
      page.style.zoom = Math.max(0.3, paper.clientWidth / 794); // A4 너비(794px)를 칸 너비에 맞춤
    };
    planBox.addEventListener('input', showPaper);
    const onResize = () => { if (!form.isConnected) { window.removeEventListener('resize', onResize); return; } showPaper(); };
    window.addEventListener('resize', onResize);
    showPaper();
    // 화면의 내용을 저장. 실패하면 null
    const save = () => {
      if (!form.reportValidity()) return null;
      const fd = new FormData(form);
      const res = Store.updateCourse(c.id, {
        title: fd.get('title'), required: form.elements.required.checked, reqGroups: fd.getAll('reqg'), topic: fd.get('topic'),
        date: fd.get('date'), startTime: fd.get('startTime'), endTime: fd.get('endTime'),
        place: fd.get('place'), capacity: Number(fd.get('capacity')), targetType: fd.get('targetType'),
        applyStart: fd.get('applyStart'), applyEnd: fd.get('applyEnd'),
        instructorName: fd.get('instructorName'), instructorOrg: fd.get('instructorOrg'), purpose: fd.get('purpose')
      });
      if (!res.ok) { showToast(res.message, 'warning'); return null; }
      const extra = V.saveCourseExtras(c.id, { confirmed: form.elements.confirmed.checked, materials: form.elements.materials.checked });
      if (planBox.value !== planSaved) { V.setCoursePlanText(c.id, planBox.value); planSaved = planBox.value; extra.push('교육계획서 초안'); }
      res.extra = extra;
      return res;
    };
    const refresh = () => Store.setActiveMenu(Store.getSession().activeMenu, { selectedCourseId: c.id });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const res = save();
      if (!res) return;
      window.AI360App.closeModal();
      const any = res.changed.length || res.extra.length;
      let msg = any ? `「${c.title}」 교육 정보를 수정했습니다.` : res.message;
      if (res.fixedComp) msg += ` 수료자 ${res.fixedComp}명 인정시간도 정정했습니다.`;
      if (res.noticeSent && res.changed.some((k) => ['date', 'startTime', 'endTime', 'place', 'title'].includes(k))) msg += ' 바뀐 내용은 안내 재발송으로 알려 주세요.';
      showToast(msg, any ? 'success' : 'info');
      refresh();
    });
    form.querySelector('#ce-draft').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      if (planBox.value.trim() && !window.confirm('지금 있는 계획서를 새 초안으로 바꿀까요?')) return;
      if (!save()) return;
      btn.disabled = true; btn.textContent = '작성 중…';
      form.querySelector('#ce-plan').hidden = false; form.querySelector('#ce-plan-split').hidden = true; form.querySelector('#ce-plan-old').hidden = true;
      const busy = form.querySelector('#ce-plan-busy'); busy.innerHTML = window.AI360AI.loadingHTML('교육계획서 초안');
      busy.scrollIntoView({ block: 'nearest' });
      try {
        const r = await V.draftPlanForCourse(c.id);
        planBox.value = r.text; planSaved = r.text;
        showToast(`「${c.title}」 교육계획서 초안을 작성해 저장했습니다.`, 'success');
        refresh();
      } catch (err) { showToast('계획서 초안 작성에 실패했습니다. 다시 눌러 주세요.', 'warning'); }
      busy.innerHTML = ''; form.querySelector('#ce-plan-split').hidden = false; showPaper(); btn.disabled = false; btn.textContent = '교육계획서 초안';
    });
    form.querySelector('#ce-print').addEventListener('click', () => V.printPlanText(planBox.value));
    form.querySelector('#ce-send').addEventListener('click', () => {
      if (!save()) return;
      const r = Store.sendCourseNotice(c.id);
      if (!r.ok) { showToast(r.message, 'warning'); return; }
      window.AI360App.closeModal();
      showToast(`「${c.title}」 대상자 ${r.eligibleCount.toLocaleString()}명에게 안내를 발송했습니다.`, 'success');
      refresh();
    });
  }

  window.AI360AdminViews = {
    renderAdminMenu,
    openCourseEditModal,
    openCourseRegisterModal
  };
})();

