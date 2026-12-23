/**
 * AI 360 — 상태 저장소(Store), 5단계 권한 스코프 엔진, 전주기 업무 트랜잭션 레이어
 * 향후 실제 운영 전환 시 localStorage 어댑터만 REST API / RDB(PostgreSQL·티베로 등)로 교체 가능하도록 설계
 */
(function () {
  'use strict';

  const DB_KEY = 'AI360_DEMO_DB_V4_0';
  const SESSION_KEY = 'AI360_DEMO_SESSION_V4_0';

  const {
    ASSESSMENT_ITEMS,
    SATISFACTION_ITEMS,
    getGradeInfo,
    buildPlanDocTemplate,
    buildNoticeTemplates,
    formatTargetSummary,
    isEmployeeEligibleForCourse,
    createAssessmentRecord,
    buildSeedDatabase
  } = window.AI360Seed;
  const { calcDurationHours } = window.AI360Utils;

  const ROLE_META = {
    student: { code: 'student', badge: 'A. 교육생', short: '교육생', levelNum: 1 },
    dept: { code: 'dept', badge: 'B. 부서 담당자', short: '부서 담당자', levelNum: 2 },
    bureau: { code: 'bureau', badge: 'C. 실·국 담당자', short: '실·국 담당자', levelNum: 3 },
    org: { code: 'org', badge: 'D. 소속기관 담당자', short: '소속기관 담당자', levelNum: 4 },
    admin: { code: 'admin', badge: 'E. 총괄 관리자', short: '총괄 관리자', levelNum: 5 }
  };

  let db = null;
  let session = null;
  const listeners = [];

  function nowStr() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  // v5.2: 교육 상태를 업무 흐름 용어로 통일 — '등록'·'안내'는 '신청 중'(수요조사)으로 통합
  // (v8) 상태 표시 이름은 flow-config.js 한 곳에서 정의 — 신청 중 → 교육 당일 → 마무리 중 → 완료
  const STATUS_LABEL = (window.AI360Flow && window.AI360Flow.STATUS_LABEL) || {
    '등록': '신청 중', '안내': '신청 중', '신청 중': '신청 중', '신청 마감': '신청 중',
    '교육 당일(출석 인증)': '교육 당일', '만족도 조사': '마무리 중', '결과보고 완료': '완료'
  };
  function statusLabel(st) { return STATUS_LABEL[st] || st; }
  function normalizeCourseStatuses() {
    let changed = false;
    (db.courses || []).forEach((c) => { if (c.status === '등록' || c.status === '안내') { c.status = '신청 중'; changed = true; } });
    return changed;
  }

  function init() {
    try {
      const raw = localStorage.getItem(DB_KEY);
      if (raw) {
        db = JSON.parse(raw);
      }
    } catch (e) {
      db = null;
    }
    if (!db || !db.employees || !db.courses) {
      db = buildSeedDatabase();
      normalizeCourseStatuses();
      saveDB(false);
    } else if (normalizeCourseStatuses()) {
      saveDB(false);
    }

    try {
      const sRaw = localStorage.getItem(SESSION_KEY);
      if (sRaw) session = JSON.parse(sRaw);
    } catch (e) {
      session = null;
    }
    if (!session || !session.role || !getEmployeeById(session.employeeId)) {
      session = {
        role: 'admin',
        employeeId: db.defaultPersonas.admin,
        viewMode: 'manage', // 'manage' | 'personal'
        activeMenu: 'admin-home',
        selectedCourseId: 'CRS-008'
      };
      saveSession(false);
    }
    // (v8) 예전 메뉴 번호로 저장된 세션은 새 메뉴로 변환
    if (session && window.AI360Flow) {
      const r = window.AI360Flow.resolve(session.activeMenu, null);
      if (r.menu !== session.activeMenu) { session.activeMenu = r.menu; Object.assign(session, r.patch || {}); saveSession(false); }
    }
    autoAdvanceStatuses(false);
  }

  // (v8) 날짜에 따른 교육 상태 자동 전환 — 이 화면에서 새로 만든 교육(autoStatus)만 대상
  //   신청 중 → 교육 당일(교육일 당일 시작) → 마무리 중(교육일이 지나면). 시드(시연) 교육은 건드리지 않습니다.
  function autoAdvanceStatuses(emit) {
    if (!window.AI360Flow || !window.AI360Flow.AUTO_STATUS || !db) return 0;
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const today = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    let n = 0;
    (db.courses || []).forEach((c) => {
      if (!c.autoStatus || !c.date) return;
      const before = c.status;
      if (['등록', '안내', '신청 중', '신청 마감'].includes(c.status) && c.date <= today) c.status = '교육 당일(출석 인증)';
      if (c.status === '교육 당일(출석 인증)' && c.date < today) c.status = '만족도 조사';
      if (c.status !== before) { n++; addAuditLog('교육 상태 자동 전환', `「${c.title}」 ${before} → ${c.status} (교육일 ${c.date} 기준)`); }
    });
    if (n) saveDB(!!emit);
    return n;
  }

  function saveDB(emit = true) {
    try {
      localStorage.setItem(DB_KEY, JSON.stringify(db));
    } catch (e) {
      console.warn('localStorage 용량 제한 경고:', e);
      // 저장 실패를 사용자에게 알림 (새로고침 시 변경 내용이 사라지지 않도록 안내)
      const now = Date.now();
      if (window.AI360Utils && (!saveDB._warnAt || now - saveDB._warnAt > 5000)) {
        saveDB._warnAt = now;
        window.AI360Utils.showToast('브라우저 저장 공간이 가득 차 방금 변경 내용이 저장되지 않았습니다. 첨부 사진·교재 파일을 줄이거나 상단 [초기화] 후 다시 시도하세요.', 'error');
      }
    }
    if (emit) notify();
  }

  function saveSession(emit = true) {
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch (e) {
      // ignore
    }
    if (emit) notify();
  }

  function subscribe(fn) {
    listeners.push(fn);
  }

  function notify() {
    listeners.forEach((fn) => fn(db, session));
  }

  function resetDatabase() {
    db = buildSeedDatabase();
    normalizeCourseStatuses();
    session = {
      role: 'admin',
      employeeId: db.defaultPersonas.admin,
      viewMode: 'manage',
      activeMenu: 'admin-home',
      selectedCourseId: 'CRS-008'
    };
    saveDB(false);
    saveSession(true);
  }

  function getDB() {
    return db;
  }

  function getSession() {
    return session;
  }

  function getEmployeeById(id) {
    return db.employees.find((e) => e.id === id) || null;
  }

  function addAuditLog(action, detail) {
    const actorEmp = getEmployeeById(session.employeeId);
    const roleLabel = ROLE_META[session.role]?.short || '';
    const actorText = actorEmp ? `${actorEmp.name} ${actorEmp.rank} (${roleLabel})` : roleLabel;
    db.audit_logs.unshift({
      id: `LOG-${Date.now()}-${Math.floor(Math.random() * 999)}`,
      createdAt: nowStr(),
      actor: actorText,
      action,
      detail
    });
  }

  /* =========================================================================
   * 사용자 전환 & 권한 스코프 계산
   * ========================================================================= */
  function switchRole(role, customEmployeeId) {
    let targetEmpId = customEmployeeId;
    if (!targetEmpId) {
      if (role === 'student') targetEmpId = db.defaultPersonas.student;
      else if (role === 'admin') targetEmpId = db.defaultPersonas.admin;
      else {
        // 해당 레벨의 담당자 중 기본 페르소나 또는 첫 번째 담당자
        const preferred = db.defaultPersonas[role];
        const hasPref = db.org_managers.find((m) => m.level === role && m.employeeId === preferred);
        if (hasPref) targetEmpId = preferred;
        else {
          const firstMgr = db.org_managers.find((m) => m.level === role && m.employeeId);
          targetEmpId = firstMgr ? firstMgr.employeeId : db.employees[0].id;
        }
      }
    }
    session.role = role;
    session.employeeId = targetEmpId;
    session.viewMode = role === 'student' ? 'personal' : 'manage';
    session.activeMenu = getDefaultMenuForSession();
    saveSession(true);
  }

  function setViewMode(mode) {
    if (session.role === 'student') {
      session.viewMode = 'personal';
    } else {
      session.viewMode = mode;
    }
    session.activeMenu = getDefaultMenuForSession();
    saveSession(true);
  }

  function setActiveMenu(menuId, extraPatch) {
    // (v8) 예전 메뉴 번호(1. 강사섭외 … 9. 역량진단)는 새 화면으로 자동 연결
    const r = window.AI360Flow ? window.AI360Flow.resolve(menuId, extraPatch) : { menu: menuId, patch: extraPatch };
    session.activeMenu = r.menu;
    if (r.patch && typeof r.patch === 'object') {
      Object.assign(session, r.patch);
    }
    saveSession(true);
  }

  // 브라우저 뒤로 · 앞으로용 화면 상태 (한 번만 쓰는 신호값은 제외)
  const NAV_ONCE = ['openAssistant', 'createTopic', 'createRct', 'insMore', 'scrollAna'];
  function getNavSnapshot() {
    const s = JSON.parse(JSON.stringify(session));
    NAV_ONCE.forEach((k) => { delete s[k]; });
    return s;
  }
  function restoreNavSnapshot(snap) {
    if (!snap || !snap.role || !getEmployeeById(snap.employeeId)) return;
    Object.keys(session).forEach((k) => { delete session[k]; });
    Object.assign(session, JSON.parse(JSON.stringify(snap)));
    saveSession(true);
  }

  function getDefaultMenuForSession() {
    if (session.role === 'student' || session.viewMode === 'personal') {
      return 'student-dashboard';
    }
    if (session.role === 'admin') {
      return 'admin-home';
    }
    return 'mgr-overview';
  }

  function getManagerUnitForEmployee(role, empId) {
    const emp = getEmployeeById(empId) || db.employees[0];
    if (role === 'admin') {
      return { level: 'admin', org: null, bureau: null, dept: null, label: `전 기관 총괄 (${window.AI360Config.ORG_SCOPE})` };
    }
    const assigned = db.org_managers.find((m) => m.level === role && m.employeeId === empId);
    if (assigned) {
      return {
        level: role,
        org: assigned.org,
        bureau: assigned.bureau,
        dept: assigned.dept,
        label: assigned.unitLabel,
        managerRecord: assigned
      };
    }
    // 임의 직원으로 시연 전환한 경우 해당 직원의 소속 단위를 기준으로 매핑
    if (role === 'org') return { level: 'org', org: emp.org, bureau: null, dept: null, label: emp.org };
    if (role === 'bureau') return { level: 'bureau', org: emp.org, bureau: emp.bureau, dept: null, label: `${emp.org} > ${emp.bureau}` };
    if (role === 'dept') return { level: 'dept', org: emp.org, bureau: emp.bureau, dept: emp.dept, label: `${emp.org} > ${emp.bureau} > ${emp.dept}` };
    return { level: 'student', org: emp.org, bureau: emp.bureau, dept: emp.dept, label: `${emp.name} (${emp.dept})` };
  }

  function filterEmployeesByScope(filter) {
    return db.employees.filter((e) => {
      if (filter.org && e.org !== filter.org) return false;
      if (filter.bureau && e.bureau !== filter.bureau) return false;
      if (filter.dept && e.dept !== filter.dept) return false;
      return true;
    });
  }

  /* =========================================================================
   * KPI 및 통계 집계 엔진 (전체 / 기관 / 실국 / 부서 / 개인 공통)
   * ========================================================================= */
  function getActiveRound() {
    return db.assessment_rounds.find((r) => r.status === 'open') || db.assessment_rounds[db.assessment_rounds.length - 1];
  }

  function getLatestAssessmentForEmployee(empId) {
    const list = db.assessment_responses.filter((r) => r.employeeId === empId);
    if (!list.length) return null;
    // 하반기(최신 회차) 우선
    for (let i = db.assessment_rounds.length - 1; i >= 0; i--) {
      const rnd = db.assessment_rounds[i];
      const found = list.find((r) => r.roundId === rnd.id);
      if (found) return found;
    }
    return list[list.length - 1];
  }

  function computeUnitAnalytics(scopeFilter) {
    const emps = filterEmployeesByScope(scopeFilter || {});
    const empSet = new Set(emps.map((e) => e.id));
    const count = emps.length;

    const unitEnrollments = db.enrollments.filter((en) => en.status === 'active' && empSet.has(en.employeeId));
    const unitCompletions = db.completions.filter((c) => empSet.has(c.employeeId));

    const enrolledEmpSet = new Set(unitEnrollments.map((e) => e.employeeId));
    const completedEmpSet = new Set(unitCompletions.map((c) => c.employeeId));
    const totalHours = unitCompletions.reduce((acc, c) => acc + Number(c.hours || 0), 0);

    // 필수교육 이수 여부 (완료/진행 필수교육 중 1건 이상 수료한 직원 비율)
    const reqCourseIds = new Set(db.courses.filter((c) => c.required).map((c) => c.id));
    const reqCompletedEmpSet = new Set(
      unitCompletions.filter((c) => reqCourseIds.has(c.courseId)).map((c) => c.employeeId)
    );

    // 현재(최신 진행) 진단 응답률
    const activeRound = getActiveRound();
    const activeRoundResponses = activeRound
      ? db.assessment_responses.filter((r) => r.roundId === activeRound.id && empSet.has(r.employeeId))
      : [];

    // 최신 진단 기준 개인별 역량 점수·영역별 평균·등급 분포
    const domainSums = {};
    ASSESSMENT_ITEMS.forEach((it) => { domainSums[it.id] = 0; });
    const gradeCounts = { 선도: 0, 심화: 0, 활용: 0, 기초: 0, 입문: 0, 미진단: 0 };
    let assessedCount = 0;
    let totalScoreSum = 0;

    emps.forEach((e) => {
      const latest = getLatestAssessmentForEmployee(e.id);
      if (!latest) {
        gradeCounts.미진단++;
        return;
      }
      assessedCount++;
      totalScoreSum += latest.totalScore;
      gradeCounts[latest.grade] = (gradeCounts[latest.grade] || 0) + 1;
      ASSESSMENT_ITEMS.forEach((it) => {
        domainSums[it.id] += Number(latest.domainScores[it.id] || 0);
      });
    });

    const domainAverages = ASSESSMENT_ITEMS.map((it) => ({
      id: it.id,
      domain: it.domain,
      score: assessedCount > 0 ? Math.round((domainSums[it.id] / assessedCount) * 10) / 10 : 0
    }));

    const avgCompetencyScore = assessedCount > 0 ? Math.round((totalScoreSum / assessedCount) * 10) / 10 : 0;
    const enrollRate = count > 0 ? Math.round((enrolledEmpSet.size / count) * 1000) / 10 : 0;
    // 수료율 · 필수교육 이수율은 「지표 기준」(js/metrics.js) 설정을 따름
    const M = window.AI360Metrics;
    const endedOnly = M && M.config().rateBasis === 'ended';
    const endedIds = new Set(db.courses.filter((c) => ['만족도 조사', '결과보고 완료'].includes(c.status)).map((c) => c.id));
    const pairKey = (x) => `${x.courseId}|${x.employeeId}`;
    const rateNum = new Set(unitCompletions.filter((c) => !endedOnly || endedIds.has(c.courseId)).map(pairKey)).size;
    const rateDen = new Set(unitEnrollments.filter((c) => !endedOnly || endedIds.has(c.courseId)).map(pairKey)).size;
    const completionRate = rateDen > 0 ? Math.round((rateNum / rateDen) * 1000) / 10 : 0;
    const reqStat = M ? M.requiredStat(emps, unitCompletions) : { num: reqCompletedEmpSet.size, den: count };
    const empCompletionRate = count > 0 ? Math.round((completedEmpSet.size / count) * 1000) / 10 : 0;
    const reqCompletionRate = reqStat.den > 0 ? Math.round((reqStat.num / reqStat.den) * 1000) / 10 : 0;
    const diagResponseRate = count > 0 ? Math.round((activeRoundResponses.length / count) * 1000) / 10 : 0;

    return {
      headcount: count,
      enrolledUniqueCount: enrolledEmpSet.size,
      totalEnrollments: unitEnrollments.length,
      completedUniqueCount: completedEmpSet.size,
      totalCompletions: unitCompletions.length,
      enrollRate,
      completionRate,
      empCompletionRate,
      totalHours: Math.round(totalHours * 10) / 10,
      avgHoursPerEmp: count > 0 ? Math.round((totalHours / count) * 10) / 10 : 0,
      reqCompletedCount: reqStat.num,
      reqTargetCount: reqStat.den,
      reqCompletionRate,
      activeRound,
      diagRespondedCount: activeRoundResponses.length,
      diagResponseRate,
      assessedCount,
      avgCompetencyScore,
      avgGradeInfo: getGradeInfo(avgCompetencyScore),
      domainAverages,
      gradeCounts
    };
  }

  /* =========================================================================
   * 개인별 상세 요약 & 맞춤형 교육 추천 (Section 4, 5)
   * ========================================================================= */
  function getEmployeeProfileSummary(empId) {
    const emp = getEmployeeById(empId);
    if (!emp) return null;

    const myEnrollments = db.enrollments.filter((e) => e.employeeId === empId && e.status === 'active');
    const myCompletions = db.completions.filter((c) => c.employeeId === empId);
    const myAttendances = db.attendances.filter((a) => a.employeeId === empId);
    const mySatisfactions = db.satisfaction_responses.filter((s) => s.employeeId === empId);
    const myAssessments = db.assessment_responses.filter((r) => r.employeeId === empId);

    const totalHours = myCompletions.reduce((acc, c) => acc + Number(c.hours || 0), 0);
    const reqCourseIds = new Set(db.courses.filter((c) => c.required).map((c) => c.id));
    const hasCompletedRequired = window.AI360Metrics
      ? window.AI360Metrics.requiredDone(emp)
      : myCompletions.some((c) => reqCourseIds.has(c.courseId));

    const latestAssessment = getLatestAssessmentForEmployee(empId);
    const h1 = myAssessments.find((a) => a.roundId === 'RND-2026-H1') || null;
    const h2 = myAssessments.find((a) => a.roundId === 'RND-2026-H2') || null;

    // 강점 2개 · 보완 2개 분석
    let strengths = [];
    let weaknesses = [];
    if (latestAssessment) {
      const sorted = ASSESSMENT_ITEMS.map((it) => ({
        id: it.id,
        domain: it.domain,
        score: latestAssessment.domainScores[it.id] ?? 0,
        mappedTopics: it.mappedTopics
      })).sort((a, b) => b.score - a.score);
      strengths = sorted.slice(0, 2);
      weaknesses = sorted.slice(-2).reverse();
    }

    // 맞춤형 추천 교육 생성 (보완 영역 매핑 + 과장급 관리자 AI 리더십 추가 추천)
    const recommendations = buildRecommendationsForEmployee(emp, weaknesses, myEnrollments, myCompletions);

    return {
      emp,
      myEnrollments,
      myCompletions,
      myAttendances,
      mySatisfactions,
      myAssessments,
      totalHours: Math.round(totalHours * 10) / 10,
      hasCompletedRequired,
      latestAssessment,
      h1,
      h2,
      strengths,
      weaknesses,
      recommendations
    };
  }

  function buildRecommendationsForEmployee(emp, weaknesses, myEnrollments, myCompletions) {
    // 추천 기준은 js/growth.js(AI360Curate) 한 곳에서 관리 — 홈 · 도우미 · 학습 코치가 같은 결과를 보여 줌
    if (window.AI360Curate) return window.AI360Curate.recommendations(emp);
    const completedIds = new Set(myCompletions.map((c) => c.courseId));
    const enrolledIds = new Set(myEnrollments.map((e) => e.courseId));
    const recs = [];
    const usedCourseIds = new Set();

    const candidateCourses = db.courses.filter((c) =>
      c.status !== '결과보고 완료' && !completedIds.has(c.id) && isEmployeeEligibleForCourse(emp, c)
    );
    const fallbackAllCourses = db.courses.filter((c) => !completedIds.has(c.id));

    // 1) 과장 직급은 '관리자 AI 리더십' 추가 추천 (PDF p.6 명시 규칙)
    if (emp.rank === '과장') {
      const leaderCourse = db.courses.find((c) => c.topic === '관리자 AI 리더십');
      if (leaderCourse) {
        usedCourseIds.add(leaderCourse.id);
        recs.push({
          course: leaderCourse,
          topic: '관리자 AI 리더십',
          badge: '직급 맞춤 추천',
          reason: `과장급 간부 대상 필수 리더십 추천 — 부서 내 AI 활용 확산 및 정책 의사결정 역량 강화`,
          alreadyEnrolled: enrolledIds.has(leaderCourse.id)
        });
      }
    }

    // 2) 진단 보완 영역 2개 → 교육 주제 매핑 추천
    if (weaknesses && weaknesses.length > 0) {
      weaknesses.forEach((w) => {
        const primaryTopic = w.mappedTopics[0];
        let matched = candidateCourses.find((c) => w.mappedTopics.includes(c.topic) && !usedCourseIds.has(c.id));
        if (!matched) {
          matched = fallbackAllCourses.find((c) => w.mappedTopics.includes(c.topic) && !usedCourseIds.has(c.id));
        }
        if (matched) {
          usedCourseIds.add(matched.id);
          recs.push({
            course: matched,
            topic: matched.topic,
            badge: `보완영역 연계 (${w.domain})`,
            reason: `최근 역량 진단에서 '${w.domain}(${w.score}점)' 영역 보완이 필요하여 「${matched.topic}」 과정을 추천합니다.`,
            alreadyEnrolled: enrolledIds.has(matched.id)
          });
        } else {
          recs.push({
            course: null,
            topic: primaryTopic,
            badge: `추천 주제 (${w.domain})`,
            reason: `최근 역량 진단에서 '${w.domain}(${w.score}점)' 영역 보완을 위해 차기 「${primaryTopic}」 개설 과정 수강을 권장합니다.`,
            alreadyEnrolled: false
          });
        }
      });
    } else {
      // 미진단자 기본 입문 과정 추천
      const intro = candidateCourses.find((c) => c.topic === 'AI 입문') || candidateCourses[0];
      if (intro && !usedCourseIds.has(intro.id)) {
        recs.push({
          course: intro,
          topic: intro.topic,
          badge: '기초 입문 추천',
          reason: '아직 AI 역량 진단 이력이 없어 공공부문 필수 기본 과정부터 시작하시는 것을 추천합니다.',
          alreadyEnrolled: enrolledIds.has(intro.id)
        });
      }
    }

    return recs;
  }

  /* =========================================================================
   * 집합교육 관리 및 자동 집계 비즈니스 로직 (Section 3)
   * ========================================================================= */
  function getCourseSummary(courseId) {
    const course = db.courses.find((c) => c.id === courseId);
    if (!course) return null;

    const eligibleList = db.employees.filter((e) => isEmployeeEligibleForCourse(e, course));
    const enrollList = db.enrollments.filter((e) => e.courseId === courseId && e.status === 'active');
    const attendList = db.attendances.filter((a) => a.courseId === courseId);
    const completeList = db.completions.filter((c) => c.courseId === courseId);
    const satList = db.satisfaction_responses.filter((s) => s.courseId === courseId);
    const qrs = db.qr_codes.filter((q) => q.courseId === courseId);
    const docBundle = db.course_reports.find((r) => r.courseId === courseId);

    const enrolledIds = new Set(enrollList.map((e) => e.employeeId));
    const attendedIds = new Set(attendList.map((a) => a.employeeId));
    const unappliedList = eligibleList.filter((e) => !enrolledIds.has(e.id));
    const absentAfterApplyList = enrollList
      .filter((e) => !attendedIds.has(e.employeeId))
      .map((e) => ({ enrollment: e, emp: getEmployeeById(e.employeeId) }))
      .filter((x) => x.emp);

    // 만족도 문항별 평균
    const satItemAvgs = SATISFACTION_ITEMS.map((item) => {
      if (!satList.length) return { id: item.id, text: item.text, avg: 0 };
      const sum = satList.reduce((acc, r) => acc + Number(r.scores[item.id] || 0), 0);
      return { id: item.id, text: item.text, avg: Math.round((sum / satList.length) * 100) / 100 };
    });
    const satOverallAvg = satList.length
      ? Math.round((satItemAvgs.reduce((acc, x) => acc + x.avg, 0) / satItemAvgs.length) * 100) / 100
      : 0;

    return {
      course,
      eligibleList,
      enrollList,
      attendList,
      completeList,
      satList,
      unappliedList,
      absentAfterApplyList,
      qrs,
      docBundle,
      satItemAvgs,
      satOverallAvg,
      enrollRateOfCap: course.capacity > 0 ? Math.round((enrollList.length / course.capacity) * 1000) / 10 : 0,
      completionRate: enrollList.length > 0 ? Math.round((completeList.length / enrollList.length) * 1000) / 10 : 0,
      satResponseRate: completeList.length > 0 ? Math.round((satList.length / completeList.length) * 1000) / 10 : 0,
      nextTodo: getCourseNextTodo(course, docBundle)
    };
  }

  function getCourseNextTodo(course) {
    switch (course.status) {
      case '등록':
      case '안내':
      case '신청 중':
        return course.noticeSent
          ? { text: '신청 접수 중', tone: 'info', actionHint: '미신청자 독려 / 마감 관리' }
          : { text: '안내 미발송', tone: 'warn', actionHint: '수요조사 안내 발송 필요' };
      case '신청 마감':
        return { text: '출석 QR 준비', tone: 'info', actionHint: '출석 QR 인쇄물 게시' };
      case '교육 당일(출석 인증)':
        return { text: '출석 진행 중', tone: 'primary', actionHint: '출석 QR 인증 및 누락자 확인' };
      case '만족도 조사':
        return { text: '결과보고 미작성', tone: 'warn', actionHint: '만족도 집계 후 결과보고' };
      case '결과보고 완료':
        return { text: '완료', tone: 'done', actionHint: '결과보고서 열람·인쇄 가능' };
      default:
        return { text: course.status, tone: 'info', actionHint: '' };
    }
  }

  function registerCourse(input) {
    // 삭제된 교육이 있어도 번호가 겹치지 않도록 가장 큰 번호 다음을 사용
    const seq = db.courses.reduce((m, c) => Math.max(m, Number(String(c.id).replace(/\D/g, '')) || 0), 0) + 1;
    const id = `CRS-${String(seq).padStart(3, '0')}`;
    const hours = calcDurationHours(input.startTime, input.endTime) || 3;
    const course = {
      seq,
      id,
      title: input.title.trim(),
      purpose: input.purpose.trim(),
      targetType: input.targetType,
      targetOrg: input.targetOrg || '',
      targetBureau: input.targetBureau || '',
      targetDept: input.targetDept || '',
      topic: input.topic,
      instructorName: input.instructorName.trim(),
      instructorOrg: input.instructorOrg.trim(),
      instructorTitle: input.instructorTitle || '전문강사',
      date: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
      hours,
      place: input.place.trim(),
      capacity: Number(input.capacity) || 50,
      applyStart: input.applyStart,
      applyEnd: input.applyEnd,
      required: Boolean(input.required),
      reqGroups: input.required && Array.isArray(input.reqGroups) ? input.reqGroups.slice() : [], // 필수교육의 교육대상 구분 T 전체 · E 간부 · L AI리더 · O 기타 (비어 있으면 신청 대상에 맞춤)
      allowWalkIn: input.allowWalkIn !== false,
      completionRule: input.completionRule || '현장 QR 출석 인증',
      status: '신청 중',
      noticeSent: false,
      noticeSentAt: null,
      autoStatus: true, // (v8) 교육일 기준 상태 자동 전환 대상
      hasMaterials: input.hasMaterials === true,
      createdAt: nowStr()
    };

    const noticesText = buildNoticeTemplates(course);
    course.messengerText = noticesText.messenger;
    course.emailText = noticesText.email;

    db.courses.unshift(course);

    // 1) QR 3종 즉시 자동 생성
    db.qr_codes.push(
      { id: `QR-${id}-APPLY`, courseId: id, type: 'apply', label: '신청 QR', token: `AI360://qr?type=apply&course=${id}` },
      { id: `QR-${id}-ATTEND`, courseId: id, type: 'attend', label: '출석(장소 인증) QR', token: `AI360://qr?type=attend&course=${id}` },
      { id: `QR-${id}-SATIS`, courseId: id, type: 'satisfaction', label: '만족도 QR', token: `AI360://qr?type=satisfaction&course=${id}` }
    );

    // 2) 계획서 & 결과보고서 초안 즉시 자동 생성
    db.course_reports.push({
      courseId: id,
      plan: buildPlanDocTemplate(course),
      report: {
        docNo: `정보관리담당관-${202650 + seq}호`,
        title: `${course.title} 운영 결과보고`,
        achievements: `○ QR 기반 원스톱 신청·출결 운영으로 수기 명부 대조 업무 자동화 및 정확한 이수 실적 집계\n○ ${course.topic} 실무 실습을 통한 직원 AI 업무 활용 역량 제고`,
        implications: `○ 부서 현업 과제 중심 실습 수요가 높음에 따라 후속 심화 클리닉 과정 연계 추진`,
        futurePlan: `○ 수료생 상시학습(${hours}시간) 반영 및 차기 AI 역량 진단 시 성과 변화 추적`,
        photos: [
          window.AI360Utils.createSamplePhotoDataURL(0, course.title, course.place),
          window.AI360Utils.createSamplePhotoDataURL(2, course.title, course.place)
        ]
      }
    });

    session.selectedCourseId = id;
    addAuditLog('신규 집합교육 등록', `「${course.title}」 등록 및 QR 3종·교육계획서·안내문 자동 생성`);
    saveDB(false);
    saveSession(true);
    return course;
  }

  function sendCourseNotice(courseId, customMessengerText, customEmailText) {
    const course = db.courses.find((c) => c.id === courseId);
    if (!course) return { ok: false, message: '교육 과정을 찾을 수 없습니다.' };
    if (!db.employees.some((e) => isEmployeeEligibleForCourse(e, course))) {
      return { ok: false, message: `교육 대상(${course.targetType})에 해당하는 직원이 없어 안내를 보내지 않았습니다. 설정·목록 › 교육생에서 대상을 먼저 체크하세요.` };
    }

    if (typeof customMessengerText === 'string') course.messengerText = customMessengerText;
    if (typeof customEmailText === 'string') course.emailText = customEmailText;

    course.noticeSent = true;
    course.noticeSentAt = nowStr();
    if (course.status === '등록' || course.status === '안내') {
      course.status = '신청 중';
    }

    const existingNotice = db.notices.find((n) => n.courseId === courseId && n.type === 'course_guide');
    if (existingNotice) {
      existingNotice.createdAt = course.noticeSentAt;
      existingNotice.readBy = [];
    } else {
      db.notices.unshift({
        id: `NTC-${courseId}-${Date.now()}`,
        type: 'course_guide',
        courseId,
        title: `[교육 안내] 「${course.title}」 참가 신청 안내`,
        body: `${course.date} (${course.place}, ${course.hours}시간) · 신청기한 ${course.applyEnd}까지`,
        targetType: course.targetType,
        targetOrg: course.targetOrg || null,
        createdAt: course.noticeSentAt,
        readBy: []
      });
    }

    const eligibleCount = db.employees.filter((e) => isEmployeeEligibleForCourse(e, course)).length;
    addAuditLog('교육 안내 발송', `「${course.title}」 교육 대상자(${eligibleCount}명) 알림함 안내 발송 완료`);
    saveDB(true);
    return { ok: true, eligibleCount };
  }

  function updateCourseStatus(courseId, nextStatus) {
    const course = db.courses.find((c) => c.id === courseId);
    if (!course) return;
    const prev = course.status;
    course.status = nextStatus;
    addAuditLog('교육 상태 변경', `「${course.title}」 상태 전환: ${prev} → ${nextStatus}`);
    saveDB(true);
  }

  function updateCourseAllowWalkIn(courseId, allow) {
    const course = db.courses.find((c) => c.id === courseId);
    if (!course) return;
    course.allowWalkIn = Boolean(allow);
    saveDB(true);
  }

  function savePlanDoc(courseId, planPatch) {
    const bundle = db.course_reports.find((r) => r.courseId === courseId);
    if (!bundle) return;
    Object.assign(bundle.plan, planPatch);
    addAuditLog('교육 계획서 수정', `교육코드 ${courseId} 계획서 문구 저장`);
    saveDB(true);
  }

  function saveReportDoc(courseId, reportPatch, markComplete = false) {
    const bundle = db.course_reports.find((r) => r.courseId === courseId);
    const course = db.courses.find((c) => c.id === courseId);
    if (!bundle || !course) return;
    Object.assign(bundle.report, reportPatch);
    if (markComplete) {
      course.status = '결과보고 완료';
      addAuditLog('결과보고서 완료 확정', `「${course.title}」 결과보고서 저장 및 전주기 완료 처리`);
    } else {
      addAuditLog('결과보고서 수정', `「${course.title}」 결과보고서 문구·사진 저장`);
    }
    saveDB(true);
  }

  function enrollCourse(courseId, employeeId, channel = '포털신청') {
    const course = db.courses.find((c) => c.id === courseId);
    const emp = getEmployeeById(employeeId);
    if (!course || !emp) return { ok: false, message: '교육 또는 직원 정보를 찾을 수 없습니다.' };

    const exists = db.enrollments.find((e) => e.courseId === courseId && e.employeeId === employeeId && e.status === 'active');
    if (exists) return { ok: false, message: '이미 신청 완료된 교육 과정입니다.' };

    const activeCount = db.enrollments.filter((e) => e.courseId === courseId && e.status === 'active').length;
    if (activeCount >= course.capacity) {
      return { ok: false, message: `정원(${course.capacity}명)이 마감되었습니다.` };
    }

    db.enrollments.push({
      id: `ENR-${courseId}-${employeeId}-${Date.now()}`,
      courseId,
      employeeId,
      enrolledAt: nowStr(),
      channel,
      status: 'active',
      source: 'actual'
    });
    addAuditLog('교육 신청', `${emp.name} ${emp.rank}(${emp.dept}) — 「${course.title}」 ${channel}`);
    saveDB(true);
    return { ok: true, message: `「${course.title}」 신청이 완료되었습니다.` };
  }

  /**
   * 등록된 교육 정보 수정 (교육명 · 교육 구분 · 일자 · 시간 · 장소 · 정원 · 강사 등)
   *  - 시간이 바뀌면 이수시간(hours)을 다시 계산하고, 이미 수료한 사람의 인정시간도 같이 고침
   *  - 안내문(메신저 · 이메일) 문안은 새 정보로 다시 만듦 (이미 보낸 안내는 [재발송] 필요)
   *  - 정원은 현재 신청 인원보다 적게 줄일 수 없음
   */
  function updateCourse(courseId, patch) {
    const course = db.courses.find((c) => c.id === courseId);
    if (!course) return { ok: false, message: '해당 교육 과정을 찾을 수 없습니다.' };
    const p = Object.assign({}, patch);
    const str = (v) => String(v == null ? '' : v).trim();
    if ('title' in p && !str(p.title)) return { ok: false, message: '교육명을 입력하세요.' };
    if ('date' in p && !str(p.date)) return { ok: false, message: '일자를 입력하세요.' };
    const startTime = str(p.startTime || course.startTime);
    const endTime = str(p.endTime || course.endTime);
    const hours = calcDurationHours(startTime, endTime);
    if (!hours) return { ok: false, message: '종료 시간이 시작 시간보다 늦어야 합니다.' };
    const activeEnroll = db.enrollments.filter((e) => e.courseId === courseId && e.status === 'active').length;
    if ('capacity' in p && Number(p.capacity) < activeEnroll) return { ok: false, message: `정원은 현재 신청 인원(${activeEnroll}명)보다 적게 줄일 수 없습니다.` };
    if (p.required && Array.isArray(p.reqGroups) && !p.reqGroups.length) return { ok: false, message: '필수교육이면 교육대상 구분을 1개 이상 고르세요.' };
    const applyStart = str(p.applyStart || course.applyStart);
    const applyEnd = str(p.applyEnd || course.applyEnd);
    if (applyStart && applyEnd && applyStart > applyEnd) return { ok: false, message: '신청 마감일이 신청 시작일보다 빠릅니다.' };

    const before = { title: course.title, date: course.date, hours: course.hours, required: course.required, reqGroups: window.AI360Req ? window.AI360Req.reqGroupsOf(course) : [] };
    const changed = [];
    const set = (k, v) => { if (v !== undefined && course[k] !== v) { course[k] = v; changed.push(k); } };
    ['title', 'purpose', 'topic', 'targetType', 'instructorName', 'instructorOrg', 'date', 'place'].forEach((k) => { if (k in p) set(k, str(p[k])); });
    set('startTime', startTime); set('endTime', endTime); set('hours', hours);
    set('applyStart', applyStart); set('applyEnd', applyEnd);
    if ('capacity' in p) set('capacity', Number(p.capacity) || course.capacity);
    if ('required' in p) set('required', Boolean(p.required));
    if (Array.isArray(p.reqGroups)) {
      const nextG = course.required ? p.reqGroups.slice().sort() : [];
      const nowG = before.reqGroups.slice().sort();
      if (nextG.join() !== nowG.join()) { course.reqGroups = nextG; if (course.required) changed.push('reqGroups'); }
    }
    if (!changed.length) return { ok: true, changed: [], message: '바뀐 내용이 없습니다.' };

    // 안내문 문안 갱신
    const t = buildNoticeTemplates(course);
    course.messengerText = t.messenger; course.emailText = t.email;
    // 결과보고서 제목이 자동 제목 그대로면 새 교육명으로
    const rep = db.course_reports.find((r) => r.courseId === courseId);
    if (rep && rep.report && [`${before.title} 운영 결과보고`, `${before.title} 결과보고서`].includes(rep.report.title)) rep.report.title = `${course.title} 결과보고서`;
    // 이수시간이 바뀌면 이미 수료한 인원의 인정시간도 정정
    let fixedComp = 0;
    if (before.hours !== course.hours) db.completions.forEach((c) => { if (c.courseId === courseId) { c.hours = course.hours; fixedComp++; } });

    const LB = { reqGroups: '교육대상 구분', title: '교육명', purpose: '목적', topic: '주제', targetType: '대상', instructorName: '강사', instructorOrg: '강사 소속', date: '일자', place: '장소', startTime: '시작', endTime: '종료', hours: '이수시간', applyStart: '신청 시작', applyEnd: '신청 마감', capacity: '정원', required: '교육 구분' };
    addAuditLog('교육 정보 수정', `관리자 — 「${course.title}」(${course.id}) ${changed.map((k) => LB[k] || k).join('·')} 수정${fixedComp ? ` · 수료 ${fixedComp}명 인정시간 ${course.hours}시간으로 정정` : ''}`);
    saveDB(true);
    return { ok: true, changed, fixedComp, noticeSent: !!course.noticeSent, message: `「${course.title}」 교육 정보를 수정했습니다.` };
  }

  function deleteCourse(courseId) {
    const idx = db.courses.findIndex((c) => c.id === courseId);
    if (idx < 0) return { ok: false, message: '해당 교육 과정을 찾을 수 없습니다.' };
    const course = db.courses[idx];

    // 연관된 신청, 출석, 수료, 만족도 데이터 및 자동 생성 산출물 정리
    db.courses.splice(idx, 1);
    db.enrollments = db.enrollments.filter((e) => e.courseId !== courseId);
    db.attendances = db.attendances.filter((a) => a.courseId !== courseId);
    db.completions = db.completions.filter((comp) => comp.courseId !== courseId);
    db.satisfaction_responses = db.satisfaction_responses.filter((s) => s.courseId !== courseId);
    if (db.generated_docs) {
      delete db.generated_docs[courseId];
    }

    addAuditLog('교육 과정 삭제', `관리자 — 「${course.title}」(${course.code}) 과정 및 연관 신청/출석/수료 데이터 삭제 완료`);
    saveDB(true);
    return { ok: true, message: `「${course.title}」 과정이 안전하게 삭제되었습니다.` };
  }
  function cancelEnrollment(courseId, employeeId) {
    const idx = db.enrollments.findIndex((e) => e.courseId === courseId && e.employeeId === employeeId && e.status === 'active');
    if (idx < 0) return { ok: false, message: '신청 내역이 없습니다.' };
    const attended = db.attendances.some((a) => a.courseId === courseId && a.employeeId === employeeId);
    if (attended) return { ok: false, message: '이미 출석·수료 처리된 교육은 취소할 수 없습니다.' };

    db.enrollments.splice(idx, 1);
    const course = db.courses.find((c) => c.id === courseId);
    const emp = getEmployeeById(employeeId);
    addAuditLog('교육 신청 취소', `${emp ? emp.name : employeeId} — 「${course ? course.title : courseId}」 신청 취소`);
    saveDB(true);
    return { ok: true, message: '교육 신청이 취소되었습니다.' };
  }

  function checkInAttendanceQR(courseId, employeeId) {
    const course = db.courses.find((c) => c.id === courseId);
    const emp = getEmployeeById(employeeId);
    if (!course || !emp) return { ok: false, message: '유효하지 않은 교육 또는 사용자입니다.' };

    const existingAtt = db.attendances.find((a) => a.courseId === courseId && a.employeeId === employeeId);
    if (existingAtt) {
      return {
        ok: true,
        already: true,
        checkedAt: existingAtt.checkedAt,
        message: `이미 출석·수료 인증된 과정입니다. (인증시각: ${existingAtt.checkedAt})`
      };
    }

    const enrolled = db.enrollments.find((e) => e.courseId === courseId && e.employeeId === employeeId && e.status === 'active');
    let walkInApplied = false;
    if (!enrolled) {
      if (!course.allowWalkIn) {
        return {
          ok: false,
          blockedWalkIn: true,
          message: '사전 신청 내역이 없습니다. 본 교육은 관리자 설정에 따라 미신청자 현장 출석이 차단되어 있습니다.'
        };
      }
      // 현장 신청 후 출석 처리 (PDF p.5 명시 기능!)
      db.enrollments.push({
        id: `ENR-WALKIN-${courseId}-${employeeId}`,
        courseId,
        employeeId,
        enrolledAt: nowStr(),
        channel: '현장QR신청',
        status: 'active',
        source: 'actual'
      });
      walkInApplied = true;
    }

    const checkedAt = nowStr();
    db.attendances.push({
      id: `ATT-${courseId}-${employeeId}`,
      courseId,
      employeeId,
      checkedAt,
      method: walkInApplied ? '현장신청+QR인증' : 'QR인증',
      manualReason: null,
      source: 'actual'
    });
    db.completions.push({
      id: `CMP-${courseId}-${employeeId}`,
      courseId,
      employeeId,
      hours: course.hours,
      completedAt: checkedAt,
      source: 'actual'
    });

    addAuditLog(
      '현장 QR 출석·수료 인증',
      `${emp.name} ${emp.rank}(${emp.dept}) — 「${course.title}」 ${walkInApplied ? '[미신청 현장접수 후 출석] ' : ''}수료(${course.hours}시간)`
    );
    saveDB(true);
    return {
      ok: true,
      walkInApplied,
      checkedAt,
      message: `${walkInApplied ? '[현장 신청 자동 처리] ' : ''}「${course.title}」 출석이 인증되었습니다. 수료(${course.hours}시간) 처리되었습니다.`
    };
  }

  function manualCompleteAttendance(courseId, employeeId, reason) {
    const course = db.courses.find((c) => c.id === courseId);
    const emp = getEmployeeById(employeeId);
    if (!course || !emp) return { ok: false, message: '대상 정보를 찾을 수 없습니다.' };
    if (!reason || !reason.trim()) return { ok: false, message: '수동 수료 처리 사유를 입력해 주세요.' };

    if (db.attendances.some((a) => a.courseId === courseId && a.employeeId === employeeId)) {
      return { ok: false, message: '이미 출석·수료 처리된 직원입니다.' };
    }

    if (!db.enrollments.some((e) => e.courseId === courseId && e.employeeId === employeeId && e.status === 'active')) {
      db.enrollments.push({
        id: `ENR-MANUAL-${courseId}-${employeeId}`,
        courseId,
        employeeId,
        enrolledAt: nowStr(),
        channel: '관리자직권등록',
        status: 'active',
        source: 'actual'
      });
    }

    const checkedAt = nowStr();
    db.attendances.push({
      id: `ATT-MAN-${courseId}-${employeeId}`,
      courseId,
      employeeId,
      checkedAt,
      method: '관리자 수동보정',
      manualReason: reason.trim(),
      source: 'actual'
    });
    db.completions.push({
      id: `CMP-MAN-${courseId}-${employeeId}`,
      courseId,
      employeeId,
      hours: course.hours,
      completedAt: checkedAt,
      source: 'actual'
    });

    addAuditLog('출석 누락자 수동 수료 보정', `${emp.name} ${emp.rank}(${emp.dept}) — 「${course.title}」 사유: ${reason.trim()}`);
    saveDB(true);
    return { ok: true, message: `${emp.name} ${emp.rank} 수동 수료 처리가 완료되었습니다.` };
  }

  function submitSatisfaction(courseId, employeeId, scores, comment) {
    const course = db.courses.find((c) => c.id === courseId);
    const emp = getEmployeeById(employeeId);
    if (!course || !emp) return { ok: false, message: '유효하지 않은 과정입니다.' };

    // 수료자만 응답 가능 검증 (PDF p.5)
    const isCompleted = db.completions.some((c) => c.courseId === courseId && c.employeeId === employeeId);
    if (!isCompleted) {
      return { ok: false, message: '출석·수료 인증이 완료된 교육생만 만족도 조사에 참여할 수 있습니다.' };
    }

    // 1인 1회 검증 (PDF p.5)
    const already = db.satisfaction_responses.some((s) => s.courseId === courseId && s.employeeId === employeeId);
    if (already) {
      return { ok: false, message: '이미 본 교육의 만족도 조사에 응답하셨습니다. (1인 1회 제한)' };
    }

    db.satisfaction_responses.push({
      id: `SAT-${courseId}-${employeeId}`,
      courseId,
      employeeId,
      scores: {
        S1: Number(scores.S1 || 5),
        S2: Number(scores.S2 || 5),
        S3: Number(scores.S3 || 5),
        S4: Number(scores.S4 || 5),
        S5: Number(scores.S5 || 5)
      },
      comment: (comment || '').trim(),
      submittedAt: nowStr(),
      source: 'actual'
    });

    addAuditLog('만족도 조사 응답', `${emp.name} ${emp.rank}(${emp.dept}) — 「${course.title}」 만족도 제출`);
    saveDB(true);
    return { ok: true, message: '소중한 만족도 의견이 제출되어 결과보고서 통계에 즉시 반영되었습니다.' };
  }

  /* =========================================================================
   * AI 역량 진단 비즈니스 로직 (Section 5)
   * ========================================================================= */
  function submitAssessment(roundId, employeeId, answers) {
    const round = db.assessment_rounds.find((r) => r.id === roundId);
    const emp = getEmployeeById(employeeId);
    if (!round || !emp) return { ok: false, message: '진단 회차 정보를 찾을 수 없습니다.' };
    if (round.status !== 'open') return { ok: false, message: '현재 마감된 진단 회차입니다.' };

    const rec = createAssessmentRecord(roundId, employeeId, answers, nowStr());
    rec.source = 'actual'; // 시연용 가상데이터와 구분
    const idx = db.assessment_responses.findIndex((r) => r.roundId === roundId && r.employeeId === employeeId);
    if (idx >= 0) {
      db.assessment_responses[idx] = rec;
    } else {
      db.assessment_responses.push(rec);
    }

    addAuditLog('AI 역량 진단 제출', `${emp.name} ${emp.rank}(${emp.dept}) — ${round.title} 완료 (${rec.totalScore}점 / ${rec.grade})`);
    saveDB(true);
    return { ok: true, record: rec };
  }

  function createAssessmentRound(input) {
    const id = `RND-${Date.now()}`;
    const round = {
      id,
      title: input.title.trim(),
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      targetType: input.targetType || '전직원',
      status: 'open',
      createdAt: nowStr()
    };
    db.assessment_rounds.push(round);
    db.notices.unshift({
      id: `NTC-RND-${id}`,
      type: 'assessment',
      roundId: id,
      title: `[역량 진단] ${round.title} 실시 안내`,
      body: `실시 기간: ${round.periodStart} ~ ${round.periodEnd} · 대상: ${round.targetType}`,
      targetType: round.targetType,
      targetOrg: null,
      createdAt: nowStr(),
      readBy: []
    });
    addAuditLog('진단 회차 신규 개설', `「${round.title}」 개설 및 알림함 안내 발송`);
    saveDB(true);
    return round;
  }

  function toggleAssessmentRoundStatus(roundId) {
    const round = db.assessment_rounds.find((r) => r.id === roundId);
    if (!round) return;
    round.status = round.status === 'open' ? 'closed' : 'open';
    addAuditLog('진단 회차 상태 변경', `「${round.title}」 → ${round.status === 'open' ? '진행 중(열림)' : '마감'}`);
    saveDB(true);
  }

  /* =========================================================================
   * 담당자 지정·해제 & 독려 기록 & 명단 업로드 검증 (Section 6, 7)
   * ========================================================================= */
  function assignOrgManager(managerRecordId, newEmployeeId) {
    const rec = db.org_managers.find((m) => m.id === managerRecordId);
    if (!rec) return { ok: false, message: '단위 정보를 찾을 수 없습니다.' };
    if (!newEmployeeId) {
      rec.employeeId = null;
      rec.autoAssigned = false;
      rec.assignedAt = nowStr();
      addAuditLog('담당자 해제', `${rec.unitLabel} 담당자 지정 해제 (미지정 상태)`);
      saveDB(true);
      return { ok: true, message: `${rec.unitLabel} 담당자가 해제되었습니다.` };
    }
    const emp = getEmployeeById(newEmployeeId);
    if (!emp) return { ok: false, message: '직원을 찾을 수 없습니다.' };

    // 단위당 1명만 지정 (새로 지정하면 기존 담당자 자동 해제)
    const prevEmp = rec.employeeId ? getEmployeeById(rec.employeeId) : null;
    rec.employeeId = emp.id;
    rec.autoAssigned = false;
    rec.assignedAt = nowStr();

    addAuditLog(
      '조직 담당자 변경 지정',
      `${rec.unitLabel}: ${prevEmp ? prevEmp.name + ' 해제 → ' : ''}${emp.name} ${emp.rank} 신규 지정`
    );
    saveDB(true);
    return { ok: true, message: `${rec.unitLabel} 담당자가 ${emp.name} ${emp.rank}(으)로 변경되었습니다.` };
  }

  function recordReminder(targetCategory, targetCount, unitLabel, messagePreview) {
    const actor = getEmployeeById(session.employeeId);
    const roleMeta = ROLE_META[session.role];
    db.reminders.unshift({
      id: `RMD-${Date.now()}`,
      actorId: actor ? actor.id : '',
      actorName: actor ? `${actor.name} ${actor.rank}` : '담당자',
      actorRoleLabel: `${roleMeta ? roleMeta.short : ''} (${unitLabel})`,
      targetCategory,
      targetCount,
      unitLabel,
      messagePreview: messagePreview.slice(0, 80),
      createdAt: nowStr()
    });
    addAuditLog('미이수·미응답 독려 기록', `${unitLabel} — ${targetCategory} ${targetCount}명 독려 실행`);
    saveDB(true);
  }

  function markNoticeRead(noticeId, empId) {
    const n = db.notices.find((x) => x.id === noticeId);
    if (n && !n.readBy.includes(empId)) {
      n.readBy.push(empId);
      saveDB(true);
    }
  }

  function previewRosterUpload(rowsArray) {
    if (!rowsArray || rowsArray.length < 2) {
      return { ok: false, error: '데이터 행이 없는 빈 파일입니다.' };
    }
    const expectedCols = ['연번', '소속기관명', '실국명', '부서명(팀명)', '직급명', '이름'];
    const header = rowsArray[0].map((h) => String(h || '').trim());
    const missingCols = expectedCols.filter((col, idx) => header[idx] !== col);
    if (missingCols.length > 0) {
      return {
        ok: false,
        error: `컬럼 헤더 검증 실패! 표준 양식 6개 컬럼(${expectedCols.join(' / ')}) 순서와 일치해야 합니다. (현재 헤더: ${header.slice(0, 6).join(' / ')})`
      };
    }

    // (선택) 7번째 열부터 전체 · 간부 · AI리더 · 기타 — O 해당 / X 해당 없음 / 빈칸은 자동
    const FLAG_COL = { 전체: 'T', 간부: 'E', AI리더: 'L', 기타: 'O' };
    const flagCols = header.map((h, i) => [FLAG_COL[String(h || '').replace(/\s/g, '')], i]).filter((x) => x[0] && x[1] >= 6);
    const hasGroup = flagCols.length > 0;
    const validRanks = new Set(['과장', '서기관', '사무관', '주무관']);
    const existingByKey = new Map();
    db.employees.forEach((e) => {
      existingByKey.set(`${e.name}|${e.org}`, e);
    });

    const parsedItems = [];
    const errors = [];
    let newCount = 0;
    let updatedCount = 0;
    let unchangedCount = 0;

    for (let r = 1; r < rowsArray.length; r++) {
      const row = rowsArray[r];
      if (!row || row.every((cell) => !String(cell || '').trim())) continue;
      const [seqStr, org, rawBureauInput, dept, rank, name] = row.map((c) => String(c ?? '').trim());
      const rowNum = r + 1;

      if (!org || !dept || !rank || !name) {
        errors.push({ rowNum, reason: '필수 값(소속기관·부서·직급·이름) 누락', raw: row.slice(0, 6) });
        continue;
      }
      if (!validRanks.has(rank)) {
        errors.push({ rowNum, reason: `허용되지 않는 직급명('${rank}') — 과장/서기관/사무관/주무관 중 입력`, raw: row.slice(0, 6) });
        continue;
      }

      const group = {}; let badFlag = '';
      flagCols.forEach(([k, i]) => {
        const v = String(row[i] ?? '').trim().toUpperCase();
        if (!v) group[k] = null;
        else if (['O', '○', 'Y', '1', 'V', '✓', '해당'].includes(v)) group[k] = true;
        else if (['X', '×', 'N', '0', '-', '해당없음'].includes(v)) group[k] = false;
        else badFlag = v;
      });
      if (badFlag) {
        errors.push({ rowNum, reason: `전체 · 간부 · AI리더 · 기타는 O 또는 X로 입력 ('${badFlag}')`, raw: row.slice(0, 10) });
        continue;
      }

      const rawBureau = !rawBureauInput || rawBureauInput === '-' ? '-' : rawBureauInput;
      const bureau = rawBureau === '-' ? '(기관 직속)' : rawBureau;
      const match = existingByKey.get(`${name}|${org}`);

      let changeType = '신규';
      if (match) {
        if (match.bureau !== bureau || match.dept !== dept || match.rank !== rank) {
          changeType = '변경';
          updatedCount++;
        } else {
          changeType = '동일';
          unchangedCount++;
        }
      } else {
        newCount++;
      }

      parsedItems.push({
        rowNum,
        seq: Number(seqStr) || parsedItems.length + 1,
        org,
        rawBureau,
        bureau,
        dept,
        rank,
        name,
        changeType,
        group,
        matchedId: match ? match.id : null
      });
    }

    return {
      ok: true,
      totalRows: parsedItems.length + errors.length,
      validCount: parsedItems.length,
      newCount,
      updatedCount,
      unchangedCount,
      errorCount: errors.length,
      errors,
      items: parsedItems,
      hasGroup
    };
  }

  function rebuildOrgsFromEmployees() {
    const orgMap = new Map();
    db.employees.forEach((emp) => {
      if (!orgMap.has(emp.org)) orgMap.set(emp.org, new Map());
      const bMap = orgMap.get(emp.org);
      if (!bMap.has(emp.bureau)) bMap.set(emp.bureau, new Set());
      bMap.get(emp.bureau).add(emp.dept);
    });
    const nextOrgs = [];
    orgMap.forEach((bMap, orgName) => {
      const bureaus = [];
      bMap.forEach((dSet, bName) => bureaus.push({ name: bName, depts: Array.from(dSet) }));
      nextOrgs.push({ name: orgName, bureaus });
    });
    db.orgs = nextOrgs;
  }

  // 교육생(직원) 1명 등록 — AI 업무비서 「교육생 등록」에서 사용 (실국은 같은 부서의 기존 직원에서 자동 보완)
  function addEmployee(info = {}) {
    const name = String(info.name || '').trim();
    const dept = String(info.dept || '').trim();
    const rank = String(info.rank || '').trim() || '주무관';
    if (!/^[가-힣A-Za-z]{2,10}$/.test(name)) return { ok: false, message: '이름을 확인해 주세요. (한글·영문 2~10자)' };
    if (!dept) return { ok: false, message: '부서(팀)를 입력해 주세요.' };
    const dup = db.employees.find((e) => e.name === name && e.dept === dept);
    if (dup) return { ok: false, message: `${name}님은 이미 ${dept}에 등록되어 있습니다.`, employee: dup };
    const ref = db.employees.find((e) => e.dept === dept && (!info.bureau || e.bureau === info.bureau));
    const bureau = String(info.bureau || '').trim() || (ref ? ref.bureau : '(기관 직속)');
    const emp = {
      id: '',
      seq: db.employees.reduce((m, e) => Math.max(m, e.seq || 0), 0) + 1,
      org: info.org || (ref ? ref.org : (db.employees[0] ? db.employees[0].org : '')),
      rawBureau: ref && ref.bureau === bureau ? ref.rawBureau : (bureau === '(기관 직속)' ? '-' : bureau),
      bureau,
      dept,
      rank,
      name,
      is_sample: true
    };
    emp.id = `EMP-${String(emp.seq).padStart(4, '0')}`;
    while (db.employees.some((e) => e.id === emp.id)) emp.id += 'A';
    db.employees.push(emp);
    rebuildOrgsFromEmployees();
    addAuditLog('교육생 등록', `${name} ${rank}(${bureau} ${dept}) — AI 업무비서`);
    saveDB(true);
    return { ok: true, employee: emp, message: `${name} ${rank}(${dept})을 교육생 명단에 등록했습니다.` };
  }

  function applyRosterUpload(preview, mode) {
    if (!preview || !preview.ok) return { ok: false, message: '유효한 미리보기 결과가 없습니다.' };

    const assigned = []; // [직원 id, 구분별 해당 여부]
    if (mode === 'replace') {
      db.employees = preview.items.map((it, idx) => ({
        id: it.matchedId || `EMP-U${String(idx + 1).padStart(4, '0')}`,
        seq: idx + 1,
        org: it.org,
        rawBureau: it.rawBureau,
        bureau: it.bureau,
        dept: it.dept,
        rank: it.rank,
        name: it.name,
        is_sample: true
      }));
      preview.items.forEach((it, idx) => assigned.push([db.employees[idx].id, it.group]));
      // 현재 세션 사용자가 목록에 없으면 첫 직원으로 안전 보정
      if (!db.employees.some((e) => e.id === session.employeeId) && db.employees[0]) {
        session.employeeId = db.employees[0].id;
      }
      rebuildOrgsFromEmployees();
      addAuditLog('명단 엑셀 전체 교체', `총 ${db.employees.length}명으로 전체 명단 교체 적용`);
    } else {
      // merge: 추가·갱신
      let maxSeq = db.employees.reduce((m, e) => Math.max(m, e.seq || 0), 0);
      preview.items.forEach((it) => {
        if (it.matchedId) {
          const target = getEmployeeById(it.matchedId);
          if (target) {
            target.rawBureau = it.rawBureau;
            target.bureau = it.bureau;
            target.dept = it.dept;
            target.rank = it.rank;
            assigned.push([target.id, it.group]);
          }
        } else {
          maxSeq++;
          assigned.push([`EMP-${String(maxSeq).padStart(4, '0')}`, it.group]);
          db.employees.push({
            id: `EMP-${String(maxSeq).padStart(4, '0')}`,
            seq: maxSeq,
            org: it.org,
            rawBureau: it.rawBureau,
            bureau: it.bureau,
            dept: it.dept,
            rank: it.rank,
            name: it.name,
            is_sample: true
          });
        }
      });
      rebuildOrgsFromEmployees();
      addAuditLog('명단 엑셀 추가·갱신', `신규 ${preview.newCount}명 추가, 변경 ${preview.updatedCount}명 갱신 (총 ${db.employees.length}명)`);
    }

    if (preview.hasGroup && window.AI360Req) window.AI360Req.setMembers(assigned);
    saveDB(false);
    saveSession(true);
    return { ok: true, total: db.employees.length };
  }

  init();

  // 전체 기관 통계 (기관장 1페이지 보고서·AI 보고 비서 공용)
  function getWholeStats() {
    return computeUnitAnalytics({});
  }

  window.AI360Store = {
    ROLE_META,
    saveDB,
    nowStr,
    addAuditLog,
    getWholeStats,
    subscribe,
    getDB,
    getSession,
    resetDatabase,
    getEmployeeById,
    switchRole,
    setViewMode,
    setActiveMenu,
    getNavSnapshot,
    restoreNavSnapshot,
    getManagerUnitForEmployee,
    filterEmployeesByScope,
    getActiveRound,
    getLatestAssessmentForEmployee,
    computeUnitAnalytics,
    getEmployeeProfileSummary,
    getCourseSummary,
    getCourseNextTodo,
    statusLabel,
    registerCourse,
    sendCourseNotice,
    updateCourseStatus,
    updateCourse,
    autoAdvanceStatuses,
    updateCourseAllowWalkIn,
    savePlanDoc,
    saveReportDoc,
    enrollCourse,
    cancelEnrollment,
    deleteCourse,
    checkInAttendanceQR,
    manualCompleteAttendance,
    submitSatisfaction,
    submitAssessment,
    createAssessmentRound,
    toggleAssessmentRoundStatus,
    assignOrgManager,
    recordReminder,
    markNoticeRead,
    previewRosterUpload,
    applyRosterUpload,
    addEmployee
  };
})();

