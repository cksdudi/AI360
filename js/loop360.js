/**
 * AI 360 — 360° 순환 구조 · 필요성→효과 · 확장성 (플랫폼 소개용 공통 모듈)
 * - 360°의 세 가지 의미: ① 전주기(담당자 8단계 업무 자동화) ② 순환(결과가 다음 교육의 근거로) ③ 전방위(5단계 권한 시점)
 * - 역량 향상 효과는 고정 숫자가 아니라 현재 데이터(진단 2회차 × 수료 이력)로 매번 계산
 */
(function () {
  'use strict';

  const Store = window.AI360Store;
  const { esc } = window.AI360Utils;
  const CFG = window.AI360Config || { ORG_NAME: '산업통상부' };

  /* ---------------- 1. 360°의 세 가지 의미 ---------------- */
  const MEANING = [
    { icon: '🧭', title: '전주기 자동화 (Full-cycle)', desc: '교육 만들기부터 마무리까지 필수 4단계를 한 흐름으로 자동화(역량진단 · 현황보고는 연간 업무로 분리). 단계마다 「지금 할 일」을 알려 주어 놓치거나 막히는 단계가 없습니다.', nav: 'admin-home' },
    { icon: '🔁', title: '순환 (Loop)', desc: '만족도 · 강의평가 · 역량진단 결과가 자동으로 쌓여 다음 교육계획과 강사 추천의 근거가 됩니다. 교육 이력 관리는 저절로 됩니다.', nav: 'admin-instructors' },
    { icon: '👁️', title: '전방위 (All-view)', desc: '교육생 · 부서 · 실국 · 소속기관 · 총괄, 5단계 시점이 같은 데이터를 각자의 범위로 봅니다.', nav: 'admin-edu-status' }
  ];

  const LEARNER_LOOP = [
    { id: 'student-assessment', label: '진단', sub: '7개 영역 역량진단' },
    { id: 'student-ai-coach', label: '맞춤교육', sub: 'AI 학습 코치 3단계 경로' },
    { id: 'student-qr', label: '피드백', sub: '출석 · 만족도 · 이수 반영' },
    { id: 'student-growth', label: '재진단', sub: '회차별 성장 추이' }
  ];

  /* ---------------- 2. 역량 향상 효과 (실데이터 계산) ---------------- */
  function growth() {
    const d = Store.getDB();
    const rounds = d.assessment_rounds || [];
    if (rounds.length < 2) return null;
    const r1 = rounds[rounds.length - 2].id;
    const r2 = rounds[rounds.length - 1].id;
    const byEmp = {};
    d.assessment_responses.forEach((r) => {
      if (r.roundId !== r1 && r.roundId !== r2) return;
      (byEmp[r.employeeId] = byEmp[r.employeeId] || {})[r.roundId] = r;
    });
    const groups = { 2: [], 1: [], 0: [] };
    Object.keys(byEmp).forEach((empId) => {
      const v = byEmp[empId];
      if (!v[r1] || !v[r2]) return;
      const until = v[r2].submittedAt || '9999';
      const n = d.completions.filter((c) => c.employeeId === empId && (c.completedAt || '') <= until).length;
      groups[Math.min(2, n)].push([Number(v[r1].totalScore), Number(v[r2].totalScore)]);
    });
    const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
    const r = (x) => Math.round(x * 10) / 10;
    const mk = (label, a) => ({ label, n: a.length, before: r(avg(a.map((x) => x[0]))), after: r(avg(a.map((x) => x[1]))), delta: r(avg(a.map((x) => x[1] - x[0]))) });
    const rows = [mk('2과정 이상 수료군', groups[2]), mk('1과정 수료군', groups[1]), mk('미수료군 (교육 미참가)', groups[0])];
    const done = groups[2].concat(groups[1]);
    const doneDelta = r(avg(done.map((x) => x[1] - x[0])));
    const noneDelta = rows[2].delta;
    return {
      rows,
      roundLabels: [rounds[rounds.length - 2].title || r1, rounds[rounds.length - 1].title || r2],
      doneN: done.length,
      doneDelta,
      noneDelta,
      gap: r(doneDelta - noneDelta)
    };
  }

  function savingSummary() {
    const SV = (window.AI360V5 && window.AI360V5.SAVING) || [];
    const before = SV.reduce((x, s) => x + s[2], 0);
    const after = SV.reduce((x, s) => x + s[3], 0);
    const W = Number(CFG.WEEKLY_COURSES) || 3;
    const D = Number(CFG.WORK_HOURS_PER_DAY) || 8;
    const r1 = (x) => Math.round(x * 10) / 10;
    return {
      beforeH: Math.round(before / 6) / 10,
      afterH: Math.round(after / 6) / 10,
      pct: before ? Math.round((1 - after / before) * 100) : 0,
      weekly: W,
      weekBeforeH: r1((before * W) / 60),
      weekAfterH: r1((after * W) / 60),
      dayBefore: r1((before * W) / 60 / D),
      dayAfter: Math.max(1, Math.round((after * W) / 60 / D))
    };
  }

  function inquiryCount() {
    const a = Store.getDB().assistant || {};
    return Number(a.studentAnswered || 0);
  }

  /* ---------------- 3. 현황·필요성 → 효과 (4개 주체) ---------------- */
  function needs() {
    const g = growth();
    const s = savingSummary();
    const inq = inquiryCount();
    return [
      {
        who: '교육담당자', icon: '🧑‍💼', nav: 'admin-home',
        problem: `어렵지는 않지만 자잘한 업무단계가 많아 놓치기 쉽고, 한 단계가 막히면 다음 단계가 줄줄이 지연됨(담당자 1인이 주 ${s.weekly}회 교육 전담). 일정 · 이수시간 · 교재를 묻는 교육 문의(내부 민원)로 업무 집중이 어렵고, 교육 이력은 엑셀에 흩어져 관리가 어려움`,
        solve: '업무를 가장 잘 아는 담당 공무원이 AI로 직접 개선 — 필수 4단계 업무절차를 한 흐름으로 자동화하고 「지금 할 일」로 다음 단계를 안내, AI 업무비서가 문서 초안 · 조회 · 실행을 준비, AI 교육 도우미가 교육 문의에 즉시 응답, 교육 이력은 자동 누적',
        effect: `교육 1과정 <b>${s.beforeH}시간 → ${s.afterH}시간 (▼${s.pct}%)</b> · 교육 문의 AI 즉시 응답${inq ? ` (${inq}건)` : ''}`
      },
      {
        who: '교육생', icon: '🎓', nav: 'student-ai-coach',
        problem: '교육 일정 · 신청 · 이수시간 · 교재를 확인하려면 담당자에게 따로 문의해야 하고, 신청 · 진단 · 이수 · 만족도가 따로 운영되어 나에게 맞는 교육을 찾기 어려움',
        solve: 'AI 교육 도우미가 본인 데이터로 문의에 즉시 답하고 신청까지 처리, 신청 · 출석 · 만족도는 휴대폰 QR 하나로, 진단 결과로 맞춤 과정 추천',
        effect: g ? `문의 대기 없이 즉시 확인 · 수료자 역량 <b>+${g.doneDelta}점</b> (미수료 +${g.noneDelta}점, 진단 2회차 실데이터 계산)` : '문의 대기 없이 즉시 확인 · 진단 → 교육 → 재진단 성장 추이 확인'
      },
      {
        who: CFG.ORG_NAME, icon: '🏛️', nav: 'admin-ai-report',
        problem: 'AI 교육은 늘었지만 교육 이력과 성과가 흩어져 데이터로 보고하기 어렵고, 직원이 AI로 업무를 직접 개선한 경험이 부족',
        solve: '공무원이 바이브코딩으로 직접 개발 · 개선(AI 정부 실험실 · 공공 GitLab), 교육 성과를 기관 · 실국 · 부서 단위로 자동 집계',
        effect: '직원 <b>AI 활용 · 자체 개발역량 강화</b>, 기관장 1페이지 보고 · 정부혁신평가(AI혁신정부) 실적 근거 확보'
      },
      {
        who: '국가', icon: '🌐', nav: 'admin-ai-settings',
        problem: '정보화사업은 예산 확보부터 구축까지 통상 2~3년 소요, 기관마다 비슷한 교육관리 시스템을 따로 만들 우려',
        solve: '직접개발 결과물을 공공 GitLab으로 공유 · 재사용, 모델 비종속 구조로 정식 정보화사업 이관이 쉬움',
        effect: '<b>예산 절감 · 구축기간 단축</b>, AI 챔피언 2만 명 양성(’30) 등 범정부 AI 교육의 가시적 성과 관리'
      }
    ];
  }

  /* ---------------- 4. 확장성 ---------------- */
  const EXPAND = [
    { axis: '기관', steps: [`${CFG.ORG_NAME} 본부`, '6개 소속기관', '중앙부처', '전체 공공기관 · 지자체'], note: '기관명은 설정 파일(js/config.js) 한 곳, 명단 · 조직도는 엑셀 업로드로 교체 — 화면 · 로직 수정 없이 이식' },
    { axis: '영역', steps: ['AI 교육관리', '모든 교육관리 (직무 · 법정의무)', '수요조사 관리', '각종 평가관리 (진단 · 설문 · 다면평가)'], note: '교육 주제 · 진단 문항 · 만족도 문항 · 상시학습 기준시간이 데이터로 분리되어 있어 영역 확장이 쉬움' }
  ];

  /* ---------------- 5. 360° 순환도 (SVG) ---------------- */
  function pt(cx, cy, r, deg) {
    const a = ((deg - 90) * Math.PI) / 180;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  }
  function seg(cx, cy, r1, r2, a0, a1) {
    const large = a1 - a0 > 180 ? 1 : 0;
    const [x0, y0] = pt(cx, cy, r2, a0); const [x1, y1] = pt(cx, cy, r2, a1);
    const [x2, y2] = pt(cx, cy, r1, a1); const [x3, y3] = pt(cx, cy, r1, a0);
    return `M${x0.toFixed(1)},${y0.toFixed(1)} A${r2},${r2} 0 ${large} 1 ${x1.toFixed(1)},${y1.toFixed(1)} L${x2.toFixed(1)},${y2.toFixed(1)} A${r1},${r1} 0 ${large} 0 ${x3.toFixed(1)},${y3.toFixed(1)} Z`;
  }
  function arcPath(cx, cy, r, a0, a1) {
    const [x0, y0] = pt(cx, cy, r, a0); const [x1, y1] = pt(cx, cy, r, a1);
    return `M${x0.toFixed(1)},${y0.toFixed(1)} A${r},${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(1)},${y1.toFixed(1)}`;
  }

  function ringSVG() {
    const SV = (window.AI360V5 && window.AI360V5.SAVING) || [];
    const C = 170; const gap = 1.2;
    const COL = ['#dbeafe', '#d6e4ff', '#e0e7ff', '#e6e3ff', '#ede9fe', '#f3e8ff', '#e0f2fe', '#ccfbf1', '#d1fae5'];
    const n = SV.length || 9; const step = 360 / n;
    const segs = SV.map(([id, lb], i) => {
      const a0 = i * step + gap; const a1 = (i + 1) * step - gap;
      const [tx, ty] = pt(C, C, 136, (a0 + a1) / 2);
      return `<g class="r360-seg" data-intro-nav="${esc(id)}" tabindex="0" role="button" aria-label="${i + 1}. ${esc(lb)}">
        <title>${i + 1}. ${esc(lb)}</title>
        <path d="${seg(C, C, 110, 162, a0, a1)}" fill="${COL[i % COL.length]}"/>
        <text x="${tx.toFixed(1)}" y="${(ty - 5).toFixed(1)}" class="r360-n">${i + 1}</text>
        <text x="${tx.toFixed(1)}" y="${(ty + 12).toFixed(1)}" class="r360-t">${esc(lb)}</text>
      </g>`;
    }).join('');
    return `
      <svg class="r360" viewBox="0 0 340 340" role="img" aria-label="AI 360 순환도: 교육 업무 ${n}단계">
        <defs>
          <marker id="r360-arrow" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="#a5b4fc"/>
          </marker>
        </defs>
        <path d="${arcPath(C, C, 166, 8, 344)}" class="r360-orbit" marker-end="url(#r360-arrow)"/>
        ${segs}
        <circle cx="${C}" cy="${C}" r="102" class="r360-core"/>
        <text x="${C}" y="${C + 4}" class="r360-c1">AI 360</text>
        <text x="${C}" y="${C + 30}" class="r360-c2">AI기반의 역량관리</text>
      </svg>`;
  }

  /* ---------------- 6. 소개 페이지용 HTML 블록 ---------------- */
  function meaningHTML() {
    return `
      <div class="card p-20 mb-16">
        <div class="card-header mb-12">
          <div>
            <span class="section-eyebrow">왜 360° 인가</span>
            <h2 class="intro-h2">AI 360°의 세 가지 의미</h2>
          </div>
        </div>
        <div class="r360-meaning">
          ${MEANING.map((m, i) => `
            <button class="r360-mcard" data-intro-nav="${m.nav}">
              <span class="r360-mno">${['①', '②', '③'][i]}</span>
              <span class="r360-mico">${m.icon}</span>
              <strong>${m.title}</strong>
              <small>${m.desc}</small>
            </button>`).join('')}
        </div>
      </div>`;
  }

  function needsHTML() {
    return `
      <div class="card p-20 mb-16">
        <div class="card-header mb-12">
          <div>
            <span class="section-eyebrow">현황 · 필요성 → 효과</span>
            <h2 class="intro-h2">누구의 일이 어떻게 달라지나</h2>
          </div>
          <span class="intro-live-tag">● 효과 수치는 지금 데이터로 자동 계산</span>
        </div>
        <div class="nx-table">
          <div class="nx-row nx-head"><span>주체</span><span>현황 · 필요성</span><span>AI 360 해결</span><span>효과</span></div>
          ${needs().map((x) => `
            <div class="nx-row">
              <span class="nx-who"><em>${x.icon}</em>${esc(x.who)}</span>
              <span class="nx-cell" data-lbl="현황 · 필요성">${esc(x.problem)}</span>
              <span class="nx-cell" data-lbl="AI 360 해결">${esc(x.solve)}</span>
              <span class="nx-cell nx-eff" data-lbl="효과">${x.effect}</span>
            </div>`).join('')}
        </div>
      </div>`;
  }

  function expandHTML() {
    return `
      <div class="card p-20 mb-16">
        <div class="card-header mb-12">
          <div>
            <span class="section-eyebrow">확장성 · 범정부 공동활용</span>
            <h2 class="intro-h2">기관도, 업무 영역도 넓혀 갑니다</h2>
          </div>
        </div>
        ${EXPAND.map((e) => `
          <div class="xp-row">
            <span class="xp-axis">${esc(e.axis)}</span>
            <div class="xp-steps">${e.steps.map((s, i) => `<span class="xp-step ${i === 0 ? 'now' : ''}">${esc(s)}</span>`).join('<span class="xp-arrow">→</span>')}</div>
            <small class="xp-note">${esc(e.note)}</small>
          </div>`).join('')}
      </div>`;
  }

  window.AI360Loop = { MEANING, LEARNER_LOOP, EXPAND, growth, savingSummary, needs, ringSVG, meaningHTML, needsHTML, expandHTML };
})();
