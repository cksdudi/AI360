/**
 * AI 360 — v5 업무 흐름 중심 메뉴 재구성
 *  [교육관리] 1.강사섭외 → 2.교육계획 → 3.수요조사 → 4.출석체크 → 5.만족도 → 6.결과보고 → 7.상시학습  (교재는 목록관리 › 교육과정 목록)
 *  [성과관리] 1.역량진단(연 1회) · 2.연간 교육현황 · 3.AI 교육성과 보고비서
 *  [목록관리] 1.교육생 목록 · 2.교육과정 목록 · 3.교육 수료생 목록 · 4.AI 모델 연결 설정 · 5.담당자 지정
 */
(function () {
  'use strict';

  const { esc, showToast, downloadExcel } = window.AI360Utils;
  const { formatTargetSummary } = window.AI360Seed;
  const Store = window.AI360Store;
  const db = () => Store.getDB();

  /* =========================================================================
   * 업무 흐름 정의
   * ========================================================================= */
  // (v8) 교육 1건 필수 4단계 — 단계 정의는 flow-config.js 한 곳
  const EDU_FLOW = window.AI360Flow.STEPS.map((s) => ({ id: s.id, no: s.no, label: s.label, short: s.short, icon: s.icon, desc: s.desc }));
  const PERF_FLOW = [];
  const LIST_FLOW = [
    { id: 'admin-roster', no: 1, label: '교육생 목록' },
    { id: 'list-courses', no: 2, label: '교육과정 목록' },
    { id: 'list-completions', no: 3, label: '교육 수료생 목록' },
    { id: 'admin-ai-settings', no: 4, label: 'AI 모델 연결 설정' }
  ];

  // 교육관리 단계별 화면 구성 (views-admin의 과정 워크스페이스를 단계별 탭으로 재사용)
  //   tabs = 이 단계에서 바로 보이는 화면(필수) · more = [더보기]를 눌러야 열리는 화면(필요할 때만)
  const STAGES = {
    'edu-demand': {
      menuId: 'edu-demand', eyebrow: '② 신청받기', title: '신청받기',
      desc: '안내 발송 한 번 → 신청 현황이 실시간으로 쌓입니다 · QR · 명부 · 교재는 [더보기]',
      tabs: [['demand', '신청 현황']],
      more: [['notice', '안내 문구 수정'], ['qr', '신청 QR · 게시물'], ['materials', '교재']],
      qrTypes: ['apply'],
      focus: ['신청 중', '신청 마감']
    },
    'edu-attend': {
      menuId: 'edu-attend', eyebrow: '③ 교육 당일', title: '교육 당일',
      desc: '출석 QR 하나로 출석 인증 · 교육이 끝나면 같은 QR로 만족도까지 · 예외 처리는 접어 두었습니다',
      tabs: [['day', '출석 QR · 현황']],
      more: [['roster', '전체 명단 · 엑셀'], ['qr', 'QR 게시물 인쇄']],
      qrTypes: ['attend'],
      focus: ['교육 당일(출석 인증)']
    },
    'edu-report': {
      menuId: 'edu-report', eyebrow: '④ 마무리', title: '마무리',
      desc: '교육 실적과 만족도가 담긴 결과보고서를 확정하면 수료 · e사람 반영 · 수료자 안내가 한 번에 끝납니다',
      tabs: [['report', '결과보고 · 확정']],
      more: [['roster', '신청 · 출석 명단'], ['satisfaction', '만족도 결과'], ['esaram', '상시학습 반영'], ['plan', '교육계획서(참고)'], ['materials', '교재']],
      focus: ['만족도 조사', '결과보고 완료']
    }
  };
  STAGES['edu-materials'] = STAGES['edu-demand'];

  function nextStageOf(menuId) {
    const i = EDU_FLOW.findIndex((s) => s.id === menuId);
    return i >= 0 && i < EDU_FLOW.length - 1 ? EDU_FLOW[i + 1] : null;
  }

  // 과정 상태 → 지금 해야 할 단계 메뉴
  function stageMenuForCourse(course) {
    if (!course) return 'edu-demand';
    return window.AI360Flow.stepOfStatus(course.status);
  }

  /* =========================================================================
   * 공통: 교육관리 업무 흐름 바
   * ========================================================================= */
  function flowNavHTML(activeId) {
    const s = Store.getSession();
    const course = db().courses.find((c) => c.id === s.selectedCourseId);
    const showCourse = course && STAGES[activeId];
    // 완료된 교육은 4단계 모두 완료 표시
    const curIdx = showCourse ? (course.status === '결과보고 완료' ? EDU_FLOW.length : EDU_FLOW.findIndex((x) => x.id === stageMenuForCourse(course))) : -1;
    return `
      <div class="flow-nav flow-nav-4">
        <div class="flow-nav-head">
          <span class="flow-nav-kicker">교육 1건 · 필수 4단계</span>
          ${showCourse ? `<span class="flow-nav-course"><strong>${esc(course.title)}</strong> · ${esc(course.date)} · 현재 <b>${esc(Store.statusLabel(course.status))}</b></span>` : ''}
        </div>
        <div class="flow-nav-steps">
          ${EDU_FLOW.map((st, i) => `
            <button class="flow-step ${st.id === activeId ? 'active' : ''} ${curIdx >= 0 && i < curIdx ? 'done' : ''}" data-flow-go="${st.id}">
              <span class="fs-no">${st.no}</span><span class="fs-label">${esc(st.short)}</span>
            </button>${i < EDU_FLOW.length - 1 ? '<span class="flow-arrow">›</span>' : ''}`).join('')}
        </div>
      </div>
    `;
  }

  function bindFlowNav(container) {
    container.querySelectorAll('[data-flow-go]').forEach((b) =>
      b.addEventListener('click', () => { Store.setActiveMenu(b.dataset.flowGo); window.scrollTo({ top: 0 }); })
    );
    container.querySelectorAll('[data-next-stage]').forEach((b) =>
      b.addEventListener('click', () => { Store.setActiveMenu(b.dataset.nextStage); window.scrollTo({ top: 0 }); })
    );
  }

  function prependFlowNav(container, activeId) {
    if (!EDU_FLOW.some((s) => s.id === activeId)) return; // 설정·목록 화면에는 흐름바를 넣지 않음
    ensureV5();
    const wrap = document.createElement('div');
    wrap.innerHTML = flowNavHTML(activeId);
    const el = wrap.firstElementChild;
    container.prepend(el);
    bindFlowNav(el);
  }

  function nextStageButtonHTML(menuId) {
    const n = nextStageOf(menuId);
    return n ? `<button class="btn btn-sm btn-primary" data-next-stage="${n.id}">다음 단계: ${n.no}. ${esc(n.label)} →</button>` : '';
  }

  /* =========================================================================
   * v5 데이터 (교재 · 참석자 명부 스캔 · 상시학습 안내)
   * ========================================================================= */
  function ensureV5() {
    const d = db();
    let changed = false;
    if (!Array.isArray(d.materials)) {
      d.materials = [];
      d.courses.forEach((c, i) => {
        if (['만족도 조사', '결과보고 완료'].includes(c.status)) {
          d.materials.push({
            id: `MAT-${c.id}-1`, courseId: c.id, title: `${c.title} 강의교안`, fileName: `${c.id}_강의교안.pdf`, size: 1800000 + i * 73000,
            source: `${c.instructorName} 강사 제출`, status: '공개', requestedAt: `${c.date.slice(0, 8)}01 10:00`, receivedAt: `${c.date} 09:00`, publishedAt: `${c.date} 09:30`, dataURL: null
          });
          if (i % 2 === 0) {
            d.materials.push({
              id: `MAT-${c.id}-2`, courseId: c.id, title: '실습 워크북', fileName: `${c.id}_실습워크북.xlsx`, size: 420000 + i * 11000,
              source: `${c.instructorName} 강사 제출`, status: '공개', requestedAt: `${c.date.slice(0, 8)}01 10:00`, receivedAt: `${c.date} 09:00`, publishedAt: `${c.date} 09:40`, dataURL: null
            });
          }
        } else if (['신청 중', '신청 마감', '교육 당일(출석 인증)'].includes(c.status)) {
          d.materials.push({
            id: `MAT-${c.id}-1`, courseId: c.id, title: `${c.title} 강의교안`, fileName: '', size: 0,
            source: `${c.instructorName} 강사`, status: '요청', requestedAt: '2026-11-03 14:00', receivedAt: null, publishedAt: null, dataURL: null
          });
        }
      });
      changed = true;
    }
    if (changed) Store.saveDB(false);
  }

  function fmtSize(n) {
    if (!n) return '-';
    return n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.round(n / 1024)}KB`;
  }

  function downloadMaterial(m) {
    if (m.dataURL) {
      const a = document.createElement('a'); a.href = m.dataURL; a.download = m.fileName || m.title; a.click();
      return;
    }
    // 시드 교재: 시연용 안내 파일 생성
    const blob = new Blob([`[시연용 샘플 교재]\n${m.title}\n출처: ${m.source}\n\n※ 실제 운영 시 강사가 제출한 교재 파일이 내려받아집니다.`], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${m.title}(샘플).txt`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  /* =========================================================================
   * [교육관리 2] 수요조사 — 응답자 · 참석자 명부(서명용)
   * ========================================================================= */
  function demandTabHTML(summary) {
    const { course } = summary;
    const rate = summary.eligibleList.length ? Math.round((summary.enrollList.length / summary.eligibleList.length) * 1000) / 10 : 0;
    // (v8) 신청받기의 필수 행동은 「안내 발송」 하나 — 기본 문안이 이미 작성되어 있어 버튼 한 번이면 끝
    const notice = course.noticeSent
      ? `<div class="info-Banner ok mb-12 notice-one-line"><span>✓ 안내 발송 완료 (${esc(course.noticeSentAt)}) — 대상자 ${summary.eligibleList.length}명 알림함에 게시됨</span><span class="btn-row"><button class="btn btn-xs btn-outline" id="btn-notice-quick">📣 재안내(미신청자 독려)</button><button class="btn btn-xs btn-ghost" data-open-more="notice">문구 수정</button></span></div>`
      : `<div class="info-Banner warn mb-12 notice-one-line"><span>⚡ 아직 안내를 보내지 않았습니다. 기본 문안(메신저 · 메일)이 작성되어 있어 한 번에 발송합니다.</span><span class="btn-row"><button class="btn btn-primary" id="btn-notice-quick">📣 안내 발송 (기본 문안)</button><button class="btn btn-xs btn-ghost" data-open-more="notice">문구 수정</button></span></div>`;
    return `
      <div class="card-header">
        <div>
          <h3>신청 현황 · 참석자 명부</h3>
        </div>
        <div class="btn-row">
          <button class="btn btn-outline" data-open-more="qr">📱 신청 QR 열기</button>
          <button class="btn btn-outline" id="btn-roster-xlsx" ${summary.enrollList.length ? '' : 'disabled'}>📥 명부 엑셀</button>
          <button class="btn btn-outline" id="btn-roster-print" ${summary.enrollList.length ? '' : 'disabled'}>🖨️ 명부(서명란) 인쇄</button>
        </div>
      </div>
      ${notice}
      <div class="kpi-grid kpi-grid-4 mb-12">
        <div class="kpi-card"><div class="kpi-label">조사 대상</div><div class="kpi-value">${summary.eligibleList.length}<small>명</small></div><div class="kpi-sub">${esc(formatTargetSummary(course))}</div></div>
        <div class="kpi-card"><div class="kpi-label">참석 희망 응답</div><div class="kpi-value">${summary.enrollList.length}<small>명</small></div><div class="kpi-sub">응답률 ${rate}%</div></div>
        <div class="kpi-card"><div class="kpi-label">정원 대비</div><div class="kpi-value">${summary.enrollRateOfCap}<small>%</small></div><div class="kpi-sub">정원 ${course.capacity}명</div></div>
        <div class="kpi-card"><div class="kpi-label">미응답</div><div class="kpi-value">${summary.unappliedList.length}<small>명</small></div><div class="kpi-sub">부서 담당자 독려 대상</div></div>
      </div>
      <div class="table-wrap" style="max-height:380px;overflow:auto">
        ${summary.enrollList.length ? `<table class="data-table">
          <thead><tr><th>연번</th><th>소속기관</th><th>실·국 / 부서</th><th>직급</th><th>성명</th><th>응답 경로</th><th>응답일시</th></tr></thead>
          <tbody>${summary.enrollList.map((en, i) => {
            const e = Store.getEmployeeById(en.employeeId);
            return e ? `<tr><td>${i + 1}</td><td>${esc(e.org)}</td><td>${esc(e.bureau)} &gt; ${esc(e.dept)}</td><td>${esc(e.rank)}</td><td><strong>${esc(e.name)}</strong></td><td><span class="badge-subtle">${esc(en.channel)}</span></td><td>${esc(en.enrolledAt)}</td></tr>` : '';
          }).join('')}</tbody></table>` : '<div class="empty-hint">아직 수요조사 응답자가 없습니다. ① 안내 발송 → ② QR 게시 순서로 진행하세요.</div>'}
      </div>
    `;
  }

  function rosterRows(summary) {
    return summary.enrollList.map((en) => Store.getEmployeeById(en.employeeId)).filter(Boolean);
  }

  function bindDemandTab(container, summary) {
    const { course } = summary;
    container.querySelector('#btn-notice-quick')?.addEventListener('click', () => {
      const res = Store.sendCourseNotice(course.id);
      if (res.ok) showToast(`대상자 ${res.eligibleCount}명의 알림함에 교육 안내가 발송되었습니다.`, 'success');
      else showToast(res.message, 'warning');
    });
    container.querySelector('#btn-roster-xlsx')?.addEventListener('click', () => {
      const rows = [['연번', '소속기관', '실·국', '부서', '직급', '성명', '서명']];
      rosterRows(summary).forEach((e, i) => rows.push([i + 1, e.org, e.bureau, e.dept, e.rank, e.name, '']));
      downloadExcel(`참석자명부_${course.title}.xlsx`, '참석자명부', rows);
    });
    container.querySelector('#btn-roster-print')?.addEventListener('click', () => {
      const list = rosterRows(summary);
      const html = `
        <div class="official-doc-sheet roster-sheet">
          <div class="doc-header-org">${window.AI360Config.ORG_NAME.split('').join(' ')}</div>
          <h1 class="doc-main-title">「${esc(course.title)}」 참석자 명부</h1>
          <div class="doc-sub-meta"><span>일시: ${esc(course.date)} ${esc(course.startTime)}~${esc(course.endTime)}</span><span>장소: ${esc(course.place)}</span></div>
          <table class="roster-sign-table">
            <thead><tr><th style="width:8%">연번</th><th style="width:20%">소속</th><th style="width:24%">부서</th><th style="width:12%">직급</th><th style="width:14%">성명</th><th>서명</th></tr></thead>
            <tbody>${list.map((e, i) => `<tr><td>${i + 1}</td><td>${esc(e.org)}</td><td>${esc(e.dept)}</td><td>${esc(e.rank)}</td><td>${esc(e.name)}</td><td></td></tr>`).join('')}
            ${Array.from({ length: 5 }).map((_, k) => `<tr><td>${list.length + k + 1}</td><td></td><td></td><td></td><td></td><td></td></tr>`).join('')}</tbody>
          </table>
          <p class="roster-foot">※ 사전 신청 ${list.length}명 · 현장 참석자는 빈 칸에 기재 · 서명된 명부는 「마무리」에서(선택) 첨부</p>
        </div>`;
      window.AI360App.printA4Document(html);
    });
  }

  /* =========================================================================
   * [교육관리 5] 결과보고 — 서명된 참석자 명부 업로드
   * ========================================================================= */
  function rosterUploadHTML(summary) {
    const scan = summary.docBundle.report.rosterScan;
    return `
      <div class="photo-upload-box mt-12">
        <div class="flex-between mb-8">
          <label class="form-label mb-0">🖊️ 서명된 참석자 명부 업로드 (스캔 이미지 · PDF)</label>
          <span class="text-muted">출석 인증 ${summary.attendList.length}명</span>
        </div>
        ${scan ? `
          <div class="scan-file-row">
            <span>📎 <strong>${esc(scan.name)}</strong> (${fmtSize(scan.size)}) · ${esc(scan.uploadedAt)}</span>
            <span class="btn-row">${scan.dataURL ? `<a class="btn btn-xs btn-outline" href="${scan.dataURL}" download="${esc(scan.name)}">열기</a>` : ''}<button type="button" class="btn btn-xs btn-ghost" id="btn-del-roster-scan">삭제</button></span>
          </div>` : `
          <input type="file" id="rep-roster-input" accept="image/*,application/pdf" class="form-input">
          <p class="text-muted mt-6">서명 명부 스캔본 업로드 (2MB 이하)</p>`}
      </div>
    `;
  }

  function bindRosterUpload(container, summary) {
    const { course } = summary;
    container.querySelector('#rep-roster-input')?.addEventListener('change', (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const save = (dataURL) => {
        Store.saveReportDoc(course.id, { rosterScan: { name: f.name, size: f.size, uploadedAt: Store.nowStr(), dataURL } });
        showToast('서명된 참석자 명부가 업로드되었습니다.', 'success');
      };
      if (f.size > 2 * 1024 * 1024) { showToast('2MB를 넘는 파일은 파일 정보만 기록됩니다(시연 환경 저장 한도).', 'warning'); save(null); return; }
      const rd = new FileReader();
      rd.onload = () => save(rd.result);
      rd.readAsDataURL(f);
    });
    container.querySelector('#btn-del-roster-scan')?.addEventListener('click', () => {
      Store.saveReportDoc(course.id, { rosterScan: null });
    });
  }

  /* =========================================================================
   * [교육관리 7] 교재 관리
   * ========================================================================= */
  function materialsTabHTML(summary) {
    ensureV5();
    const { course } = summary;
    const list = db().materials.filter((m) => m.courseId === course.id);
    const rct = (db().recruitments || []).find((r) => r.courseId === course.id);
    const badge = (st) => `<span class="mat-status st-${st === '공개' ? 'pub' : st === '접수' ? 'rcv' : 'req'}">${esc(st)}</span>`;
    return `
      <div class="card-header">
        <div>
          <h3>교재 요청 → 접수 → 공개</h3>
        </div>
        <div class="btn-row">
          <button class="btn btn-outline" id="btn-mat-request">✉️ 강사에게 교재 요청</button>
          <label class="btn btn-primary" style="cursor:pointer">📤 받은 교재 등록<input type="file" id="mat-file" style="display:none"></label>
        </div>
      </div>
      <div class="mat-flow mb-12">
        <span class="${list.some((m) => m.status === '요청') ? 'on' : ''}">① 요청</span><span>›</span>
        <span class="${list.some((m) => m.status === '접수') ? 'on' : ''}">② 접수(검토)</span><span>›</span>
        <span class="${list.some((m) => m.status === '공개') ? 'on' : ''}">③ 공개(교육생 열람)</span>
      </div>
      ${list.length ? `<table class="data-table">
        <thead><tr><th>교재명</th><th>파일</th><th>상태</th><th>일시</th><th></th></tr></thead>
        <tbody>${list.map((m) => `<tr>
          <td><strong>${esc(m.title)}</strong><br><small class="text-muted">${esc(m.source)}</small></td>
          <td>${m.fileName ? `${esc(m.fileName)} <small class="text-muted">(${fmtSize(m.size)})</small>` : '<span class="text-muted nowrap">미제출</span>'}</td>
          <td>${badge(m.status)}</td>
          <td class="nowrap"><small>${esc(m.publishedAt || m.receivedAt || m.requestedAt || '-')}</small></td>
          <td class="btn-row">
            ${m.status === '접수' ? `<button class="btn btn-xs btn-primary" data-mat-pub="${esc(m.id)}">✓ 최종 등록(공개)</button>` : ''}
            ${m.status === '공개' ? `<button class="btn btn-xs btn-ghost" data-mat-unpub="${esc(m.id)}">공개 취소</button>` : ''}
            ${m.fileName ? `<button class="btn btn-xs btn-outline" data-mat-dl="${esc(m.id)}">내려받기</button>` : ''}
            <button class="btn btn-xs btn-ghost" data-mat-del="${esc(m.id)}">삭제</button>
          </td></tr>`).join('')}</tbody></table>` : '<div class="empty-hint">등록된 교재가 없습니다. [강사에게 교재 요청] 또는 [받은 교재 등록]으로 시작하세요.</div>'}
      ${rct ? '' : '<p class="text-muted mt-8">※ 이 과정은 「1. 강사섭외」 섭외 건과 연결되어 있지 않아, 교재 요청은 요청 기록만 남깁니다.</p>'}
    `;
  }

  // 목록관리 › 교육과정 목록 › [교재] 팝업
  function openMaterialsModal(courseId, onClose) {
    const course = db().courses.find((c) => c.id === courseId);
    const modal = window.AI360App.openModal(`
      <div class="modal-header"><h3>📚 교재 — ${esc(course.title)}</h3><button class="modal-close-btn" data-close-modal>✕</button></div>
      <div class="modal-body" id="mat-modal-body"></div>`, 'modal-lg');
    const body = modal.querySelector('#mat-modal-body');
    const draw = () => {
      const summary = Store.getCourseSummary(courseId);
      body.innerHTML = materialsTabHTML(summary);
      bindMaterialsTab(body, summary, () => { draw(); if (onClose) onClose(); });
    };
    draw();
  }

  function bindMaterialsTab(container, summary, onChange) {
    const { course } = summary;
    const d = db();
    const save = (msg) => { Store.saveDB(!onChange); if (onChange) onChange(); if (msg) showToast(msg, 'success'); };
    container.querySelector('#btn-mat-request')?.addEventListener('click', () => {
      const rct = (d.recruitments || []).find((r) => r.courseId === course.id);
      if (!d.materials.some((m) => m.courseId === course.id && m.status === '요청')) {
        d.materials.push({ id: `MAT-${course.id}-${Date.now()}`, courseId: course.id, title: `${course.title} 강의교안`, fileName: '', size: 0, source: `${course.instructorName} 강사`, status: '요청', requestedAt: Store.nowStr(), receivedAt: null, publishedAt: null, dataURL: null });
      }
      if (rct && window.AI360AIViews.openGuideSend) {
        Store.saveDB(false);
        window.AI360AIViews.openGuideSend(rct.id, 'mail');
      } else {
        Store.addAuditLog('교재 요청', `「${course.title}」 강사 교재 요청`);
        save(`${course.instructorName} 강사에게 교재 요청이 기록되었습니다.`);
      }
    });
    container.querySelector('#mat-file')?.addEventListener('change', (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const finish = (dataURL) => {
        const req = d.materials.find((m) => m.courseId === course.id && m.status === '요청');
        const rec = req || { id: `MAT-${course.id}-${Date.now()}`, courseId: course.id, title: f.name.replace(/\.[^.]+$/, ''), source: `${course.instructorName} 강사 제출`, requestedAt: null };
        Object.assign(rec, { fileName: f.name, size: f.size, status: '접수', receivedAt: Store.nowStr(), dataURL, source: `${course.instructorName} 강사 제출` });
        if (!req) d.materials.push(rec);
        save(`교재 「${f.name}」가 접수되었습니다. 검토 후 [최종 등록(공개)]을 누르세요.`);
      };
      if (f.size > 2 * 1024 * 1024) { showToast('2MB를 넘는 파일은 파일 정보만 기록됩니다(시연 환경 저장 한도).', 'warning'); finish(null); return; }
      const rd = new FileReader(); rd.onload = () => finish(rd.result); rd.readAsDataURL(f);
    });
    container.querySelectorAll('[data-mat-pub]').forEach((b) => b.addEventListener('click', () => {
      const m = d.materials.find((x) => x.id === b.dataset.matPub); m.status = '공개'; m.publishedAt = Store.nowStr();
      Store.addAuditLog('교재 최종 등록', `「${m.title}」 교육생 공개`);
      save('교재가 최종 등록되어 교육생 「교재 확인」 메뉴에 공개되었습니다.');
    }));
    container.querySelectorAll('[data-mat-unpub]').forEach((b) => b.addEventListener('click', () => {
      const m = d.materials.find((x) => x.id === b.dataset.matUnpub); m.status = '접수'; m.publishedAt = null; save('공개가 취소되었습니다.');
    }));
    container.querySelectorAll('[data-mat-dl]').forEach((b) => b.addEventListener('click', () => downloadMaterial(d.materials.find((x) => x.id === b.dataset.matDl))));
    container.querySelectorAll('[data-mat-del]').forEach((b) => b.addEventListener('click', () => {
      if (!confirm('이 교재를 삭제하시겠습니까?')) return;
      d.materials = d.materials.filter((x) => x.id !== b.dataset.matDel); save('삭제되었습니다.');
    }));
  }

  // 교육생: 교재 확인
  function renderStudentMaterials(profile, container) {
    ensureV5();
    const emp = profile.emp;
    const d = db();
    const myCourseIds = new Set([...profile.myEnrollments.map((e) => e.courseId), ...profile.myCompletions.map((c) => c.courseId)]);
    const pub = d.materials.filter((m) => m.status === '공개');
    const groups = d.courses.filter((c) => pub.some((m) => m.courseId === c.id) && (myCourseIds.has(c.id) || window.AI360Seed.isEmployeeEligibleForCourse(emp, c)));
    container.innerHTML = `
      <div class="page-head"><div>
        <span class="section-eyebrow">교재 · 자료실</span>
        <h1 class="page-title">교재 확인</h1>
        <p class="page-desc">공개된 교재 내려받기</p>
      </div></div>
      ${groups.length ? groups.sort((a, b) => (myCourseIds.has(b.id) - myCourseIds.has(a.id)) || b.date.localeCompare(a.date)).map((c) => `
        <div class="card mb-12">
          <div class="flex-between mb-6">
            <div><span class="topic-chip-xs">${esc(c.topic)}</span> <strong>${esc(c.title)}</strong> <small class="text-muted">${esc(c.date)} · ${esc(c.instructorName)} 강사</small></div>
            ${myCourseIds.has(c.id) ? '<span class="enrolled-chip">내 과정</span>' : ''}
          </div>
          ${pub.filter((m) => m.courseId === c.id).map((m) => `
            <div class="scan-file-row"><span>📘 <strong>${esc(m.title)}</strong> <small class="text-muted">${esc(m.fileName)} · ${fmtSize(m.size)} · 공개 ${esc(m.publishedAt || '')}</small></span>
            <button class="btn btn-xs btn-primary" data-stu-mat="${esc(m.id)}">내려받기</button></div>`).join('')}
        </div>`).join('') : '<div class="card empty-hint">아직 공개된 교재가 없습니다.</div>'}
    `;
    container.querySelectorAll('[data-stu-mat]').forEach((b) => b.addEventListener('click', () => downloadMaterial(d.materials.find((x) => x.id === b.dataset.stuMat))));
  }

  /* =========================================================================
   * [성과관리 2] 연간 교육현황
   * ========================================================================= */
  const annualState = { year: '2026', selected: null };

  function courseMetrics(c) {
    const s = Store.getCourseSummary(c.id);
    const elig = s.eligibleList.length;
    return {
      id: c.id, month: Number(c.date.slice(5, 7)), date: c.date, title: c.title, topic: c.topic, target: formatTargetSummary(c),
      required: c.required, status: c.status, hours: c.hours, capacity: c.capacity,
      eligible: elig, enrolled: s.enrollList.length, completed: s.completeList.length,
      completionRate: s.completionRate, // 수료/신청
      participationRate: elig ? Math.round((s.completeList.length / elig) * 1000) / 10 : 0, // 수료/대상
      satAvg: s.satOverallAvg, satCount: s.satList.length, instructor: c.instructorName
    };
  }

  function coursePickerHTML(courses, selected, name) {
    return `
      <div class="course-picker">
        <div class="flex-between mb-6">
          <span class="form-label mb-0">보고 대상 교육과정 선택 (${selected.size} / ${courses.length})</span>
          <span class="btn-row"><button class="btn btn-xs btn-outline" data-pick-all="${name}">전체 선택</button><button class="btn btn-xs btn-ghost" data-pick-none="${name}">해제</button><button class="btn btn-xs btn-ghost" data-pick-done="${name}">완료 과정만</button></span>
        </div>
        <div class="course-pick-grid">
          ${courses.map((c) => `<label class="course-pick ${selected.has(c.id) ? 'on' : ''}"><input type="checkbox" data-pick="${name}" value="${esc(c.id)}" ${selected.has(c.id) ? 'checked' : ''}><span><small>${esc(c.date)} · ${esc(c.topic)}</small>${esc(c.title)}</span></label>`).join('')}
        </div>
      </div>`;
  }

  function bindPicker(container, name, courses, selected, rerender) {
    container.querySelectorAll(`[data-pick="${name}"]`).forEach((cb) => cb.addEventListener('change', () => { cb.checked ? selected.add(cb.value) : selected.delete(cb.value); rerender(); }));
    container.querySelector(`[data-pick-all="${name}"]`)?.addEventListener('click', () => { courses.forEach((c) => selected.add(c.id)); rerender(); });
    container.querySelector(`[data-pick-none="${name}"]`)?.addEventListener('click', () => { selected.clear(); rerender(); });
    container.querySelector(`[data-pick-done="${name}"]`)?.addEventListener('click', () => { selected.clear(); courses.filter((c) => ['결과보고 완료', '만족도 조사'].includes(c.status)).forEach((c) => selected.add(c.id)); rerender(); });
  }

  function renderAnnual(container) {
    const d = db();
    const courses = d.courses.filter((c) => c.date.startsWith(annualState.year)).sort((a, b) => a.date.localeCompare(b.date));
    if (!annualState.selected) annualState.selected = new Set(courses.map((c) => c.id));
    const sel = annualState.selected;
    const rows = courses.filter((c) => sel.has(c.id)).map(courseMetrics);
    const sum = (k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
    const totals = {
      n: rows.length, eligible: sum('eligible'), enrolled: sum('enrolled'), completed: sum('completed'),
      hours: rows.reduce((a, r) => a + r.hours * r.completed, 0),
      req: rows.filter((r) => r.required).length
    };
    totals.completionRate = totals.enrolled ? Math.round((totals.completed / totals.enrolled) * 1000) / 10 : 0;
    totals.participationRate = totals.eligible ? Math.round((totals.completed / totals.eligible) * 1000) / 10 : 0;
    const satRows = rows.filter((r) => r.satCount);
    totals.sat = satRows.length ? (satRows.reduce((a, r) => a + r.satAvg * r.satCount, 0) / satRows.reduce((a, r) => a + r.satCount, 0)).toFixed(2) : '-';
    const months = Array.from({ length: 12 }, (_, i) => i + 1);
    const byMonth = months.map((m) => ({ m, n: rows.filter((r) => r.month === m).length, c: rows.filter((r) => r.month === m).reduce((a, r) => a + r.completed, 0) }));
    const maxC = Math.max(1, ...byMonth.map((x) => x.c));
    const topics = [...new Set(rows.map((r) => r.topic))].map((t) => {
      const rs = rows.filter((r) => r.topic === t);
      const en = rs.reduce((a, r) => a + r.enrolled, 0); const cm = rs.reduce((a, r) => a + r.completed, 0);
      return { t, n: rs.length, en, cm, rate: en ? Math.round((cm / en) * 1000) / 10 : 0 };
    });

    container.innerHTML = `
      <div class="page-head">
        <div>
          <span class="section-eyebrow">분석 · 보고</span>
          <h1 class="page-title">현황보고</h1>
          <p class="page-desc">시기별 · 프로그램별 개요와 이수율을 한 장으로</p>
        </div>
        <div class="head-actions">
          <button class="btn btn-outline" id="btn-annual-xlsx">📥 엑셀</button>
          <button class="btn btn-primary" id="btn-annual-print">🖨️ 보고용 문서(A4)</button>
        </div>
      </div>
      <div class="card mb-16">${coursePickerHTML(courses, sel, 'annual')}</div>
      <div class="kpi-grid kpi-grid-4 mb-16">
        <div class="kpi-card"><div class="kpi-label">운영 과정</div><div class="kpi-value">${totals.n}<small>개</small></div><div class="kpi-sub">필수 ${totals.req} · 선택 ${totals.n - totals.req}</div></div>
        <div class="kpi-card"><div class="kpi-label">신청 → 수료</div><div class="kpi-value">${totals.completed.toLocaleString()}<small>명</small></div><div class="kpi-sub">신청 ${totals.enrolled.toLocaleString()}명 · 이수율 ${totals.completionRate}%</div></div>
        <div class="kpi-card"><div class="kpi-label">교육 참여율</div><div class="kpi-value">${totals.participationRate}<small>%</small></div><div class="kpi-sub">대상 ${totals.eligible.toLocaleString()}명 중 수료</div></div>
        <div class="kpi-card"><div class="kpi-label">평균 만족도 · 이수시간</div><div class="kpi-value">${totals.sat}<small>/5</small></div><div class="kpi-sub">누적 ${totals.hours.toLocaleString()}시간 인정</div></div>
      </div>
      <div class="grid-2-cols mb-16">
        <div class="card">
          <h3 class="mb-8">시기별 운영 (월별 수료 인원)</h3>
          <div class="month-bars">${byMonth.map((x) => `<div class="mb-col"><span class="mb-val">${x.c || ''}</span><span class="mb-bar" style="height:${(x.c / maxC) * 120}px"></span><span class="mb-n">${x.n ? x.n + '개' : ''}</span><span class="mb-m">${x.m}월</span></div>`).join('')}</div>
        </div>
        <div class="card">
          <h3 class="mb-8">프로그램(주제)별 현황</h3>
          <table class="data-table"><thead><tr><th>주제</th><th>과정</th><th>신청</th><th>수료</th><th>이수율</th></tr></thead>
          <tbody>${topics.map((t) => `<tr><td>${esc(t.t)}</td><td class="text-center">${t.n}</td><td class="text-center">${t.en}</td><td class="text-center">${t.cm}</td><td class="text-center">${t.rate}%</td></tr>`).join('') || '<tr><td colspan="5" class="text-center text-muted">선택된 과정 없음</td></tr>'}</tbody></table>
        </div>
      </div>
      <div class="card">
        <h3 class="mb-8">과정별 개요</h3>
        <div class="table-wrap"><table class="data-table">
          <thead><tr><th>시기</th><th>교육과정</th><th>주제</th><th>대상</th><th>정원</th><th>신청</th><th>수료</th><th>이수율</th><th>참여율</th><th>만족도</th><th>상태</th></tr></thead>
          <tbody>${rows.map((r) => `<tr><td>${esc(r.date)}</td><td><strong>${esc(r.title)}</strong>${r.required ? ' <span class="req-badge">필수</span>' : ''}</td><td>${esc(r.topic)}</td><td><small>${esc(r.target)}</small></td><td class="text-center">${r.capacity}</td><td class="text-center">${r.enrolled}</td><td class="text-center">${r.completed}</td><td class="text-center">${r.completionRate}%</td><td class="text-center">${r.participationRate}%</td><td class="text-center">${r.satCount ? Number(r.satAvg).toFixed(2) : '-'}</td><td><small>${esc(r.status)}</small></td></tr>`).join('')}</tbody>
        </table></div>
        <p class="text-muted mt-6">이수율 = 수료 ÷ 신청 · 참여율 = 수료 ÷ 교육 대상자</p>
      </div>
    `;
    bindPicker(container, 'annual', courses, sel, () => renderAnnual(container));
    container.querySelector('#btn-annual-xlsx').addEventListener('click', () => {
      const x = [['시기', '교육과정', '주제', '대상', '정원', '대상자', '신청', '수료', '이수율(%)', '참여율(%)', '만족도', '상태']];
      rows.forEach((r) => x.push([r.date, r.title, r.topic, r.target, r.capacity, r.eligible, r.enrolled, r.completed, r.completionRate, r.participationRate, r.satCount ? r.satAvg : '', r.status]));
      x.push(['합계', `${totals.n}개 과정`, '', '', '', totals.eligible, totals.enrolled, totals.completed, totals.completionRate, totals.participationRate, totals.sat, '']);
      downloadExcel(`AI360_연간교육현황_${annualState.year}.xlsx`, '연간교육현황', x);
    });
    container.querySelector('#btn-annual-print').addEventListener('click', () => {
      const html = `
        <div class="official-doc-sheet">
          <div class="doc-sample-watermark">[시연용 샘플 · 가상 수치]</div>
          <div class="doc-header-org">${window.AI360Config.ORG_NAME.split('').join(' ')}</div>
          <div class="doc-sub-meta"><span>작성: 정보관리담당관</span><span>작성일: ${esc(Store.nowStr().slice(0, 10))}</span></div>
          <h1 class="doc-main-title">${annualState.year}년 AI 역량강화 교육 운영 현황</h1>
          <div class="ai-doc-body">
            <div class="ai-h">■ 총괄</div>
            <div class="ai-li">○ 운영 ${totals.n}개 과정(필수 ${totals.req}·선택 ${totals.n - totals.req}) · 신청 ${totals.enrolled.toLocaleString()}명 · 수료 ${totals.completed.toLocaleString()}명</div>
            <div class="ai-li">○ 이수율 ${totals.completionRate}% (수료÷신청) · 참여율 ${totals.participationRate}% (수료÷대상 ${totals.eligible.toLocaleString()}명) · 평균 만족도 ${totals.sat}점</div>
            <div class="ai-li">○ 상시학습 인정 누적 ${totals.hours.toLocaleString()}시간</div>
            <div class="ai-h">■ 프로그램별</div>
            ${topics.map((t) => `<div class="ai-li">○ ${esc(t.t)}: ${t.n}개 과정 · 수료 ${t.cm}명 (이수율 ${t.rate}%)</div>`).join('')}
            <div class="ai-h">■ 과정별 개요</div>
          </div>
          <table class="doc-table-sm"><thead><tr><th>시기</th><th>과정</th><th>신청</th><th>수료</th><th>이수율</th><th>참여율</th><th>만족도</th></tr></thead>
          <tbody>${rows.map((r) => `<tr><td>${esc(r.date.slice(5))}</td><td>${esc(r.title)}</td><td>${r.enrolled}</td><td>${r.completed}</td><td>${r.completionRate}%</td><td>${r.participationRate}%</td><td>${r.satCount ? Number(r.satAvg).toFixed(2) : '-'}</td></tr>`).join('')}</tbody></table>
        </div>`;
      window.AI360App.printA4Document(html);
    });
  }

  /* =========================================================================
   * [목록관리 2] 교육과정 목록
   * ========================================================================= */
  const listState = { q: '', status: 'ALL', compCourse: 'ALL', compQ: '' };

  function renderCourseList(container) {
    const d = db();
    const L = Store.statusLabel;
    const statuses = ['ALL', '신청 중', '교육 당일', '마무리 중', '완료'];
    const matCnt = (cid) => (d.materials || []).filter((m) => m.courseId === cid);
    const list = d.courses
      .filter((c) => listState.status === 'ALL' || L(c.status) === listState.status)
      .filter((c) => !listState.q || (c.title + c.topic + c.instructorName).includes(listState.q))
      .sort((a, b) => b.date.localeCompare(a.date));
    container.innerHTML = `
      <div class="page-head">
        <div>
          <span class="section-eyebrow">설정 · 목록</span>
          <h1 class="page-title">교육과정 목록</h1>
          <p class="page-desc">[상세보기] → 수료생 목록 · [교재] → 강사 교재 접수·공개</p>
        </div>
        <div class="head-actions">
          <button class="btn btn-outline" id="btn-list-xlsx">📥 엑셀</button>
          <button class="btn btn-primary" id="btn-list-new">+ 새 교육 만들기</button>
        </div>
      </div>
      <div class="card">
        <div class="flex-between mb-10">
          <div class="status-filter-pills">${statuses.map((s) => `<button class="filter-pill ${listState.status === s ? 'active' : ''}" data-ls="${esc(s)}">${s === 'ALL' ? '전체' : esc(s)} (${s === 'ALL' ? d.courses.length : d.courses.filter((c) => L(c.status) === s).length})</button>`).join('')}</div>
          <input id="ls-q" class="form-input" style="max-width:240px" placeholder="과정명·주제·강사 검색" value="${esc(listState.q)}">
        </div>
        <div class="table-wrap"><table class="data-table">
          <thead><tr><th>일자</th><th>교육과정</th><th>주제</th><th>강사</th><th>신청</th><th>수료</th><th>만족도</th><th>현재 단계</th><th>수료생</th><th>교재</th></tr></thead>
          <tbody>${list.map((c) => {
            const s = Store.getCourseSummary(c.id);
            const stage = EDU_FLOW.find((x) => x.id === stageMenuForCourse(c));
            return `<tr>
              <td class="nowrap">${esc(c.date)}</td><td><strong>${esc(c.title)}</strong>${c.required ? ' <span class="req-badge">필수</span>' : ''} <button class="btn btn-xs btn-outline ls-edit" data-ls-edit="${esc(c.id)}" title="교육명 · 필수교육 여부 · 일자 등 수정">✏️ 수정</button><br><small class="text-muted">${esc(c.code || c.id)} · ${esc(c.place)}</small></td>
              <td><span class="topic-chip-xs">${esc(c.topic)}</span></td><td class="nowrap">${esc(c.instructorName)}</td>
              <td class="text-center">${s.enrollList.length}</td><td class="text-center">${s.completeList.length}</td><td class="text-center">${s.satList.length ? s.satOverallAvg : '-'}</td>
              <td><button class="btn btn-xs btn-outline" data-ls-stage="${esc(stage.id)}" data-cid="${esc(c.id)}">${stage.no}. ${esc(stage.label)} →</button><br><small class="text-muted">${esc(L(c.status))}</small></td>
              <td><button class="btn btn-xs btn-primary" data-ls-detail="${esc(c.id)}">상세보기</button></td>
              <td>${(() => { const ms = matCnt(c.id); const pub = ms.filter((m) => m.status === '공개').length; const req = ms.filter((m) => m.status !== '공개').length;
                return `<button class="btn btn-xs ${req ? 'btn-ai' : 'btn-outline'} nowrap" data-ls-mat="${esc(c.id)}">📚 ${req ? `대기 ${req}` : pub ? `공개 ${pub}` : '등록'}</button>`; })()}</td>
            </tr>`;
          }).join('')}</tbody>
        </table></div>
      </div>
    `;
    container.querySelectorAll('[data-ls]').forEach((b) => b.addEventListener('click', () => { listState.status = b.dataset.ls; renderCourseList(container); }));
    const q = container.querySelector('#ls-q');
    q.addEventListener('change', () => { listState.q = q.value.trim(); renderCourseList(container); });
    container.querySelectorAll('[data-ls-stage]').forEach((b) => b.addEventListener('click', () => Store.setActiveMenu(b.dataset.lsStage, { selectedCourseId: b.dataset.cid })));
    container.querySelectorAll('[data-ls-edit]').forEach((b) => b.addEventListener('click', () => window.AI360AdminViews.openCourseEditModal(b.dataset.lsEdit)));
    container.querySelectorAll('[data-ls-detail]').forEach((b) => b.addEventListener('click', () => { listState.compCourse = b.dataset.lsDetail; Store.setActiveMenu('list-completions', { selectedCourseId: b.dataset.lsDetail }); }));
    container.querySelector('#btn-list-new').addEventListener('click', () => Store.setActiveMenu('edu-plan'));
    container.querySelectorAll('[data-ls-mat]').forEach((b) => b.addEventListener('click', () => openMaterialsModal(b.dataset.lsMat, () => renderCourseList(container))));
    container.querySelector('#btn-list-xlsx').addEventListener('click', () => {
      const x = [['과정코드', '일자', '교육과정', '주제', '강사', '장소', '정원', '신청', '수료', '만족도', '상태']];
      list.forEach((c) => { const s = Store.getCourseSummary(c.id); x.push([c.code || c.id, c.date, c.title, c.topic, c.instructorName, c.place, c.capacity, s.enrollList.length, s.completeList.length, s.satOverallAvg || '', L(c.status)]); });
      downloadExcel('AI360_교육과정목록.xlsx', '교육과정', x);
    });
  }

  /* =========================================================================
   * [목록관리 3] 교육 수료생 목록
   * ========================================================================= */
  function renderCompletions(container) {
    const d = db();
    const courses = d.courses.slice().sort((a, b) => b.date.localeCompare(a.date));
    const sel = listState.compCourse;
    const course = courses.find((c) => c.id === sel);
    const comps = d.completions.filter((c) => sel === 'ALL' || c.courseId === sel);
    const rows = comps.map((c) => ({ c, e: Store.getEmployeeById(c.employeeId), crs: d.courses.find((x) => x.id === c.courseId) }))
      .filter((r) => r.e && (!listState.compQ || (r.e.name + r.e.dept + r.e.org).includes(listState.compQ)))
      .sort((a, b) => (b.c.completedAt || '').localeCompare(a.c.completedAt || ''));
    const att = new Map(d.attendances.map((a) => [a.courseId + '|' + a.employeeId, a]));
    const transferred = (d.esaram && d.esaram.transferred) || {};
    const summary = course ? Store.getCourseSummary(course.id) : null;
    container.innerHTML = `
      <div class="page-head">
        <div>
          <span class="section-eyebrow">설정 · 목록</span>
          <h1 class="page-title">교육 수료생 목록</h1>
          <p class="page-desc">과정별 수료자 · 인정시간 · e사람 반영</p>
        </div>
        <div class="head-actions"><button class="btn btn-outline" id="btn-comp-xlsx">📥 엑셀</button></div>
      </div>
      <div class="card">
        <div class="flex-between mb-10">
          <select id="comp-course" class="form-select" style="max-width:520px">
            <option value="ALL">전체 과정 (${d.completions.length}명)</option>
            ${courses.map((c) => `<option value="${esc(c.id)}" ${c.id === sel ? 'selected' : ''}>${esc(c.date)} · ${esc(c.title)} (${d.completions.filter((x) => x.courseId === c.id).length}명)</option>`).join('')}
          </select>
          <input id="comp-q" class="form-input" style="max-width:220px" placeholder="이름·부서 검색" value="${esc(listState.compQ)}">
        </div>
        ${summary ? `<div class="mini-stat-strip mb-12">
          <div class="mini-stat-chip"><strong>신청</strong><span>${summary.enrollList.length}명</span></div>
          <div class="mini-stat-chip"><strong>수료</strong><span>${summary.completeList.length}명 (이수율 ${summary.completionRate}%)</span></div>
          <div class="mini-stat-chip"><strong>인정시간</strong><span>1인 ${course.hours}시간</span></div>
          <div class="mini-stat-chip"><strong>단계 이동</strong><span><a href="#" data-comp-stage="edu-report">마무리(결과보고 · 상시학습)</a></span></div>
        </div>` : ''}
        <div class="table-wrap" style="max-height:560px;overflow:auto"><table class="data-table">
          <thead><tr><th>연번</th>${sel === 'ALL' ? '<th>교육과정</th>' : ''}<th>소속기관</th><th>부서</th><th>직급</th><th>성명</th><th>인증방식</th><th>인정시간</th><th>수료일시</th><th>e사람</th></tr></thead>
          <tbody>${rows.slice(0, 400).map((r, i) => {
            const a = att.get(r.c.courseId + '|' + r.c.employeeId);
            return `<tr><td>${i + 1}</td>${sel === 'ALL' ? `<td><small>${esc(r.crs ? r.crs.title : '')}</small></td>` : ''}<td>${esc(r.e.org)}</td><td>${esc(r.e.dept)}</td><td>${esc(r.e.rank)}</td><td><strong>${esc(r.e.name)}</strong></td><td><small>${esc(a ? a.method : '-')}</small></td><td class="text-center">${r.c.hours}h</td><td><small>${esc(r.c.completedAt)}</small></td><td>${transferred[r.c.id] ? '<span class="enrolled-chip">반영</span>' : '<span class="warn-chip">대기</span>'}</td></tr>`;
          }).join('') || `<tr><td colspan="10" class="text-center text-muted">수료자가 없습니다.</td></tr>`}</tbody>
        </table>${rows.length > 400 ? `<div class="table-more-note">외 ${rows.length - 400}명 (엑셀로 전체 확인)</div>` : ''}</div>
      </div>
    `;
    container.querySelector('#comp-course').addEventListener('change', (e) => { listState.compCourse = e.target.value; renderCompletions(container); });
    const q = container.querySelector('#comp-q');
    q.addEventListener('change', () => { listState.compQ = q.value.trim(); renderCompletions(container); });
    container.querySelectorAll('[data-comp-stage]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); Store.setActiveMenu(a.dataset.compStage, { selectedCourseId: sel }); }));
    container.querySelector('#btn-comp-xlsx').addEventListener('click', () => {
      const x = [['교육과정', '일자', '소속기관', '실·국', '부서', '직급', '성명', '인정시간', '수료일시', 'e사람 반영']];
      rows.forEach((r) => x.push([r.crs ? r.crs.title : '', r.crs ? r.crs.date : '', r.e.org, r.e.bureau, r.e.dept, r.e.rank, r.e.name, r.c.hours, r.c.completedAt, transferred[r.c.id] ? '반영' : '대기']));
      downloadExcel(`AI360_수료생목록${course ? '_' + course.title : ''}.xlsx`, '수료생', x);
    });
  }

  /* =========================================================================
   * 통합 대시보드 — 업무 체계도
   * ========================================================================= */
  function dashboardFlowHTML() {
    ensureV5();
    const d = db();
    const cnt = {
      'admin-instructors': `섭외 진행 ${(d.recruitments || []).filter((r) => !['강의 완료', '평가 완료'].includes(r.stage)).length}건`,
      'edu-plan': `계획 대기 ${(d.recruitments || []).filter((r) => !r.courseId && !['강의 완료', '평가 완료'].includes(r.stage)).length}건`,
      'edu-demand': `조사 중 ${d.courses.filter((c) => ['등록', '안내', '신청 중', '신청 마감'].includes(c.status)).length}과정`,
      'edu-attend': `진행 ${d.courses.filter((c) => c.status === '교육 당일(출석 인증)').length}과정`,
      'edu-satisfaction': `조사 중 ${d.courses.filter((c) => c.status === '만족도 조사').length}과정`,
      'edu-report': `완료 ${d.courses.filter((c) => c.status === '결과보고 완료').length}과정`,
      'admin-esaram': `미반영 ${d.completions.filter((c) => !(d.esaram && d.esaram.transferred[c.id])).length}건`,
      'list-courses': `교재 요청 ${(d.materials || []).filter((m) => m.status === '요청').length}건`
    };
    const node = (s, extra, short) => `<button class="org-node" data-flow-go="${s.id}" title="${esc(s.label)}"><span class="on-no">${s.no}</span><span class="on-label">${esc(short && s.short ? s.short : s.label)}</span>${extra ? `<span class="on-cnt">${esc(extra)}</span>` : ''}</button>`;
    return `
      <div class="card mb-16 org-chart">
        <div class="card-header">
          <div>
            <span class="section-eyebrow">업무 체계도</span>
            <h3 class="mb-0">교육관리 → 성과관리 → 목록관리</h3>
          </div>
          <span class="text-muted">단계를 누르면 이동</span>
        </div>
        <div class="org-lane edu">
          <div class="org-lane-head">교육관리<small>교육 1건의 처음부터 끝까지</small></div>
          <div class="org-lane-body">${EDU_FLOW.map((s, i) => node(s, cnt[s.id], true) + (i < EDU_FLOW.length - 1 ? '<span class="org-arrow">→</span>' : '')).join('')}</div>
        </div>
        <div class="org-lane perf">
          <div class="org-lane-head">성과관리<small>진단과 교육 결과를 모아 보고</small></div>
          <div class="org-lane-body">${PERF_FLOW.map((s, i) => node(s) + (i < PERF_FLOW.length - 1 ? '<span class="org-arrow">→</span>' : '')).join('')}</div>
        </div>
        <div class="org-lane list">
          <div class="org-lane-head">목록관리<small>기준 정보 · 이력 관리</small></div>
          <div class="org-lane-body">${LIST_FLOW.map((s) => node(s, cnt[s.id])).join('')}</div>
        </div>
        <div class="org-links">
          <span>🔁 연결:</span> 섭외 확정 → 교육계획 → 과정 등록 · 신청자 → 참석자 명부 → 결과보고 증빙 · 수료 → 상시학습(e사람) · 교재는 교육과정 목록에서 등록
        </div>
      </div>
    `;
  }

  /* 담당자 업무시간 — 교육 1과정 기준 단계별 표준 소요시간(분, 시연용 추정) */
  // 단계별 담당자 소요시간(분) — 산업통상부 교육담당자 실무 기준 (현재 수작업 → AI 360 사용)
  // (v8) 교육 1과정 필수 4단계 기준 (현재 수작업 → AI 360, 분). 예전 9단계 표의 항목을 단계별로 합산했고,
  //   현황보고·역량진단은 교육 1건의 단계가 아니라 연간 업무(ANNUAL_WORK)로 분리했습니다.
  //   ① 교육 만들기 = 강사섭외 120 + 교육계획 60 → (AI 30+30에서 강사 지정이 계획에 합쳐져 재입력·화면 이동 15분 절감 = 45)
  //   ② 신청받기   = 수요조사 300 → 20
  //   ③ 교육 당일  = 출석체크 40 + 만족도 120 → (10+15 = 25)
  //   ④ 마무리     = 결과보고 180 + 상시학습 40 → (30+5에서 확정 한 번에 e사람 반영·안내 자동 = 30)
  const SAVING = [
    ['edu-plan', '교육 만들기', 180, 45, '강사 명단·연락처 수집, 전화·메일 접촉 · 장소 섭외, 커리큘럼 수령, 교육계획(안) 작성, 예산 검토', 'AI 강사 추천 · AI 계획서 초안 · 안내문 자동'],
    ['edu-demand', '신청받기', 300, 20, '공지 발송·재안내, 신청자 현황 취합, 교육 민원 응대(일시·장소·교재·신청 확인, 취소 등), 강사 장소 안내', 'QR 신청 · AI 문의 응답'],
    ['edu-attend', '교육 당일', 160, 25, '신청자 명단을 서명부로 인쇄, 참석자 서명 · 조사표 작성·배부·수거, 입력·분석', 'QR 하나로 출석 · 만족도'],
    ['edu-report', '마무리', 220, 30, '사진 정리, 명단 입력, 교재 전파, 보고서 작성, 강사 서류·강사료 집행 · 수료자 상시학습 인정 안내 발송', 'AI 결과보고서 · 확정 한 번에 e사람·안내']
  ];
  // 연간 업무(교육 1건의 단계가 아님) — 합계에 포함하지 않고 별도 표시
  const ANNUAL_WORK = [
    ['admin-analysis', '현황보고', 240, 15, '교육·참석자 목록 DB화, 개인·부서별 현황 관리', '실시간 자동 집계'],
    ['admin-annual', '역량진단', 360, 60, '역량진단 계획 수립, 조사 안내, 진단, 결과 분석', '온라인 진단 · 자동 분석']
  ];
  function savingHTML() {
    const d = db();
    const before = SAVING.reduce((a, x) => a + x[2], 0);
    const after = SAVING.reduce((a, x) => a + x[3], 0);
    const yearCourses = d.courses.filter((c) => (c.date || '').startsWith('2026')).length;
    const max = Math.max(...SAVING.map((x) => x[2]));
    const tr = (d.esaram && d.esaram.transferred) ? Object.keys(d.esaram.transferred).length : 0;
    const as = d.assistant || { count: 0, savedMin: 0 };
    const auto = [
      ['QR 출석 인증', d.completions.length, '명', 0.5],
      ['만족도 자동 집계', d.satisfaction_responses.length, '건', 1],
      ['안내·알림 자동 발송', d.notices.length, '건', 20],
      ['AI 문서 초안', (d.ai_logs || []).length, '건', 45],
      ['e사람 자동 반영', tr, '건', 3],
      ['AI 업무비서 처리', as.count, '건', null]
    ];
    const autoMin = auto.reduce((a, x) => a + (x[3] === null ? as.savedMin : x[1] * x[3]), 0);
    const h = (m) => Math.round(m / 6) / 10;
    return `
      <div class="card mb-16 saving-card">
        <div class="saving-top">
          <div class="saving-hero">
            <span class="section-eyebrow">교육 1과정 담당자 업무시간</span>
            <div class="saving-big"><span class="sb-before">${h(before)}시간</span><span class="sb-arrow">→</span><span class="sb-after">${h(after)}시간</span></div>
            <div class="saving-pct">▼ ${Math.round((1 - after / before) * 100)}% 단축</div>
          </div>
          <div class="saving-auto">
            <div class="sa-title">AI 360이 대신 처리한 일 <strong>≈ ${h(autoMin).toLocaleString()}시간</strong></div>
            <div class="sa-grid">${auto.map(([l, n, u]) => `<div><small>${l}</small><strong>${Number(n).toLocaleString()}<em>${u}</em></strong></div>`).join('')}</div>
          </div>
        </div>
        <div class="saving-bars">
          ${SAVING.map(([id, lb, b, a, from, to], i) => `
            <button class="sv-row" data-flow-go="${id}" title="${esc(from)} → ${esc(to)}">
              <span class="sv-no">${i + 1}</span><span class="sv-label">${lb}</span>
              <span class="sv-track"><span class="sv-before" style="width:${b / max * 100}%"></span><span class="sv-after" style="width:${a / max * 100}%"></span></span>
              <span class="sv-val"><s>${h(b)}h</s> → <strong>${a < 60 ? a + '분' : h(a) + 'h'}</strong></span>
              <span class="sv-how">${esc(to)}</span>
            </button>`).join('')}
        </div>
        <p class="text-muted mt-6">※ 산업통상부 교육담당자 실무 기준 (교육 1과정)</p>
      </div>`;
  }

  /* 대시보드 1 — 업무절차 대시보드 (업무 체계도 + 지금 할 일) */
  function renderFlowDashboard(container) {
    ensureV5();
    const d = db();
    const active = d.courses.filter((c) => c.status !== '결과보고 완료');
    const waitRct = (d.recruitments || []).filter((r) => !r.courseId && !['강의 완료', '평가 완료'].includes(r.stage));
    const notEsaram = d.completions.filter((c) => !(d.esaram && d.esaram.transferred[c.id])).length;
    const matReq = (d.materials || []).filter((m) => m.status === '요청').length;
    const stageNo = (id) => { const st = EDU_FLOW.find((x) => x.id === id) || LIST_FLOW.find((x) => x.id === id); return st ? `${st.no}. ${st.label}` : ''; };
    const todo = [];
    if (waitRct.length) todo.push(['edu-plan', `계획 수립 대기 섭외 ${waitRct.length}건`, '섭외한 강사로 교육계획서 초안을 만들고 과정 등록']);
    if (notEsaram) todo.push(['admin-esaram', `상시학습 미반영 수료 ${notEsaram}건`, '자동 안내 발송 후 e사람 연계']);
    if (matReq) todo.push(['list-courses', `강사 교재 회신 대기 ${matReq}건`, '교육과정 목록 › 교재에서 접수·공개']);
    container.innerHTML = `
      <div class="page-head">
        <div>
          <span class="section-eyebrow">대시보드 1</span>
          <h1 class="page-title">업무절차 대시보드</h1>
          <p class="page-desc">줄어든 업무시간과 지금 할 일</p>
        </div>
        <div class="head-actions">
          <button class="btn btn-ai" data-flow-go="admin-assistant">🤖 AI 업무비서에게 시키기</button>
          <button class="btn btn-primary" data-flow-go="admin-instructors">+ 새 교육 시작 (1. 강사섭외)</button>
          <button class="btn btn-outline" data-flow-go="admin-edu-status">🏛️ 2. 교육관리 대시보드</button>
        </div>
      </div>
      ${savingHTML()}
      <div id="flow-dash-chart"></div>
      <div class="flow-dash-grid">
        <div class="card">
          <div class="card-header"><h3 class="mb-0">진행 중인 교육 — 과정별 현재 단계</h3><span class="text-muted">${active.length}과정</span></div>
          <table class="data-table doc-table-sm">
            <thead><tr><th>교육명</th><th>일자</th><th>상태</th><th>현재 단계</th></tr></thead>
            <tbody>
              ${active.map((c) => `<tr><td>${esc(c.title)}</td><td>${esc(c.date)}</td><td><small>${esc(Store.statusLabel(c.status))}</small></td>
                <td><button class="btn btn-xs btn-outline" data-flow-course="${esc(c.id)}" data-flow-menu="${stageMenuForCourse(c)}">${esc(stageNo(stageMenuForCourse(c)))} →</button></td></tr>`).join('') || '<tr><td colspan="4" class="text-muted">진행 중인 교육이 없습니다.</td></tr>'}
            </tbody>
          </table>
        </div>
        <div class="card">
          <div class="card-header"><h3 class="mb-0">지금 처리할 일</h3></div>
          ${todo.length ? todo.map(([id, t, sub]) => `
            <button class="todo-row" data-flow-go="${id}">
              <span class="todo-stage">${esc(stageNo(id))}</span>
              <span class="todo-main"><strong>${esc(t)}</strong><small>${esc(sub)}</small></span>
              <span class="todo-go">→</span>
            </button>`).join('') : '<p class="text-muted">밀린 일이 없습니다.</p>'}

        </div>
      </div>
    `;
    const wrap = document.createElement('div');
    wrap.innerHTML = dashboardFlowHTML();
    container.querySelector('#flow-dash-chart').replaceWith(wrap.firstElementChild);
    container.querySelectorAll('[data-flow-course]').forEach((b) => b.addEventListener('click', () => {
      Store.setActiveMenu(b.dataset.flowMenu, { selectedCourseId: b.dataset.flowCourse }); window.scrollTo({ top: 0 });
    }));
    bindFlowNav(container);
  }

  function injectDashboardFlow(container) {
    const head = container.querySelector('.page-head');
    const wrap = document.createElement('div');
    wrap.innerHTML = dashboardFlowHTML();
    const el = wrap.firstElementChild;
    if (head && head.parentNode) head.parentNode.insertBefore(el, head.nextSibling); else container.prepend(el);
    bindFlowNav(el);
  }

  /* =========================================================================
   * 메뉴 디스패처 (v5 신규 화면)
   * ========================================================================= */
  function renderMenu(menuId, container) {
    ensureV5();
    if (menuId === 'perf-annual') renderAnnual(container);
    else if (menuId === 'list-courses') renderCourseList(container);
    else if (menuId === 'list-completions') {
      const s = Store.getSession();
      if (s.selectedCourseId && listState.compCourse === 'ALL' && s._fromDetail) listState.compCourse = s.selectedCourseId;
      renderCompletions(container);
    }
  }

  // 단계 화면 전용 탭 (views-admin 워크스페이스에서 위임)
  const customTabs = {
    demand: { html: demandTabHTML, bind: bindDemandTab },
    materials: { html: materialsTabHTML, bind: bindMaterialsTab }
  };

  window.AI360V5 = {
    EDU_FLOW, PERF_FLOW, LIST_FLOW, STAGES, SAVING, ANNUAL_WORK,
    ensureV5, flowNavHTML, bindFlowNav, prependFlowNav, nextStageButtonHTML, stageMenuForCourse,
    customTabs, openMaterialsModal, rosterUploadHTML, bindRosterUpload,
    renderMenu, renderStudentMaterials, injectDashboardFlow, renderFlowDashboard,
    coursePickerHTML, bindPicker, courseMetrics
  };
})();
