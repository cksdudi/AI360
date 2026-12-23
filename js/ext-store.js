/**
 * AI 360 — 확장 데이터 계층 (v4)
 *  1) 강사풀(범정부 공유 강사 DB) · AI 강사 추천 점수 · 섭외 파이프라인 · 강의 후 강사평가 누적
 *  2) 「e사람」 인사정보 연계 · 상시학습(연 80시간) 이수실적 자동 전송 (모의 API)
 *
 * ※ 모든 인물·연락처·수치는 시연용 가상 데이터입니다.
 * ※ 기존 AI360Store의 DB(localStorage)를 그대로 확장하며, 필드가 없으면 최초 1회 자동 생성합니다.
 */
(function () {
  'use strict';

  const Store = window.AI360Store;
  const { createPRNG } = window.AI360Utils;
  const { TOPICS } = window.AI360Seed;

  const ANNUAL_TARGET_HOURS = 80; // 공무원 상시학습 연간 기준 (기관별 설정 가능)

  // 섭외 파이프라인 단계
  const RECRUIT_STAGES = ['후보 검토', '섭외 요청', '수락', '확정(과정 배정)', '강의 완료', '평가 완료'];

  /* =========================================================================
   * 1. 강사풀 시드
   * ========================================================================= */
  // 시드 과정에 실제 출강한 강사 10명 + 범정부 공유 강사풀 후보 10명 (가상 인물)
  const POOL_SEED = [
    { name: '정약용', org: '한국지능정보사회진흥원(NIA)', title: '수석연구원', topics: ['AI 입문', 'AI 정책·전략', '생성형 AI 활용'], style: '이론+사례', region: '세종·서울', fee: 'B', career: '공공 AI 윤리·보안 가이드라인 수립 참여, 중앙부처 출강 다수' },
    { name: '신숙주', org: '공공AX교육연구소', title: '대표강사', topics: ['생성형 AI 활용', '프롬프트 엔지니어링'], style: '실습 중심', region: '전국', fee: 'B', career: '보도자료·보고서 작성 AI 실습 과정 개발, 공공기관 120회 이상 출강' },
    { name: '정인지', org: 'KAIST 김재철AI대학원', title: '겸임교수', topics: ['프롬프트 엔지니어링', 'AI 에이전트', '생성형 AI 활용'], style: '워크숍', region: '서울·대전', fee: 'A', career: 'LLM 응용·프롬프트 설계 연구, 정책기획 워크숍 운영' },
    { name: '이순지', org: '산업연구원(KIET)', title: '데이터분석팀장', topics: ['데이터 분석', '산업 AI·제조 AX'], style: '실습 중심', region: '세종', fee: 'C', career: '산업통계 분석 및 AI 기반 시계열 예측 실무' },
    { name: '류성룡', org: '서울대학교 행정대학원', title: '교수', topics: ['관리자 AI 리더십', 'AI 정책·전략'], style: '토론·사례', region: '서울', fee: 'A', career: '공공 디지털전환 리더십 연구, 고위공무원 교육 출강' },
    { name: '홍대용', org: '한국표준협회(KSA)', title: '수석전문위원', topics: ['AI 업무 자동화', '산업 AI·제조 AX'], style: '실습 중심', region: '전국', fee: 'B', career: '시험·인증 업무 RPA·AI 자동화 컨설팅' },
    { name: '최무선', org: '지능형행정랩', title: '소장', topics: ['AI 에이전트', 'AI 업무 자동화', '바이브코딩'], style: '실습 중심', region: '전국', fee: 'B', career: '행정 에이전트 설계·구축 프로젝트 다수' },
    { name: '박제가', org: '한국산업기술기획평가원(KEIT)', title: '산업AI PD', topics: ['산업 AI·제조 AX', 'AI 정책·전략'], style: '세미나', region: '대구·세종', fee: 'C', career: '제조 AX R&D 기획·평가' },
    { name: '신경준', org: '코드포코리아 아카데미', title: '수석코치', topics: ['바이브코딩', 'AI 에이전트', '데이터 분석'], style: '실습 중심', region: '서울·온라인', fee: 'B', career: '비개발자 대상 노코드·바이브코딩 교육 코칭' },
    { name: '이수광', org: '대외경제정책연구원(KIEP)', title: '선임연구위원', topics: ['AI 정책·전략', '관리자 AI 리더십'], style: '세미나', region: '세종', fee: 'B', career: '글로벌 AI 거버넌스·디지털 통상 규범 연구' },
    // ---- 범정부 공유 강사풀 후보 (본 기관 출강 이력 없음, 타 기관 평가 공유) ----
    { name: '최한기', org: '디지털정부아카데미', title: '책임교수', topics: ['AI 입문', '생성형 AI 활용', 'AI 정책·전략'], style: '이론+실습', region: '전국·온라인', fee: 'B', career: '지자체·공공기관 AI 리터러시 과정 운영', ext: { rating: 4.71, count: 14, orgs: 6 } },
    { name: '서유구', org: '공공데이터활용지원센터', title: '전문위원', topics: ['데이터 분석', 'AI 업무 자동화'], style: '실습 중심', region: '서울·세종', fee: 'C', career: '공공데이터 분석·시각화 실습 과정 설계', ext: { rating: 4.58, count: 11, orgs: 5 } },
    { name: '성삼문', org: 'AI행정혁신포럼', title: '연구위원', topics: ['AI 에이전트', '프롬프트 엔지니어링'], style: '워크숍', region: '전국', fee: 'B', career: '업무용 AI 에이전트 설계 방법론 강의', ext: { rating: 4.66, count: 9, orgs: 4 } },
    { name: '정약전', org: '한빛AI교육원', title: '수석강사', topics: ['바이브코딩', '생성형 AI 활용'], style: '실습 중심', region: '온라인', fee: 'C', career: '공무원 대상 바이브코딩 입문 온라인 과정 운영', ext: { rating: 4.42, count: 17, orgs: 9 } },
    { name: '김석문', org: '미래리더십연구소', title: '대표', topics: ['관리자 AI 리더십'], style: '토론·사례', region: '서울', fee: 'A', career: '관리자 변화관리·AI 전환 리더십 코칭', ext: { rating: 4.79, count: 8, orgs: 5 } },
    { name: '이지함', org: '스마트제조혁신센터', title: '센터장', topics: ['산업 AI·제조 AX', 'AI 업무 자동화'], style: '현장 사례', region: '경기·충청', fee: 'B', career: '중소 제조현장 AI 도입 컨설팅 200건' },
    { name: '유형원', org: '정보보호교육센터', title: '책임연구원', topics: ['AI 입문', 'AI 정책·전략'], style: '이론+사례', region: '전국', fee: 'C', career: '공공부문 AI 보안·개인정보 보호 교육', ext: { rating: 4.55, count: 21, orgs: 12 } },
    { name: '안정복', org: '데이터사이언스랩', title: '대표', topics: ['데이터 분석', '바이브코딩'], style: '실습 중심', region: '서울', fee: 'B', career: '엑셀·파이썬 데이터 분석 실습 강의', ext: { rating: 4.37, count: 6, orgs: 3 } },
    { name: '이제마', org: '공공커뮤니케이션연구원', title: '선임연구원', topics: ['생성형 AI 활용', '프롬프트 엔지니어링'], style: '실습 중심', region: '세종·온라인', fee: 'C', career: '보도자료·연설문 AI 작성 실습 과정 개발', ext: { rating: 4.63, count: 12, orgs: 7 } },
    { name: '김정호', org: '국가정책AI연구회', title: '연구위원', topics: ['AI 정책·전략', 'AI 에이전트'], style: '세미나', region: '전국', fee: 'B', career: 'AI 기본법·공공 AI 거버넌스 해설' }
  ];

  function buildInstructorPool() {
    const rand = createPRNG(20261105);
    return POOL_SEED.map((p, i) => {
      const id = `INS-${String(i + 1).padStart(3, '0')}`;
      // 향후 3개월 가용일(월별 가능 주차) — 가상
      const avail = ['11월', '12월', '1월'].map((m) => ({ month: m, ok: rand() > 0.3 }));
      return {
        id,
        name: p.name,
        org: p.org,
        title: p.title,
        topics: p.topics,
        style: p.style,
        region: p.region,
        feeGrade: p.fee, // A(특급)·B(1급)·C(2급) — 공무원 교육 강사수당 기준 등급 가정
        career: p.career,
        contact: `0${10 + (i % 7)}-****-${String(1000 + Math.floor(rand() * 8999)).slice(0, 4)}`,
        email: `instructor${String(i + 1).padStart(2, '0')}@example.go.kr`,
        availability: avail,
        sharedPool: !!p.ext,
        external: p.ext || null, // 타 기관 평가 공유 (범정부 강사풀 가정)
        evaluations: [], // 담당자 강의 후 평가 (본 기관)
        registeredAt: '2026-01-10 09:00'
      };
    });
  }

  // 결과보고 완료 과정에 대한 담당자 평가 시드
  function seedEvaluations(db) {
    const rand = createPRNG(20261106);
    const notes = [
      '사전 자료 공유가 빨랐고 실습 준비가 철저함',
      '시간 관리 우수, 질의응답 대응 매끄러움',
      '공공 사례 이해도가 높아 재초빙 희망',
      '실습 난이도 조정이 필요하나 전달력 우수',
      '교육장 장비 사전 점검에 적극 협조'
    ];
    db.courses.filter((c) => c.status === '결과보고 완료').forEach((c) => {
      const ins = db.instructors.find((x) => x.name === c.instructorName);
      if (!ins) return;
      ins.evaluations.push({
        courseId: c.id,
        prep: 4 + Math.round(rand()),
        delivery: 4 + Math.round(rand()),
        punctual: 4 + Math.round(rand() * 1),
        rehire: rand() > 0.15,
        note: notes[Math.floor(rand() * notes.length)],
        evaluatedAt: `${c.date} 18:30`,
        evaluator: '이항복'
      });
    });
  }

  function seedRecruitments(db) {
    // 진행 중 섭외 건 (시연용) — 12월 바이브코딩 심화 / 관리자 리더십 2기 개설 준비
    return [
      {
        id: 'RCT-001',
        topic: '바이브코딩',
        courseTitle: '(가칭) 바이브코딩 행정 미니도구 심화반',
        courseId: null,
        instructorId: 'INS-014',
        stage: '섭외 요청',
        proposedDate: '2026-12-16',
        message: '',
        history: [{ stage: '후보 검토', at: '2026-11-03 10:20' }, { stage: '섭외 요청', at: '2026-11-04 15:05' }],
        createdAt: '2026-11-03 10:20'
      },
      {
        id: 'RCT-002',
        topic: '관리자 AI 리더십',
        courseTitle: '(가칭) 과장급 관리자 AI 리더십 2기',
        courseId: null,
        instructorId: 'INS-015',
        stage: '수락',
        proposedDate: '2027-01-14',
        message: '',
        history: [{ stage: '후보 검토', at: '2026-10-28 09:40' }, { stage: '섭외 요청', at: '2026-10-29 11:00' }, { stage: '수락', at: '2026-10-31 16:30' }],
        createdAt: '2026-10-28 09:40'
      }
    ];
  }

  /* =========================================================================
   * 2. e사람 연계 시드 (상시학습 이수실적)
   * ========================================================================= */
  function seedEsaram(db) {
    const rand = createPRNG(20261107);
    // e사람에 이미 등록된 타 기관·사이버 교육 등 상시학습 시간 (AI 360 외)
    const externalHours = {};
    db.employees.forEach((e) => {
      externalHours[e.id] = Math.round((36 + rand() * 52) * 10) / 10; // 36~88시간 (사이버·타기관 교육 등)
    });
    // 결과보고 완료(10월 이전) 과정 수료 실적은 이미 전송 완료로 간주, 이후는 미전송
    const transferred = {};
    db.completions.forEach((c) => {
      const course = db.courses.find((x) => x.id === c.courseId);
      if (course && course.status === '결과보고 완료') transferred[c.id] = '2026-' + course.date.slice(5, 7) + '-28 18:00';
    });
    return {
      apiBase: 'https://esaram.go.kr/api/v1 (가정)',
      lastEmployeeSync: '2026-11-01 06:00',
      externalHours,
      transferred, // completionId -> 전송일시
      logs: [
        { at: '2026-11-01 06:00', type: 'GET', endpoint: '/employees?orgCode=MOTIE', result: '1,000명 조회 · 변경 0건', ok: true },
        { at: '2026-10-28 18:00', type: 'POST', endpoint: '/training-records', result: '「AI 업무 자동화 특강」 수료 실적 전송', ok: true }
      ]
    };
  }

  /* =========================================================================
   * 3. 초기화 / 마이그레이션
   * ========================================================================= */
  function ensureExtensions() {
    const db = Store.getDB();
    let changed = false;
    if (!Array.isArray(db.instructors)) {
      db.instructors = buildInstructorPool();
      seedEvaluations(db);
      changed = true;
    }
    if (!Array.isArray(db.recruitments)) {
      db.recruitments = seedRecruitments(db);
      changed = true;
    }
    if (!db.esaram) {
      db.esaram = seedEsaram(db);
      changed = true;
    }
    if (!Array.isArray(db.ai_logs)) {
      db.ai_logs = [];
      changed = true;
    }
    if (changed) Store.saveDB(false);
  }

  /* =========================================================================
   * 4. 강사 통계 · AI 추천 점수
   * ========================================================================= */
  function getInstructorById(id) {
    return Store.getDB().instructors.find((x) => x.id === id) || null;
  }

  function getInstructorStats(ins) {
    const db = Store.getDB();
    const courses = db.courses.filter((c) => c.instructorName === ins.name && c.instructorOrg === ins.org);
    const doneCourses = courses.filter((c) => ['만족도 조사', '결과보고 완료'].includes(c.status));
    const ids = new Set(doneCourses.map((c) => c.id));
    const sats = db.satisfaction_responses.filter((s) => ids.has(s.courseId));
    const s2Avg = sats.length ? sats.reduce((a, s) => a + s.scores.S2, 0) / sats.length : 0;
    const overall = sats.length
      ? sats.reduce((a, s) => a + (s.scores.S1 + s.scores.S2 + s.scores.S3 + s.scores.S4 + s.scores.S5) / 5, 0) / sats.length
      : 0;
    const trainees = db.completions.filter((c) => ids.has(c.courseId)).length;
    const evals = ins.evaluations || [];
    const evalAvg = evals.length
      ? evals.reduce((a, e) => a + (e.prep + e.delivery + e.punctual) / 3, 0) / evals.length
      : 0;
    const rehireRate = evals.length ? evals.filter((e) => e.rehire).length / evals.length : null;
    const comments = sats.filter((s) => s.comment).map((s) => s.comment);
    return {
      courses,
      doneCourses,
      satCount: sats.length,
      s2Avg: Math.round(s2Avg * 100) / 100,
      overallAvg: Math.round(overall * 100) / 100,
      trainees,
      evalAvg: Math.round(evalAvg * 100) / 100,
      rehireRate,
      comments,
      upcoming: courses.filter((c) => !['만족도 조사', '결과보고 완료'].includes(c.status))
    };
  }

  /**
   * 교육 주제·희망 월·예산 등급 조건으로 강사 후보를 점수화
   * 점수(100) = 주제 적합 40 + 강의 품질 30 + 재초빙·신뢰 15 + 일정 가용 10 + 비용 5
   * — 근거(evidence)를 함께 반환하여 AI 설명문 생성과 심사 시 검증에 활용
   */
  function recommendInstructors(opts) {
    const db = Store.getDB();
    const topic = opts.topic;
    const month = opts.month || '12월';
    const budget = opts.budget || 'ANY'; // 'A' | 'B' | 'C' | 'ANY'
    const keyword = (opts.keyword || '').trim();
    const feeRank = { A: 3, B: 2, C: 1 };

    const rows = db.instructors.map((ins) => {
      const st = getInstructorStats(ins);
      const evidence = [];
      // 주제 적합 (주 전공 40 / 보조 26 / 키워드 일치 가점)
      const tIdx = ins.topics.indexOf(topic);
      let topicScore = tIdx === 0 ? 40 : tIdx > 0 ? 28 : 0;
      if (keyword && (ins.career.includes(keyword) || ins.topics.some((t) => t.includes(keyword)))) {
        topicScore = Math.min(40, topicScore + 8);
        evidence.push(`경력 키워드 '${keyword}' 일치`);
      }
      if (tIdx === 0) evidence.push(`주 전공 분야가 「${topic}」`);
      else if (tIdx > 0) evidence.push(`「${topic}」 강의 가능 분야 보유`);

      // 강의 품질 (본 기관 만족도 S2 우선, 없으면 범정부 공유 평가, 둘 다 없으면 중립)
      let quality = 0;
      let qualitySrc = '';
      if (st.satCount > 0) {
        quality = Math.max(0, Math.min(30, ((st.s2Avg - 3) / 2) * 30));
        qualitySrc = `본 기관 강사 만족도 ${st.s2Avg.toFixed(2)}점 (응답 ${st.satCount}건)`;
      } else if (ins.external) {
        quality = Math.max(0, Math.min(30, ((ins.external.rating - 3) / 2) * 30)) * 0.9; // 외부 평가 10% 할인
        qualitySrc = `범정부 공유 평가 ${ins.external.rating.toFixed(2)}점 (${ins.external.orgs}개 기관 ${ins.external.count}회)`;
      } else {
        quality = 12;
        qualitySrc = '평가 이력 없음 (신규 강사, 중립 점수)';
      }
      evidence.push(qualitySrc);

      // 재초빙·신뢰
      let trust = 6;
      if (st.rehireRate !== null) {
        trust = Math.round(st.rehireRate * 15);
        evidence.push(`담당자 재초빙 의향 ${Math.round(st.rehireRate * 100)}% (평가 ${ins.evaluations.length}건)`);
      } else if (ins.external) {
        trust = Math.min(10, Math.round(4 + ins.external.orgs * 0.6)); // 외부 이력은 본 기관 평가보다 낮게 반영
        evidence.push(`타 기관 ${ins.external.orgs}곳 출강 이력`);
      }

      // 일정 가용
      const av = ins.availability.find((a) => a.month === month);
      const availScore = av && av.ok ? 10 : 2;
      evidence.push(av && av.ok ? `${month} 출강 가능(사전 조사)` : `${month} 일정 불확실`);

      // 비용
      let costScore = 5;
      if (budget !== 'ANY') {
        costScore = feeRank[ins.feeGrade] <= feeRank[budget] ? 5 : 0;
        if (!costScore) evidence.push(`강사료 등급 ${ins.feeGrade} — 예산 등급(${budget}) 초과`);
      }

      const total = Math.round(topicScore + quality + trust + availScore + costScore);
      return {
        ins,
        stats: st,
        total,
        breakdown: { topic: Math.round(topicScore), quality: Math.round(quality), trust: Math.round(trust), avail: availScore, cost: costScore },
        evidence
      };
    });

    return rows
      .filter((r) => r.breakdown.topic > 0)
      .sort((a, b) => b.total - a.total)
      .slice(0, opts.limit || 5);
  }

  /* =========================================================================
   * 5. 섭외 파이프라인
   * ========================================================================= */
  function createRecruitment(input) {
    const db = Store.getDB();
    const id = `RCT-${String(db.recruitments.length + 1).padStart(3, '0')}-${Date.now().toString().slice(-4)}`;
    const now = Store.nowStr();
    const rec = {
      id,
      topic: input.topic,
      courseTitle: input.courseTitle || `(가칭) ${input.topic} 과정`,
      courseId: input.courseId || null,
      instructorId: input.instructorId,
      stage: '섭외 요청',
      proposedDate: input.proposedDate || '',
      message: input.message || '',
      history: [{ stage: '후보 검토', at: now }, { stage: '섭외 요청', at: now }],
      createdAt: now
    };
    db.recruitments.unshift(rec);
    const ins = getInstructorById(input.instructorId);
    Store.addAuditLog('강사 섭외 요청', `${ins ? ins.name : ''} 강사에게 「${rec.courseTitle}」 섭외 요청`);
    Store.saveDB(true);
    return rec;
  }

  function advanceRecruitment(id, nextStage) {
    const db = Store.getDB();
    const rec = db.recruitments.find((r) => r.id === id);
    if (!rec) return null;
    rec.stage = nextStage;
    rec.history.push({ stage: nextStage, at: Store.nowStr() });
    // 확정 시 연결된 교육 과정의 강사 정보 자동 반영
    if (nextStage === '확정(과정 배정)' && rec.courseId) {
      const ins = getInstructorById(rec.instructorId);
      const course = db.courses.find((c) => c.id === rec.courseId);
      if (ins && course) {
        course.instructorName = ins.name;
        course.instructorOrg = ins.org;
        course.instructorTitle = ins.title;
      }
    }
    Store.addAuditLog('강사 섭외 단계 변경', `${rec.courseTitle} → ${nextStage}`);
    Store.saveDB(true);
    return rec;
  }

  // 섭외 요청·확정 안내 등 발송 이력 기록 (시연: 실제 발송 대신 기록)
  function logRecruitMessage(id, msg) {
    const db = Store.getDB();
    const rec = db.recruitments.find((r) => r.id === id);
    if (!rec) return;
    if (!Array.isArray(rec.messages)) rec.messages = [];
    rec.messages.push(Object.assign({ at: Store.nowStr() }, msg));
    Store.addAuditLog(`강사 ${msg.kind} ${msg.channel} 발송`, `${rec.courseTitle} → ${msg.to}`);
    Store.saveDB(true);
  }

  function cancelRecruitment(id) {
    const db = Store.getDB();
    db.recruitments = db.recruitments.filter((r) => r.id !== id);
    Store.saveDB(true);
  }

  function addInstructorEvaluation(insId, evalInput) {
    const ins = getInstructorById(insId);
    if (!ins) return;
    ins.evaluations.push(Object.assign({ evaluatedAt: Store.nowStr(), evaluator: '총괄 관리자' }, evalInput));
    Store.addAuditLog('강사 평가 등록', `${ins.name} 강사 강의 후 평가 등록`);
    Store.saveDB(true);
  }

  function addInstructor(input) {
    const db = Store.getDB();
    const id = `INS-${String(db.instructors.length + 1).padStart(3, '0')}`;
    db.instructors.push({
      id,
      name: input.name,
      org: input.org,
      title: input.title || '',
      topics: input.topics && input.topics.length ? input.topics : [TOPICS[0]],
      style: input.style || '이론+실습',
      region: input.region || '전국',
      feeGrade: input.feeGrade || 'B',
      career: input.career || '',
      contact: input.contact || '-',
      email: input.email || '-',
      availability: ['11월', '12월', '1월'].map((m) => ({ month: m, ok: true })),
      sharedPool: false,
      external: null,
      evaluations: [],
      registeredAt: Store.nowStr()
    });
    Store.addAuditLog('강사 등록', `${input.name} (${input.org}) 강사풀 등록`);
    Store.saveDB(true);
    return id;
  }

  /* =========================================================================
   * 6. e사람 연계 (모의 API) — 상시학습 80시간 자동 반영
   * ========================================================================= */
  function getLearningStatus(empId) {
    const db = Store.getDB();
    const comps = db.completions.filter((c) => c.employeeId === empId);
    const ai360Hours = comps.reduce((a, c) => a + Number(c.hours || 0), 0);
    const transferredHours = comps.filter((c) => db.esaram.transferred[c.id]).reduce((a, c) => a + Number(c.hours || 0), 0);
    const ext = db.esaram.externalHours[empId] || 0;
    const total = Math.round((ai360Hours + ext) * 10) / 10;
    return {
      target: ANNUAL_TARGET_HOURS,
      ai360Hours: Math.round(ai360Hours * 10) / 10,
      transferredHours: Math.round(transferredHours * 10) / 10,
      pendingHours: Math.round((ai360Hours - transferredHours) * 10) / 10,
      externalHours: ext,
      total,
      remain: Math.max(0, Math.round((ANNUAL_TARGET_HOURS - total) * 10) / 10),
      rate: Math.min(100, Math.round((total / ANNUAL_TARGET_HOURS) * 1000) / 10)
    };
  }

  function getPendingTransfers() {
    const db = Store.getDB();
    return db.completions.filter((c) => !db.esaram.transferred[c.id]);
  }

  // e사람 표준 이수실적 레코드 (API 명세 제안안)
  function toEsaramRecord(comp) {
    const db = Store.getDB();
    const emp = Store.getEmployeeById(comp.employeeId);
    const course = db.courses.find((c) => c.id === comp.courseId);
    return {
      employeeNo: emp ? emp.id : comp.employeeId,
      name: emp ? emp.name : '',
      orgCode: 'MOTIE',
      courseCode: course ? course.code || course.id : comp.courseId,
      courseName: course ? course.title : '',
      learningType: '기관자체교육(집합)',
      category: 'AI·디지털 역량',
      recognizedHours: comp.hours,
      completedAt: comp.completedAt,
      evidence: 'AI360 QR 출석 인증 로그',
      source: 'AI360'
    };
  }

  function transferToEsaram(compIds) {
    const db = Store.getDB();
    const now = Store.nowStr();
    let hours = 0;
    compIds.forEach((id) => {
      const c = db.completions.find((x) => x.id === id);
      if (c && !db.esaram.transferred[id]) {
        db.esaram.transferred[id] = now;
        hours += Number(c.hours || 0);
      }
    });
    db.esaram.logs.unshift({
      at: now,
      type: 'POST',
      endpoint: '/training-records (bulk)',
      result: `수료 실적 ${compIds.length}건 · ${Math.round(hours * 10) / 10}시간 전송 (모의 응답 201 Created)`,
      ok: true
    });
    Store.addAuditLog('e사람 이수실적 전송', `${compIds.length}건 상시학습 실적 자동 반영`);
    Store.saveDB(true);
    return { count: compIds.length, hours: Math.round(hours * 10) / 10 };
  }

  // 상시학습 등록 자동 안내 — 수료자 본인 알림함으로 과정별 1건씩 발송
  function notifyLearningRegistered(compIds) {
    const db = Store.getDB();
    const byCourse = {};
    compIds.forEach((id) => {
      const c = db.completions.find((x) => x.id === id);
      if (c) (byCourse[c.courseId] = byCourse[c.courseId] || []).push(c.employeeId);
    });
    const people = new Set();
    if (!Array.isArray(db.esaram.noticeLog)) db.esaram.noticeLog = [];
    Object.entries(byCourse).forEach(([courseId, emps]) => {
      const course = db.courses.find((x) => x.id === courseId);
      emps.forEach((e) => people.add(e));
      db.notices.unshift({
        id: `NTC-LRN-${courseId}-${Date.now()}`,
        type: 'learning',
        courseId,
        employeeIds: emps,
        title: `[상시학습] 「${course ? course.title : courseId}」 ${course ? course.hours : ''}시간 등록 완료`,
        body: 'AI 360 수료 실적이 e사람 상시학습에 자동 반영되었습니다. 별도로 입력하지 않으셔도 됩니다.',
        targetType: null,
        createdAt: Store.nowStr(),
        readBy: []
      });
      db.esaram.noticeLog.unshift({ at: Store.nowStr(), course: course ? course.title : courseId, count: emps.length });
    });
    Store.addAuditLog('상시학습 등록 자동 안내', `수료자 ${people.size}명 알림함 발송`);
    Store.saveDB(true);
    return people.size;
  }

  function syncEmployeesFromEsaram() {
    const db = Store.getDB();
    const now = Store.nowStr();
    db.esaram.lastEmployeeSync = now;
    db.esaram.logs.unshift({
      at: now,
      type: 'GET',
      endpoint: '/employees?orgCode=MOTIE&changedSince=' + db.esaram.lastEmployeeSync.slice(0, 10),
      result: `${db.employees.length.toLocaleString()}명 조회 · 소속·직급 변경 0건 (모의 응답 200 OK)`,
      ok: true
    });
    Store.saveDB(true);
    return { count: db.employees.length };
  }

  /* =========================================================================
   * 가상 이름 교체 (2026-12-23)
   * 이전 버전을 열어 본 브라우저에는 예전 가상 이름이 저장돼 있으므로 새 이름(고려·조선 인물)으로 한 번 바꿉니다.
   * 예전 이름 자체는 코드에 남기지 않고 2글자 확인값(SIG)만 비교하므로, 직접 올린 명단·강사의 이름은 바뀌지 않습니다.
   * ========================================================================= */
  const SIG_EMP = 'hydpittmbuzmevad7h2d9eyqouula5ix9hjirxbenux1nld5aq59z560k9dwn65d9yxheluc24e1fxou4as5pl998de7sdvdihr27hh8u51idwswl5wijohdkhaphkmyb65du2sa29vtix5482d9006xkt1lkunt15qsf9zapymm0elabuxxule92eq3g1nxh6x96peq05tc2doel6hxbhhqo1hiwipy7bz1ipv8eaadxlh6te1uyyadxlnpeyad2lry37st9ueumyv1b52qfece251l2d6emlyudm12wq2drm5tl1kqnftwed0lt68dhd415tehmh6asla5qq81blnutpe8ljvxya9p5ry79ym8vjxhxx7uel898q4xd6mxf0jl1e16c2itmyr1b9qlkejx1ezu3l39yon7mynxdpbecqoab1jez2iawd8pd819d83qqretop3phtyxogmdzlvtyh50oxtozwjh6gwh15gso6z6gxz1w91t9qwq2l2ki1xh6qra9pjet922d9myjhf2z166liwabar95e50da99odvqyuq97uz1lhser5ap4bw4dlfhnrxf9p2h7h1loz1173wht9fd06w7hqidph4qygixes49cxbxqarubihmvcvm12m9d1kzntcmwex2e1c59ljl4tbgl96xaqcmz1u8zqo91mox45i3by390hj26h068i1q6hv57166idpqn1m10pcm3zw5qdsx34nhuyj8xpneq6y5awaxfrw26h5ki1h59g29yp6x5uj6llpp91ukjw4q2yo56ptlts4xt2wdbo9628otsy1x2tst22w1utxt6dm6udixf5td4uicvi89metdf9isv6iqfmd5j124h28kxd6ye2n2gneli88l5vjhvh72v9hdk2a8oepditcl000tmo8h8s7yb9gu2xpkth3lghnq4645fpcmjpo1aqkyvteosml1cxwc6pxiwwcmlhjg8spmx6wtnqqxspolclqdzdqaat01sd1m9xz27kyhhto6qdm6ypwiydpyx549hldz1dl9zru29l0jghiyo6f9um0ejiitrp1e1qohj5rjepgl3pk6aouw1pecnlsdnhp5oax9xqxuqr1rreigyhpt3muc19blf0oxc9uq99nzihxh6dl97ta8gowvjl3ll6ztzestye8869jokdw7gxm7pvb97dwlcbk2ppn5emjiq690n02dl4pl4888yp1dzx320dntr9jlkt16js0ufavun6en8r1mh5cd4hoi98mg0lklimewt67yvf39qswt0enlite5gutxtinobt45j85xbxkmrbftja19bia1xdm1ts4pfknaaivyrpuuhufozl081t16ztnq1oclq5mqnlrgdicsxugljf5xh1upq59l8hjyacq3itiosh2s9mkgw5y5te4o0610orqmj101ugmk4dzaz1b29s2bn9m2lidu8hwnraolb0gqn11819vhf6k110l9n5qxdtx83mekbadx50r2fqiazempdyyxqdx4zt0tzmn18twphxtyje9aiho5om0v491tl4mq2wxhy9ghbiawd00u1hwsbi2oo9nqxt8tp9dx51jd4x3tkt3luwpt39xt0tzhtugpwtjss9cpotjtacrpr6tn1pf31dzjppjkq6rgn9ww1lkt06fpthvgqc75oltb39vpqi3ottc1nuxl7l6dghmdj81e560ddsbuf97umlolyh88g8v6zcodo0qxfgd6f5juqkuoc9o2q5fxel81y4muyus8bxr5kxzit2mgyoi4uiy3l1uhyuttalcyft5p4md5w5atq5w91m9gcpj1f1e6dlpw523ngxbpgxotlqq93e1o0ewkioep0pu5ofjss2fx63315qndkxsd6efh9kxh2mmkmjh1gtl6klvxl9dhmkduquu6x6aeh2f92ibd69jx8ujhqd8h7hd0io998908gd2dqajgb87f39ztmpmw';
  const SIG_INS = 'tiwpexlazhxociaasx1dpd2535gd2ls489wdbp99';
  function nameSig(s) {
    let h = 7;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 1296;
    return Math.floor(h / 36).toString(36) + (h % 36).toString(36);
  }
  function refreshSampleNames() {
    const db = Store.getDB();
    if (!db || (db.meta && db.meta.nameSet === 'history')) return;
    const first = (window.AI360_RAW_EMPLOYEES || [])[0];
    if (!first || nameSig(first[5]) === SIG_EMP.slice(0, 2)) return; // 브라우저가 예전 명단 파일을 쓰는 동안에는 다음 접속 때 처리
    const empMap = {}; const insMap = {};
    const raw = {};
    (window.AI360_RAW_EMPLOYEES || []).forEach((r) => { raw[`EMP-${String(r[0]).padStart(4, '0')}`] = r; });
    (db.employees || []).forEach((e) => {
      const r = raw[e.id];
      if (!r || !e.name || e.name === r[5] || nameSig(e.name) !== SIG_EMP.substr((r[0] - 1) * 2, 2)) return;
      empMap[e.name] = r[5]; e.name = r[5];
    });
    (db.instructors || []).forEach((x) => {
      const i = Number(String(x.id).slice(4)) - 1; const p = POOL_SEED[i];
      if (!p || x.name === p.name || x.org !== p.org || nameSig(x.name) !== SIG_INS.substr(i * 2, 2)) return;
      insMap[x.name] = p.name; x.name = p.name;
    });
    const ek = Object.keys(empMap); const ik = Object.keys(insMap);
    if (ek.length || ik.length) {
      // 기록 문장 속 이름: 직원은 「이름 + 직급」일 때만, 강사는 단어로 떨어져 있을 때 바꿈
      const eRe = ek.length ? new RegExp(`(^|[^가-힣])(${ek.join('|')})(?= (?:과장|서기관|사무관|주무관))`, 'g') : null;
      const iRe = ik.length ? new RegExp(`(^|[^가-힣])(${ik.join('|')})(?![가-힣])`, 'g') : null;
      const NAME_KEYS = ['evaluator', 'actorName', 'actor'];
      const walk = (o) => {
        Object.keys(o).forEach((k) => {
          const v = o[k];
          if (v && typeof v === 'object') { walk(v); return; }
          if (typeof v !== 'string' || v.length > 200000 || v.startsWith('data:')) return;
          if (NAME_KEYS.includes(k) && Object.prototype.hasOwnProperty.call(empMap, v)) { o[k] = empMap[v]; return; }
          let s = v;
          if (eRe) s = s.replace(eRe, (m, a, n) => a + empMap[n]);
          if (iRe) s = s.replace(iRe, (m, a, n) => a + insMap[n]);
          if (s !== v) o[k] = s;
        });
      };
      Object.keys(db).forEach((k) => { if (k !== 'employees' && k !== 'instructors' && db[k] && typeof db[k] === 'object') walk(db[k]); });
      (db.instructors || []).forEach((x) => walk({ e: x.evaluations || [] }));
    }
    db.meta = db.meta || {}; db.meta.nameSet = 'history';
    Store.saveDB(false);
  }

  refreshSampleNames();
  ensureExtensions();

  // 데이터 초기화(resetDatabase) 시에도 확장 데이터 재생성
  const originalReset = Store.resetDatabase;
  Store.resetDatabase = function () {
    originalReset();
    refreshSampleNames();
    ensureExtensions();
    Store.saveDB(true);
  };

  window.AI360Ext = {
    ANNUAL_TARGET_HOURS,
    RECRUIT_STAGES,
    ensureExtensions,
    getInstructorById,
    getInstructorStats,
    recommendInstructors,
    createRecruitment,
    advanceRecruitment,
    cancelRecruitment,
    logRecruitMessage,
    addInstructorEvaluation,
    addInstructor,
    getLearningStatus,
    getPendingTransfers,
    toEsaramRecord,
    transferToEsaram,
    notifyLearningRegistered,
    syncEmployeesFromEsaram
  };
})();
