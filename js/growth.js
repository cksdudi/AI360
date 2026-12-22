/**
 * AI 360 — 개인 성장 (로드맵 3 · 4단계)
 *  - AI360Curate : 맞춤형 교육 추천 — 보완 영역 · 업무 분야 · 직급/수준 · 교육 만족도 · 신청 가능 여부를 점수화하고 근거를 표시
 *  - 지식 · 실전 평가 : 자기진단을 보완하는 객관식 14문항 + 실전 프롬프트 과제
 *  - AI 성장 여권 · AI 활용사례(등록 · 공유) · 월간 AI 활용 체크
 */
(function () {
  'use strict';

  const Store = window.AI360Store;
  const M = window.AI360Metrics;
  const { esc, showToast, copyText } = window.AI360Utils;
  const { ASSESSMENT_ITEMS, getGradeInfo, isEmployeeEligibleForCourse } = window.AI360Seed;
  const DB = () => Store.getDB();
  const r1 = M.r1;
  const month = () => Store.nowStr().slice(0, 7);
  const sgn = (v) => `${v > 0 ? '+' : ''}${r1(v)}`;

  /* =========================================================================
   * 1. 맞춤형 추천
   * ========================================================================= */
  const AREAS = {
    '정책기획': { kw: /기획|정책총괄|혁신행정|총괄과/, topics: ['생성형 AI 활용', '프롬프트 엔지니어링', 'AI 정책·전략'] },
    '통상·국제': { kw: /통상|협력|무역기구|미주|아주|동북아/, topics: ['프롬프트 엔지니어링', 'AI 정책·전략', '생성형 AI 활용'] },
    '산업·제조': { kw: /산업|자동차|조선|기계|로봇|배터리|디스플레이|반도체|중견|입지|지역경제|인공지능/, topics: ['산업 AI·제조 AX', '데이터 분석', 'AI 정책·전략'] },
    '무역·투자': { kw: /무역|투자|수출|경제자유구역/, topics: ['데이터 분석', '생성형 AI 활용', 'AI 업무 자동화'] },
    '에너지·자원': { kw: /자원|석유|석탄|원전|광산/, topics: ['데이터 분석', '산업 AI·제조 AX', 'AI 업무 자동화'] },
    '표준·인증·안전': { kw: /표준|제품|안전|인증|기술규제|시험/, topics: ['AI 업무 자동화', '데이터 분석', 'AI 에이전트'] },
    '데이터·정보화': { kw: /정보|데이터|디지털/, topics: ['AI 에이전트', '바이브코딩', '데이터 분석'] },
    '홍보·소통': { kw: /홍보|소통/, topics: ['생성형 AI 활용', '프롬프트 엔지니어링', '바이브코딩'] },
    '민원·등록·심사': { kw: /민원|등록|심사/, topics: ['AI 업무 자동화', 'AI 에이전트', '생성형 AI 활용'] },
    '행정지원': { kw: /운영|지원|감사|재정|관리/, topics: ['AI 업무 자동화', '바이브코딩', '생성형 AI 활용'] }
  };
  const AREA_ORDER = ['홍보·소통', '데이터·정보화', '민원·등록·심사', '표준·인증·안전', '에너지·자원', '통상·국제', '무역·투자', '산업·제조', '정책기획', '행정지원'];
  function areaOf(emp) {
    const saved = (DB().work_areas || {})[emp.id];
    if (saved && AREAS[saved]) return { name: saved, auto: false };
    const hit = AREA_ORDER.find((k) => AREAS[k].kw.test(emp.dept));
    return { name: hit || '정책기획', auto: true };
  }
  function setArea(empId, name) {
    if (!AREAS[name]) return;
    const d = DB(); d.work_areas = d.work_areas || {}; d.work_areas[empId] = name; Store.saveDB(true);
  }

  // 주제별 권장 수준 (진단 점수 기준)
  const LEVEL = { 'AI 입문': [0, 60], '생성형 AI 활용': [20, 75], '프롬프트 엔지니어링': [35, 85], '데이터 분석': [40, 90], 'AI 업무 자동화': [45, 95], 'AI 에이전트': [55, 101], '바이브코딩': [50, 101], '산업 AI·제조 AX': [30, 101], 'AI 정책·전략': [30, 101], '관리자 AI 리더십': [0, 101] };
  const OPEN = ['등록', '안내', '신청 중'];

  function rank(emp) {
    const d = DB();
    const a = Store.getLatestAssessmentForEmployee(emp.id);
    const area = areaOf(emp);
    const done = new Set(d.completions.filter((c) => c.employeeId === emp.id).map((c) => c.courseId));
    const doneTopics = new Set(d.courses.filter((c) => done.has(c.id)).map((c) => c.topic));
    const mine = new Set(d.enrollments.filter((e) => e.employeeId === emp.id && e.status === 'active').map((e) => e.courseId));
    const today = Store.nowStr().slice(0, 10);
    const list = [];
    d.courses.forEach((c) => {
      if (!OPEN.includes(c.status) || done.has(c.id) || !isEmployeeEligibleForCourse(emp, c)) return;
      const parts = []; const why = [];
      // 보완 필요 40
      let need = 0; let dom = null;
      if (a) {
        ASSESSMENT_ITEMS.filter((it) => it.mappedTopics.includes(c.topic)).forEach((it) => { const v = Math.max(0, 100 - Number(a.domainScores[it.id] || 0)) / 100; if (!dom || v > need) { need = v; dom = it; } });
      } else if (c.topic === 'AI 입문') need = 1;
      const p1 = Math.round(need * 40); parts.push(['보완 필요', p1, 40]);
      if (dom && need >= 0.25) why.push(`「${dom.domain}」 ${Math.round(a.domainScores[dom.id])}점 보완`);
      if (!a && c.topic === 'AI 입문') why.push('진단 전 기본 과정');
      // 업무 분야 25
      const ti = AREAS[area.name].topics.indexOf(c.topic);
      const lead = c.topic === '관리자 AI 리더십' && emp.rank === '과장';
      const p2 = lead ? 25 : ti === 0 ? 25 : ti === 1 ? 19 : ti === 2 ? 14 : 5; parts.push(['업무 분야', p2, 25]);
      if (lead) why.push('과장급 대상'); else if (ti >= 0) why.push(`${area.name} 업무와 연관`);
      // 수준 적합 15
      const [lo, hi] = LEVEL[c.topic] || [0, 101]; const sc = a ? a.totalScore : 30;
      const p3 = sc >= lo && sc < hi ? 15 : 6; parts.push(['수준 적합', p3, 15]);
      if (p3 === 15) why.push('현재 수준에 맞음');
      if (doneTopics.has(c.topic)) { parts[0][1] = Math.round(p1 / 2); why.push('같은 주제 수료 이력 있음(감점)'); }
      // 교육 만족도 10
      const past = new Set(d.courses.filter((x) => x.topic === c.topic && x.id !== c.id).map((x) => x.id));
      const ss = d.satisfaction_responses.filter((s) => past.has(s.courseId));
      const avg = ss.length ? ss.reduce((x, s) => x + s.scores.S1, 0) / ss.length : null;
      const p4 = avg === null ? 5 : Math.max(0, Math.min(10, Math.round((avg - 3) * 5))); parts.push(['같은 주제 만족도', p4, 10]);
      if (avg !== null && ss.length >= 5) why.push(`지난 교육 업무 도움도 ${avg.toFixed(1)}/5`);
      // 신청 가능 10
      const n = d.enrollments.filter((e) => e.courseId === c.id && e.status === 'active').length;
      const full = n >= c.capacity && !mine.has(c.id); const late = !!c.applyEnd && c.applyEnd < today;
      const p5 = full || late ? 0 : 10; parts.push(['신청 가능', p5, 10]);
      if (full) why.push('정원 마감'); else if (late) why.push(`신청 마감일(${c.applyEnd}) 지남`);
      list.push({ course: c, dom, parts, why, full, late, score: parts.reduce((x, p) => x + p[1], 0), alreadyEnrolled: mine.has(c.id) });
    });
    list.sort((x, y) => y.score - x.score || x.course.date.localeCompare(y.course.date));
    return { list, area, assessment: a };
  }

  function weakDomains(a) {
    return a ? ASSESSMENT_ITEMS.map((it) => ({ it, s: Number(a.domainScores[it.id] || 0) })).sort((x, y) => x.s - y.s) : [];
  }

  // 홈 · AI 교육 도우미가 쓰는 추천 목록 (기존 형식 유지)
  function recommendations(emp) {
    const R = rank(emp);
    const recs = R.list.filter((x) => !x.full).slice(0, 3).map((x) => ({
      course: x.course, topic: x.course.topic, score: x.score, parts: x.parts,
      badge: `추천 ${x.score}점`, reason: x.why.join(' · '), alreadyEnrolled: x.alreadyEnrolled
    }));
    const covered = new Set(recs.map((r) => r.topic));
    const w = weakDomains(R.assessment)[0];
    if (w && w.s < 75 && !w.it.mappedTopics.some((t) => covered.has(t))) {
      recs.push({ course: null, topic: w.it.mappedTopics[0], badge: '개설 대기', reason: `가장 낮은 영역 「${w.it.domain}」(${Math.round(w.s)}점)에 맞는 신청 가능 과정이 없습니다.`, alreadyEnrolled: false });
    }
    return recs;
  }

  // AI 학습 코치의 3단계 경로
  function path(profile) {
    const R = rank(profile.emp); const used = new Set(); const out = [];
    const list = R.list.filter((x) => !x.full);
    const take = (f) => { const x = list.find((y) => !used.has(y.course.id) && f(y)); if (x) used.add(x.course.id); return x; };
    const row = (x, tail) => ({ courseId: x.course.id, title: x.course.title, date: x.course.date, hours: x.course.hours, topic: x.course.topic, why: `${tail} — ${x.why.join(' · ')} (추천 ${x.score}점)` });
    const wait = (topic, why) => ({ courseId: null, title: `${topic} 과정 (차기 개설 예정)`, date: '', hours: 3, topic, why });
    if (!R.assessment) {
      const x = take((y) => y.course.topic === 'AI 입문'); out.push(x ? row(x, '기본 다지기') : wait('AI 입문', '진단 전 기본 과정'));
    } else {
      weakDomains(R.assessment).slice(0, 2).forEach((w) => {
        const x = take((y) => w.it.mappedTopics.includes(y.course.topic));
        out.push(x ? row(x, '보완 영역') : wait(w.it.mappedTopics[0], `보완 영역 「${w.it.domain}」(${Math.round(w.s)}점)`));
      });
    }
    const at = profile.emp.rank === '과장' ? ['관리자 AI 리더십', 'AI 정책·전략'] : AREAS[R.area.name].topics;
    while (out.length < 3) {
      const x = take((y) => at.includes(y.course.topic));
      const has = new Set(out.map((o) => o.topic));
      out.push(x ? row(x, `${R.area.name} 업무 적용`) : wait(at.find((t) => !has.has(t)) || at[0], `${R.area.name} 업무 적용 단계`));
    }
    return out.slice(0, 3);
  }

  window.AI360Curate = { AREAS: Object.keys(AREAS), areaOf, setArea, rank, recommendations, path };

  /* =========================================================================
   * 2. 지식 · 실전 평가
   * ========================================================================= */
  // [영역, 문항, 보기 4개, 정답 번호(0부터), 해설]
  const QUIZ = [
    ['Q1', '생성형 AI가 사실이 아닌 내용을 그럴듯하게 만들어 내는 현상은?', ['과적합', '환각', '암호화', '정규화'], 1, '환각(할루시네이션)은 근거 없는 내용을 사실처럼 답하는 현상입니다.'],
    ['Q1', '검색 기능이 없는 언어모델이 최근 개정된 규정을 틀리게 답하는 주된 이유는?', ['질문이 한국어라서', '화면 해상도가 낮아서', '학습 시점 이후의 정보가 반영되지 않아서', '계산 속도가 느려서'], 2, '모델은 학습한 시점까지의 자료를 바탕으로 답합니다.'],
    ['Q2', 'AI 적용 과제로 먼저 고르기에 가장 알맞은 업무는?', ['반복이 많고 결과를 사람이 검토할 수 있는 업무', '한 번뿐인 업무이면서 틀리면 되돌릴 수 없는 업무', '근거 자료가 전혀 없는 업무', '비공개 자료를 외부 서비스에 넣어야만 하는 업무'], 0, '반복성과 검토 가능성이 높을수록 효과를 얻고 위험을 관리하기 쉽습니다.'],
    ['Q2', 'AI 적용 효과를 확인하려면 무엇을 먼저 해야 하나?', ['홍보물 제작', '도구 여러 개 구매', '전 직원 의무 사용', '적용 전 소요시간 · 오류 수준 기록'], 3, '적용 전 기준값이 있어야 전후를 비교할 수 있습니다.'],
    ['Q3', '긴 공개 보고서를 요약시킬 때 가장 좋은 방법은?', ['제목만 알려 준다', '원문과 함께 분량 · 독자 · 꼭 담을 항목을 알려 준다', '「잘 요약해줘」라고만 쓴다', '결과를 읽지 않고 제출한다'], 1, '자료와 조건을 함께 주어야 원하는 요약에 가까워집니다.'],
    ['Q3', 'AI가 만든 문서 초안의 최종 책임은 누구에게 있나?', ['AI 서비스 회사', 'AI 모델', '활용하고 확정한 담당자', '아무에게도 없다'], 2, 'AI는 도구이며, 검토하고 확정한 사람이 책임을 집니다.'],
    ['Q4', '다음 중 결과가 가장 일정하게 나오는 지시문은?', ['표로 정리해줘', '멋지게 써줘', '알아서 해줘', '아래 자료만 근거로 「항목 · 내용 · 근거」 3열 표, 5행 이내로 정리해줘'], 3, '근거 범위와 출력 형식을 구체적으로 정할수록 결과가 안정됩니다.'],
    ['Q4', '원하는 답의 예시를 한두 개 함께 넣는 방법의 효과는?', ['형식과 판단 기준을 따라 하게 한다', '답변이 항상 사실이 된다', '개인정보가 자동으로 지워진다', '학습 시점이 최신으로 바뀐다'], 0, '예시는 형식과 기준을 알려 주지만, 사실 여부까지 보장하지는 않습니다.'],
    ['Q5', 'AI가 법령 조문을 인용했을 때 올바른 확인 방법은?', ['AI에게 「확실해?」라고 묻는다', '국가법령정보센터 등 원문에서 조문과 시행일을 확인한다', '문장이 자연스러우면 넘어간다', '다른 AI가 같은 답을 하면 사실로 본다'], 1, '반드시 1차 출처 원문을 확인합니다. 여러 AI가 같은 오류를 낼 수도 있습니다.'],
    ['Q5', 'AI가 계산한 증가율이 의심스러울 때 가장 먼저 할 일은?', ['그대로 쓰고 각주를 단다', '소수점을 지운다', '원자료로 다시 계산해 맞춰 본다', '그래프 색을 바꾼다'], 2, '원자료로 다시 계산해 보는 것이 가장 확실합니다.'],
    ['Q6', '수료율 80%라는 수치를 볼 때 꼭 함께 확인할 것은?', ['글꼴', '분모(무엇의 80%인지)와 기준일', '파일 크기', '작성자 직급'], 1, '분모와 기준일이 다르면 같은 이름의 지표도 비교할 수 없습니다.'],
    ['Q6', '교육 수료자의 점수가 더 높다는 사실만으로 알 수 없는 것은?', ['수료자 평균 점수', '두 집단의 점수 차이', '수료자 수', '교육 때문에 점수가 올랐는지'], 3, '원래 의욕이 높은 직원이 교육을 신청했을 수 있어 비교집단과 사전 점수가 필요합니다.'],
    ['Q7', '기관이 승인하지 않은 외부 AI 서비스에 넣으면 안 되는 것은?', ['비공개 내부 검토 문서', '이미 공개된 보도자료', '공개 통계', '일반적인 문장 다듬기 예문'], 0, '비공개 자료와 개인정보는 승인되지 않은 외부 서비스에 입력하지 않습니다.'],
    ['Q7', '민원 내용을 AI로 분류하려 한다. 가장 먼저 할 일은?', ['원문을 그대로 붙여 넣는다', '이름만 지우고 연락처는 남긴다', '개인을 알아볼 수 있는 정보를 지우고 이용 가능한 서비스인지 확인한다', '분류 결과를 바로 공개한다'], 2, '식별정보 제거와 이용 가능 서비스 확인이 먼저입니다.']
  ];
  const TASKS = [
    { id: 'T1', t: '공개 보도자료 5건을 읽고 과장님께 드릴 1쪽 동향 보고 초안을 만들어야 합니다. AI에 넣을 지시문을 작성하세요.' },
    { id: 'T2', t: '민원 질의(개인정보 제거됨)와 관련 조문이 있습니다. 답변 초안을 만들게 할 지시문을 작성하세요.' },
    { id: 'T3', t: '부서별 월간 실적 표가 있습니다. 눈에 띄는 변화와 확인할 점을 찾게 할 지시문을 작성하세요.' }
  ];
  const PII = [[/\d{6}\s*-\s*[1-8]\d{6}/, '주민등록번호 형식'], [/01[016789][\s.-]?\d{3,4}[\s.-]?\d{4}/, '휴대전화번호'], [/[\w.+-]+@[\w-]+\.[\w.]+/, '이메일 주소'], [/\d{4}[\s-]\d{4}[\s-]\d{4}[\s-]\d{4}/, '카드번호 형식']];
  const findPII = (s) => PII.filter(([re]) => re.test(String(s || ''))).map((x) => x[1]);
  const RUBRIC = [
    ['역할 · 독자', '누구의 입장에서, 누가 읽을 글인지', (s) => /너는|당신은|역할|입장에서|담당자로|보좌|독자|보고받|과장|국장|민원인|에게 (드릴|보고|보낼)/.test(s)],
    ['근거 범위', '어떤 자료만 쓸지', (s) => /아래|첨부|다음 (자료|내용|표|기사|조문)|자료만|근거로|원문|제공한|바탕으로/.test(s)],
    ['출력 형식', '표 · 분량 · 항목 등 결과 모양', (s) => /표로|표를|형식|항목|개조식|\d+\s*(줄|쪽|페이지|자|행|개|문장|가지)|이내|순서로|목차/.test(s)],
    ['검증 요청', '출처 표시 · 불확실한 부분 표시', (s) => /출처|근거를? (표시|제시|함께)|확인 필요|추정|없는 내용|만들지|모르면|불확실|계산식|검증/.test(s)],
    ['정보보호', '식별정보가 없고 제한사항을 명시', (s) => findPII(s).length === 0 && /개인정보|비공개|식별|공개 (자료|정보|된)|민감|외부/.test(s)]
  ];
  function gradeTask(s) {
    const items = RUBRIC.map(([n, d, f]) => ({ n, d, ok: String(s).trim().length >= 30 && f(String(s)) }));
    return { items, score: items.filter((x) => x.ok).length * 20 };
  }

  const checksOf = (empId, kind) => (DB().skill_checks || []).filter((c) => c.employeeId === empId && c.kind === kind);
  const last = (a) => a[a.length - 1] || null;
  function objective(empId) {
    const q = last(checksOf(empId, 'quiz')); const t = last(checksOf(empId, 'task')); const a = Store.getLatestAssessmentForEmployee(empId);
    const W = { self: 30, quiz: 40, task: 30 };
    const full = !!(a && q && t);
    return { quiz: q, task: t, self: a, weights: W, index: full ? r1((a.totalScore * W.self + q.score * W.quiz + t.score * W.task) / 100) : null };
  }
  function srcTag(rec) { return rec && !M.isActual(rec) ? '<span class="gx-tag sample">가상데이터</span>' : ''; }

  let skillMode = null; let skillResult = null; let taskIdx = 0; let taskDraft = '';
  function renderSkill(profile, container) {
    const emp = profile.emp; const o = objective(emp.id);
    const qs = checksOf(emp.id, 'quiz');
    const card = (t, v, sub) => `<div class="kpi-card"><div class="kpi-label">${t}</div><div class="kpi-value">${v}</div><div class="kpi-sub">${sub}</div></div>`;
    if (skillResult && skillResult.emp !== emp.id) { skillResult = null; skillMode = null; }
    const gap = o.self && o.quiz ? ASSESSMENT_ITEMS.map((it) => ({ it, s: Number(o.self.domainScores[it.id] || 0), k: Number(o.quiz.domain[it.id] || 0) })) : [];
    container.innerHTML = `
      <div class="page-head"><div><span class="section-eyebrow">자기진단을 보완하는 객관 평가</span><h1 class="page-title">지식 · 실전 평가</h1><p class="page-desc">교육 전과 후에 같은 문항으로 풀어 보면 실제로 늘었는지 확인할 수 있습니다</p></div></div>
      <div class="kpi-grid kpi-grid-4 mb-16">
        ${card('① 자기진단', o.self ? `${o.self.totalScore}점` : '미응답', o.self ? srcTag(o.self) || '최근 회차' : '역량 진단 탭에서 응답')}
        ${card('② 지식평가', o.quiz ? `${o.quiz.score}점` : '미응시', o.quiz ? `${qs.length > 1 ? `처음 ${qs[0].score}점 → 최근 ${o.quiz.score}점 ` : `${esc(o.quiz.submittedAt.slice(0, 10))} `}${srcTag(o.quiz)}` : '14문항 · 약 7분')}
        ${card('③ 실전과제', o.task ? `${o.task.score}점` : '미응시', o.task ? esc(o.task.submittedAt.slice(0, 10)) : '지시문 작성 1건 · 약 5분')}
        ${card('종합 (참고)', o.index === null ? '-' : `${o.index}점`, `자기 ${o.weights.self} · 지식 ${o.weights.quiz} · 실전 ${o.weights.task}% — 세 가지를 모두 마치면 계산`)}
      </div>
      <div class="btn-row mb-16"><button class="btn ${skillMode === 'quiz' ? 'btn-primary' : 'btn-outline'}" data-sk="quiz">지식평가 ${o.quiz ? '다시 풀기' : '시작'}</button><button class="btn ${skillMode === 'task' ? 'btn-primary' : 'btn-outline'}" data-sk="task">실전과제 ${o.task ? '다시 하기' : '시작'}</button></div>
      <div id="sk-body">${skillResult ? skillResult.html : skillMode === 'quiz' ? quizHTML() : skillMode === 'task' ? taskHTML() : ''}</div>
      ${gap.length ? `<div class="card"><div class="card-header"><h3>자기진단과 지식평가 비교</h3>${srcTag(o.quiz)}</div>
        <div class="table-wrap"><table class="data-table compact"><thead><tr><th>영역</th><th>자기진단</th><th>지식평가 (2문항)</th><th>살펴볼 점</th></tr></thead><tbody>
        ${gap.map((g) => `<tr><td>${esc(g.it.domain)}</td><td>${r1(g.s)}점</td><td>${g.k}점</td><td>${g.s >= 75 && g.k <= 50 ? '스스로 높게 평가했지만 틀린 문항이 있음 — 개념 확인 권장' : g.s <= 50 && g.k === 100 ? '아는 것에 비해 낮게 평가함 — 실제 업무에 써 보기' : '-'}</td></tr>`).join('')}
        </tbody></table></div><small class="text-muted">영역당 2문항이므로 방향을 보는 참고 자료입니다. 인사평가에 쓰는 점수가 아닙니다.</small></div>` : ''}`;
    container.querySelectorAll('[data-sk]').forEach((b) => b.addEventListener('click', () => { skillMode = b.dataset.sk; skillResult = null; renderSkill(profile, container); }));
    container.querySelector('#sk-task-sel')?.addEventListener('change', (e) => { taskDraft = container.querySelector('#sk-text').value; taskIdx = Number(e.target.value); renderSkill(profile, container); });
    container.querySelector('#sk-quiz')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target); const ans = QUIZ.map((_, i) => fd.get('k' + i));
      const miss = ans.findIndex((x) => x === null);
      if (miss >= 0) { showToast(`${miss + 1}번 문항에 답해 주세요.`, 'warning'); container.querySelector(`[data-qi="${miss}"]`)?.scrollIntoView({ block: 'center' }); return; }
      const dom = {}; let ok = 0;
      QUIZ.forEach((q, i) => { const hit = Number(ans[i]) === q[3]; ok += hit ? 1 : 0; dom[q[0]] = (dom[q[0]] || 0) + (hit ? 50 : 0); });
      const score = r1((ok / QUIZ.length) * 100);
      skillResult = { emp: emp.id, html: `<div class="card mb-16"><div class="card-header"><h3>지식평가 결과 — ${ok} / ${QUIZ.length}문항 (${score}점)</h3></div><ol class="gx-review">${QUIZ.map((q, i) => { const hit = Number(ans[i]) === q[3]; return `<li><strong>${hit ? '✓ 정답' : '✕ 오답'}</strong> ${esc(q[1])}<small>${hit ? '' : `정답: ${esc(q[2][q[3]])} — `}${esc(q[4])}</small></li>`; }).join('')}</ol></div>` };
      skillMode = null;
      DB().skill_checks.push({ employeeId: emp.id, kind: 'quiz', score, domain: dom, submittedAt: Store.nowStr(), source: 'actual' });
      Store.addAuditLog('지식평가 제출', `${emp.name} ${emp.rank} — ${score}점`); Store.saveDB(true); window.scrollTo({ top: 0 });
    });
    container.querySelector('#sk-task')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const s = container.querySelector('#sk-text').value.trim(); const pii = findPII(s);
      if (s.length < 30) { showToast('지시문을 30자 이상 작성해 주세요.', 'warning'); return; }
      if (pii.length) { showToast(`${pii.join(' · ')}(으)로 보이는 내용이 있습니다. 지우고 제출해 주세요.`, 'error'); return; }
      const g = gradeTask(s);
      skillResult = { emp: emp.id, html: `<div class="card mb-16"><div class="card-header"><h3>실전과제 점검 결과 — ${g.score}점</h3></div><ul class="gx-review">${g.items.map((x) => `<li><strong>${x.ok ? '✓ 포함' : '✕ 보완'}</strong> ${esc(x.n)}<small>${esc(x.d)}</small></li>`).join('')}</ul><p class="gx-quote">${esc(s)}</p><small class="text-muted">핵심 요소가 들어 있는지 단어 기준으로 자동 점검한 결과입니다. 문장의 질은 평가하지 않습니다.</small></div>` };
      skillMode = null; taskDraft = '';
      DB().skill_checks.push({ employeeId: emp.id, kind: 'task', taskId: TASKS[taskIdx].id, text: s.slice(0, 1500), score: g.score, submittedAt: Store.nowStr(), source: 'actual' });
      Store.addAuditLog('실전과제 제출', `${emp.name} ${emp.rank} — ${g.score}점`); Store.saveDB(true); window.scrollTo({ top: 0 });
    });
  }
  function quizHTML() {
    return `<form id="sk-quiz" class="card mb-16"><h3 class="mb-8">지식평가 14문항</h3>${QUIZ.map((q, i) => `<fieldset class="gx-q" data-qi="${i}"><legend>${i + 1}. ${esc(q[1])} <small>${esc(ASSESSMENT_ITEMS.find((x) => x.id === q[0]).domain)}</small></legend>${q[2].map((o, k) => `<label><input type="radio" name="k${i}" value="${k}"> <span>${esc(o)}</span></label>`).join('')}</fieldset>`).join('')}<button class="btn btn-primary btn-lg" type="submit">제출하고 해설 보기</button></form>`;
  }
  function taskHTML() {
    return `<form id="sk-task" class="card mb-16"><h3 class="mb-8">실전과제 — AI에 넣을 지시문 쓰기</h3>
      <label class="form-label" for="sk-task-sel">과제 선택</label><select id="sk-task-sel" class="form-select mb-10">${TASKS.map((t, i) => `<option value="${i}" ${i === taskIdx ? 'selected' : ''}>과제 ${i + 1}</option>`).join('')}</select>
      <p class="gx-quote">${esc(TASKS[taskIdx].t)}</p>
      <label class="form-label" for="sk-text">지시문</label><textarea id="sk-text" class="form-textarea mb-10" rows="7" maxlength="1500" placeholder="실제로 AI에 입력할 문장을 그대로 써 보세요">${esc(taskDraft)}</textarea>
      <p class="text-muted mb-10">점검 기준: ${RUBRIC.map((x) => x[0]).join(' · ')} (각 20점)</p><button class="btn btn-primary btn-lg" type="submit">제출하고 점검받기</button></form>`;
  }

  /* =========================================================================
   * 3. AI 활용사례 · 월간 활용 체크
   * ========================================================================= */
  const TYPES = ['프롬프트', '업무도구', '바이브코딩', '데이터 분석', '기타'];
  const caseHours = (c) => r1(M.caseSavedHours(c));
  const useCount = (id) => (DB().case_uses || []).filter((u) => u.caseId === id).length;
  let caseTab = 'share'; let caseArea = ''; let caseShown = 12;

  function submitCase(emp, f) {
    const pii = findPII([f.title, f.desc, f.prompt].join(' '));
    if (pii.length) return { ok: false, message: `${pii.join(' · ')}(으)로 보이는 내용이 있습니다. 지우고 등록해 주세요.` };
    if (!f.title.trim() || !f.desc.trim()) return { ok: false, message: '제목과 내용을 입력해 주세요.' };
    const nums = [f.beforeMin, f.afterMin, f.perMonth].map(Number);
    if (nums.some((x) => !Number.isFinite(x) || x < 0) || nums[0] > 4800 || nums[1] > 4800 || nums[2] > 2000) return { ok: false, message: '소요시간(0~4,800분)과 월 처리건수(0~2,000건)를 확인해 주세요.' };
    const c = { id: `AXC-${Date.now()}`, employeeId: emp.id, title: f.title.trim(), area: f.area, type: f.type, tool: f.tool.trim(), beforeMin: nums[0], afterMin: nums[1], perMonth: nums[2], desc: f.desc.trim(), prompt: f.prompt.trim(), share: !!f.share, status: '제출', createdAt: Store.nowStr(), source: 'actual' };
    DB().ax_cases.unshift(c);
    Store.addAuditLog('AI 활용사례 등록', `${emp.name} ${emp.rank}(${emp.dept}) — 「${c.title}」`); Store.saveDB(true);
    return { ok: true, message: '등록했습니다. 담당자가 확인하면 성과 집계와 공유마당에 반영됩니다.' };
  }
  function canReview(c) {
    const s = Store.getSession(); const e = Store.getEmployeeById(c.employeeId);
    if (!e || s.viewMode === 'personal' || s.role === 'student') return false;
    if (s.role === 'admin') return true;
    const u = Store.getManagerUnitForEmployee(s.role, s.employeeId);
    return (!u.org || u.org === e.org) && (!u.bureau || u.bureau === e.bureau) && (!u.dept || u.dept === e.dept);
  }
  function reviewCase(id, ok) {
    const c = DB().ax_cases.find((x) => x.id === id);
    if (!c || c.status !== '제출' || !canReview(c)) return { ok: false, message: '처리할 수 없는 사례입니다.' };
    c.status = ok ? '확인' : '보완 요청'; c.reviewedBy = Store.getSession().employeeId; c.reviewedAt = Store.nowStr();
    Store.addAuditLog('AI 활용사례 검토', `「${c.title}」 → ${c.status}`); Store.saveDB(true);
    return { ok: true, message: `「${c.title}」 ${ok ? '확인 처리했습니다.' : '보완을 요청했습니다.'}` };
  }
  function useCase(id, empId) {
    const d = DB(); const c = d.ax_cases.find((x) => x.id === id);
    if (!c || c.employeeId === empId || d.case_uses.some((u) => u.caseId === id && u.employeeId === empId)) return;
    d.case_uses.push({ caseId: id, employeeId: empId, at: Store.nowStr(), source: 'actual' }); Store.saveDB(true);
  }

  function caseCard(c, me, mine) {
    const used = !c.peer && DB().case_uses.some((u) => u.caseId === c.id && u.employeeId === me);
    const owner = c.peer ? c.peer : (Store.getEmployeeById(c.employeeId) || {}).dept || '';
    return `<article class="gx-case"><div class="gx-case-top"><span class="topic-chip-xs">${esc(c.area)}</span><span class="topic-chip-xs">${esc(c.type)}</span>${mine ? `<span class="status-badge">${esc(c.status)}</span>` : ''}${c.source === 'sample' ? '<span class="gx-tag sample">가상데이터</span>' : ''}</div>
      <h4>${esc(c.title)}</h4><small class="text-muted">${esc(owner)}${c.tool ? ` · ${esc(c.tool)}` : ''}</small><p>${esc(c.desc)}</p>
      <div class="gx-case-num">${c.beforeMin ? `건당 ${c.beforeMin}분 → <strong>${c.afterMin}분</strong> · ` : ''}월 ${caseHours(c)}시간 절감${mine || c.peer ? '' : ` · 활용 ${useCount(c.id)}명`}</div>
      ${c.prompt ? `<details><summary>지시문 보기</summary><p class="gx-quote">${esc(c.prompt)}</p><button class="btn btn-xs btn-outline" data-case-copy="${esc(c.id)}">지시문 복사</button></details>` : ''}
      ${mine || c.peer ? '' : c.employeeId === me ? '<small class="text-muted">내가 등록한 사례</small>' : `<button class="btn btn-xs ${used ? 'btn-ghost' : 'btn-outline'}" data-case-use="${esc(c.id)}" ${used ? 'disabled' : ''}>${used ? '✓ 써봤어요' : '나도 써봤어요'}</button>`}
      ${mine && c.status !== '확인' ? `<button class="btn btn-xs btn-danger-outline" data-case-del="${esc(c.id)}">등록 취소</button>` : ''}</article>`;
  }
  function peerCases() {
    return (DB().peer_orgs || []).flatMap((p) => (p.cases || []).map((c, i) => ({ id: `PEER-${p.org.code}-${i}`, peer: p.org.name, title: c.title, area: c.area, type: c.type, tool: c.tool, desc: c.desc, prompt: c.prompt, beforeMin: c.beforeMin, afterMin: c.afterMin, perMonth: c.perMonth, source: p.dataNature === 'sample' ? 'sample' : 'actual' })));
  }

  function renderCases(profile, container) {
    const d = DB(); const emp = profile.emp; const area = areaOf(emp).name;
    const mine = d.ax_cases.filter((c) => c.employeeId === emp.id);
    const all = d.ax_cases.filter((c) => c.share && c.status === '확인').map((c) => ({ c, n: useCount(c.id) })).sort((a, b) => b.n - a.n).map((x) => x.c).concat(peerCases());
    const list = all.filter((c) => !caseArea || c.area === caseArea);
    const pulse = d.pulses.find((p) => p.employeeId === emp.id && p.month === month());
    const seg = (n, a, v) => a.map(([x, l]) => `<label><input type="radio" name="${n}" value="${x}" ${v === x ? 'checked' : ''} required> <span>${l}</span></label>`).join('');
    const five = [[1, '전혀 아님'], [2, '아님'], [3, '보통'], [4, '그렇다'], [5, '매우 그렇다']];
    container.innerHTML = `
      <div class="page-head"><div><span class="section-eyebrow">배운 것을 업무에 쓰고, 나누기</span><h1 class="page-title">AI 활용사례</h1><p class="page-desc">다른 직원의 지시문을 가져다 쓰고, 내 사례는 성장 여권에 기록하세요</p></div></div>
      <form id="cs-pulse" class="card mb-16"><div class="card-header"><h3>${Number(month().slice(5))}월 AI 활용 체크 (3문항)</h3><span class="badge-subtle">${pulse ? '응답 완료 · 수정 가능' : '월 1회'}</span></div>
        <div class="gx-pulse"><fieldset><legend>이번 달, 업무에 AI를 쓴 날은 일주일에 며칠인가요?</legend>${seg('freq', [0, 1, 2, 3, 4, 5].map((x) => [x, `${x}일`]), pulse && pulse.freq)}</fieldset>
        <fieldset><legend>AI가 내 업무에 실제로 도움이 된다</legend>${seg('help', five, pulse && pulse.help)}</fieldset>
        <fieldset><legend>우리 부서는 AI를 써 보는 것을 장려한다</legend>${seg('culture', five, pulse && pulse.culture)}</fieldset></div>
        <button class="btn btn-sm btn-primary mt-8" type="submit">${pulse ? '응답 수정' : '응답하기'}</button> <small class="text-muted">개인 응답은 관리자 화면에 표시되지 않고 조직 합계로만 쓰입니다.</small></form>
      <div class="flow-tabs minor">${[['share', `공유마당 ${all.length}`], ['mine', `내 사례 ${mine.length}`], ['new', '+ 사례 등록']].map(([k, l]) => `<button class="flow-tab ${caseTab === k ? 'active' : ''}" data-cs-tab="${k}">${l}</button>`).join('')}</div>
      ${caseTab === 'new' ? `<form id="cs-new" class="card gx-form"><div class="form-grid-3"><label class="gx-wide"><span class="form-label">제목 *</span><input name="title" class="form-input" maxlength="80" required placeholder="예: 회의록 정리와 할 일 추출"></label>
          <label><span class="form-label">업무 분야</span><select name="area" class="form-select">${Object.keys(AREAS).map((a) => `<option ${a === area ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
          <label><span class="form-label">유형</span><select name="type" class="form-select">${TYPES.map((a) => `<option>${a}</option>`).join('')}</select></label><label><span class="form-label">사용한 도구</span><input name="tool" class="form-input" maxlength="40" placeholder="예: 온AI"></label>
          <label><span class="form-label">기존 소요 (건당 분) *</span><input name="beforeMin" type="number" min="0" max="4800" class="form-input" required></label><label><span class="form-label">AI 적용 후 (건당 분) *</span><input name="afterMin" type="number" min="0" max="4800" class="form-input" required></label><label><span class="form-label">월 처리건수 *</span><input name="perMonth" type="number" min="0" max="2000" class="form-input" required></label></div>
          <label><span class="form-label">어떻게 활용했나요? *</span><textarea name="desc" rows="3" maxlength="500" class="form-textarea" required></textarea></label><label><span class="form-label">지시문 (공유하면 다른 직원이 복사해 쓸 수 있어요)</span><textarea name="prompt" rows="4" maxlength="1500" class="form-textarea"></textarea></label>
          <label class="toggle-inline"><input type="checkbox" name="share" checked> <span>담당자 확인 후 공유마당에 공개 (이름 없이 부서명만 표시)</span></label><label class="toggle-inline"><input type="checkbox" name="safe" required> <span>개인정보와 비공개 자료가 들어 있지 않음을 확인했습니다 *</span></label>
          <div><button class="btn btn-primary" type="submit">사례 등록</button></div></form>`
        : caseTab === 'mine' ? `<div class="gx-cases">${mine.map((c) => caseCard(c, emp.id, true)).join('') || '<div class="empty-hint">아직 등록한 사례가 없습니다. [+ 사례 등록]에서 첫 사례를 남겨 보세요.</div>'}</div>`
        : `<div class="mb-10"><select id="cs-area" class="form-select select-xs" aria-label="업무 분야"><option value="">모든 업무 분야</option>${Object.keys(AREAS).map((a) => `<option ${a === caseArea ? 'selected' : ''}>${a}</option>`).join('')}</select></div><div class="gx-cases">${list.slice(0, caseShown).map((c) => caseCard(c, emp.id, false)).join('') || '<div class="empty-hint">이 분야의 공유 사례가 아직 없습니다.</div>'}</div>${list.length > caseShown ? `<button class="btn btn-outline mt-12" id="cs-more">${list.length - caseShown}건 더 보기</button>` : ''}`}`;
    const re = () => renderCases(profile, container);
    container.querySelectorAll('[data-cs-tab]').forEach((b) => b.addEventListener('click', () => { caseTab = b.dataset.csTab; re(); }));
    container.querySelector('#cs-area')?.addEventListener('change', (e) => { caseArea = e.target.value; caseShown = 12; re(); });
    container.querySelector('#cs-more')?.addEventListener('click', () => { caseShown += 12; re(); });
    container.querySelectorAll('[data-case-copy]').forEach((b) => b.addEventListener('click', () => { const c = all.concat(mine).find((x) => x.id === b.dataset.caseCopy); if (c) copyText(c.prompt); }));
    container.querySelectorAll('[data-case-use]').forEach((b) => b.addEventListener('click', () => useCase(b.dataset.caseUse, emp.id)));
    container.querySelectorAll('[data-case-del]').forEach((b) => b.addEventListener('click', () => {
      if (!confirm('이 사례 등록을 취소할까요?')) return;
      const i = d.ax_cases.findIndex((x) => x.id === b.dataset.caseDel && x.employeeId === emp.id && x.status !== '확인');
      if (i >= 0) { d.ax_cases.splice(i, 1); Store.saveDB(true); showToast('등록을 취소했습니다.', 'info'); }
    }));
    container.querySelector('#cs-pulse').addEventListener('submit', (e) => {
      e.preventDefault(); const fd = new FormData(e.target);
      const rec = { employeeId: emp.id, month: month(), freq: Number(fd.get('freq')), help: Number(fd.get('help')), culture: Number(fd.get('culture')), source: 'actual' };
      const i = d.pulses.findIndex((p) => p.employeeId === emp.id && p.month === rec.month); if (i >= 0) d.pulses[i] = rec; else d.pulses.push(rec);
      Store.saveDB(true); showToast('이번 달 활용 체크가 저장되었습니다.', 'success');
    });
    container.querySelector('#cs-new')?.addEventListener('submit', (e) => {
      e.preventDefault(); const f = Object.fromEntries(new FormData(e.target).entries());
      const prev = caseTab; caseTab = 'mine'; const r = submitCase(emp, f);
      if (!r.ok) caseTab = prev;
      showToast(r.message, r.ok ? 'success' : 'warning');
    });
  }

  /* =========================================================================
   * 4. AI 성장 여권
   * ========================================================================= */
  function passportData(profile) {
    const d = DB(); const emp = profile.emp;
    const order = {}; d.assessment_rounds.forEach((r, i) => { order[r.id] = i; });
    const rounds = profile.myAssessments.slice().sort((a, b) => (order[a.roundId] ?? -1) - (order[b.roundId] ?? -1));
    const now = last(rounds); const first = rounds.length > 1 ? rounds[rounds.length - 2] : null;
    const title = (id) => (d.assessment_rounds.find((r) => r.id === id) || { title: id }).title.replace('AI 역량 진단', '').trim();
    const cases = d.ax_cases.filter((c) => c.employeeId === emp.id); const okc = cases.filter((c) => c.status === '확인');
    const ev = [];
    rounds.forEach((r) => ev.push([r.submittedAt, '🧭', `${title(r.roundId)} 진단 — ${r.totalScore}점 (${r.grade})`]));
    profile.myCompletions.forEach((c) => { const k = d.courses.find((x) => x.id === c.courseId); ev.push([c.completedAt, '🎓', `「${k ? k.title : c.courseId}」 수료 (${c.hours}시간)`]); });
    checksOf(emp.id, 'quiz').forEach((c) => ev.push([c.submittedAt, '📝', `지식평가 ${c.score}점`]));
    checksOf(emp.id, 'task').forEach((c) => ev.push([c.submittedAt, '✍️', `실전과제 ${c.score}점`]));
    okc.forEach((c) => ev.push([c.createdAt, '💡', `활용사례 「${c.title}」 (월 ${caseHours(c)}시간 절감)`]));
    ev.sort((a, b) => String(b[0]).localeCompare(String(a[0])));
    const sample = [].concat(rounds, profile.myCompletions, okc).some((x) => !M.isActual(x));
    return { emp, now, first, title, cases, okc, ev, sample, obj: objective(emp.id), path: path(profile), area: areaOf(emp), saved: r1(okc.reduce((a, c) => a + M.caseSavedHours(c), 0)) };
  }
  const pill = (r) => { if (!r) return '<span class="grade-pill" style="background:#f1f5f9;color:#475569">미진단</span>'; const g = getGradeInfo(r.totalScore); return `<span class="grade-pill" style="background:${g.bg};color:${g.color}">${esc(r.grade)}</span>`; };

  function passportHTML(profile) {
    const p = passportData(profile); const { emp, now, first } = p;
    const stat = (l, v, s) => `<div><small>${l}</small><strong>${v}</strong><em>${s || ''}</em></div>`;
    return `
      <section class="gx-pass mb-16" aria-label="AI 성장 여권">
        <div class="gx-pass-id"><small>${esc(window.AI360Config.ORG_NAME)} · AI 성장 여권</small><h2>${esc(emp.name)} ${esc(emp.rank)}</h2><p>${esc(emp.org)} · ${esc(emp.dept)}</p>${p.sample ? '<span class="gx-tag sample">시연용 가상데이터 포함</span>' : ''}</div>
        <div class="gx-level">${first ? `<div><small>이전 (${esc(p.title(first.roundId))})</small>${pill(first)}<b>${first.totalScore}점</b></div><span aria-hidden="true">→</span>` : ''}<div><small>현재${now ? ` (${esc(p.title(now.roundId))})` : ''}</small>${pill(now)}<b>${now ? `${now.totalScore}점` : '진단 필요'}</b></div>${first && now ? `<div><small>변화</small><b>${sgn(now.totalScore - first.totalScore)}점</b></div>` : ''}</div>
        <div class="gx-stats">${stat('수료', `${profile.myCompletions.length}과정`, `${profile.totalHours}시간`)}${stat('확인된 활용사례', `${p.okc.length}건`, p.cases.length > p.okc.length ? `검토 중 등 ${p.cases.length - p.okc.length}건` : '')}${stat('월 절감시간', `${p.saved}시간`, '본인 입력 기준')}${stat('지식평가', p.obj.quiz ? `${p.obj.quiz.score}점` : '미응시', '')}</div>
      </section>
      <div class="grid-2-cols mb-16">
        <div class="card"><div class="card-header"><h3>영역별 성장</h3>${now ? `<span class="gx-key">${first ? '<i class="a"></i>이전 ' : ''}<i class="b"></i>현재</span>` : ''}</div>
          ${now ? `<div class="gx-dumb">${ASSESSMENT_ITEMS.map((it) => { const b = Number(now.domainScores[it.id] || 0); const a = first ? Number(first.domainScores[it.id] || 0) : null; const lo = a === null ? b : Math.min(a, b); const hi = a === null ? b : Math.max(a, b); return `<div class="gx-dumb-row" title="${esc(it.domain)}: ${a === null ? '' : `${r1(a)}점 → `}${r1(b)}점"><span>${esc(it.domain)}</span><div class="gx-dumb-track"><u style="left:${lo}%;width:${hi - lo}%"></u>${a === null ? '' : `<i class="a" style="left:${a}%"></i>`}<i class="b" style="left:${b}%"></i></div><strong>${r1(b)}점</strong><em>${a === null ? '' : a === b ? '변화 없음' : sgn(b - a)}</em></div>`; }).join('')}</div><small class="text-muted">자기진단 점수입니다. 두 회차를 모두 응답해야 변화가 표시됩니다.</small>` : '<div class="empty-hint">역량 진단에 응답하면 영역별 수준이 표시됩니다.</div>'}</div>
        <div class="card"><div class="card-header"><h3>성장 기록</h3><span class="badge-subtle">${p.ev.length}건</span></div><ol class="gx-events">${p.ev.slice(0, 8).map((e) => `<li><span>${e[1]}</span><div>${esc(e[2])}<small>${esc(String(e[0]).slice(0, 10))}</small></div></li>`).join('') || '<li>아직 기록이 없습니다.</li>'}</ol></div>
      </div>
      <div class="card mb-16"><div class="card-header"><h3>다음 단계 — 맞춤 성장 경로</h3><label class="gx-area">내 업무 분야 <select class="form-select select-xs" data-work-area>${Object.keys(AREAS).map((a) => `<option ${a === p.area.name ? 'selected' : ''}>${a}</option>`).join('')}</select>${p.area.auto ? '<small>부서명으로 추정 — 다르면 바꿔 주세요</small>' : ''}</label></div>
        <ol class="gx-path">${p.path.map((x, i) => `<li><b>${i + 1}</b><div><strong>${esc(x.title)}</strong><small>${x.date ? `${esc(x.date)} · ` : ''}${esc(x.topic)}</small><p>${esc(x.why)}</p></div></li>`).join('')}</ol>
        <div class="btn-row"><button class="btn btn-sm btn-primary" data-gx-go="student-ai-coach">AI 학습 코치에서 신청하기</button><button class="btn btn-sm btn-outline" data-gx-go="student-cases">활용사례 남기기</button><button class="btn btn-sm btn-outline" data-gx-go="student-skill">지식 · 실전 평가</button></div></div>`;
  }

  function passportSheet(profile) {
    const p = passportData(profile); const { emp, now, first } = p;
    return `<div class="official-doc-sheet exec-summary-sheet"><div class="doc-header-org">${esc(window.AI360Config.ORG_NAME)} · AI 360</div><h1 class="doc-main-title">AI 성장 여권</h1>
      <div class="doc-sub-meta"><span>${esc(emp.org)} ${esc(emp.dept)} · ${esc(emp.name)} ${esc(emp.rank)}</span><span>발급일 ${Store.nowStr().slice(0, 10)}${p.sample ? ' · 시연용 가상데이터 포함' : ''}</span></div>
      <div class="doc-section"><div class="doc-sec-title">1. 역량 수준</div><table class="doc-table compact text-center"><thead><tr><th>영역</th><th>이전</th><th>현재</th><th>변화</th></tr></thead><tbody><tr><td><strong>종합</strong></td><td>${first ? `${first.totalScore}점 (${esc(first.grade)})` : '-'}</td><td>${now ? `${now.totalScore}점 (${esc(now.grade)})` : '-'}</td><td>${first && now ? sgn(now.totalScore - first.totalScore) : '-'}</td></tr>
        ${ASSESSMENT_ITEMS.map((it) => `<tr><td>${esc(it.domain)}</td><td>${first ? r1(first.domainScores[it.id]) : '-'}</td><td>${now ? r1(now.domainScores[it.id]) : '-'}</td><td>${first && now ? sgn(now.domainScores[it.id] - first.domainScores[it.id]) : '-'}</td></tr>`).join('')}</tbody></table></div>
      <div class="doc-section"><div class="doc-sec-title">2. 교육 · 평가 · 활용 기록 (수료 ${profile.myCompletions.length}과정 ${profile.totalHours}시간 · 활용사례 ${p.okc.length}건 · 월 ${p.saved}시간 절감)</div><table class="doc-table compact" style="table-layout:fixed"><thead><tr><th style="width:16%">일자</th><th>내용</th></tr></thead><tbody>${p.ev.slice(0, 14).map((e) => `<tr><td>${esc(String(e[0]).slice(0, 10))}</td><td>${esc(e[2])}</td></tr>`).join('') || '<tr><td colspan="2">기록 없음</td></tr>'}</tbody></table>${p.ev.length > 14 ? `<small>외 ${p.ev.length - 14}건</small>` : ''}</div>
      <div class="doc-section"><div class="doc-sec-title">3. 다음 단계</div><div class="doc-pre">${p.path.map((x, i) => `${i + 1}. ${esc(x.title)}${x.date ? ` (${esc(x.date)})` : ''}`).join('\n')}</div></div></div>`;
  }
  function bindPassport(container, profile) {
    container.querySelectorAll('[data-gx-go]').forEach((b) => b.addEventListener('click', () => { Store.setActiveMenu(b.dataset.gxGo); window.scrollTo({ top: 0 }); }));
    container.querySelector('[data-work-area]')?.addEventListener('change', (e) => setArea(profile.emp.id, e.target.value));
    container.querySelector('[data-passport-print]')?.addEventListener('click', () => window.AI360App.printA4Document(passportSheet(profile)));
  }

  window.AI360Growth = { QUIZ, TASKS, gradeTask, findPII, objective, renderSkill, renderCases, passportHTML, passportSheet, bindPassport, submitCase, reviewCase, canReview, caseHours };
})();
