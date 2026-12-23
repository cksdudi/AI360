/**
 * AI 360 — 담당자용 AI 업무비서 (대화형)
 * - "말로 시키면 화면을 찾아가지 않아도 업무가 처리"되는 담당자 비서
 * - 내장 엔진: 의도(Intent) 인식 → 실제 데이터 조회 → 실행 버튼 제안 (실행은 항상 담당자가 클릭해 확정)
 * - LLM 연결 시: 정해진 업무에 해당하지 않는 자유 질문은 기관 데이터 요약을 근거로 LLM이 답변
 * - 처리할 때마다 "수작업 대비 절감 시간(추정)"을 누적해 업무절차 대시보드에 표시
 */
(function () {
  'use strict';

  const Store = window.AI360Store;
  const { esc, showToast } = window.AI360Utils;
  const db = () => Store.getDB();
  const Ext = () => window.AI360Ext;
  const AI = () => window.AI360AI;

  const SUGGEST = [
    '오늘 할 일 알려줘',
    '바이브코딩 12월 강사 추천해줘',
    '프롬프트 클리닉 신청 현황',
    '미신청자 독려해줘',
    '반복 행정업무 결과보고서 초안 써줘',
    '상시학습 미반영 처리해줘',
    '만족도 낮은 과정 알려줘',
    '올해 교육 실적 요약해줘',
    '교육생 문의 확인해줘',
    '결과보고는 어디서 확정해?'
  ];

  // 화면 모드: 담당자(관리 화면) = AI 업무비서 / 교육생(나의 화면) = 교육 도우미
  function mode() {
    const ss = Store.getSession();
    return ss && (ss.role === 'student' || ss.viewMode === 'personal') ? 'student' : 'admin';
  }
  const state = {
    box: { admin: [], student: [] }, busy: false, open: false,
    get msgs() { return this.box[mode()]; },
    set msgs(v) { this.box[mode()] = v; }
  };
  const actions = {};
  let actSeq = 0;
  const act = (label, fn, cls) => { const id = `a${++actSeq}`; actions[id] = fn; return { id, label, cls: cls || 'btn-outline' }; };

  /* ---------------- 누적 통계 (절감 시간) ---------------- */
  function stats() {
    const d = db();
    if (!d.assistant) d.assistant = { count: 0, savedMin: 0, log: [] };
    return d.assistant;
  }
  function addSaved(min, what) {
    const s = stats();
    s.count += 1; s.savedMin += min;
    s.log.unshift({ at: Store.nowStr(), what, min });
    s.log = s.log.slice(0, 50);
    Store.saveDB(false);
  }

  /* ---------------- 텍스트 해석 도우미 ---------------- */
  const TOPIC_KEYS = [
    ['바이브', '바이브코딩'], ['프롬프트', '프롬프트 엔지니어링'], ['에이전트', 'AI 에이전트'], ['자동화', 'AI 업무 자동화'],
    ['데이터', '데이터 분석'], ['리더십', '관리자 AI 리더십'], ['관리자', '관리자 AI 리더십'], ['윤리', 'AI 입문'], ['입문', 'AI 입문'],
    ['정책', 'AI 정책·전략'], ['전략', 'AI 정책·전략'], ['제조', '산업 AI·제조 AX'], ['생성형', '생성형 AI 활용']
  ];
  function findTopic(t) {
    const topics = window.AI360Seed.TOPICS || [];
    const exact = topics.find((x) => t.includes(x));
    if (exact) return exact;
    const k = TOPIC_KEYS.find(([kw, tp]) => t.includes(kw) && topics.includes(tp));
    return k ? k[1] : null;
  }
  function tokens(s) { return (s.match(/[가-힣A-Za-z0-9]{2,}/g) || []).filter((w) => !['과정', '교육', '알려줘', '해줘', '현황', '보고서', '초안', '결과', '신청', '써줘', '어때'].includes(w)); }
  function findCourse(t) {
    const tt = tokens(t);
    if (!tt.length) return null;
    let best = null; let bestScore = 0;
    db().courses.forEach((c) => {
      const hay = (c.title + ' ' + c.topic + ' ' + c.id).toLowerCase();
      let sc = 0;
      tt.forEach((w) => { if (hay.includes(w.toLowerCase())) sc += w.length >= 3 ? 2 : 1; });
      if (sc > bestScore || (sc === bestScore && sc > 0 && best && c.status !== '결과보고 완료' && best.status === '결과보고 완료')) { best = c; bestScore = sc; }
    });
    return bestScore >= 2 ? best : null;
  }
  const L = (st) => Store.statusLabel(st);
  const stageOf = (c) => window.AI360V5.stageMenuForCourse(c);
  const go = (menu, courseId) => () => { closeDrawerIfSmall(); Store.setActiveMenu(menu, courseId ? { selectedCourseId: courseId } : {}); window.scrollTo({ top: 0 }); };

  /* ---------------- 대화 맥락 (개선 5) ----------------
   * 마지막에 다룬 과정·주제·월·사람을 기억 → "그 과정", "거기", "미신청자는?" 같은 후속 질문 처리
   * pending: 답을 기다리는 질문(예: 교육생 등록 중 소속 정보) */
  const ctxBox = { admin: {}, student: {} };
  const convo = () => ctxBox[mode()];
  let turn = { slots: {}, course: null };
  const REF_RE = /그 ?과정|그 ?교육|거기|그거|그것|해당 ?(과정|교육)|이 ?과정|이 ?교육|방금|아까/;
  function resolveCourse(t) {
    const d = db();
    let c = null;
    if (turn.slots.courseId) c = d.courses.find((x) => x.id === turn.slots.courseId) || null;
    if (!c) c = findCourse(t);
    const last = convo().courseId ? d.courses.find((x) => x.id === convo().courseId) : null;
    // "그 과정" 같은 지칭어, 또는 직전 답이 그 과정 얘기였고 짧은 후속 질문("미신청자는?")이면 직전 과정
    if (!c && last && (REF_RE.test(t) || (convo().fresh && t.replace(/[\s?!.]/g, '').length <= 7 && !/높|낮|제일|가장|전체|모든|목록|순위|과정들/.test(t)))) c = last;
    if (c) turn.course = c;
    return c;
  }
  const curMonth = () => Number(Store.nowStr().slice(5, 7));

  /* 사람 이름 추출 (교육생 등록·신청용) */
  const SURNAMES = '김이박최정강조윤장임한오서신권황안송류유전홍고문양손배백허남심노하곽성차주우구민진나지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국어은편용예봉경사부가복태목형피두감음빈동온호범좌루지';
  const NOT_NAME = ['교육생', '담당자', '직원', '명단', '과장', '팀장', '주무관', '사무관', '서기관'];
  function extractPerson(t) {
    if (turn.slots.person) return turn.slots.person;
    const pats = [
      /(?:나는|저는|제가|난|내가|저)\s*([가-힣]{2,4}?)(?:인데|이고|이에요|예요|입니다|이라고|라고|이야|야|이다|다)(?=[\s,.!?]|$)/,
      /([가-힣]{2,4}?)\s*(?:님|씨)?\s*(?:을|를|도)?\s*(?:교육생|명단|직원)\s*(?:으로|로|에)?\s*(?:등록|추가|넣어)/,
      /([가-힣]{2,4}?)\s*(?:님|씨)\b/,
      /([가-힣]{2,4}?)\s*(?:님|씨)?\s*(?:을|를)\s*(?:등록|추가|신청)/
    ];
    for (const re of pats) {
      const m = t.match(re);
      if (m && SURNAMES.includes(m[1][0]) && !NOT_NAME.includes(m[1])) return m[1];
    }
    // 명단에 있는 이름이 문장에 그대로 나오는 경우
    const words = t.match(/[가-힣]{2,4}/g) || [];
    for (const w of words) {
      for (let n = Math.min(4, w.length); n >= 2; n--) {
        const cand = w.slice(0, n);
        if (n === 2 && !/^(?:님|씨|은|는|이|가|을|를|의|도)?$/.test(w.slice(2))) continue; // 두 글자 이름은 낱말이 이름으로 끝날 때만
        if (SURNAMES.includes(cand[0]) && !NOT_NAME.includes(cand) && db().employees.some((e) => e.name === cand)) return cand;
      }
    }
    return null;
  }

  /* ---------------- 의도 인식 (개선 3: 첫 매칭 → 점수제) ----------------
   * rules: [정규식, 가중치]  /  needsCourse·조정은 scoreIntents()에서 처리
   * desc: LLM 의도 판단(개선 2)에 주는 기능 설명 */
  const INTENTS = [
    { id: 'help', desc: '사용법·할 수 있는 일 안내', rules: [[/도움말|뭘 할 수|무엇을 할 수|사용법|help|어떤 기능/i, 6]], run: helpAnswer },
    { id: 'inquiry', desc: '교육생이 남긴 문의·민원 확인', rules: [[/문의|민원/, 5]], run: inquiryAnswer },
    { id: 'todo', desc: '오늘/지금 처리할 일, 밀린 일 목록', rules: [[/할 ?일|뭐 해야|해야 ?할|밀린|우선 ?순위|급한/, 5], [/오늘/, 1]], run: todoAnswer },
    { id: 'recruit', desc: '주제·월별 강사 추천·섭외 요청 (topic, month 필요)', rules: [[/강사/, 1], [/추천|섭외|찾아/, 1], [/강사.{0,8}(추천|섭외|찾아|구해)|(추천|섭외).{0,6}강사/, 4]], run: recruitAnswer },
    { id: 'esaram', desc: '상시학습(e사람) 미반영 실적 조회·일괄 반영', rules: [[/상시학습|e사람|이사람/, 6]], run: esaramAnswer },
    { id: 'remind', desc: '미신청자 조회·신청 독려 알림', rules: [[/독려|미신청|안 ?한 사람|미응답|재안내/, 6]], run: remindAnswer },
    { id: 'report', desc: '특정 과정 결과보고서 초안·과정 결과 정리', rules: [[/결과 ?보고|보고서/, 6], [/결과|정리|요약/, 1]], course: [/결과|정리|요약|어땠/, 3], run: reportAnswer },
    { id: 'sat', desc: '만족도·설문 결과, 만족도 낮은 과정/강사', rules: [[/만족도|설문|평가 ?(결과|점수)|평점/, 6]], run: satAnswer },
    { id: 'annual', desc: '올해 전체 교육 실적·성과 요약(기관장 보고)', rules: [[/실적|연간|성과|기관장|통계/, 5], [/올해|요약|전체/, 1]], course: [/./, -3], run: annualAnswer },
    { id: 'plan', desc: '새 교육 만들기·개설 절차 안내', rules: [[/새 ?교육|교육.{0,4}(만들|개설|기획)|과정 ?(만들|개설)|계획서|계획 ?세우/, 5]], run: planAnswer },
    { id: 'schedule', desc: '기간별 교육 일정(오늘·이번 주·다음 주·N월), 신청 마감 임박, 정원 마감·남은 자리', rules: [[/일정|다음 ?주|이번 ?주|이번 ?달|다음 ?달|\d{1,2}\s*월|무슨 교육|어떤 교육|예정된|교육 ?계획|목록/, 2], [/마감|임박|정원|자리|꽉|다 ?찬|마감된/, 3]], course: [/./, -2], run: scheduleAnswer },
    { id: 'notice', desc: '교육 안내문·공지 작성/발송', rules: [[/안내문|공지문|홍보문|안내 ?(메일|문자|보내|발송)/, 6]], run: noticeAnswer },
    { id: 'register', desc: '교육생(직원) 명단 등록 또는 특정 사람을 교육에 신청 등록 (person 필요)', rules: [[/교육생|직원|명단/, 1], [/등록|추가|넣어/, 2], [/(교육생|직원|명단).{0,8}(등록|추가|넣어)/, 4]], person: 3, run: registerAnswer },
    { id: 'status', desc: '특정 과정 현황(신청·출석·수료·만족도·일시·장소)', rules: [[/현황|몇 ?명|신청자|출석|어때|진행|상황|상태/, 3]], course: [/./, 2], run: statusAnswer }
  ];

  // 의도별 점수 계산. 가장 높은 점수(동점이면 목록 순서)를 반환, 2점 미만은 미인식
  function scoreIntents(t, list) {
    const hasCourse = !!findCourse(t) || (REF_RE.test(t) && !!convo().courseId);
    const hasPerson = !!extractPerson(t);
    const scored = list.map((it, idx) => {
      let sc = 0;
      (it.rules || []).forEach(([re, w]) => { if (re.test(t)) sc += w; });
      if (it.course && hasCourse && it.course[0].test(t)) sc += it.course[1];
      if (it.person && hasPerson && sc > 0) sc += it.person;
      if (it.id === 'status' && !hasCourse && /\d{1,2}\s*월|다음 ?주|이번 ?주|마감|정원/.test(t)) sc -= 2;
      return { it, sc, idx };
    }).sort((a, b) => b.sc - a.sc || a.idx - b.idx);
    return scored;
  }
  function pickIntent(t, list) {
    const top = scoreIntents(t, list)[0];
    return top && top.sc >= 2 ? top.it : null;
  }

  /* ---------------- LLM 의도 판단 (개선 2) ----------------
   * LLM이 연결돼 있으면: 질문 → { intent, courseId, topic, month, person } JSON
   * 실행은 기존 기능(실데이터 조회·실행 버튼)이 담당 → 숫자·버튼은 항상 정확
   * 실패·시간초과 시 점수제 키워드 방식으로 자동 대체 */
  function historyText(n) {
    return state.msgs.slice(-n).map((m) => ({ role: m.role, text: m.role === 'user' ? m.text : String(m.html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() }));
  }
  async function llmRoute(t, list) {
    const d = db();
    const c = convo();
    const last = c.courseId ? d.courses.find((x) => x.id === c.courseId) : null;
    const sys = [
      '당신은 교육 운영 시스템의 의도 분류기입니다. 사용자의 마지막 말을 아래 기능 중 하나로 분류하고 JSON 한 줄만 출력하십시오. 설명 금지.',
      '형식: {"intent":"기능id 또는 free","courseId":"과정id 또는 null","topic":"주제 또는 null","month":숫자 또는 null,"person":"사람 이름 또는 null"}',
      '규칙: 어느 기능에도 맞지 않는 일반 질문·잡담·데이터 질문은 free. "그 과정/거기"는 대화 맥락의 과정. courseId는 반드시 과정 목록의 id만.',
      '[기능]', ...list.map((x) => `- ${x.id}: ${x.desc}`),
      '[과정 목록]', ...d.courses.map((x) => `- ${x.id}: ${x.title} (${x.date}, ${L(x.status)})`),
      `[주제 목록] ${(window.AI360Seed.TOPICS || []).join(', ')}`,
      `[대화 맥락] 오늘 ${Store.nowStr().slice(0, 10)} / 최근 과정: ${last ? `${last.id} ${last.title}` : '없음'} / 최근 사람: ${c.person || '없음'}${c.pending ? ` / 답변 대기: ${c.pending.type}(${c.pending.name})` : ''}`
    ].join('\n');
    const hist = historyText(5).slice(0, -1).map((h) => `${h.role === 'user' ? '사용자' : '비서'}: ${h.text.slice(0, 200)}`).join('\n');
    const out = await AI().chat([
      { role: 'system', content: sys },
      { role: 'user', content: `${hist ? `[최근 대화]\n${hist}\n\n` : ''}[마지막 말] ${t}` }
    ], { timeoutSec: 25, temperature: 0 });
    const m = out.match(/\{[\s\S]*\}/);
    if (!m) throw new Error('분류 응답 해석 실패');
    const j = JSON.parse(m[0]);
    const ids = list.map((x) => x.id);
    const intent = ids.includes(j.intent) ? j.intent : 'free';
    const slots = {};
    if (j.courseId && d.courses.some((x) => x.id === j.courseId)) slots.courseId = j.courseId;
    if (j.topic && (window.AI360Seed.TOPICS || []).includes(j.topic)) slots.topic = j.topic;
    if (Number(j.month) >= 1 && Number(j.month) <= 12) slots.month = Number(j.month);
    if (j.person && /^[가-힣]{2,4}$/.test(j.person)) slots.person = j.person;
    return { intent, slots };
  }

  function helpAnswer() {
    return { html: `<p>교육 담당자 업무를 말로 시키시면, 데이터를 찾아 정리하고 <strong>실행 버튼</strong>까지 준비합니다. 실행은 항상 담당자님이 눌러야 진행됩니다.</p>
      <ul class="asst-ul"><li>할 일 정리 · 과정별 신청/출석 현황</li><li>강사 추천 → 섭외 요청 등록</li><li>미신청자 독려 알림 · 상시학습 일괄 반영</li><li>결과보고서 초안 · 연간 실적 요약</li><li>AI 360 사용법 · 제도 질문 (예: 결과보고는 어디서 확정해?)</li></ul>`, saved: 0 };
  }

  /* ---------------- AI 360 안내서(지식베이스) 답변 ----------------
   * 사용법·제도·기능 질문("결과보고는 어디서 확정해?", "상시학습은 어떻게 인정돼?")은
   * js/knowledge.js(AI360KB)에서 관련 항목을 찾아 답합니다.
   *  - LLM 연결 시: 찾은 항목을 근거로 LLM이 대화체로 답변
   *  - LLM 미연결 시: 가장 잘 맞는 항목을 그대로 보여 줌 (모델이 없어도 막히지 않음) */
  const KB = () => window.AI360KB;
  // 사용법·설명을 묻는 말투 (이 말투 + 안내서 항목이 잘 맞으면 업무 실행보다 안내를 우선)
  const HOWTO_RE = /어떻게|어디서|어디에|어디 ?있|방법|뭐야|뭔가요|뭐예요|뭐지|무엇인가|무엇이|이란|란\s*\?|왜|기준|규정|가능해|가능한가|할 수 있|볼 수 있|되나요|돼\s*\?|되는지|있나요|차이|의미|뜻/;
  // 실제 데이터를 묻는 말투 (이 경우는 안내서가 아니라 업무 기능이 답함)
  const DATA_RE = /몇 ?명|몇 ?건|몇 ?개|낮은|높은|가장|제일|누구|어느 과정|어떤 과정|현황|목록|보여|남은|미반영 건|이번 ?주|다음 ?주|\d{1,2}\s*월/;
  // "~야?", "~나요?"처럼 물음표로 끝나는 질문도 포함 (단 "~해줘?" 같은 요청은 제외)
  const isHowTo = (t) => HOWTO_RE.test(t) || (/\?\s*$/.test(t) && !/해\s?줘|줄래|주세요|처리해|보내|등록해|만들어\s?줘/.test(t));
  function kbRole() {
    if (mode() === 'student') return 'student';
    const ss = Store.getSession();
    return ss && ['dept', 'bureau', 'org'].includes(ss.role) ? 'manager' : 'admin';
  }
  function kbHits(t) { return KB() ? KB().search(t, kbRole(), 4) : []; }
  // 교육생 도우미에서는 교육생 화면으로 가는 버튼만, 관리 화면에서는 관리 화면 버튼만
  const STU_PERSONAL = ['qr', 'mat', 'rec', 'mine', 'register'];
  function kbGoAct(e, primary) { return e && e.go && (e.go[0].startsWith('student-') === (mode() === 'student')) ? [act(`${e.go[1]} 화면 열기`, go(e.go[0]), primary ? 'btn-primary' : undefined)] : []; }
  function kbRelated(hits) { return hits.slice(1).filter((h) => h.sc >= KB().WEAK).map((h) => h.e.title).slice(0, 2); }

  // 안내서 항목 그대로 보여 주기 (LLM 없이)
  function kbBuiltinAnswer(hits) {
    const e = hits[0].e;
    return {
      html: `<p><strong>${esc(e.title)}</strong></p><p>${esc(KB().text(e.body))}</p><p class="asst-sub">📘 AI 360 안내서</p>`,
      actions: kbGoAct(e, true),
      chips: (e.ask || []).concat(kbRelated(hits)).slice(0, 3),
      saved: 3, what: '사용법 안내', answered: true
    };
  }

  // 안내서 근거로 LLM 답변 (실패하면 안내서 그대로)
  async function guideAnswer(t, hits) {
    if (AI().isLLMMode()) {
      const r = await AI().run('assistant_free', {
        question: t,
        snapshot: { today: Store.nowStr().slice(0, 10), role: kbRole() === 'student' ? '교육생' : '교육 담당자', guide: KB().toContext(hits.filter((h) => h.sc >= KB().WEAK)) },
        history: historyText(5).slice(0, -1)
      });
      if (r.mode === 'llm') {
        const e = hits[0].e;
        return { html: `<div class="asst-quote">${esc(r.text).replace(/\n/g, '<br>')}</div><p class="asst-sub">🤖 ${esc(r.model)} · 📘 AI 360 안내서 근거</p>`, actions: kbGoAct(e, true), chips: (e.ask || []).slice(0, 2), saved: 3, what: '사용법 안내', answered: true };
      }
    }
    return kbBuiltinAnswer(hits);
  }

  function todoAnswer() {
    const d = db();
    const rows = [];
    const unsent = d.courses.filter((c) => ['등록', '안내', '신청 중'].includes(c.status) && !c.noticeSent);
    if (unsent.length) rows.push(['2. 신청받기', `안내 미발송 ${unsent.length}과정`, unsent[0].title, go('edu-demand', unsent[0].id)]);
    const waitPlan = (d.recruitments || []).filter((r) => !r.courseId && r.stage === '확정(과정 배정)');
    if (waitPlan.length) rows.push(['2. 교육계획', `계획 수립 대기 ${waitPlan.length}건`, waitPlan[0].courseTitle, go('edu-plan')]);
    const reqRct = (d.recruitments || []).filter((r) => r.stage === '섭외 요청');
    if (reqRct.length) rows.push(['1. 강사섭외', `강사 회신 대기 ${reqRct.length}건`, reqRct.map((r) => r.courseTitle).slice(0, 2).join(', '), go('admin-instructors')]);
    const sat = d.courses.filter((c) => c.status === '만족도 조사');
    if (sat.length) rows.push(['6. 결과보고', `결과보고 미작성 ${sat.length}과정`, sat[0].title, go('edu-report', sat[0].id)]);
    const pending = Ext().getPendingTransfers().length;
    if (pending) rows.push(['7. 상시학습', `e사람 미반영 ${pending}건`, '일괄 반영 + 수료자 자동 안내', go('admin-esaram')]);
    const mat = (d.materials || []).filter((m) => m.status === '요청').length;
    if (mat) rows.push(['교육과정 목록', `강사 교재 회신 대기 ${mat}건`, '접수 후 교육생 공개', go('list-courses')]);
    if (!rows.length) return { html: '<p>지금 밀린 일이 없습니다. 👍</p>', saved: 5 };
    return {
      html: `<p>지금 처리할 일 <strong>${rows.length}가지</strong>입니다. (단계 순서)</p>
        <div class="asst-list">${rows.map(([st, t, sub], i) => `<div class="asst-li"><span class="asst-tag">${esc(st)}</span><div><strong>${esc(t)}</strong><small>${esc(sub)}</small></div><button class="btn btn-xs btn-primary" data-asst-row="${i}">이동</button></div>`).join('')}</div>`,
      rowActs: rows.map((r) => r[3]),
      saved: 20,
      what: '할 일 정리'
    };
  }

  function recruitAnswer(t) {
    const cv = convo();
    const topic = turn.slots.topic || findTopic(t) || (REF_RE.test(t) || t.length <= 12 ? cv.topic : null) || '생성형 AI 활용';
    const m = t.match(/(\d{1,2})\s*월/);
    const mNum = turn.slots.month || (m ? Number(m[1]) : (/다음 ?달/.test(t) ? (curMonth() % 12) + 1 : (cv.month || curMonth())));
    const month = `${mNum}월`;
    cv.topic = topic; cv.month = mNum;
    const res = Ext().recommendInstructors({ topic, month, budget: 'ANY', keyword: '' }).slice(0, 3);
    const title = `(가칭) ${topic} 실무 과정`;
    const date = month === '1월' ? '2027-01-14' : month === '11월' ? '2026-11-27' : '2026-12-16';
    const acts = res.map((r) => act(`${r.ins.name} 섭외 요청 등록`, () => {
      const dup = db().recruitments.find((x) => x.instructorId === r.ins.id && x.courseTitle === title && !['강의 완료', '평가 완료'].includes(x.stage));
      if (!dup) Ext().createRecruitment({ topic, courseTitle: title, instructorId: r.ins.id, proposedDate: date });
      push('bot', { html: `<p>✓ <strong>${esc(r.ins.name)}</strong> 강사를 「${esc(title)}」 섭외 요청 단계로 등록했습니다.</p>`, actions: [act('섭외 진행현황 보기', () => { closeDrawerIfSmall(); window.AI360AIViews.openPipeline(); })] });
      addSaved(30, '섭외 요청 등록');
    }, 'btn-primary'));
    return {
      html: `<p><strong>${esc(topic)}</strong> · ${esc(month)} 기준 추천 강사 상위 3명입니다. (주제 적합·만족도·재초빙·일정 종합)</p>
        <div class="asst-list">${res.map((r, i) => {
          const st = r.stats; const sat = st.satCount ? st.s2Avg : (r.ins.external ? r.ins.external.rating : null);
          return `<div class="asst-li"><span class="asst-tag">${i + 1}위</span><div><strong>${esc(r.ins.name)}</strong> <small>${esc(r.ins.title)} · ${esc(r.ins.org)}</small><small>${sat ? `만족도 ${Number(sat).toFixed(2)}` : '평가 이력 없음'} · ${esc(r.evidence.slice(0, 2).join(', '))}</small></div></div>`;
        }).join('')}</div>`,
      actions: acts.concat([act('강사섭외 화면에서 비교', go('admin-instructors'))]),
      saved: 60,
      what: `강사 추천(${topic})`
    };
  }

  function courseOrAsk(t, filter, verb) {
    const c = resolveCourse(t);
    if (c) return { course: c };
    const list = db().courses.filter(filter).slice(0, 5);
    return {
      ask: {
        html: `<p>어느 과정을 ${verb}할까요?</p>`,
        actions: list.map((x) => act(x.title.length > 22 ? x.title.slice(0, 22) + '…' : x.title, () => handle(`${x.title} ${verb === '보고서 작성' ? '결과보고서 초안' : verb}`, true)))
      }
    };
  }

  function statusAnswer(t) {
    const r = courseOrAsk(t, (c) => c.status !== '결과보고 완료', '현황');
    if (r.ask) return r.ask;
    const c = r.course; const s = Store.getCourseSummary(c.id);
    const stage = window.AI360V5.EDU_FLOW.find((x) => x.id === stageOf(c));
    return {
      html: `<p><strong>${esc(c.title)}</strong></p>
        <div class="asst-kpis"><div><small>상태</small><strong>${esc(L(c.status))}</strong></div><div><small>신청</small><strong>${s.enrollList.length}<em>/${c.capacity}</em></strong></div><div><small>미신청 대상</small><strong>${s.unappliedList.length}</strong></div><div><small>출석·수료</small><strong>${s.completeList.length}</strong></div><div><small>만족도</small><strong>${s.satOverallAvg || '-'}</strong></div></div>
        <p class="asst-sub">📅 ${esc(c.date)} ${esc(c.startTime)}~${esc(c.endTime)} · 📍 ${esc(c.place)} · 👤 ${esc(c.instructorName)} · 다음 할 일: ${esc(s.nextTodo.text)}</p>`,
      actions: [act(`${stage.no}. ${stage.label} 화면으로`, go(stage.id, c.id), 'btn-primary')]
        .concat(['신청 중', '안내', '등록'].includes(c.status) && !c.noticeSent ? [act('신청받기 · 안내 발송하기', go('edu-demand', c.id))] : [])
        .concat(s.unappliedList.length && c.noticeSent && ['신청 중', '안내', '등록'].includes(c.status) ? [act(`미신청자 ${s.unappliedList.length}명 독려`, () => doRemind(c))] : []),
      saved: 15,
      what: `과정 현황 조회`
    };
  }

  function doRemind(c) {
    const s = Store.getCourseSummary(c.id);
    const ids = s.unappliedList.map((e) => e.id);
    if (!ids.length) { push('bot', { html: '<p>미신청 대상자가 없습니다.</p>' }); return; }
    const d = db();
    d.notices.unshift({ id: `NTC-RMD-${c.id}-${Date.now()}`, type: 'course_guide', courseId: c.id, employeeIds: ids,
      title: `[신청 독려] 「${c.title}」 신청 마감 전 안내`, body: `${c.date} ${c.place} · 신청기한 ${c.applyEnd}까지. AI 360 신청 QR 또는 교육 메뉴에서 신청하세요.`, targetType: null, createdAt: Store.nowStr(), readBy: [] });
    Store.saveDB(false);
    Store.recordReminder('교육 미신청자', ids.length, '전 기관', `「${c.title}」 신청 독려`);
    addSaved(30, '미신청자 독려');
    push('bot', { html: `<p>✓ 「${esc(c.title)}」 미신청자 <strong>${ids.length}명</strong>의 알림함으로 독려 안내를 보냈습니다.</p>` });
  }

  function remindAnswer(t) {
    let c = resolveCourse(t);
    if (!c) {
      const open = db().courses.filter((x) => x.status === '신청 중' && x.noticeSent)
        .map((x) => ({ x, s: Store.getCourseSummary(x.id) })).sort((a, b) => b.s.unappliedList.length - a.s.unappliedList.length);
      if (!open.length) return { html: '<p>신청 접수 중인 과정이 없습니다.</p>', saved: 0 };
      return {
        html: `<p>신청 접수 중인 과정의 미신청 대상자입니다.</p><div class="asst-list">${open.map(({ x, s }) => `<div class="asst-li"><span class="asst-tag">${s.enrollList.length}/${x.capacity}</span><div><strong>${esc(x.title)}</strong><small>미신청 ${s.unappliedList.length}명 · 마감 ${esc(x.applyEnd)}</small></div></div>`).join('')}</div>`,
        actions: open.slice(0, 3).map(({ x, s }) => act(`${x.title.slice(0, 14)}… ${s.unappliedList.length}명 독려`, () => doRemind(x), 'btn-primary')),
        saved: 20, what: '미신청자 조회'
      };
    }
    const s = Store.getCourseSummary(c.id);
    if (!c.noticeSent) return { html: `<p>「${esc(c.title)}」은 아직 신청 안내를 보내지 않았습니다. 독려 전에 안내부터 발송하세요.</p>`, actions: [act('2. 신청받기 · 안내 발송', go('edu-demand', c.id), 'btn-primary')], saved: 5, what: '미신청자 조회' };
    return { html: `<p>「${esc(c.title)}」 미신청 대상자 <strong>${s.unappliedList.length}명</strong> (정원 ${c.capacity}명 중 ${s.enrollList.length}명 신청)</p>`, actions: [act(`${s.unappliedList.length}명에게 독려 알림 보내기`, () => doRemind(c), 'btn-primary')], saved: 10, what: '미신청자 조회' };
  }

  function reportAnswer(t) {
    const r = courseOrAsk(t, (c) => ['만족도 조사', '결과보고 완료'].includes(c.status), '보고서 작성');
    if (r.ask) return r.ask;
    const c = r.course;
    const s = Store.getCourseSummary(c.id);
    if (!s.completeList.length) return { html: `<p>「${esc(c.title)}」은 아직 수료 실적이 없어 결과보고서를 쓸 수 없습니다. (현재 ${esc(L(c.status))})</p>`, saved: 0 };
    return {
      async: async () => {
        await window.AI360AIViews.draftReport(document.createElement('div'), s);
        const rep = Store.getCourseSummary(c.id).docBundle.report;
        return {
          html: `<p>✓ 「${esc(c.title)}」 결과보고서 초안을 작성해 저장했습니다.</p>
            <div class="asst-quote"><strong>추진 실적</strong><br>${esc((rep.achievements || '').split('\n').slice(0, 3).join('\n')).replace(/\n/g, '<br>')}</div>
            <p class="asst-sub">수료 ${s.completeList.length}명 · 수료율 ${s.completionRate}% · 만족도 ${s.satOverallAvg || '-'} · 사진/명부 첨부는 결과보고 화면에서</p>`,
          actions: [act('6. 결과보고 화면에서 검토·출력', go('edu-report', c.id), 'btn-primary')],
          saved: 120, what: '결과보고서 초안'
        };
      }
    };
  }

  function esaramAnswer() {
    const pending = Ext().getPendingTransfers();
    if (!pending.length) return { html: '<p>e사람에 반영할 수료 실적이 없습니다. 모두 반영되었습니다. ✓</p>', saved: 3 };
    const hours = Math.round(pending.reduce((a, c) => a + Number(c.hours || 0), 0) * 10) / 10;
    const courses = new Set(pending.map((c) => c.courseId)).size;
    return {
      html: `<p>e사람 미반영 수료 실적 <strong>${pending.length}건</strong> (${courses}개 과정 · ${hours}시간)이 있습니다.</p><p class="asst-sub">수기로 입력하면 1건당 약 3분 → 약 ${Math.round(pending.length * 3 / 60 * 10) / 10}시간이 걸리는 일입니다.</p>`,
      actions: [act(`지금 ${pending.length}건 반영 + 수료자 자동 안내`, () => {
        const ids = Ext().getPendingTransfers().map((c) => c.id);
        const r = Ext().transferToEsaram(ids);
        const n = Ext().notifyLearningRegistered(ids);
        addSaved(ids.length * 3, 'e사람 일괄 반영');
        push('bot', { html: `<p>✓ ${r.count}건 · ${r.hours}시간을 e사람에 반영하고 수료자 ${n}명에게 안내했습니다. (모의 연계)</p>` });
      }, 'btn-primary'), act('7. 상시학습 화면', go('admin-esaram'))],
      saved: 5, what: '상시학습 미반영 조회'
    };
  }

  function satAnswer(t) {
    const c = resolveCourse(t);
    const rows = db().courses.map((x) => ({ x, s: Store.getCourseSummary(x.id) })).filter((r) => r.s.satList.length)
      .sort((a, b) => Number(a.s.satOverallAvg) - Number(b.s.satOverallAvg));
    const high = /높|좋은|최고|우수|1등/.test(t);
    // "만족도 낮은/높은 강사" → 강사별 평균으로 묶어서 답변
    if (!c && /강사/.test(t) && rows.length) {
      const by = new Map();
      rows.forEach(({ x, s }) => { const k = x.instructorName || '(미지정)'; const v = by.get(k) || { n: 0, sum: 0, courses: [] }; v.n += 1; v.sum += Number(s.satOverallAvg); v.courses.push(x.title); by.set(k, v); });
      const list = [...by.entries()].map(([name, v]) => ({ name, avg: v.sum / v.n, courses: v.courses })).sort((a, b) => high ? b.avg - a.avg : a.avg - b.avg);
      return {
        html: `<p>강사별 평균 만족도가 ${high ? '높은' : '낮은'} 순서입니다. (5점 만점)</p><div class="asst-list">${list.slice(0, 4).map((r) => `<div class="asst-li"><span class="asst-tag">${r.avg.toFixed(2)}</span><div><strong>${esc(r.name)} 강사</strong><small>${esc(r.courses.slice(0, 2).join(', '))}${r.courses.length > 2 ? ` 외 ${r.courses.length - 2}개` : ''}</small></div></div>`).join('')}</div>`,
        actions: [act('강사섭외 화면에서 이력 비교', go('admin-instructors'))],
        saved: 30, what: '강사별 만족도 비교'
      };
    }
    if (high) rows.reverse();
    if (c) {
      const s = Store.getCourseSummary(c.id);
      return { html: `<p>「${esc(c.title)}」 만족도 <strong>${s.satOverallAvg || '-'}</strong> / 5 (응답 ${s.satList.length}명, 응답률 ${s.satResponseRate}%)</p>`, actions: [act('5. 만족도 화면 (AI 의견 요약)', go('edu-satisfaction', c.id), 'btn-primary')], saved: 20, what: '만족도 조회' };
    }
    return {
      html: `<p>만족도가 ${high ? '높은' : '낮은'} 순서입니다.</p><div class="asst-list">${rows.slice(0, 4).map(({ x, s }) => `<div class="asst-li"><span class="asst-tag">${s.satOverallAvg}</span><div><strong>${esc(x.title)}</strong><small>응답 ${s.satList.length}명 · ${esc(x.instructorName)} 강사</small></div></div>`).join('')}</div>`,
      actions: rows.slice(0, 2).map(({ x }) => act(`${x.title.slice(0, 14)}… 의견 보기`, go(x.status === '만족도 조사' ? 'edu-satisfaction' : 'edu-report', x.id))),
      saved: 30, what: '만족도 비교'
    };
  }

  function annualAnswer() {
    const d = db();
    const ys = d.courses.filter((c) => (c.date || '').startsWith('2026'));
    const sums = ys.map((c) => Store.getCourseSummary(c.id));
    const enr = sums.reduce((a, s) => a + s.enrollList.length, 0);
    const comp = sums.reduce((a, s) => a + s.completeList.length, 0);
    const sat = sums.filter((s) => s.satList.length);
    const satAvg = sat.length ? (sat.reduce((a, s) => a + Number(s.satOverallAvg), 0) / sat.length).toFixed(2) : '-';
    const hours = d.completions.reduce((a, c) => a + Number(c.hours || 0), 0);
    return {
      html: `<p><strong>2026년 AI 교육 실적</strong></p>
        <div class="asst-kpis"><div><small>운영 과정</small><strong>${ys.length}</strong></div><div><small>신청</small><strong>${enr}</strong></div><div><small>수료</small><strong>${comp}</strong></div><div><small>이수율</small><strong>${enr ? Math.round(comp / enr * 1000) / 10 : 0}%</strong></div><div><small>평균 만족도</small><strong>${satAvg}</strong></div></div>
        <p class="asst-sub">상시학습 인정 누적 ${Math.round(hours).toLocaleString()}시간 · 기관장 보고용 문서는 AI 분석가의 「AI 교육 관리 비서」에서 바로 만들 수 있습니다.</p>`,
      actions: [act('교육관리 8. 현황보고', go('perf-annual'), 'btn-primary'), act('AI 교육 관리 비서', go('admin-ai-report'))],
      saved: 90, what: '연간 실적 요약'
    };
  }

  function planAnswer() {
    return {
      html: `<p>교육 1건은 필수 4단계입니다.</p><ol class="asst-ul"><li><strong>교육 만들기</strong> — 교육명 · 일자 · 강사만 정하면 계획서 · QR · 안내문 자동 작성</li><li><strong>신청받기</strong> — 안내 발송 한 번 → 신청 현황 · 명부</li><li><strong>교육 당일</strong> — 출석 QR 하나로 출석 · 만족도</li><li><strong>마무리</strong> — 결과보고 확정 한 번으로 수료 · e사람 반영</li></ol><p class="asst-sub">"○○ 주제 강사 추천해줘"라고 말씀하시면 바로 시작합니다.</p>`,
      actions: [act('① 교육 만들기 시작', go('edu-plan'), 'btn-primary')], saved: 0
    };
  }

  /* ---------------- 일정·마감·정원 (신규) ---------------- */
  const OPEN_ST = ['등록', '안내', '신청 중'];
  const ymd = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  const dday = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);
  function periodOf(t) {
    const today = new Date(Store.nowStr().slice(0, 10));
    const add = (n) => { const x = new Date(today); x.setDate(x.getDate() + n); return x; };
    const mon = add(-((today.getDay() + 6) % 7));
    const addFrom = (base, n) => { const x = new Date(base); x.setDate(x.getDate() + n); return x; };
    if (/오늘/.test(t)) return { from: ymd(today), to: ymd(today), label: '오늘' };
    if (/내일/.test(t)) return { from: ymd(add(1)), to: ymd(add(1)), label: '내일' };
    if (/이번 ?주/.test(t)) return { from: ymd(mon), to: ymd(addFrom(mon, 6)), label: '이번 주' };
    if (/다음 ?주/.test(t)) return { from: ymd(addFrom(mon, 7)), to: ymd(addFrom(mon, 13)), label: '다음 주' };
    let m = t.match(/(\d{1,2})\s*월/);
    let mm = turn.slots.month || (m ? Number(m[1]) : null);
    if (!mm && /이번 ?달/.test(t)) mm = today.getMonth() + 1;
    if (!mm && /다음 ?달/.test(t)) mm = (today.getMonth() + 1) % 12 + 1;
    if (mm) {
      const y = mm < today.getMonth() + 1 - 6 ? today.getFullYear() + 1 : today.getFullYear();
      const last = new Date(y, mm, 0).getDate();
      return { from: `${y}-${String(mm).padStart(2, '0')}-01`, to: `${y}-${String(mm).padStart(2, '0')}-${last}`, label: `${y}년 ${mm}월` };
    }
    return null;
  }
  function scheduleAnswer(t) {
    const d = db();
    const today = Store.nowStr().slice(0, 10);
    const rows = d.courses.map((c) => ({ c, s: Store.getCourseSummary(c.id) }));
    const li = ({ c, s }, tag, extra) => `<div class="asst-li"><span class="asst-tag">${esc(tag)}</span><div><strong>${esc(c.title)}</strong><small>${esc(c.date)} ${esc(c.startTime || '')} · ${esc(c.place || '')} · 신청 ${s.enrollList.length}/${c.capacity} · ${esc(L(c.status))}${extra ? ` · ${esc(extra)}` : ''}</small></div></div>`;
    const btns = (list) => list.slice(0, 3).map(({ c }) => act(`${c.title.length > 14 ? c.title.slice(0, 14) + '…' : c.title} 열기`, go(stageOf(c), c.id)));
    if (/마감|임박/.test(t) && !/정원/.test(t)) {
      const open = rows.filter(({ c }) => OPEN_ST.includes(c.status) && c.applyEnd && c.applyEnd >= today).sort((a, b) => a.c.applyEnd.localeCompare(b.c.applyEnd));
      if (!open.length) {
        const stale = rows.filter(({ c }) => OPEN_ST.includes(c.status) && c.applyEnd && c.applyEnd < today).sort((a, b) => a.c.applyEnd.localeCompare(b.c.applyEnd));
        if (!stale.length) return { html: '<p>지금 신청을 받는 과정이 없어요.</p>', actions: [act('① 교육 만들기', go('edu-plan'))], saved: 3, what: '마감 임박 조회' };
        return {
          html: `<p>신청 마감이 남은 과정은 없어요. 대신 <strong>마감일이 지났는데 아직 ‘신청 중’인 과정이 ${stale.length}개</strong> 있어요. 상태를 정리하거나 마감일을 연장해 주세요.</p><div class="asst-list">${stale.slice(0, 5).map((r) => li(r, `+${dday(r.c.applyEnd, today)}일`, `마감 ${r.c.applyEnd}`)).join('')}</div>`,
          actions: btns(stale), saved: 10, what: '마감 임박 조회'
        };
      }
      const soon = open.filter(({ c }) => dday(today, c.applyEnd) <= 7);
      return {
        html: `<p>${soon.length ? `일주일 안에 신청이 마감되는 과정이 <strong>${soon.length}개</strong> 있어요.` : '일주일 안에 마감되는 과정은 없고, 가까운 순서는 이렇습니다.'}</p><div class="asst-list">${(soon.length ? soon : open).slice(0, 5).map((r) => { const n = dday(today, r.c.applyEnd); return li(r, n === 0 ? 'D-day' : `D-${n}`, `마감 ${r.c.applyEnd} · 미신청 ${r.s.unappliedList.length}명`); }).join('')}</div>`,
        actions: (soon.length ? soon : open).slice(0, 2).filter((r) => r.c.noticeSent && r.s.unappliedList.length).map((r) => act(`${r.c.title.slice(0, 12)}… 미신청자 독려`, () => doRemind(r.c), 'btn-primary')).concat(btns(soon.length ? soon : open)),
        saved: 10, what: '마감 임박 조회'
      };
    }
    if (/정원|자리|꽉|다 ?찬/.test(t)) {
      const open = rows.filter(({ c }) => OPEN_ST.includes(c.status)).sort((a, b) => (b.s.enrollList.length / b.c.capacity) - (a.s.enrollList.length / a.c.capacity));
      const full = open.filter(({ c, s }) => s.enrollList.length >= c.capacity);
      if (!open.length) return { html: '<p>지금 신청을 받는 과정이 없어요.</p>', saved: 3, what: '정원 조회' };
      return {
        html: `<p>${full.length ? `정원이 다 찬 과정이 <strong>${full.length}개</strong> 있어요.` : '정원이 다 찬 과정은 없어요.'} 신청 중인 과정의 남은 자리입니다.</p><div class="asst-list">${open.slice(0, 5).map((r) => li(r, r.s.enrollList.length >= r.c.capacity ? '마감' : `${r.c.capacity - r.s.enrollList.length}석`, `남은 자리 ${Math.max(0, r.c.capacity - r.s.enrollList.length)}명`)).join('')}</div>`,
        actions: btns(open), saved: 10, what: '정원 조회'
      };
    }
    const p = periodOf(t);
    const list = rows.filter(({ c }) => p ? c.date >= p.from && c.date <= p.to : c.date >= today).sort((a, b) => a.c.date.localeCompare(b.c.date));
    const label = p ? p.label : '앞으로';
    if (!list.length) {
      const after = rows.filter(({ c }) => c.date > (p ? p.to : today)).sort((a, b) => a.c.date.localeCompare(b.c.date))[0];
      return { html: `<p>${esc(label)} 예정된 교육이 없어요.${after ? ` 그다음 교육은 <strong>${esc(after.c.date)} 「${esc(after.c.title)}」</strong>입니다.` : ' 이후로 등록된 교육도 없어요.'}</p>`, actions: (after ? btns([after]) : []).concat([act('① 교육 만들기', go('edu-plan'))]), saved: 3, what: '일정 조회' };
    }
    return {
      html: `<p>${esc(label)} 교육은 <strong>${list.length}개</strong>입니다.</p><div class="asst-list">${list.slice(0, 6).map((r) => li(r, r.c.date.slice(5), r.c.instructorName ? `${r.c.instructorName} 강사` : '')).join('')}</div>${list.length > 6 ? `<p class="asst-sub">외 ${list.length - 6}개는 교육과정 목록에서 확인하세요.</p>` : ''}`,
      actions: btns(list).concat(list.length > 6 ? [act('교육과정 목록', go('list-courses'))] : []),
      saved: 10, what: '일정 조회'
    };
  }

  /* ---------------- 안내문 (신규) ---------------- */
  function noticeAnswer(t) {
    const r = courseOrAsk(t, (c) => OPEN_ST.includes(c.status), '안내문 작성');
    if (r.ask) return r.ask;
    const c = r.course; const s = Store.getCourseSummary(c.id);
    return {
      html: `<p>「${esc(c.title)}」 안내문은 교육을 만들 때 자동으로 작성돼 있어요. ${c.noticeSent ? '<strong>이미 발송했습니다.</strong>' : '아직 <strong>발송 전</strong>입니다.'}</p>
        <p class="asst-sub">📅 ${esc(c.date)} ${esc(c.startTime || '')}~${esc(c.endTime || '')} · 📍 ${esc(c.place || '')} · 신청기한 ${esc(c.applyEnd || '-')} · 대상 ${s.enrollList.length + s.unappliedList.length}명</p>`,
      actions: [act(c.noticeSent ? '신청받기 화면 (안내문 보기)' : '신청받기 · 안내문 확인 후 발송', go('edu-demand', c.id), 'btn-primary')]
        .concat(c.noticeSent && s.unappliedList.length ? [act(`미신청자 ${s.unappliedList.length}명 독려`, () => doRemind(c))] : []),
      saved: 15, what: '안내문 확인'
    };
  }

  /* ---------------- 교육생 등록 (신규) ----------------
   * 명단에 없으면: 소속 입력칸 + [등록] 버튼 (또는 다음 말로 "정보화담당관 주무관")
   * 명단에 있으면: 신청 가능한 과정에 바로 신청 등록하는 버튼 */
  function allDepts() {
    const seen = new Map();
    db().employees.forEach((e) => { if (!seen.has(e.dept)) seen.set(e.dept, e.bureau); });
    return seen;
  }
  const exDept = () => [...allDepts().keys()].find((x) => /담당관|과$/.test(x)) || [...allDepts().keys()][0] || '운영지원과';
  function allRanks() { return [...new Set(db().employees.map((e) => e.rank))].sort((a, b) => b.length - a.length); }
  function parseOrg(t) {
    const depts = [...allDepts().keys()].sort((a, b) => b.length - a.length);
    const dept = depts.find((x) => t.includes(x)) || depts.find((x) => x.length >= 4 && t.replace(/\s/g, '').includes(x.replace(/\s/g, ''))) || null;
    const rank = allRanks().find((x) => t.includes(x)) || null;
    return { dept, rank, bureau: dept ? allDepts().get(dept) : null };
  }
  function openCoursesFor(empId) {
    const today = Store.nowStr().slice(0, 10);
    return db().courses.filter((c) => OPEN_ST.includes(c.status) && (!c.applyEnd || c.applyEnd >= today))
      .filter((c) => !db().enrollments.some((e) => e.courseId === c.id && e.employeeId === empId && e.status === 'active'))
      .filter((c) => db().enrollments.filter((e) => e.courseId === c.id && e.status === 'active').length < c.capacity);
  }
  function enrollActs(emp, course) {
    const list = course ? [course] : openCoursesFor(emp.id).slice(0, 3);
    return list.map((c) => act(`「${c.title.length > 16 ? c.title.slice(0, 16) + '…' : c.title}」 신청 등록`, () => {
      const r = Store.enrollCourse(c.id, emp.id, 'AI 업무비서 등록');
      showToast(r.message, r.ok ? 'success' : 'warning');
      if (r.ok) addSaved(5, '교육 신청 등록');
      convo().courseId = c.id;
      push('bot', { html: `<p>${r.ok ? '✓ ' : ''}${esc(emp.name)}님 — ${esc(r.message)}</p>` });
    }, 'btn-primary'));
  }
  function regFormHTML(name, pre = {}) {
    const depts = [...allDepts().keys()];
    const fid = `rf${++actSeq}`;
    return `<div class="asst-regform" data-regform="${fid}" style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin:8px 0">
      <input class="form-input" data-f="name" value="${esc(name || '')}" placeholder="이름">
      <input class="form-input" data-f="dept" list="${fid}-d" value="${esc(pre.dept || '')}" placeholder="부서(팀) 검색">
      <input class="form-input" data-f="rank" list="${fid}-r" value="${esc(pre.rank || '')}" placeholder="직급">
      <datalist id="${fid}-d">${depts.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
      <datalist id="${fid}-r">${allRanks().map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
    </div>`;
  }
  function doRegister(info) {
    const r = Store.addEmployee(info);
    if (!r.ok) {
      push('bot', { html: `<p>${esc(r.message)}</p>`, actions: r.employee ? enrollActs(r.employee) : [] });
      return;
    }
    const emp = r.employee;
    const cv = convo(); cv.person = emp.name; cv.pending = null;
    addSaved(10, '교육생 등록');
    showToast(r.message, 'success');
    const opens = openCoursesFor(emp.id);
    push('bot', {
      html: `<p>✓ <strong>${esc(emp.name)}</strong> ${esc(emp.rank)}(${esc(emp.bureau)} ${esc(emp.dept)})을 교육생 명단에 등록했습니다.</p><p class="asst-sub">${opens.length ? `지금 신청 가능한 과정이 ${opens.length}개 있어요. 바로 신청 등록할까요?` : '지금 신청 가능한 과정은 없어요. 새 과정이 열리면 안내 대상에 자동 포함됩니다.'}</p>`,
      actions: enrollActs(emp).concat([act('이 교육생 화면으로 보기', () => { closeDrawerIfSmall(); Store.switchRole('student', emp.id); })])
    });
  }
  function registerAnswer(t) {
    const name = extractPerson(t);
    const cv = convo();
    if (!name) {
      cv.pending = { type: 'register', name: null };
      return { html: `<p>누구를 교육생으로 등록할까요? 아래에 입력하고 [등록]을 누르거나, "홍길동 ${esc(exDept())} 주무관"처럼 말해 주세요.</p>${regFormHTML('')}`, actions: [regAct()], saved: 0 };
    }
    cv.person = name;
    const course = findCourse(t);
    const found = db().employees.filter((e) => e.name === name);
    if (found.length) {
      cv.pending = null;
      const emp = found[0];
      return {
        html: `<p><strong>${esc(name)}</strong>님은 이미 교육생 명단에 있어요.${found.length > 1 ? ` (동명이인 ${found.length}명)` : ''}</p>
          <div class="asst-list">${found.slice(0, 4).map((e) => `<div class="asst-li"><span class="asst-tag">${esc(e.rank)}</span><div><strong>${esc(e.name)}</strong><small>${esc(e.bureau)} · ${esc(e.dept)}</small></div></div>`).join('')}</div>
          <p class="asst-sub">${course ? `「${esc(course.title)}」에 신청 등록할까요?` : (found.length === 1 && openCoursesFor(emp.id).length ? '교육 신청까지 하시려면 아래에서 과정을 고르세요.' : '지금 신청 가능한 과정은 없어요. 새 과정이 열리면 안내 대상에 자동 포함됩니다.')}</p>`,
        actions: found.length === 1 ? enrollActs(emp, course) : [],
        saved: 5, what: '교육생 조회'
      };
    }
    const org = parseOrg(t);
    cv.pending = { type: 'register', name };
    return {
      html: `<p><strong>${esc(name)}</strong>님은 아직 교육생 명단(${db().employees.length.toLocaleString()}명)에 없어요. 소속만 알려주시면 바로 등록할게요.</p>
        ${regFormHTML(name, org)}
        <p class="asst-sub">부서를 고르면 실·국은 자동으로 채워져요. "${esc(exDept())} 주무관"처럼 말로 답해도 됩니다.</p>`,
      actions: [regAct()],
      saved: 0
    };
  }
  function regAct() {
    return act('등록', (btn) => {
      const box = btn && btn.closest('.asst-bubble') ? btn.closest('.asst-bubble').querySelector('[data-regform]') : null;
      const v = (f) => (box ? box.querySelector(`[data-f="${f}"]`).value.trim() : '');
      const info = { name: v('name') || (convo().pending || {}).name, dept: v('dept'), rank: v('rank') };
      if (!info.dept || !allDepts().has(info.dept)) {
        if (btn) btn.disabled = false;
        showToast(info.dept ? `「${info.dept}」 부서를 찾지 못했습니다. 목록에서 골라 주세요.` : '부서를 입력해 주세요.', 'warning');
        return;
      }
      doRegister(info);
    }, 'btn-primary');
  }
  // 등록 대기 중에 말로 소속을 답한 경우 → 확인 후 [등록] 버튼
  function pendingRegisterAnswer(t) {
    const cv = convo();
    const name = extractPerson(t) || cv.pending.name;
    const org = parseOrg(t);
    if (!name) { cv.pending = { type: 'register', name: null }; return { html: `<p>등록할 분의 이름을 알려주세요.</p>${regFormHTML('', org)}`, actions: [regAct()] }; }
    cv.pending = { type: 'register', name };
    if (!org.dept) return { html: `<p>부서를 찾지 못했어요. 목록에서 골라 주세요.</p>${regFormHTML(name, org)}`, actions: [regAct()] };
    return {
      html: `<p>이렇게 등록할게요. 맞으면 [등록]을 눌러 주세요.</p><div class="asst-quote"><strong>${esc(name)}</strong> · ${esc(org.bureau || '')} ${esc(org.dept)} · ${esc(org.rank || '직급 미입력(주무관)')}</div>${regFormHTML(name, org)}`,
      actions: [regAct()]
    };
  }

  /* ---------------- 자유 질문 (개선 4: 근거 데이터 보강 + 대화 이력) ---------------- */
  async function freeAnswer(t) {
    const d = db();
    const hits = kbHits(t);
    if (!AI().isLLMMode()) {
      if (hits.length && hits[0].sc >= 3) return kbBuiltinAnswer(hits);
      return { html: `<p>정확히 이해하지 못했어요. 이렇게 물어보세요.</p><p class="asst-sub">⚙️ 지금은 내장 엔진이라 정해진 업무만 알아들어요. 설정 › AI 모델 연결에서 로컬 AI(EXAONE)를 연결하면 자유롭게 물어볼 수 있어요.</p>`, chips: SUGGEST.slice(0, 4), saved: 0 };
    }
    const cv = convo();
    const last = cv.courseId ? d.courses.find((x) => x.id === cv.courseId) : null;
    const snapshot = {
      today: Store.nowStr().slice(0, 10),
      courses: d.courses.map((c) => { const s = Store.getCourseSummary(c.id); return { id: c.id, title: c.title, topic: c.topic, date: c.date, time: `${c.startTime || ''}~${c.endTime || ''}`, place: c.place, instructor: c.instructorName, hours: c.hours, capacity: c.capacity, applyEnd: c.applyEnd, status: L(c.status), noticeSent: !!c.noticeSent, enrolled: s.enrollList.length, unapplied: s.unappliedList.length, completed: s.completeList.length, completionRate: s.completionRate, sat: s.satOverallAvg || null, nextTodo: s.nextTodo && s.nextTodo.text }; }),
      pendingEsaram: { count: Ext().getPendingTransfers().length, hours: Math.round(Ext().getPendingTransfers().reduce((a, c) => a + Number(c.hours || 0), 0) * 10) / 10 },
      recruitments: (d.recruitments || []).map((r) => ({ course: r.courseTitle, stage: r.stage, proposedDate: r.proposedDate })),
      inquiriesWaiting: (d.inquiries || []).filter((q) => q.status === '접수').length,
      employeesTotal: d.employees.length,
      context: { lastCourse: last ? last.title : null, lastTopic: cv.topic || null, lastPerson: cv.person || null }
    };
    const guide = hits.filter((h) => h.sc >= KB().WEAK);
    if (guide.length) snapshot.guide = KB().toContext(guide);
    const r = await AI().run('assistant_free', { question: t, snapshot, history: historyText(7).slice(0, -1) });
    if (r.mode !== 'llm') {
      if (hits.length && hits[0].sc >= 3) return kbBuiltinAnswer(hits);
      return { html: `<p>AI 모델 연결이 잠시 안 돼서 답하지 못했어요. 이렇게 물어보세요.</p><p class="asst-sub">${esc(r.warning || '')}</p>`, chips: SUGGEST.slice(0, 4), saved: 0 };
    }
    const strong = hits.length && hits[0].sc >= KB().STRONG ? hits[0].e : null;
    return { html: `<div class="asst-quote">${esc(r.text).replace(/\n/g, '<br>')}</div><p class="asst-sub">🤖 ${esc(r.model)} · 기관 데이터${guide.length ? ' · 📘 AI 360 안내서' : ''} 근거</p>`, actions: kbGoAct(strong), saved: 10, what: '자유 질문' };
  }

  /* =========================================================================
   * 교육생용 「교육 도우미」 — 반복 문의(민원)에 본인 데이터로 즉시 응답
   * (일정 · 상시학습 시간 · 수료 · 교재 · QR · 만족도 · 진단 · 추천/신청/취소)
   * ========================================================================= */
  const STU_SUGGEST = [
    '상시학습 몇 시간 채웠어?',
    '내가 신청한 교육 일정',
    '나한테 맞는 교육 추천해줘',
    '교재는 어디서 받아?',
    '출석 QR은 어떻게 해?',
    '만족도 조사 남은 거 있어?',
    '내 역량진단 결과 알려줘',
    '수료 내역 보여줘'
  ];
  const me = () => Store.getSession().employeeId;
  const today = () => Store.nowStr().slice(0, 10);
  const courseOf = (id) => db().courses.find((c) => c.id === id);

  const STU_INTENTS = [
    { id: 'help', desc: '사용법 안내', rules: [[/도움말|뭘 할 수|무엇을 할 수|사용법|help/i, 5]], run: stuHelp },
    { id: 'register', desc: '본인을 교육생 명단에 등록 요청', rules: [[/(교육생|명단).{0,8}(등록|추가|넣어)/, 5]], run: stuRegister },
    { id: 'cancel', desc: '신청한 교육 취소', rules: [[/취소/, 5]], run: stuCancel },
    { id: 'hours', desc: '상시학습 이수시간·e사람 반영 여부', rules: [[/상시학습|몇 ?시간|80|이수 ?시간|e사람|이사람/, 4]], run: stuHours },
    { id: 'sat', desc: '남은 만족도 조사', rules: [[/만족도|설문/, 4]], run: stuSat },
    { id: 'qr', desc: '출석 QR 방법', rules: [[/출석|QR|큐알/i, 4]], run: stuQR },
    { id: 'mat', desc: '교재·강의자료 받기', rules: [[/교재|자료|강의안|교안/, 4]], run: stuMaterials },
    { id: 'diag', desc: '내 역량진단 결과', rules: [[/진단|역량|점수|등급/, 4]], run: stuDiag },
    { id: 'done', desc: '내 수료 내역', rules: [[/수료|이수|이력|들은/, 4]], run: stuDone },
    { id: 'rec', desc: '나에게 맞는 교육 추천·신청', rules: [[/추천|뭐 ?들|무엇을 들|어떤 교육|신청 ?가능|들을 만한/, 4], [/신청하고 싶|신청할래|신청 해줘|신청해줘/, 3]], run: stuRecommend },
    { id: 'mine', desc: '내가 신청한 교육 일정·장소', rules: [[/신청한|내 교육|일정|언제|어디서|장소/, 3]], run: stuMine }
  ];

  function stuRegister(t) {
    const meEmp = Store.getEmployeeById(me());
    const name = extractPerson(t);
    const same = !name || (meEmp && meEmp.name === name);
    return {
      html: same
        ? `<p>${esc(meEmp ? meEmp.name : '')}님은 이미 교육생 명단에 등록돼 있어요. (${esc(meEmp ? `${meEmp.dept} ${meEmp.rank}` : '')})</p><p class="asst-sub">교육 신청을 원하시면 아래에서 추천을 받거나 교육 안내·신청 화면으로 가세요.</p>`
        : `<p>교육생 명단 등록은 교육 담당자가 해요. 지금 로그인한 계정은 <strong>${esc(meEmp ? meEmp.name : '')}</strong>님이라, ${esc(name)}님 등록은 담당자에게 요청을 남길게요.</p>`,
      actions: same
        ? [act('나한테 맞는 교육 추천', () => handle('나한테 맞는 교육 추천해줘')), act('교육 안내·신청', go('student-courses'))]
        : [act('담당자에게 등록 요청', () => {
          const d = db(); d.inquiries = d.inquiries || [];
          d.inquiries.unshift({ id: `INQ-${Date.now()}`, employeeId: me(), text: t, at: Store.nowStr(), status: '접수' });
          Store.saveDB(false);
          push('bot', { html: '<p>✓ 담당자에게 등록 요청을 남겼습니다.</p>' });
        }, 'btn-primary')],
      answered: true
    };
  }

  function stuHelp() {
    return { html: `<p>교육 관련 궁금한 점을 물어보세요. <strong>내 데이터</strong>로 바로 답해 드립니다.</p>
      <ul class="asst-ul"><li>상시학습 이수시간 · e사람 반영 여부</li><li>신청한 교육 일정·장소, 신청 취소</li><li>진단 결과에 맞는 교육 추천 → 바로 신청</li><li>교재 · 출석 QR · 만족도 조사 안내</li></ul>`, chips: STU_SUGGEST.slice(0, 4), answered: true };
  }
  function stuHours() {
    const s = Ext().getLearningStatus(me());
    return {
      html: `<p>올해 상시학습 <strong>${s.total}시간 / ${s.target}시간</strong> (달성률 ${s.rate}%)입니다.</p>
        <ul class="asst-ul"><li>AI 360 수료: ${s.ai360Hours}시간 (e사람 반영 완료 ${s.transferredHours}시간${s.pendingHours > 0 ? `, <strong>반영 대기 ${s.pendingHours}시간</strong>` : ''})</li><li>타 기관·사이버 등 e사람 기존 실적: ${s.externalHours}시간</li><li>${s.remain > 0 ? `남은 시간 <strong>${s.remain}시간</strong>` : '목표 달성 🎉'}</li></ul>
        <p class="asst-sub">${s.pendingHours > 0 ? '반영 대기분은 담당자가 일괄 반영하면 알림함으로 안내됩니다. 직접 입력하지 않으셔도 됩니다.' : 'AI 360 수료 실적은 e사람에 자동 반영되어 별도 입력이 필요 없습니다.'}</p>`,
      actions: [act('AI 성장 여권', go('student-growth')), act('남은 시간 채울 교육 추천', () => handle('나한테 맞는 교육 추천해줘'))], answered: true
    };
  }
  function myActive() {
    const t = today();
    return db().enrollments.filter((e) => e.employeeId === me() && e.status === 'active')
      .map((e) => ({ e, c: courseOf(e.courseId) })).filter((x) => x.c && x.c.date >= t)
      .sort((a, b) => a.c.date.localeCompare(b.c.date));
  }
  function stuMine() {
    const list = myActive();
    if (!list.length) return { html: '<p>앞으로 예정된 신청 교육이 없습니다.</p>', actions: [act('교육 추천 받기', () => handle('나한테 맞는 교육 추천해줘')), act('교육 안내·신청', go('student-courses'))], answered: true };
    return {
      html: `<p>신청한 예정 교육 <strong>${list.length}건</strong>입니다.</p>
        <div class="asst-list">${list.map(({ c }) => `<div class="asst-li"><span class="asst-tag">${esc(c.date.slice(5))}</span><div><strong>${esc(c.title)}</strong><small>${esc(c.startTime || '')}~${esc(c.endTime || '')} · ${esc(c.place || '')} · ${c.hours}시간 인정</small></div></div>`).join('')}</div>
        <p class="asst-sub">당일 교육장 QR을 찍으면 출석·수료가 바로 처리됩니다.</p>`,
      actions: [act('교육 안내·신청 화면', go('student-courses')), act('신청 취소하기', () => handle('신청 취소'))], answered: true
    };
  }
  function stuCancel() {
    const list = myActive();
    if (!list.length) return { html: '<p>취소할 수 있는 신청 내역이 없습니다.</p>', answered: true };
    return {
      html: `<p>취소할 교육을 선택하세요. <span class="asst-sub">(버튼을 눌러야 취소됩니다)</span></p>`,
      actions: list.map(({ c }) => act(`「${c.title.slice(0, 18)}${c.title.length > 18 ? '…' : ''}」 취소`, () => {
        const r = Store.cancelEnrollment(c.id, me());
        showToast(r.message, r.ok ? 'success' : 'warning');
        push('bot', { html: `<p>${esc(r.message)}</p>` });
      })), answered: true
    };
  }
  function stuRecommend() {
    const p = Store.getEmployeeProfileSummary(me());
    const recs = (p && p.recommendations || []).filter((r) => r.course);
    if (!recs.length) return { html: '<p>지금 추천할 개설 과정이 없습니다. AI 학습 코치에서 학습경로를 확인해 보세요.</p>', actions: [act('AI 학습 코치', go('student-ai-coach'))], answered: true };
    const open = (c) => ['등록', '안내', '신청 중'].includes(c.status) && (!c.applyEnd || c.applyEnd >= today());
    return {
      html: `<p>최근 역량진단 결과를 근거로 추천합니다.</p>
        <div class="asst-list">${recs.map((r) => `<div class="asst-li"><span class="asst-tag">${esc(r.badge)}</span><div><strong>${esc(r.course.title)}</strong><small>${esc(r.course.date)} · ${esc(r.reason)}</small></div></div>`).join('')}</div>`,
      actions: recs.filter((r) => !r.alreadyEnrolled && open(r.course)).map((r) => act(`「${r.course.title.slice(0, 16)}…」 신청`, () => {
        const res = Store.enrollCourse(r.course.id, me(), 'AI 교육도우미 신청');
        showToast(res.message, res.ok ? 'success' : 'warning');
        push('bot', { html: `<p>${esc(res.message)}</p>` });
      }, 'btn-primary')).concat([act('AI 학습 코치 (3단계 경로)', go('student-ai-coach'))]),
      answered: true
    };
  }
  function stuDone() {
    const comps = db().completions.filter((c) => c.employeeId === me());
    if (!comps.length) return { html: '<p>아직 수료한 교육이 없습니다.</p>', actions: [act('교육 추천 받기', () => handle('나한테 맞는 교육 추천해줘'))], answered: true };
    return {
      html: `<p>수료 <strong>${comps.length}과정 · ${comps.reduce((a, c) => a + Number(c.hours || 0), 0)}시간</strong>입니다.</p>
        <div class="asst-list">${comps.map((c) => { const co = courseOf(c.courseId); return `<div class="asst-li"><span class="asst-tag">${esc((c.completedAt || '').slice(0, 10))}</span><div><strong>${esc(co ? co.title : c.courseId)}</strong><small>${c.hours}시간 인정 · QR 출석 인증</small></div></div>`; }).join('')}</div>`,
      actions: [act('AI 성장 여권', go('student-growth'))], answered: true
    };
  }
  function stuMaterials() {
    const mine = new Set(db().enrollments.filter((e) => e.employeeId === me() && e.status === 'active').map((e) => e.courseId));
    const mats = (db().materials || []).filter((m) => mine.has(m.courseId));
    const pub = mats.filter((m) => m.status === '공개');
    return {
      html: `<p>교재는 <strong>「교재 확인」</strong> 메뉴에서 받을 수 있습니다. 강사가 제출하고 담당자가 공개하면 바로 보입니다.</p>
        <ul class="asst-ul"><li>내 교육의 공개 교재: <strong>${pub.length}건</strong></li><li>준비 중(강사 회신·검토 대기): ${mats.length - pub.length}건</li></ul>`,
      actions: [act('교재 확인 열기', go('student-materials'))], answered: true
    };
  }
  function stuQR() {
    const t = today();
    const todays = myActive().filter(({ c }) => c.date === t);
    return {
      html: `<p>출석은 <strong>교육장에 게시된 출석 QR</strong>을 휴대폰 카메라로 찍으면 끝입니다. 앱 설치나 서명은 필요 없습니다.</p>
        <ul class="asst-ul"><li>출석 인증 = 수료 처리 → 상시학습 시간 자동 반영</li><li>신청하지 않은 교육도 현장 등록이 허용된 과정이면 출석 가능</li>${todays.length ? `<li>오늘 교육: <strong>${esc(todays[0].c.title)}</strong></li>` : ''}</ul>`,
      actions: [act('QR 출석 · 만족도 화면', go('student-qr'))], answered: true
    };
  }
  function stuSat() {
    const d = db();
    const done = new Set(d.satisfaction_responses.filter((s) => s.employeeId === me()).map((s) => s.courseId));
    const pend = d.completions.filter((c) => c.employeeId === me() && !done.has(c.courseId)).map((c) => courseOf(c.courseId)).filter((c) => c && c.status === '만족도 조사');
    return {
      html: pend.length
        ? `<p>응답할 만족도 조사가 <strong>${pend.length}건</strong> 있습니다.</p><div class="asst-list">${pend.map((c) => `<div class="asst-li"><span class="asst-tag">만족도</span><div><strong>${esc(c.title)}</strong><small>5문항 · 1분 · 자유의견은 AI가 요약해 다음 교육 개선에 반영</small></div></div>`).join('')}</div>`
        : '<p>남은 만족도 조사가 없습니다. 감사합니다! 의견은 다음 교육계획과 강사 추천에 반영됩니다.</p>',
      actions: [act('QR 출석 · 만족도 화면', go('student-qr'))], answered: true
    };
  }
  function stuDiag() {
    const p = Store.getEmployeeProfileSummary(me());
    if (!p || !p.latestAssessment) return { html: '<p>아직 역량진단 결과가 없습니다. 7개 영역 진단(약 5분)부터 시작해 보세요.</p>', actions: [act('AI 역량진단 하기', go('student-assessment'))], answered: true };
    const a = p.latestAssessment;
    const delta = p.h1 && p.h2 ? Math.round((p.h2.totalScore - p.h1.totalScore) * 10) / 10 : null;
    return {
      html: `<p>최근 진단 <strong>${a.totalScore}점 (${esc(a.grade)})</strong>${delta !== null ? ` · 지난 회차 대비 <strong>${delta >= 0 ? '+' : ''}${delta}점</strong>` : ''}</p>
        <ul class="asst-ul"><li>강점: ${p.strengths.map((s) => `${esc(s.domain)} ${s.score}점`).join(', ')}</li><li>보완: ${p.weaknesses.map((s) => `${esc(s.domain)} ${s.score}점`).join(', ')}</li></ul>
        <p class="asst-sub">진단 → 맞춤교육 → 피드백 → 재진단, AI 360° 순환으로 보완 영역부터 채워 가세요.</p>`,
      actions: [act('보완 영역 교육 추천', () => handle('나한테 맞는 교육 추천해줘')), act('AI 학습 코치', go('student-ai-coach'))], answered: true
    };
  }
  async function stuFree(t) {
    const hits = kbHits(t);
    const guide = hits.filter((h) => h.sc >= KB().WEAK);
    if (AI().isLLMMode()) {
      const p = Store.getEmployeeProfileSummary(me());
      const snapshot = {
        role: '교육생 본인 문의',
        today: today(),
        learning: Ext().getLearningStatus(me()),
        upcoming: myActive().map(({ c }) => ({ title: c.title, date: c.date, time: `${c.startTime || ''}~${c.endTime || ''}`, place: c.place, hours: c.hours })),
        completed: db().completions.filter((c) => c.employeeId === me()).map((c) => { const co = courseOf(c.courseId); return { title: co ? co.title : c.courseId, hours: c.hours, at: (c.completedAt || '').slice(0, 10) }; }),
        latest: p && p.latestAssessment ? { total: p.latestAssessment.totalScore, grade: p.latestAssessment.grade } : null,
        openCourses: db().courses.filter((c) => OPEN_ST.includes(c.status) && (!c.applyEnd || c.applyEnd >= today())).map((c) => { const n = db().enrollments.filter((e) => e.courseId === c.id && e.status === 'active').length; return { title: c.title, topic: c.topic, date: c.date, time: `${c.startTime || ''}~${c.endTime || ''}`, place: c.place, hours: c.hours, applyEnd: c.applyEnd, seatsLeft: Math.max(0, c.capacity - n) }; })
      };
      if (guide.length) snapshot.guide = KB().toContext(guide);
      const r = await AI().run('assistant_free', { question: t, snapshot, history: historyText(7).slice(0, -1) });
      if (r.mode === 'llm') return { html: `<div class="asst-quote">${esc(r.text).replace(/\n/g, '<br>')}</div><p class="asst-sub">🤖 ${esc(r.model)}${guide.length ? ' · 📘 AI 360 안내서 근거' : ''}</p>`, actions: kbGoAct(hits.length && hits[0].sc >= KB().STRONG ? hits[0].e : null), answered: true };
    }
    if (hits.length && hits[0].sc >= 3) { const a = kbBuiltinAnswer(hits); a.saved = 0; return a; }
    return {
      html: '<p>그 질문은 아직 바로 답하기 어려워요. 아래처럼 물어보시거나, 담당자에게 문의를 남겨 주세요.</p>',
      chips: STU_SUGGEST.slice(0, 4),
      actions: [act('담당자에게 문의 남기기', () => {
        const d = db();
        d.inquiries = d.inquiries || [];
        d.inquiries.unshift({ id: `INQ-${Date.now()}`, employeeId: me(), text: t, at: Store.nowStr(), status: '접수' });
        Store.saveDB(false);
        push('bot', { html: '<p>✓ 문의가 접수되었습니다. 담당자 AI 업무비서의 「교육생 문의」에서 확인 후 답변드립니다.</p>' });
      })]
    };
  }

  /* 담당자용: 교육생 문의 현황 */
  function inquiryAnswer() {
    const d = db();
    const a = stats();
    const list = (d.inquiries || []).filter((q) => q.status === '접수');
    return {
      html: `<p>교육 도우미가 교육생 문의 <strong>${a.studentAnswered || 0}건</strong>을 자동으로 응답했습니다. 담당자 확인이 필요한 문의는 <strong>${list.length}건</strong>입니다.</p>
        ${list.length ? `<div class="asst-list">${list.slice(0, 6).map((q) => { const e = Store.getEmployeeById(q.employeeId); return `<div class="asst-li"><span class="asst-tag">${esc(q.at.slice(5, 16))}</span><div><strong>${esc(q.text)}</strong><small>${esc(e ? `${e.dept} ${e.name}` : '')}</small></div></div>`; }).join('')}</div>` : ''}`,
      actions: list.length ? [act('모두 답변 완료 처리', () => { list.forEach((q) => { q.status = '답변 완료'; q.doneAt = Store.nowStr(); }); Store.saveDB(false); push('bot', { html: `<p>✓ ${list.length}건을 답변 완료로 처리했습니다.</p>` }); })] : [],
      saved: 5, what: '교육생 문의 확인'
    };
  }

  /* ---------------- 대화 처리 ---------------- */
  function push(role, msg) {
    state.msgs.push(Object.assign({ role }, msg));
    renderAll();
  }

  async function handle(text, silentUser) {
    const t = (text || '').trim();
    if (!t || state.busy) return;
    push('user', { text: t });
    state.busy = true; renderAll();
    try {
      const isStu = mode() === 'student';
      const list = isStu ? STU_INTENTS : INTENTS;
      const cv = convo();
      turn = { slots: {}, course: null };
      // 1) 키워드 점수제 (항상 계산 — 오프라인·LLM 실패 시 사용)
      const top = scoreIntents(t, list)[0];
      let it = top && top.sc >= 2 ? top.it : null;
      let routedBy = 'keyword';
      // 1-1) 사용법·제도 질문이면 AI 360 안내서로 답변 (업무 명령·과정 데이터 질문은 제외)
      const hits = isHowTo(t) && !DATA_RE.test(t) && !findCourse(t) ? kbHits(t) : [];
      const guideFirst = hits.length && (isStu
        ? hits[0].sc >= 7 && !(top && (top.sc > 5 || (top.sc >= 2 && STU_PERSONAL.includes(top.it.id))))
        : hits[0].sc >= KB().STRONG && !(top && top.sc >= 8));
      if (guideFirst && !(!isStu && cv.pending && cv.pending.type === 'register')) {
        it = null; routedBy = 'guide';
        let a = await guideAnswer(t, hits);
        state.lastRoute = { by: routedBy, intent: 'guide:' + hits[0].e.id };
        if (a.saved && !isStu) addSaved(a.saved, a.what);
        if (isStu) { const st = stats(); st.studentAnswered = (st.studentAnswered || 0) + 1; Store.saveDB(false); a.saved = 0; }
        push('bot', { html: a.html, actions: a.actions || [], chips: a.chips, saved: a.saved });
        return;
      }
      // 2) LLM 연결 시: LLM이 의도·과정·주제·월·사람을 판단 (키워드가 확실한 경우는 그대로)
      if (AI().isLLMMode() && !(top && top.sc >= 7)) {
        try {
          const r = await llmRoute(t, list);
          turn.slots = r.slots;
          if (r.intent === 'free') { if (!(top && top.sc >= 3)) it = null; } else it = list.find((x) => x.id === r.intent) || it;
          routedBy = 'llm';
        } catch (e) { /* 키워드 결과 사용 */ }
      }
      // 3) 답변 대기 중인 질문(교육생 등록 소속 입력)이면 그 흐름으로
      let a;
      const pendingReg = !isStu && cv.pending && cv.pending.type === 'register';
      if (pendingReg && ((parseOrg(t).dept && (!it || it.id === 'register' || (top && top.sc < 5))) || (!it && extractPerson(t)))) {
        a = pendingRegisterAnswer(t);
      } else {
        if (it && it.id !== 'register') cv.pending = null;
        a = it ? it.run(t) : await (isStu ? stuFree(t) : freeAnswer(t));
      }
      if (turn.course) cv.courseId = turn.course.id;
      cv.fresh = !!turn.course;
      state.lastRoute = { by: routedBy, intent: it ? it.id : 'free' };
      await new Promise((r) => setTimeout(r, 350));
      if (a.async) a = await a.async();
      const acts = (a.actions || []);
      if (a.rowActs) a.rowIds = a.rowActs.map((fn) => act('', fn).id);
      if (a.saved) addSaved(a.saved, a.what || (it ? it.id : '질문'));
      if (isStu && a.answered) { const st = stats(); st.studentAnswered = (st.studentAnswered || 0) + 1; Store.saveDB(false); }
      push('bot', { html: a.html, actions: acts, rowIds: a.rowIds, chips: a.chips, saved: a.saved });
    } catch (e) {
      push('bot', { html: `<p>처리 중 문제가 생겼습니다: ${esc(e.message || String(e))}</p>` });
    } finally {
      state.busy = false; renderAll();
    }
  }

  /* ---------------- 화면 ---------------- */
  function chatHTML(page) {
    const s = stats();
    const stu = mode() === 'student';
    if (!state.msgs.length && stu) state.msgs.push({ role: 'bot', html: `<p>안녕하세요, <strong>AI 교육 도우미</strong>입니다. 교육 일정·상시학습 시간·교재·QR 등 궁금한 점을 물어보세요.</p><p class="asst-sub">내 교육 데이터로 바로 답하고, 신청·취소는 버튼으로 확인받은 뒤 처리합니다.</p>`, chips: STU_SUGGEST });
    if (!state.msgs.length) state.msgs.push({ role: 'bot', html: `<p>안녕하세요, <strong>AI 업무비서</strong>입니다. 교육 담당 업무를 말로 시켜 주세요.</p><p class="asst-sub">조회·초안은 바로 처리하고, 발송·등록처럼 실제로 바뀌는 일은 버튼으로 확인받은 뒤 실행합니다.</p>`, chips: SUGGEST });
    const msgs = state.msgs;
    return `
      <div class="asst ${page ? 'asst-page' : ''}">
        <div class="asst-head">
          <div>${stu ? `<strong>🙋 AI 교육 도우미</strong><small>${esc(AI().modeLabel())} · 교육생 문의 자동응답 ${s.studentAnswered || 0}건</small>` : `<strong>🤖 AI 업무비서</strong><small>${esc(AI().modeLabel())} · 처리 ${s.count}건 · 절감 약 ${Math.round(s.savedMin / 6) / 10}시간 · 교육생 문의 자동응답 ${s.studentAnswered || 0}건</small>`}</div>
          ${page ? '' : '<button class="asst-x" data-asst-close>✕</button>'}
        </div>
        <div class="asst-log">
          ${msgs.map((m) => m.role === 'user'
            ? `<div class="asst-msg user"><div class="asst-bubble">${esc(m.text)}</div></div>`
            : `<div class="asst-msg bot"><div class="asst-bubble">${m.html}
                ${(m.rowIds || []).length ? '' : ''}
                ${(m.actions || []).length ? `<div class="asst-acts">${m.actions.map((a) => `<button class="btn btn-xs ${a.cls}" data-asst-act="${a.id}">${esc(a.label)}</button>`).join('')}</div>` : ''}
                ${(m.chips || []).length ? `<div class="asst-chips">${m.chips.map((c) => `<button class="asst-chip" data-asst-say="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}
                ${m.saved ? `<div class="asst-saved">⏱ 수작업 대비 약 ${m.saved}분 절감 (추정)</div>` : ''}
              </div></div>`).join('')}
          ${state.busy ? '<div class="asst-msg bot"><div class="asst-bubble asst-typing"><span></span><span></span><span></span></div></div>' : ''}
        </div>
        <form class="asst-input" data-asst-form>
          <input type="text" placeholder="${stu ? '예) 상시학습 몇 시간 채웠어?' : '예) 바이브코딩 12월 강사 추천해줘'}" autocomplete="off" ${state.busy ? 'disabled' : ''}>
          <button class="btn btn-primary" ${state.busy ? 'disabled' : ''}>보내기</button>
        </form>
      </div>`;
  }

  function bindChat(root) {
    // 할 일 목록의 행 버튼 → 마지막 메시지의 rowIds 매핑
    root.querySelectorAll('.asst-msg.bot').forEach((el, idx) => {
      const botMsgs = state.msgs.filter((m) => m.role === 'bot');
      const m = botMsgs[idx];
      if (m && m.rowIds) el.querySelectorAll('[data-asst-row]').forEach((b) => b.addEventListener('click', () => actions[m.rowIds[Number(b.dataset.asstRow)]]()));
    });
    root.querySelectorAll('[data-asst-act]').forEach((b) => b.addEventListener('click', () => { const fn = actions[b.dataset.asstAct]; if (fn) { b.disabled = true; fn(b); } }));
    root.querySelectorAll('[data-asst-say]').forEach((b) => b.addEventListener('click', () => handle(b.dataset.asstSay)));
    root.querySelector('[data-asst-close]')?.addEventListener('click', () => toggleDrawer(false));
    const form = root.querySelector('[data-asst-form]');
    form?.addEventListener('submit', (e) => { e.preventDefault(); const inp = form.querySelector('input'); const v = inp.value; inp.value = ''; handle(v); });
    const log = root.querySelector('.asst-log');
    if (log) log.scrollTop = log.scrollHeight;
    if (!state.busy) setTimeout(() => form?.querySelector('input')?.focus({ preventScroll: true }), 0);
  }

  function renderAll() {
    const drawer = document.getElementById('asst-drawer');
    if (drawer && state.open) { drawer.innerHTML = chatHTML(false); bindChat(drawer); }
    const page = document.getElementById('asst-page-mount');
    if (page) { page.innerHTML = chatHTML(true); bindChat(page); }
    const rec = document.getElementById('asst-recent');
    if (rec) rec.innerHTML = recentHTML();
  }

  function recentHTML() {
    return (stats().log || []).slice(0, 8).map((l) => `<div><span>${esc(l.what)}</span><small>${esc(l.at.slice(5, 16))} · ${l.min}분</small></div>`).join('') || '<p class="text-muted">아직 없습니다.</p>';
  }

  function renderPage(container) {
    container.innerHTML = `
      <div class="page-head">
        <div>
          <span class="section-eyebrow">대시보드 3 · AI</span>
          <h1 class="page-title">AI 업무비서</h1>
          <p class="page-desc">말로 시키면 조회 · 정리 · 실행까지</p>
        </div>
      </div>
      <div class="asst-page-grid">
        <div class="card" id="asst-page-mount"></div>
        <div class="card">
          <h3 class="mb-8">이렇게 시켜 보세요</h3>
          <div class="asst-chips col">${SUGGEST.map((c) => `<button class="asst-chip" data-asst-say2="${esc(c)}">${esc(c)}</button>`).join('')}</div>
          <h3 class="mt-16 mb-8">최근 처리</h3>
          <div class="asst-recent" id="asst-recent">${recentHTML()}</div>
        </div>
      </div>`;
    toggleDrawer(false);
    renderAll();
    container.querySelectorAll('[data-asst-say2]').forEach((b) => b.addEventListener('click', () => handle(b.dataset.asstSay2)));
  }

  /* ---------------- 플로팅 버튼 · 드로어 ---------------- */
  function closeDrawerIfSmall() { if (window.innerWidth < 1200) toggleDrawer(false); }
  function toggleDrawer(open) {
    state.open = open;
    let drawer = document.getElementById('asst-drawer');
    if (!drawer) { drawer = document.createElement('div'); drawer.id = 'asst-drawer'; document.body.appendChild(drawer); }
    drawer.classList.toggle('open', open);
    if (open) { drawer.innerHTML = chatHTML(false); bindChat(drawer); } else drawer.innerHTML = '';
    updateFab();
  }
  function updateFab() {
    const s = Store.getSession();
    const stuMode = s && (s.role === 'student' || s.viewMode === 'personal');
    const show = s && ((s.role === 'admin' && s.viewMode !== 'personal' && s.activeMenu !== 'admin-assistant' && s.activeMenu !== 'admin-dashboard') || stuMode);
    let fab = document.getElementById('asst-fab');
    if (!fab) {
      fab = document.createElement('button');
      fab.id = 'asst-fab'; fab.type = 'button';
      fab.innerHTML = '🤖<span>AI 업무비서</span>';
      fab.addEventListener('click', () => toggleDrawer(!state.open));
      document.body.appendChild(fab);
    }
    const want = stuMode ? '🙋<span>교육 도우미</span>' : '🤖<span>AI 업무비서</span>';
    if (fab.innerHTML !== want) fab.innerHTML = want;
    if (fab.dataset.mode !== (stuMode ? 'student' : 'admin')) {
      fab.dataset.mode = stuMode ? 'student' : 'admin';
      if (state.open) toggleDrawer(false);
    }
    fab.style.display = show && !state.open ? '' : 'none';
    if (!show && state.open) toggleDrawer(false);
  }

  function init() {
    Store.subscribe(() => setTimeout(updateFab, 0));
    setTimeout(updateFab, 300);
    // 개선 1: PC에 Ollama(EXAONE 등)가 켜져 있으면 자동 연결
    setTimeout(() => {
      AI().autoConnect().then((r) => {
        if (r && r.changed && r.model) { showToast(`로컬 AI 「${r.model}」에 자동 연결했습니다. AI 업무비서가 자유 질문에도 답합니다.`, 'success'); renderAll(); }
      }).catch(() => {});
    }, 800);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  window.AI360Assistant = { SUGGEST, mount: () => { toggleDrawer(false); renderAll(); }, recentHTML, renderPage, ask: handle, open: () => toggleDrawer(true), close: () => toggleDrawer(false), stats,
    _debug: { scoreIntents: (t, stu) => scoreIntents(t, stu ? STU_INTENTS : INTENTS).slice(0, 3).map((x) => `${x.it.id}:${x.sc}`), extractPerson, state, ctxBox } };
})();
