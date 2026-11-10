/**
 * AI 360 — v7
 *  - 업무비서 1. AI 업무 에이스 : AI 업무 브리핑 · 9단계 업무 체계도 · 과정별 9단계 트래커 · AI 업무비서(대화형)
 *  - 업무비서 2. AI 분석가 › AI 교육 관리 비서 : 질의응답형 분석 · 보고서 생성(A4 인쇄)
 */
(function () {
  'use strict';

  const Store = window.AI360Store;
  const { esc, showToast } = window.AI360Utils;
  const db = () => Store.getDB();
  const r1 = (x) => Math.round(x * 10) / 10;
  const pct = (a, b) => (b ? r1((a / b) * 100) : 0);

  /* ---------------- 9단계 정의 (아이콘 · AI 기능) ---------------- */
  const ICON = {
    mic: '<path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8"/>',
    plan: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2.8h6V4M8.5 10h7M8.5 14h7M8.5 18h4"/>',
    qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/>',
    check: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16.5 9"/>',
    star: '<path d="M12 3.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.8l-5.2 2.7 1-5.8L3.6 9.6l5.8-.8z"/>',
    doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    chart: '<path d="M4 20h16"/><rect x="6" y="11" width="3" height="7" rx=".5"/><rect x="11" y="6" width="3" height="12" rx=".5"/><rect x="16" y="13" width="3" height="5" rx=".5"/>',
    radar: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12l6-6"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/>',
    bot: '<rect x="4" y="8" width="16" height="11" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01M9.5 16.5h5"/>',
    spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/>'
  };
  const svg = (k, cls = '') => `<svg class="ace-ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;

  const PHASES = [
    { key: 'prep', label: '준비', sub: '섭외 · 계획 · 모집', color: '#2563eb', from: 0, to: 2 },
    { key: 'run', label: '운영', sub: '교육 당일 · 응답', color: '#0d9488', from: 3, to: 4 },
    { key: 'close', label: '마무리', sub: '보고 · 이수 반영', color: '#7c3aed', from: 5, to: 6 },
    { key: 'perf', label: '성과', sub: '현황 · 역량 성장', color: '#d97706', from: 7, to: 8 }
  ];
  const STEPS = [
    { id: 'admin-instructors', label: '강사섭외', icon: 'mic', ai: 'AI 강사 추천' },
    { id: 'edu-plan', label: '교육계획', icon: 'plan', ai: 'AI 계획서 초안' },
    { id: 'edu-demand', label: '수요조사', icon: 'qr', ai: 'QR 신청 · AI 응답' },
    { id: 'edu-attend', label: '출석체크', icon: 'check', ai: 'QR 출석 · 수료' },
    { id: 'edu-satisfaction', label: '만족도', icon: 'star', ai: 'AI 의견 요약' },
    { id: 'edu-report', label: '결과보고', icon: 'doc', ai: 'AI 결과보고서' },
    { id: 'admin-esaram', label: '상시학습', icon: 'link', ai: 'e사람 자동 반영' },
    { id: 'perf-annual', label: '현황보고', icon: 'chart', ai: '실시간 자동 집계' },
    { id: 'admin-assessments', label: '역량진단', icon: 'radar', ai: 'AI 학습 코치' }
  ];
  const phaseOf = (i) => PHASES.find((p) => i >= p.from && i <= p.to);

  /* ---------------- 과정별 진행 단계 ---------------- */
  const DAY = 86400000;
  const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const dday = (s) => Math.round((new Date(s + 'T00:00:00') - new Date(todayStr() + 'T00:00:00')) / DAY);

  function courseTrack(c) {
    const d = db();
    const s = Store.getCourseSummary(c.id);
    const comps = d.completions.filter((x) => x.courseId === c.id);
    const tr = comps.filter((x) => d.esaram && d.esaram.transferred[x.id]).length;
    let cur;
    if (['등록', '안내', '신청 중'].includes(c.status)) cur = 2;
    else if (['신청 마감', '교육 당일(출석 인증)'].includes(c.status)) cur = 3;
    else if (c.status === '만족도 조사') cur = 4;
    else cur = comps.length - tr > 0 ? 6 : 8;
    const enr = s.enrollList.length; const att = s.attendList.length; const sat = s.satList.length;
    const info = [
      c.instructorName ? `${c.instructorName}` : '섭외 전',
      `${c.hours || '-'}시간 · 정원 ${c.capacity}`,
      `신청 ${enr} / ${c.capacity}명`,
      cur > 3 ? `출석 ${att}명 (${pct(att, enr)}%)` : cur === 3 ? `출석 진행 ${att}명` : `${c.date} 예정`,
      cur > 4 ? `${sat}건 · ${s.satOverallAvg || '-'}점` : cur === 4 ? `응답 ${sat} / ${att}명` : '교육 후',
      cur > 5 ? '보고 완료' : '작성 전',
      cur > 6 ? `반영 ${tr} / ${comps.length}건` : cur === 6 ? `미반영 ${comps.length - tr}건` : '수료 후',
      cur >= 7 ? '자동 집계 완료' : '자동 집계 대기',
      '연 1회 · 성장 추적'
    ];
    const state = STEPS.map((_, i) => (i < cur ? 'done' : i === cur ? (cur === 8 ? 'annual' : 'cur') : 'todo'));
    if (cur === 8) state[7] = 'done';
    const doneN = state.filter((x) => x === 'done').length;
    return { c, s, cur, state, info, enr, att, sat, comps: comps.length, tr, doneN, next: aiNext(c, cur, { enr, att, sat, comps: comps.length, tr }) };
  }

  function aiNext(c, cur, k) {
    const step = STEPS[cur];
    if (cur === 2) {
      const rate = pct(k.enr, c.capacity); const left = dday(c.applyEnd || c.date);
      if (!c.noticeSent) return { lv: 'red', t: '안내문 미발송', d: 'AI가 메신저 · 메일 안내문을 이미 작성해 두었습니다', btn: 'AI 안내문 발송', menu: step.id };
      if (rate < 60 && left <= 7) return { lv: 'red', t: `신청 마감 ${left >= 0 ? 'D-' + left : '경과'} · 신청률 ${rate}%`, d: `정원까지 ${Math.max(0, c.capacity - k.enr)}명 — 대상 부서 재안내 권장`, btn: 'AI 재안내', menu: step.id };
      if (rate < 80) return { lv: 'amber', t: `신청률 ${rate}% (정원 ${c.capacity})`, d: `마감 ${left >= 0 ? 'D-' + left : '경과'} — 추이 확인 후 재안내`, btn: '수요조사 열기', menu: step.id };
      return { lv: 'green', t: `신청 순조 ${rate}%`, d: '교육 당일 출석 QR 준비', btn: '수요조사 열기', menu: step.id };
    }
    if (cur === 3) return { lv: 'amber', t: `교육 진행 · 출석 ${k.att}/${k.enr}명`, d: '출석 QR을 띄우고 미출석자에게 알림', btn: '출석 QR 열기', menu: step.id };
    if (cur === 4) {
      const r = pct(k.sat, k.att);
      return { lv: r < 50 ? 'red' : 'amber', t: `만족도 응답 ${r}%`, d: `미응답 ${Math.max(0, k.att - k.sat)}명 독려 → AI 요약 → 결과보고`, btn: 'AI 요약 · 독려', menu: step.id };
    }
    if (cur === 6) return { lv: 'amber', t: `e사람 미반영 ${k.comps - k.tr}건`, d: '버튼 하나로 일괄 반영 + 수료자 자동 안내', btn: '일괄 반영', menu: step.id };
    return { lv: 'green', t: '1~8단계 완료', d: '연말 역량진단에 교육 효과 반영', btn: '현황보고 보기', menu: 'perf-annual' };
  }

  /* ---------------- 1. AI 업무 에이스 ---------------- */
  let aceFilter = 'active';
  let aceSel = null;

  function stageCounts(tracks) {
    const d = db();
    const cnt = {
      'admin-instructors': `섭외 진행 ${(d.recruitments || []).filter((r) => !['강의 완료', '평가 완료'].includes(r.stage)).length}건`,
      'edu-plan': `계획 대기 ${(d.recruitments || []).filter((r) => !r.courseId && !['강의 완료', '평가 완료'].includes(r.stage)).length}건`,
      'edu-demand': `모집 ${tracks.filter((t) => t.cur === 2).length}과정`,
      'edu-attend': `진행 ${tracks.filter((t) => t.cur === 3).length}과정`,
      'edu-satisfaction': `응답 ${tracks.filter((t) => t.cur === 4).length}과정`,
      'edu-report': `완료 ${tracks.filter((t) => t.cur > 5).length}과정`,
      'admin-esaram': `미반영 ${d.completions.filter((c) => !(d.esaram && d.esaram.transferred[c.id])).length}건`,
      'perf-annual': `수료 ${d.completions.length.toLocaleString()}건`,
      'admin-assessments': (() => { const r = Store.getActiveRound && Store.getActiveRound(); return r ? '진단 진행 중' : '연 1회'; })()
    };
    return cnt;
  }

  function briefingHTML(tracks) {
    const d = db();
    const active = tracks.filter((t) => t.cur < 8);
    const pri = active.filter((t) => t.next.lv !== 'green').sort((a, b) => (a.next.lv === 'red' ? 0 : 1) - (b.next.lv === 'red' ? 0 : 1));
    const red = pri.filter((t) => t.next.lv === 'red').length;
    const waitRct = (d.recruitments || []).filter((r) => !r.courseId && !['강의 완료', '평가 완료'].includes(r.stage)).length;
    const matReq = (d.materials || []).filter((m) => m.status === '요청').length;
    const extra = [];
    if (waitRct) extra.push({ lv: 'amber', title: '교육계획', t: `계획 수립 대기 섭외 ${waitRct}건`, d: '섭외 확정 강사로 AI 계획서 초안', btn: '2. 교육계획', menu: 'edu-plan' });
    if (matReq) extra.push({ lv: 'amber', title: '교재', t: `강사 교재 회신 대기 ${matReq}건`, d: '교육과정 목록 › 교재에서 접수 · 공개', btn: '교재 접수', menu: 'list-courses' });
    const items = pri.map((t) => ({ lv: t.next.lv, title: t.c.title, t: t.next.t, d: t.next.d, btn: t.next.btn, menu: t.next.menu, cid: t.c.id, no: t.cur + 1 })).concat(extra).slice(0, 4);
    const dt = new Date(); const wk = '일월화수목금토'[dt.getDay()];
    const soon = active.filter((t) => { const n = dday(t.c.date); return n >= 0 && n <= 14; }).length;
    const auto = d.completions.length + d.satisfaction_responses.length + d.notices.length;
    return `
      <div class="ace-brief">
        <div class="ace-brief-main">
          <div class="ace-brief-kicker">${svg('spark')} AI 업무 브리핑 <span>${dt.getMonth() + 1}월 ${dt.getDate()}일 (${wk})</span></div>
          <p class="ace-brief-text">진행 중인 교육 <b>${active.length}과정</b> 중 <b class="r">${red}건</b>은 지금 처리, <b class="a">${pri.length - red + extra.length}건</b>은 확인이 필요합니다.${soon ? ` 2주 안에 열리는 교육이 <b>${soon}과정</b> 있어요.` : ''}</p>
          <div class="ace-pri">
            ${items.map((x, i) => `
              <div class="ace-pri-row lv-${x.lv}">
                <span class="ace-pri-no">${i + 1}</span>
                <span class="ace-pri-body"><small>${x.no ? `${x.no}단계 · ` : ''}${esc(x.title)}</small><strong>${esc(x.t)}</strong><em>${esc(x.d)}</em></span>
                <button class="btn btn-xs ${x.lv === 'red' ? 'btn-primary' : 'btn-outline'}" data-ace-go="${x.menu}" ${x.cid ? `data-cid="${esc(x.cid)}"` : ''}>${esc(x.btn)} →</button>
              </div>`).join('') || '<p class="text-muted">밀린 일이 없습니다. 👍</p>'}
          </div>
        </div>
        <div class="ace-brief-side">
          <div class="ace-orb">${svg('bot')}<i></i><i></i></div>
          <div class="ace-side-stats">
            <div><strong>9 / 9</strong><small>AI가 돕는 업무단계</small></div>
            <div><strong>${auto.toLocaleString()}</strong><small>자동 처리 (출석 · 응답 · 안내)</small></div>
          </div>
          <button class="btn btn-ai btn-block" data-ace-ask="오늘 할 일 알려줘">🤖 AI 업무비서에게 브리핑 받기</button>
        </div>
      </div>`;
  }

  function pipelineHTML(tracks) {
    const cnt = stageCounts(tracks);
    const here = STEPS.map((_, i) => tracks.filter((t) => t.cur === i && t.cur < 8).length);
    return `
      <div class="card mb-16 ace-map">
        <div class="card-header">
          <div><span class="section-eyebrow">업무 체계도</span><h3 class="mb-0">교육 1건, AI와 함께 9단계</h3></div>
          <span class="text-muted">단계를 누르면 해당 업무 화면으로</span>
        </div>
        <div class="ace-phases">
          ${PHASES.map((p) => `
            <div class="ace-phase" style="--pc:${p.color}">
              <div class="ace-phase-head"><strong>${p.label}</strong><small>${p.sub}</small></div>
              <div class="ace-phase-body">
                ${STEPS.slice(p.from, p.to + 1).map((st, j) => { const i = p.from + j; return `
                  <button class="ace-node ${here[i] ? 'live' : ''}" data-ace-go="${st.id}" title="${i + 1}. ${esc(st.label)}">
                    <span class="ace-node-ico">${svg(st.icon)}<b>${i + 1}</b></span>
                    <span class="ace-node-label">${esc(st.label)}</span>
                    <span class="ace-node-ai">✦ ${esc(st.ai)}</span>
                    <span class="ace-node-cnt">${esc(cnt[st.id] || '')}</span>
                    ${here[i] ? `<span class="ace-node-here">진행 ${here[i]}</span>` : ''}
                  </button>`; }).join('<span class="ace-link"></span>')}
              </div>
            </div>`).join('<span class="ace-phase-arrow">›</span>')}
        </div>
        <div class="ace-flowline"><span></span></div>
        <div class="ace-lists">
          <span>목록관리</span>
          <button data-ace-go="admin-roster">🗂️ 교육생</button><button data-ace-go="list-courses">📋 교육과정 · 교재</button><button data-ace-go="list-completions">🎓 수료생</button><button data-ace-go="admin-ai-settings">⚙️ AI 모델 연결</button>
          <em>🔁 산출물은 다음 단계로 자동 연결 — 섭외 → 계획 → 과정 등록 → 명부 → 증빙 → 이수 반영 → 현황 → 진단</em>
        </div>
      </div>`;
  }

  function stepperHTML(t, big) {
    return `<div class="ace-steps ${big ? 'big' : ''}">${STEPS.map((st, i) => {
      const s = t.state[i]; const p = phaseOf(i);
      return `<button class="ace-st st-${s}" style="--pc:${p.color}" data-ace-go="${st.id}" data-cid="${esc(t.c.id)}" title="${i + 1}. ${esc(st.label)} · ${esc(t.info[i])}">
        <span class="ace-st-dot">${s === 'done' ? '✓' : big ? svg(st.icon) : i + 1}</span>
        ${big ? `<span class="ace-st-label">${i + 1}. ${esc(st.label)}</span><span class="ace-st-info">${esc(t.info[i])}</span><span class="ace-st-tag">${s === 'done' ? '완료' : s === 'cur' ? '지금' : s === 'annual' ? '연 1회' : '예정'}</span>` : ''}
      </button>`;
    }).join('')}</div>`;
  }

  function trackerHTML(tracks) {
    const lists = { active: tracks.filter((t) => t.cur < 8), done: tracks.filter((t) => t.cur >= 8), all: tracks };
    const list = lists[aceFilter] || lists.active;
    if (!aceSel || !tracks.some((t) => t.c.id === aceSel)) aceSel = (list[0] || tracks[0] || {}).c?.id;
    const sel = tracks.find((t) => t.c.id === aceSel);
    return `
      <div class="card mb-16 ace-track">
        <div class="card-header">
          <div><span class="section-eyebrow">교육별 진행 현황</span><h3 class="mb-0">과정마다 지금 몇 단계인지 한눈에</h3></div>
          <div class="status-filter-pills">
            ${[['active', '진행 중'], ['done', '완료'], ['all', '전체']].map(([k, l]) => `<button class="filter-pill ${aceFilter === k ? 'active' : ''}" data-ace-filter="${k}">${l} (${lists[k].length})</button>`).join('')}
          </div>
        </div>
        <div class="ace-legend">${PHASES.map((p) => `<span><i style="background:${p.color}"></i>${p.label} ${p.from + 1}~${p.to + 1}</span>`).join('')}<span><i class="cur"></i>지금 단계</span><span><i class="done"></i>완료</span></div>
        <div class="ace-rows">
          ${list.map((t) => `
            <div class="ace-row ${t.c.id === aceSel ? 'sel' : ''}" data-ace-sel="${esc(t.c.id)}">
              <div class="ace-row-title"><strong>${esc(t.c.title)}</strong><small>${esc(t.c.date)} · ${esc(t.c.topic)}${t.c.required ? ' · 필수' : ''}</small></div>
              ${stepperHTML(t, false)}
              <div class="ace-row-ai lv-${t.next.lv}"><span>${t.cur === 8 ? '✓' : t.cur + 1 + '단계'}</span><small>${esc(t.next.t)}</small></div>
            </div>`).join('') || '<p class="text-muted p-12">해당 과정이 없습니다.</p>'}
        </div>
        ${sel ? `
        <div class="ace-detail">
          <div class="ace-detail-head">
            <div>
              <small>선택 과정 · ${esc(sel.c.code || sel.c.id)}</small>
              <h4>${esc(sel.c.title)}</h4>
              <p>${esc(sel.c.date)} ${esc(sel.c.startTime || '')} · ${esc(sel.c.place)} · 강사 ${esc(sel.c.instructorName || '-')}</p>
            </div>
            <div class="ace-prog"><svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15.5" fill="none" stroke="#e2e8f0" stroke-width="3.5"/><circle cx="18" cy="18" r="15.5" fill="none" stroke="#2563eb" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="${(sel.doneN / 9 * 97.4).toFixed(1)} 97.4" transform="rotate(-90 18 18)"/></svg><strong>${sel.doneN}<small>/9</small></strong></div>
          </div>
          ${stepperHTML(sel, true)}
          <div class="ace-next lv-${sel.next.lv}">
            <span class="ace-next-ico">${svg('bot')}</span>
            <div><small>AI 다음 할 일 · ${sel.cur === 8 ? '9. 역량진단' : `${sel.cur + 1}. ${esc(STEPS[sel.cur].label)}`}</small><strong>${esc(sel.next.t)}</strong><em>${esc(sel.next.d)}</em></div>
            <button class="btn btn-primary" data-ace-go="${sel.next.menu}" data-cid="${esc(sel.c.id)}">${esc(sel.next.btn)} →</button>
            <button class="btn btn-ai" data-ace-ask="${esc(sel.c.title.split(/[ ·(]/)[0])} 신청 현황">🤖 비서에게 물어보기</button>
          </div>
        </div>` : ''}
      </div>`;
  }

  function assistantHTML() {
    const A = window.AI360Assistant;
    return `
      <div class="ace-asst" id="ace-asst">
        <div class="ace-asst-head">
          <span class="ace-asst-ico">${svg('bot')}</span>
          <div><span class="section-eyebrow">AI 업무비서</span><h3 class="mb-0">말로 시키면 조회 · 초안 · 실행까지</h3></div>
        </div>
        <div class="asst-page-grid">
          <div class="card" id="asst-page-mount"></div>
          <div class="card">
            <h3 class="mb-8">이렇게 시켜 보세요</h3>
            <div class="asst-chips col">${(A.SUGGEST || []).map((c) => `<button class="asst-chip" data-ace-ask="${esc(c)}">${esc(c)}</button>`).join('')}</div>
            <h3 class="mt-16 mb-8">최근 처리</h3>
            <div class="asst-recent" id="asst-recent">${A.recentHTML ? A.recentHTML() : ''}</div>
          </div>
        </div>
      </div>`;
  }

  function renderAce(container, focusAssistant) {
    const d = db();
    const tracks = d.courses.slice().sort((a, b) => (a.date || '').localeCompare(b.date || '')).map(courseTrack);
    container.innerHTML = `
      <div class="page-head">
        <div>
          <span class="section-eyebrow">업무비서 1 · AI</span>
          <h1 class="page-title">AI 업무 에이스</h1>
          <p class="page-desc">교육 1건 9단계를 AI가 먼저 챙기고, 말로 시키면 처리합니다</p>
        </div>
        <div class="head-actions">
          <button class="btn btn-primary" data-ace-go="admin-instructors">+ 새 교육 시작 (1. 강사섭외)</button>
          <button class="btn btn-outline" data-ace-go="admin-edu-status">🔎 2. AI 분석가</button>
        </div>
      </div>
      ${briefingHTML(tracks)}
      ${pipelineHTML(tracks)}
      ${trackerHTML(tracks)}
      ${assistantHTML()}`;
    const go = (menu, cid) => { Store.setActiveMenu(menu, cid ? { selectedCourseId: cid } : {}); window.scrollTo({ top: 0 }); };
    container.querySelectorAll('[data-ace-go]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); go(b.dataset.aceGo, b.dataset.cid); }));
    container.querySelectorAll('[data-ace-filter]').forEach((b) => b.addEventListener('click', () => { aceFilter = b.dataset.aceFilter; aceSel = null; renderAce(container); }));
    container.querySelectorAll('[data-ace-sel]').forEach((r) => r.addEventListener('click', () => { aceSel = r.dataset.aceSel; renderAce(container); container.querySelector('.ace-detail')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }));
    container.querySelectorAll('[data-ace-ask]').forEach((b) => b.addEventListener('click', () => {
      container.querySelector('#ace-asst')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      window.AI360Assistant.ask(b.dataset.aceAsk);
    }));
    window.AI360Assistant.mount();
    if (focusAssistant) setTimeout(() => container.querySelector('#ace-asst')?.scrollIntoView({ block: 'start' }), 30);
  }

  /* =====================================================================
   * 2. AI 분석가 › AI 교육 관리 비서 (질의응답 · 보고서)
   * ===================================================================== */
  const ANA_SUGGEST = [
    '교육관리 현황을 분석해서 보고서로 만들어줘',
    '수료율이 낮은 실·국은 어디야?',
    '직급별 수료 현황 비교해줘',
    '만족도가 낮은 과정과 개선점은?',
    '주제별 운영 성과 요약해줘',
    '미수료자 독려 대상 알려줘'
  ];
  const ana = { msgs: [], busy: false, ctx: null, el: null, reports: [] };

  function analyze(courseIds) {
    const d = db(); const D = window.AI360Dash;
    const courses = d.courses.filter((c) => courseIds.has(c.id)).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const sums = courses.map((c) => ({ c, s: Store.getCourseSummary(c.id) }));
    const cap = courses.reduce((a, c) => a + Number(c.capacity || 0), 0);
    const enr = sums.reduce((a, x) => a + x.s.enrollList.length, 0);
    const att = sums.reduce((a, x) => a + x.s.attendList.length, 0);
    const comp = sums.reduce((a, x) => a + x.s.completeList.length, 0);
    const sats = d.satisfaction_responses.filter((r) => courseIds.has(r.courseId));
    const sc = (r) => (r.scores.S1 + r.scores.S2 + r.scores.S3 + r.scores.S4 + r.scores.S5) / 5;
    const sat = sats.length ? Math.round(sats.reduce((a, r) => a + sc(r), 0) / sats.length * 100) / 100 : null;
    const hours = d.completions.filter((c) => courseIds.has(c.courseId)).reduce((a, c) => a + Number(c.hours || 0), 0);
    const U = D.units(); const calc = D.eduCalc(courseIds);
    const whole = calc(U.all);
    const orgs = U.orgs.map((u) => ({ u, ...calc(u.emps) })).filter((x) => x.enrolled);
    const bureaus = U.bureaus.map((u) => ({ u, ...calc(u.emps) })).filter((x) => x.enrolled >= 5);
    const groups = D.RANK_GROUPS.map((g) => ({ g, ...calc(U.all.filter((e) => D.rankGroupOf(e.rank) === g.key)) })).filter((x) => x.headcount);
    const topics = [...new Set(courses.map((c) => c.topic))].map((tp) => {
      const ids = new Set(courses.filter((c) => c.topic === tp).map((c) => c.id));
      const ts = sats.filter((r) => ids.has(r.courseId));
      const e = d.enrollments.filter((x) => x.status === 'active' && ids.has(x.courseId)).length;
      const cm = d.completions.filter((x) => ids.has(x.courseId)).length;
      return { tp, n: ids.size, enr: e, comp: cm, rate: pct(cm, e), sat: ts.length ? Math.round(ts.reduce((a, r) => a + sc(r), 0) / ts.length * 100) / 100 : null };
    }).sort((a, b) => b.comp - a.comp);
    const courseSat = sums.filter((x) => x.s.satList.length).map((x) => ({ c: x.c, sat: Number(x.s.satOverallAvg), n: x.s.satList.length,
      comments: d.satisfaction_responses.filter((r) => r.courseId === x.c.id && r.comment).map((r) => r.comment) }))
      .sort((a, b) => a.sat - b.sat);
    const months = {}; courses.forEach((c) => { const m = Number(c.date.slice(5, 7)); months[m] = (months[m] || 0) + d.completions.filter((x) => x.courseId === c.id).length; });
    const doneC = courses.filter((c) => c.status === '결과보고 완료').length;
    // 미수료(신청했지만 수료하지 않은 완료 과정)
    const doneIds = new Set(courses.filter((c) => c.status === '결과보고 완료').map((c) => c.id));
    const compSet = new Set(d.completions.map((c) => c.courseId + '|' + c.employeeId));
    const miss = d.enrollments.filter((e) => e.status === 'active' && doneIds.has(e.courseId) && !compSet.has(e.courseId + '|' + e.employeeId));
    return { courses, cap, enr, att, comp, sat, satN: sats.length, hours, whole, orgs, bureaus, groups, topics, courseSat, months, doneC, miss, U };
  }

  const bar = (v, max, color) => `<span class="ana-bar"><i style="width:${max ? Math.max(2, v / max * 100) : 0}%;background:${color || '#2563eb'}"></i></span>`;

  function insights(a) {
    const out = [];
    const low = a.bureaus.slice().sort((x, y) => (x.rate ?? 101) - (y.rate ?? 101))[0];
    const high = a.bureaus.slice().sort((x, y) => (y.rate ?? -1) - (x.rate ?? -1))[0];
    const gLow = a.groups.slice().sort((x, y) => (x.rate ?? 101) - (y.rate ?? 101))[0];
    const tBest = a.topics.filter((t) => t.sat != null).sort((x, y) => y.sat - x.sat)[0];
    const cLow = a.courseSat[0];
    if (low && high) out.push(['조직', `수료율 최저 「${low.u.path}」 ${low.rate}% ↔ 최고 「${high.u.path}」 ${high.rate}%`, `「${low.u.label}」 대상 맞춤 일정 재안내 · 부서 담당자 독려 요청`]);
    if (gLow) out.push(['직급', `${gLow.g.label} 수료율 ${gLow.rate}%로 직급 중 가장 낮음`, `${gLow.g.short} 대상 짧은 집중과정(2시간) · 업무시간 외 회차 편성 검토`]);
    if (tBest) out.push(['주제', `만족도 최고 주제 「${tBest.tp}」 ${tBest.sat}점`, '내년 회차 확대 · 심화과정 연계']);
    if (cLow) out.push(['과정', `만족도 최저 「${cLow.c.title}」 ${cLow.sat}점 (응답 ${cLow.n}건)`, '실습 비중 · 교재 사전 공개 등 AI 요약 개선 요청 반영']);
    if (a.miss.length) out.push(['이수', `완료 과정 신청자 중 미수료 ${a.miss.length.toLocaleString()}건`, '다음 회차 우선 안내 · 상시학습 대체 이수 안내']);
    return out;
  }

  function reportHTML(a, label) {
    const dt = new Date(); const ds = `${dt.getFullYear()}. ${dt.getMonth() + 1}. ${dt.getDate()}.`;
    const ins = insights(a);
    const orgsS = a.orgs.slice().sort((x, y) => (y.rate ?? 0) - (x.rate ?? 0));
    const maxO = Math.max(...orgsS.map((o) => o.completed), 1);
    const mKeys = Object.keys(a.months).map(Number).sort((x, y) => x - y);
    const maxM = Math.max(...mKeys.map((m) => a.months[m]), 1);
    const W = 520; const bw = W / Math.max(mKeys.length, 1);
    const monthSvg = `<svg viewBox="0 0 ${W} 120" class="ana-msvg">${mKeys.map((m, i) => { const h = a.months[m] / maxM * 80; return `<rect x="${(i * bw + bw * 0.2).toFixed(1)}" y="${(92 - h).toFixed(1)}" width="${(bw * 0.6).toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="#2563eb"/><text x="${(i * bw + bw / 2).toFixed(1)}" y="${(86 - h).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="700" fill="#1e293b">${a.months[m]}</text><text x="${(i * bw + bw / 2).toFixed(1)}" y="108" text-anchor="middle" font-size="10.5" fill="#475569">${m}월</text>`; }).join('')}</svg>`;
    return `
      <div class="ana-report">
        <div class="ana-rp-band"><span>보고서</span><small>AI 교육 관리 비서 · ${ds}</small></div>
        <h2>2026년 AI 역량 교육 운영 현황 분석</h2>
        <p class="ana-rp-meta">분석 범위: ${esc(label)} (과정 ${a.courses.length}개 · 완료 ${a.doneC} · 진행/예정 ${a.courses.length - a.doneC}) │ 근거: 신청 · 출석 · 수료 · 만족도 원자료</p>
        <h3>1. 핵심 요약</h3>
        <ul class="ana-sum">
          <li>신청 <b>${a.enr.toLocaleString()}명</b>(정원 대비 ${pct(a.enr, a.cap)}%) → 출석 <b>${a.att.toLocaleString()}명</b>(${pct(a.att, a.enr)}%) → 수료 <b>${a.comp.toLocaleString()}명</b>(수료율 ${pct(a.comp, a.enr)}%, 실인원 ${a.whole.people.toLocaleString()}명)</li>
          <li>평균 만족도 <b>${a.sat ?? '-'}점</b>/5.0 (응답 ${a.satN.toLocaleString()}건) · 상시학습 인정 <b>${Math.round(a.hours).toLocaleString()}시간</b></li>
          ${ins[0] ? `<li>${esc(ins[0][1])}</li>` : ''}
        </ul>
        <div class="ana-kpis">
          <div><small>개설 과정</small><strong>${a.courses.length}</strong><em>개</em></div>
          <div><small>신청</small><strong>${a.enr.toLocaleString()}</strong><em>명</em></div>
          <div><small>출석체크율</small><strong>${pct(a.att, a.enr)}</strong><em>%</em></div>
          <div><small>수료</small><strong>${a.comp.toLocaleString()}</strong><em>명</em></div>
          <div><small>만족도</small><strong>${a.sat ?? '-'}</strong><em>/5</em></div>
        </div>
        <div class="ana-2col">
          <div>
            <h3>2. 소속기관별 수료</h3>
            <table class="ana-tb"><thead><tr><th>소속기관</th><th>수료</th><th></th><th>수료율</th></tr></thead><tbody>
              ${orgsS.map((o) => `<tr><td>${esc(o.u.label)}</td><td class="n">${o.completed}</td><td>${bar(o.completed, maxO)}</td><td class="n">${o.rate ?? '-'}%</td></tr>`).join('')}
            </tbody></table>
          </div>
          <div>
            <h3>3. 직급별 수료</h3>
            <table class="ana-tb"><thead><tr><th>직급</th><th>인원</th><th>수료</th><th>수료율</th></tr></thead><tbody>
              ${a.groups.map((g) => `<tr><td><i class="rg-dot" style="background:${g.g.color}"></i>${esc(g.g.label)}</td><td class="n">${g.headcount}</td><td class="n">${g.completed}</td><td class="n">${g.rate ?? '-'}%</td></tr>`).join('')}
            </tbody></table>
            <h3>4. 월별 수료 인원</h3>
            ${monthSvg}
          </div>
        </div>
        <h3>5. 주제별 운영 성과</h3>
        <table class="ana-tb"><thead><tr><th>주제</th><th>과정</th><th>신청</th><th>수료</th><th>수료율</th><th>만족도</th></tr></thead><tbody>
          ${a.topics.map((t) => `<tr><td>${esc(t.tp)}</td><td class="n">${t.n}</td><td class="n">${t.enr}</td><td class="n">${t.comp}</td><td class="n">${t.rate}%</td><td class="n">${t.sat ?? '-'}</td></tr>`).join('')}
        </tbody></table>
        <h3>6. 시사점 및 향후 조치</h3>
        <table class="ana-tb ana-ins"><thead><tr><th>구분</th><th>분석 결과</th><th>AI 제안 조치</th></tr></thead><tbody>
          ${ins.map(([k, f, s]) => `<tr><td><b>${k}</b></td><td>${esc(f)}</td><td>${esc(s)}</td></tr>`).join('')}
        </tbody></table>
        <p class="ana-rp-foot">※ 수치는 AI 360 원자료 자동 집계 · AI는 근거 밖 수치를 만들지 않음 · 성명 등 식별정보 미사용 (시연용 가상 데이터)</p>
      </div>`;
  }

  function answer(q, ctx) {
    const a = analyze(ctx.courseIds);
    const src = `<div class="ana-src">근거: ${esc(ctx.label)} · 과정 ${a.courses.length}개 · 신청 ${a.enr.toLocaleString()} · 수료 ${a.comp.toLocaleString()} · 만족도 응답 ${a.satN.toLocaleString()}</div>`;
    const has = (...ks) => ks.some((k) => q.includes(k));
    if (has('보고서', '보고', '리포트', '분석해')) {
      const id = ana.reports.push(reportHTML(a, ctx.label)) - 1;
      return { html: `<p>📑 <strong>교육관리 현황 분석 보고서</strong>를 만들었습니다. 핵심 요약 → 조직 · 직급 · 월별 · 주제별 → 시사점 순서입니다.</p>${ana.reports[id]}${src}`, acts: [['🖨️ A4 인쇄 · PDF', `print:${id}`, 'btn-primary'], ['📥 엑셀 원시데이터', 'xlsx', 'btn-outline']], wide: true };
    }
    if (has('직급', '간부', '서기관', '사무관', '주무관')) {
      const mx = Math.max(...a.groups.map((g) => g.completed), 1);
      return { html: `<p><strong>직급별 수료 현황</strong></p><table class="ana-tb"><thead><tr><th>직급</th><th>인원</th><th>수료</th><th></th><th>수료율</th></tr></thead><tbody>${a.groups.map((g) => `<tr><td><i class="rg-dot" style="background:${g.g.color}"></i>${esc(g.g.label)}</td><td class="n">${g.headcount}</td><td class="n">${g.completed}</td><td>${bar(g.completed, mx, g.g.color)}</td><td class="n">${g.rate ?? '-'}%</td></tr>`).join('')}</tbody></table><p class="asst-sub">💡 ${esc((insights(a).find((x) => x[0] === '직급') || ['', '', ''])[2])}</p>${src}`, acts: [['아래 by직급 탭 보기', 'scroll:rg', 'btn-outline']] };
    }
    if (has('실국', '실·국', '부서', '소속', '기관', '수료율')) {
      const s = a.bureaus.slice().sort((x, y) => (x.rate ?? 101) - (y.rate ?? 101));
      const low = s.slice(0, 5); const high = s.slice(-3).reverse();
      const row = (x) => `<tr><td>${esc(x.u.path)}</td><td class="n">${x.enrolled}</td><td class="n">${x.completed}</td><td class="n">${x.rate ?? '-'}%</td></tr>`;
      return { html: `<p><strong>수료율이 낮은 실·국 TOP 5</strong> <small>(신청 5건 이상)</small></p><table class="ana-tb"><thead><tr><th>실·국</th><th>신청</th><th>수료</th><th>수료율</th></tr></thead><tbody>${low.map(row).join('')}</tbody></table><p class="mt-8"><strong>수료율 상위 3</strong></p><table class="ana-tb"><tbody>${high.map(row).join('')}</tbody></table><p class="asst-sub">💡 하위 실·국 부서 담당자에게 미이수 독려를 요청하고, 다음 회차 안내를 우선 발송하세요.</p>${src}`, acts: [['독려 화면으로', 'go:admin-managers', 'btn-outline'], ['📥 엑셀 원시데이터', 'xlsx', 'btn-outline']] };
    }
    if (has('만족')) {
      const low = a.courseSat.slice(0, 3); const high = a.courseSat.slice(-3).reverse();
      const row = (x) => `<tr><td>${esc(x.c.title)}</td><td class="n">${x.n}</td><td class="n"><b>${x.sat}</b></td></tr>`;
      const cm = low[0] ? low[0].comments.slice(0, 2) : [];
      return { html: `<p><strong>만족도 하위 과정</strong></p><table class="ana-tb"><thead><tr><th>과정</th><th>응답</th><th>평균</th></tr></thead><tbody>${low.map(row).join('')}</tbody></table><p class="mt-8"><strong>만족도 상위 과정</strong></p><table class="ana-tb"><tbody>${high.map(row).join('')}</tbody></table>${cm.length ? `<p class="asst-sub">자유의견 예시: ${cm.map((c) => `“${esc(c)}”`).join(' · ')}</p>` : ''}<p class="asst-sub">💡 개선점: 실습 시간 확대 · 교재 사전 공개 · 수준별 분반 — 과정별 상세는 5. 만족도 [AI 요약]에서 근거와 함께 확인</p>${src}`, acts: [['5. 만족도 AI 요약', 'go:edu-satisfaction', 'btn-outline']] };
    }
    if (has('주제', '분야', '프로그램')) {
      return { html: `<p><strong>주제별 운영 성과</strong></p><table class="ana-tb"><thead><tr><th>주제</th><th>과정</th><th>수료</th><th>수료율</th><th>만족도</th></tr></thead><tbody>${a.topics.map((t) => `<tr><td>${esc(t.tp)}</td><td class="n">${t.n}</td><td class="n">${t.comp}</td><td class="n">${t.rate}%</td><td class="n">${t.sat ?? '-'}</td></tr>`).join('')}</tbody></table><p class="asst-sub">💡 ${esc((insights(a).find((x) => x[0] === '주제') || ['', '', ''])[1])} — ${esc((insights(a).find((x) => x[0] === '주제') || ['', '', ''])[2])}</p>${src}` };
    }
    if (has('미수료', '독려', '미이수', '안 들은', '안들은')) {
      const by = {}; const emp = {}; db().employees.forEach((e) => { emp[e.id] = e; });
      a.miss.forEach((m) => { const e = emp[m.employeeId]; if (e) by[e.org] = (by[e.org] || 0) + 1; });
      const rows = Object.entries(by).sort((x, y) => y[1] - x[1]);
      const mx = Math.max(...rows.map((r) => r[1]), 1);
      return { html: `<p><strong>미수료 ${a.miss.length.toLocaleString()}건</strong> <small>(완료 과정 신청자 중 수료하지 않은 연인원)</small></p><table class="ana-tb"><tbody>${rows.map(([o, n]) => `<tr><td>${esc(o)}</td><td class="n">${n}</td><td>${bar(n, mx, '#f59e0b')}</td></tr>`).join('')}</tbody></table><p class="asst-sub">💡 다음 회차 우선 안내 대상으로 지정하고, 조직 담당자에게 독려 알림을 보내세요.</p>${src}`, acts: [['미이수 독려 화면', 'go:admin-managers', 'btn-outline'], ['📥 엑셀 원시데이터', 'xlsx', 'btn-outline']] };
    }
    return { html: `<p><strong>현재 교육관리 현황</strong></p><div class="asst-kpis"><div><small>과정</small><strong>${a.courses.length}</strong></div><div><small>신청</small><strong>${a.enr.toLocaleString()}</strong></div><div><small>출석률</small><strong>${pct(a.att, a.enr)}%</strong></div><div><small>수료</small><strong>${a.comp.toLocaleString()}</strong></div><div><small>만족도</small><strong>${a.sat ?? '-'}</strong></div></div><p class="asst-sub">더 자세히는 아래처럼 물어보세요.</p>${src}`, chips: ANA_SUGGEST.slice(0, 4) };
  }

  function printReport(html) {
    const css = [...document.querySelectorAll('link[rel=stylesheet]')].map((l) => `<link rel="stylesheet" href="${l.href}">`).join('');
    const w = window.open('', '_blank');
    if (!w) { showToast('팝업이 차단되어 인쇄 창을 열 수 없습니다.', 'warn'); return; }
    w.document.open();
    w.document.write(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>AI 교육 관리 비서 보고서</title>${css}<style>@page{size:A4;margin:14mm}body{background:#fff;padding:0;margin:0}.ana-report{box-shadow:none;border:0;max-width:none}</style></head><body>${html}</body></html>`);
    w.document.close();
    setTimeout(() => { try { w.focus(); w.print(); } catch (e) { /* 사용자가 창을 닫은 경우 */ } }, 600);
  }

  function anaRender() {
    const el = ana.el; if (!el) return;
    if (!ana.msgs.length) ana.msgs.push({ role: 'bot', html: '<p>안녕하세요, <strong>AI 교육 관리 비서</strong>입니다. 위 지표와 같은 데이터로 분석하고 보고서까지 만들어 드립니다.</p>', chips: ANA_SUGGEST });
    el.innerHTML = `
      <div class="ana-head">
        <span class="ace-asst-ico">${svg('spark')}</span>
        <div><span class="section-eyebrow">AI 교육 관리 비서</span><h3 class="mb-0">묻는 대로 분석하고, 보고서로 정리합니다</h3></div>
        <span class="badge-subtle">${esc(window.AI360AI && window.AI360AI.modeLabel ? window.AI360AI.modeLabel() : '내장 분석 엔진')}</span>
      </div>
      <div class="ana-quick">${ANA_SUGGEST.map((c) => `<button type="button" class="asst-chip" data-ana-say="${esc(c)}">${esc(c)}</button>`).join('')}</div>
      <div class="ana-log">
        ${ana.msgs.map((m, mi) => m.role === 'user' ? `<div class="asst-msg user"><div class="asst-bubble">${esc(m.text)}</div></div>`
          : `<div class="asst-msg bot ${m.wide ? 'wide' : ''}"><div class="asst-bubble">${m.html}
              ${(m.acts || []).length ? `<div class="asst-acts">${m.acts.map(([l, k, c]) => `<button type="button" class="btn btn-xs ${c}" data-ana-act="${esc(k)}">${esc(l)}</button>`).join('')}</div>` : ''}
              ${mi && (m.chips || []).length ? `<div class="asst-chips">${m.chips.map((c) => `<button type="button" class="asst-chip" data-ana-say="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}
            </div></div>`).join('')}
        ${ana.busy ? '<div class="asst-msg bot"><div class="asst-bubble asst-typing"><span></span><span></span><span></span></div></div>' : ''}
      </div>
      <form class="asst-input" data-ana-form>
        <input type="text" placeholder="예) 교육관리 현황을 분석해서 보고서로 만들어줘" autocomplete="off" ${ana.busy ? 'disabled' : ''}>
        <button class="btn btn-primary" ${ana.busy ? 'disabled' : ''}>보내기</button>
      </form>`;
    el.querySelectorAll('[data-ana-say]').forEach((b) => b.addEventListener('click', () => anaAsk(b.dataset.anaSay)));
    el.querySelectorAll('[data-ana-act]').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.anaAct;
      if (k.startsWith('print:')) printReport(ana.reports[Number(k.slice(6))]);
      else if (k === 'xlsx') window.AI360Dash.exportEdu(ana.ctx.courseIds);
      else if (k.startsWith('go:')) { Store.setActiveMenu(k.slice(3)); window.scrollTo({ top: 0 }); }
      else if (k.startsWith('scroll:')) document.querySelector('.rg-wrap')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }));
    const form = el.querySelector('[data-ana-form]');
    form.addEventListener('submit', (e) => { e.preventDefault(); const i = form.querySelector('input'); const v = i.value; i.value = ''; anaAsk(v); });
    const log = el.querySelector('.ana-log'); if (log) log.scrollTop = log.scrollHeight;
  }

  function anaAsk(q) {
    q = String(q || '').trim(); if (!q || ana.busy) return;
    ana.msgs.push({ role: 'user', text: q }); ana.busy = true; anaRender();
    setTimeout(() => {
      ana.busy = false;
      try { const r = answer(q, ana.ctx); ana.msgs.push({ role: 'bot', ...r }); }
      catch (e) { ana.msgs.push({ role: 'bot', html: '<p>분석 중 오류가 발생했습니다. 다시 시도해 주세요.</p>' }); console.error(e); }
      if (ana.msgs.length > 14) ana.msgs.splice(1, ana.msgs.length - 14);
      anaRender();
      const log = ana.el && ana.el.querySelector('.ana-log'); const last = log && log.querySelectorAll('.asst-msg.bot');
      if (last && last.length) log.scrollTop = last[last.length - 1].offsetTop - log.offsetTop - 8;
    }, 900);
  }

  function mountAnalyst(el, ctx) {
    if (!el) return;
    ana.el = el; ana.ctx = ctx; ana.busy = false;
    anaRender();
  }

  window.AI360Ace = { STEPS, PHASES, renderAce, mountAnalyst, ask: anaAsk, courseTrack };
})();
