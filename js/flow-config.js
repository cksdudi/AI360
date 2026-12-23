/**
 * AI 360 — 업무 흐름 설정 (단계·메뉴·화면 이름은 이 파일 한 곳에서만 정의)
 *
 *  교육 1건 필수 4단계 : ① 교육 만들기 → ② 신청받기 → ③ 교육 당일 → ④ 마무리
 *  연간 업무           : 역량진단 (교육 1건의 단계가 아니므로 흐름에서 분리)
 *  분석 · 보고         : 현황보고 · AI 분석가 (필요할 때 여는 메뉴)
 *
 *  - 단계를 바꾸려면 STEPS 만 고치면 메뉴·흐름바·홈 화면·비서가 함께 바뀝니다.
 *  - 예전 메뉴 번호(LEGACY)는 새 화면으로 자동 연결되므로 기존 링크·비서 버튼이 그대로 동작합니다.
 */
(function () {
  'use strict';

  // 교육 1건의 필수 4단계 (id 는 내부 라우팅 키)
  const STEPS = [
    { no: 1, id: 'edu-plan', key: 'create', label: '교육 만들기', short: '교육 만들기', icon: '🗒️',
      desc: '교육명 · 일자 · 강사를 정하고 교육등록 → 목록에서 교육명을 눌러 계획서 초안 · 안내발송',
      statuses: [], ai: 'AI 계획서 · 강사 추천' },
    { no: 2, id: 'edu-demand', key: 'apply', label: '신청받기', short: '신청받기', icon: '📝',
      desc: '안내 발송 한 번 → 신청 현황이 실시간으로 쌓입니다',
      statuses: ['등록', '안내', '신청 중', '신청 마감'], ai: 'QR 신청 · 자동 안내' },
    { no: 3, id: 'edu-attend', key: 'day', label: '교육 당일', short: '교육 당일', icon: '📍',
      desc: '출석 QR 하나로 출석 인증 · 교육이 끝나면 같은 QR로 만족도까지',
      statuses: ['교육 당일(출석 인증)'], ai: 'QR 출석 · 수료 자동' },
    { no: 4, id: 'edu-report', key: 'wrap', label: '마무리', short: '마무리', icon: '✅',
      desc: '결과보고서 확정 한 번으로 수료 · e사람 반영 · 수료자 안내까지',
      statuses: ['만족도 조사', '결과보고 완료'], ai: 'AI 결과보고서 · e사람 자동' }
  ];

  // 관리자(총괄) 사이드 메뉴
  const ADMIN_MENUS = [
    { id: 'admin-home', icon: '🏠', label: '홈 · 오늘 할 일' },
    { id: 'admin-work', icon: '🎓', label: '교육 진행 (4단계)' },
    { id: 'admin-analysis', icon: '📊', label: '분석 · 보고' },
    { id: 'admin-annual', icon: '🧭', label: '연간 업무 (역량진단)' },
    { id: 'admin-settings', icon: '⚙️', label: '설정 · 목록' }
  ];

  const PERSONAL_MENUS = [
    { id: 'student-dashboard', icon: '🏠', label: '나의 홈' },
    { id: 'student-courses', icon: '📚', label: '교육 안내 · 신청' },
    { id: 'student-qr', icon: '📱', label: 'QR 출석 · 만족도' },
    { id: 'student-ai-coach', icon: '🤖', label: 'AI 학습 코치' }
  ];

  const MANAGER_MENUS = [
    { id: 'mgr-overview', icon: '📊', label: '우리 단위 현황 · 독려' }
  ];

  // 사이드 메뉴에 직접 나오지 않는 하위 화면 → 소속 메뉴(강조 표시용)
  const PARENT = {
    'student-assessment': 'student-dashboard',
    'student-materials': 'student-dashboard',
    'student-growth': 'student-dashboard',
    'student-skill': 'student-dashboard',
    'student-cases': 'student-dashboard',
    'mgr-ax': 'mgr-overview',
    'mgr-members': 'mgr-overview',
    'mgr-reminders': 'mgr-overview'
  };

  // 예전 메뉴 번호 → [새 메뉴, 추가 상태]
  const LEGACY = {
    'admin-dashboard': ['admin-home', {}],
    'admin-assistant': ['admin-home', { openAssistant: true }],
    'admin-edu-status': ['admin-analysis', { analysisTab: 'edu' }],
    'admin-ai-report': ['admin-analysis', { analysisTab: 'edu', scrollAna: true }],
    'perf-annual': ['admin-analysis', { analysisTab: 'report' }],
    'admin-analytics': ['admin-analysis', { analysisTab: 'perf' }],
    'admin-required': ['admin-analysis', { analysisTab: 'req' }],
    'admin-heatmap': ['admin-analysis', { analysisTab: 'heat' }],
    'admin-ax': ['admin-analysis', { analysisTab: 'ax' }],
    'admin-trust': ['admin-analysis', { analysisTab: 'trust' }],
    'admin-share': ['admin-settings', { settingsTab: 'share' }],
    'admin-comp-status': ['admin-annual', { annualTab: 'coach' }],
    'admin-assessments': ['admin-annual', { annualTab: 'round' }],
    'admin-instructors': ['admin-work', { workStep: 'edu-plan', insMore: true }],
    'edu-plan': ['admin-work', { workStep: 'edu-plan' }],
    'edu-demand': ['admin-work', { workStep: 'edu-demand' }],
    'edu-attend': ['admin-work', { workStep: 'edu-attend' }],
    'edu-satisfaction': ['admin-work', { workStep: 'edu-report', evidence: '', wsTab: 'satisfaction' }],
    'edu-report': ['admin-work', { workStep: 'edu-report', evidence: '' }],
    'edu-materials': ['admin-work', { workStep: 'edu-demand', wsTab: 'materials' }],
    'admin-esaram': ['admin-settings', { settingsTab: 'esaram' }],
    'admin-roster': ['admin-settings', { settingsTab: 'roster' }],
    'list-courses': ['admin-settings', { settingsTab: 'courses' }],
    'list-completions': ['admin-settings', { settingsTab: 'completions' }],
    'admin-ai-settings': ['admin-settings', { settingsTab: 'ai' }],
    'admin-managers': ['admin-settings', { settingsTab: 'managers' }]
  };

  // 교육 상태 표시 이름 (업무 흐름 단어로 통일)
  const STATUS_LABEL = {
    '등록': '신청 중', '안내': '신청 중', '신청 중': '신청 중', '신청 마감': '신청 중',
    '교육 당일(출석 인증)': '교육 당일', '만족도 조사': '마무리 중', '결과보고 완료': '완료'
  };

  // 날짜에 따른 상태 자동 전환 (신청 중 → 교육 당일 → 마무리 중). 끄려면 false
  const AUTO_STATUS = true;

  // 주 메뉴를 직접 눌렀을 때는 마지막에 보던 탭이 아니라 항상 그 메뉴의 첫 화면을 엶
  const FIRST = {
    'admin-work': { workStep: 'edu-plan' },
    'admin-analysis': { analysisTab: 'edu' },
    'admin-annual': { annualTab: 'round' },
    'admin-settings': { settingsTab: 'roster' }
  };
  const firstPatch = (menuId) => (FIRST[menuId] ? Object.assign({}, FIRST[menuId]) : null);

  function resolve(menuId, patch) {
    const hit = LEGACY[menuId];
    if (!hit) return { menu: menuId, patch: patch || null };
    return { menu: hit[0], patch: Object.assign({}, hit[1], patch || {}) };
  }

  function stepOfStatus(status) {
    const s = STEPS.find((x) => x.statuses.includes(status));
    return s ? s.id : STEPS[1].id;
  }

  window.AI360Flow = {
    STEPS, ADMIN_MENUS, PERSONAL_MENUS, MANAGER_MENUS, PARENT, LEGACY, STATUS_LABEL, AUTO_STATUS,
    resolve, firstPatch, stepOfStatus,
    stepById: (id) => STEPS.find((s) => s.id === id) || null,
    stepIndex: (id) => STEPS.findIndex((s) => s.id === id),
    parentOf: (id) => PARENT[id] || id
  };
})();
