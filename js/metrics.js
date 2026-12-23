/**
 * AI 360 — 지표 기준 · 데이터 신뢰성 계층 (로드맵 3단계)
 *
 *  - DEFS       : 모든 성과지표의 산식 · 분모 · 분자 · 기준일 · 예외처리를 한 곳에서 정의
 *  - compute()  : 위 정의대로 값과 함께 분모·분자를 돌려줌 (AX 성과 · 범정부 표준 데이터가 같은 함수를 사용)
 *  - effect()   : 같은 사람의 교육 전후 점수를, 출발점이 비슷한 비교집단과 견준 차이 + 95% 신뢰구간
 *  - quality()  : 중복 · 누락 · 불성실 응답 등 데이터 점검
 *  - 출처 구분  : 화면에서 입력된 기록은 source:'actual', 그 외(시연용 생성 데이터)는 가상으로 분류
 */
(function () {
  'use strict';

  const Store = window.AI360Store;
  const { ASSESSMENT_ITEMS, getGradeInfo, isEmployeeEligibleForCourse } = window.AI360Seed;
  const { createPRNG } = window.AI360Utils;
  const DB = () => Store.getDB();
  const r1 = (x) => Math.round(x * 10) / 10;
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const variance = (a) => { if (a.length < 2) return 0; const m = mean(a); return a.reduce((x, y) => x + (y - m) * (y - m), 0) / (a.length - 1); };
  const VERSION = '1.2'; // 1.2: 필수교육 이수율을 교육대상 구분(전체 · 간부 · AI리더 · 기타)별 기준으로 변경

  /* ---------------- 1. 집계 기준 설정 ---------------- */
  const DEFAULTS = {
    rateBasis: 'all',   // 수료율 분모: all = 전체 신청 / ended = 교육이 끝난 과정의 신청만
    minGroup: 5,        // 소규모 집단 비공개 기준 (이 인원 미만은 점수 미표시)
    source: 'all'       // all = 가상 포함 / actual = 화면 입력분만
  };
  const config = () => Object.assign({}, DEFAULTS, DB().metricConfig || {});
  function saveConfig(patch) {
    if (!DB().groupConfig) { const g = window.AI360Req.config(); DB().groupConfig = { v: 2, need: g.need, exeRanks: g.exeRanks, members: g.members }; } // 이전 판 필수교육 기준 승계
    const next = Object.assign(config(), patch);
    delete next.reqRule; // 이전 판 설정 — 이제 구분별 기준(AI360Req)으로 관리
    next.rateBasis = next.rateBasis === 'ended' ? 'ended' : 'all';
    next.source = next.source === 'actual' ? 'actual' : 'all';
    next.minGroup = Math.max(3, Math.min(30, Math.round(Number(next.minGroup)) || 5));
    DB().metricConfig = next;
    Store.addAuditLog('지표 집계 기준 변경', `수료율 분모 ${next.rateBasis === 'ended' ? '종료 과정' : '전체 신청'} · 비공개 기준 ${next.minGroup}명`);
    Store.saveDB(true);
  }

  const isActual = (rec) => !!rec && rec.source === 'actual';
  const pick = (list, source) => ((source || config().source) === 'actual' ? (list || []).filter(isActual) : (list || []));
  // 자료 성격: sample(전부 가상) · mixed(섞임) · actual(전부 화면 입력) · none
  function nature(list) {
    const n = (list || []).length; if (!n) return 'none';
    const a = list.filter(isActual).length;
    return a === 0 ? 'sample' : a === n ? 'actual' : 'mixed';
  }
  const NATURE_LABEL = { sample: '가상데이터', mixed: '가상 + 화면 입력 혼합', actual: '화면 입력 데이터', none: '데이터 없음' };

  /* ---------------- 2. 지표 정의 ---------------- */
  const reqText = () => `본인이 해당하는 구분의 필수교육을 기준만큼 수료한 직원 수 (${window.AI360Req.ruleLabel()})`;
  const reqDen = '들어야 할 필수교육이 있는 직원 수';
  const DEFS = [
    { id: 'M01', group: '교육 투입', name: '교육 참여율', unit: '%', num: '1개 과정 이상 신청한 직원 수', den: '전체 직원 수', basis: '조회 시점 명단', except: '취소한 신청은 제외, 같은 사람의 여러 신청은 1명' },
    { id: 'M02', group: '교육 투입', name: '1인당 교육시간', unit: '시간', num: '수료 인정시간 합계', den: '전체 직원 수', basis: '수료 처리일', except: '같은 과정 중복 수료는 1건만 인정' },
    { id: 'M03', group: '교육 투입', name: '신청 대비 수료율', unit: '%', num: '수료 건수', den: () => (config().rateBasis === 'ended' ? '교육이 끝난 과정의 신청 건수' : '전체 신청 건수 (진행 전 과정 포함)'), basis: '수료 처리일', except: '취소 제외 · 현장 신청 포함 · 같은 사람의 같은 과정은 1건' },
    { id: 'M04', group: '교육 투입', name: '필수교육 이수율', unit: '%', num: reqText, den: reqDen, basis: '수료 처리일', except: '해당하지 않는 구분의 필수교육은 세지 않음 · 여러 구분에 해당하면 가장 높은 기준 적용 · 같은 교육의 1기·2기는 1개로 인정' },
    { id: 'M05', group: '역량 향상', name: '진단 응답률', unit: '%', num: '현 회차 응답 직원 수', den: '전체 직원 수', basis: '진행 중 회차(없으면 최근 회차)', except: '재제출은 마지막 응답 1건' },
    { id: 'M06', group: '역량 향상', name: '평균 역량 점수', unit: '점', num: '개인별 최근 진단 점수 합계', den: '진단 경험이 있는 직원 수', basis: '개인별 최근 회차', except: '미진단자는 평균에서 제외(0점 처리 안 함) · 자기평가 점수' },
    { id: 'M07', group: '역량 향상', name: '교육 전후 역량 변화', unit: '점', num: '수료자의 (교육 후 − 교육 전) 점수 합계', den: '두 회차 모두 응답한 기간 내 수료자 수', basis: '최근 2개 회차', except: '같은 사람 · 같은 문항만 비교, 두 회차 사이에 수료한 교육만 인정' },
    { id: 'M08', group: 'AI 활용', name: 'AI 상시 활용률', unit: '%', num: '업무에 AI를 주 3일 이상 쓴다고 답한 직원 수', den: '활용 체크 응답자 수', basis: '개인별 최근 월 응답', except: '월 1인 1회' },
    { id: 'M09', group: '업무 혁신', name: 'AI 적용 업무과제', unit: '건', num: '담당자가 확인한 AI 활용사례 건수', den: null, basis: '확인일', except: '제출만 된 사례는 제외(별도 표시)' },
    { id: 'M10', group: '업무 생산성', name: '월 절감시간', unit: '시간', num: '확인된 사례의 (기존 − AI 적용 후 소요분) × 월 처리건수', den: null, basis: '확인일', except: '본인 입력값 기준 추정 · 늘어난 경우는 0으로 처리' },
    { id: 'M11', group: '성과 확산', name: '공유사례 활용', unit: '건', num: '다른 직원이 「나도 써봤어요」를 누른 횟수', den: null, basis: '누른 날', except: '사례별 1인 1회 · 본인 사례 제외' },
    { id: 'M12', group: '조직 변화', name: 'AI 활용문화', unit: '점', num: '부서의 AI 활용 장려 문항(5점) 합계', den: '활용 체크 응답자 수', basis: '개인별 최근 월 응답', except: '월 1인 1회' },
    { id: 'M13', group: '조직 변화', name: '교육 만족도', unit: '점', num: '만족도 5문항 평균의 합계', den: '만족도 응답 건수', basis: '응답일', except: '수료자만 응답 · 과정별 1인 1회' }
  ];
  const txt = (v) => (typeof v === 'function' ? v() : v);
  const def = (id) => DEFS.find((d) => d.id === id);

  /* ---------------- 3. 지표 계산 ---------------- */
  const ENDED = ['만족도 조사', '결과보고 완료'];
  function uniqBy(list, key) { const s = new Set(); return list.filter((x) => { const k = key(x); if (s.has(k)) return false; s.add(k); return true; }); }
  const caseSavedHours = (c) => (Math.max(0, Number(c.beforeMin) - Number(c.afterMin)) * Math.max(0, Number(c.perMonth))) / 60;

  // 여러 조직을 한꺼번에 계산할 때 재사용하는 색인
  function index(source) {
    const d = DB();
    const src = source || config().source;
    const latest = {}; const order = {};
    d.assessment_rounds.forEach((r, i) => { order[r.id] = i; });
    pick(d.assessment_responses, src).forEach((r) => { const p = latest[r.employeeId]; if (!p || (order[r.roundId] ?? -1) >= (order[p.roundId] ?? -1)) latest[r.employeeId] = r; });
    const pulse = {};
    pick(d.pulses, src).forEach((p) => { const q = pulse[p.employeeId]; if (!q || p.month >= q.month) pulse[p.employeeId] = p; });
    const courses = {}; d.courses.forEach((c) => { courses[c.id] = c; });
    return {
      src, latest, pulse, courses,
      enr: uniqBy(pick(d.enrollments, src).filter((e) => e.status === 'active'), (e) => e.courseId + '|' + e.employeeId),
      comp: uniqBy(pick(d.completions, src), (e) => e.courseId + '|' + e.employeeId),
      sat: pick(d.satisfaction_responses, src),
      cases: pick(d.ax_cases, src), uses: pick(d.case_uses, src),
      eff: effectPairs(src)
    };
  }

  function compute(scope, opt) {
    const o = opt || {};
    const d = DB(); const cfg = config();
    const ix = o.index || index(o.source);
    const emps = o.emps || Store.filterEmployeesByScope(scope || {});
    const ids = new Set(emps.map((e) => e.id));
    const has = (x) => ids.has(x.employeeId);
    const n = emps.length;
    const pct = (a, b) => ({ value: b ? r1((a / b) * 100) : null, num: a, den: b });
    const avg = (sum, b, k) => ({ value: b ? Math.round((sum / b) * (k || 10)) / (k || 10) : null, num: r1(sum), den: b });
    const enr = ix.enr.filter(has); const comp = ix.comp.filter(has);
    const out = {};
    out.M01 = pct(new Set(enr.map((e) => e.employeeId)).size, n);
    out.M02 = avg(comp.reduce((a, c) => a + Number(c.hours || 0), 0), n);
    if (cfg.rateBasis === 'ended') {
      const end = (x) => ix.courses[x.courseId] && ENDED.includes(ix.courses[x.courseId].status);
      out.M03 = pct(comp.filter(end).length, enr.filter(end).length);
    } else out.M03 = pct(comp.length, enr.length);
    out.M04 = requiredStat(emps, comp);
    const round = Store.getActiveRound();
    const resp = new Set(pick(d.assessment_responses, ix.src).filter((r) => round && r.roundId === round.id && ids.has(r.employeeId)).map((r) => r.employeeId));
    out.M05 = pct(resp.size, n);
    const as = emps.map((e) => ix.latest[e.id]).filter(Boolean);
    out.M06 = avg(as.reduce((a, r) => a + r.totalScore, 0), as.length);
    const tr = ix.eff ? ix.eff.pairs.filter((p) => p.n > 0 && ids.has(p.id)) : [];
    out.M07 = avg(tr.reduce((a, p) => a + p.delta, 0), tr.length);
    const cp = ix.eff ? ix.eff.pairs.filter((p) => p.n === 0 && ids.has(p.id)) : [];
    const pu = emps.map((e) => ix.pulse[e.id]).filter(Boolean);
    out.M08 = pct(pu.filter((p) => p.freq >= 3).length, pu.length);
    const cs = ix.cases.filter(has); const ok = cs.filter((c) => c.status === '확인');
    out.M09 = { value: ok.length, num: ok.length, den: null, pending: cs.length - ok.length };
    const saved = ok.reduce((a, c) => a + caseSavedHours(c), 0);
    out.M10 = { value: r1(saved), num: r1(saved), den: null };
    const mine = new Set(cs.map((c) => c.id));
    const us = ix.uses.filter((u) => mine.has(u.caseId)).length;
    out.M11 = { value: us, num: us, den: null };
    out.M12 = avg(pu.reduce((a, p) => a + p.culture, 0), pu.length, 100);
    const st = ix.sat.filter(has);
    out.M13 = avg(st.reduce((a, s) => a + (s.scores.S1 + s.scores.S2 + s.scores.S3 + s.scores.S4 + s.scores.S5) / 5, 0), st.length, 100);
    const domains = ASSESSMENT_ITEMS.map((it) => ({ id: it.id, domain: it.domain, n: as.length, score: as.length ? r1(as.reduce((a, r) => a + Number(r.domainScores[it.id] || 0), 0) / as.length) : null }));
    const grades = { 선도: 0, 심화: 0, 활용: 0, 기초: 0, 입문: 0 };
    as.forEach((r) => { grades[r.grade] = (grades[r.grade] || 0) + 1; });
    return { headcount: n, compare: cp.length >= cfg.minGroup ? r1(mean(cp.map((p) => p.delta))) : null, metrics: out, domains, grades, assessed: as.length };
  }

  // 필수교육 이수율 — 교육대상 구분별 기준은 js/required.js(AI360Req)에서 관리
  const Req = window.AI360Req;
  function requiredStat(emps, comp) { const r = Req.stat(emps, comp); return { value: r.value, num: r.num, den: r.den }; }
  function requiredDone(emp) { return Req.status(emp).ok; }

  /* ---------------- 4. 교육 전후 비교 (비교집단 · 신뢰구간) ---------------- */
  function effectPairs(source) {
    const d = DB();
    const res = pick(d.assessment_responses, source);
    const by = {};
    res.forEach((r) => { (by[r.roundId] = by[r.roundId] || {})[r.employeeId] = r; });
    const rounds = d.assessment_rounds.filter((r) => by[r.id]);
    let pre = null; let post = null;
    for (let i = rounds.length - 1; i > 0 && !post; i--) {
      if (Object.keys(by[rounds[i].id]).some((id) => by[rounds[i - 1].id][id])) { post = rounds[i]; pre = rounds[i - 1]; }
    }
    if (!post) return null;
    const emp = {}; d.employees.forEach((e) => { emp[e.id] = e; });
    const comp = {}; pick(d.completions, source).forEach((c) => { (comp[c.employeeId] = comp[c.employeeId] || []).push(c); });
    const pairs = [];
    Object.keys(by[post.id]).forEach((id) => {
      const a = by[pre.id][id]; const b = by[post.id][id];
      if (!a || !emp[id]) return;
      const cs = (comp[id] || []).filter((c) => (c.completedAt || '') > (a.submittedAt || '') && (c.completedAt || '') <= (b.submittedAt || '9999'));
      pairs.push({ id, rank: emp[id].rank, pre: a.totalScore, post: b.totalScore, delta: b.totalScore - a.totalScore, n: new Set(cs.map((c) => c.courseId)).size, a, b, sample: !(isActual(a) && isActual(b)) });
    });
    return { pre, post, pairs, preN: Object.keys(by[pre.id]).length };
  }

  const band = (s) => (s < 40 ? 0 : s < 60 ? 1 : s < 75 ? 2 : 3);
  function effect(source) {
    const E = effectPairs(source);
    if (!E || !E.pairs.length) return null;
    const T = E.pairs.filter((p) => p.n > 0); const C = E.pairs.filter((p) => p.n === 0);
    const row = (label, a) => ({ label, n: a.length, before: r1(mean(a.map((p) => p.pre))), after: r1(mean(a.map((p) => p.post))), delta: r1(mean(a.map((p) => p.delta))) });
    const rows = [row('2과정 이상 수료군', T.filter((p) => p.n >= 2)), row('1과정 수료군', T.filter((p) => p.n === 1)), row('비교집단 (기간 내 수료 없음)', C)];
    // 출발점(교육 전 점수대) × 직급군이 같은 사람끼리 비교, 수료군 인원으로 가중평균
    const st = {};
    E.pairs.forEach((p) => { const k = band(p.pre) + '|' + (/과장|서기관/.test(p.rank) ? 'L' : 'S'); (st[k] = st[k] || { t: [], c: [] })[p.n ? 't' : 'c'].push(p.delta); });
    let w = 0; let sum = 0; let v = 0;
    Object.values(st).forEach((s) => {
      if (s.t.length < 2 || s.c.length < 2) return;
      const n = s.t.length; w += n; sum += n * (mean(s.t) - mean(s.c));
      v += n * n * (variance(s.t) / n + variance(s.c) / s.c.length);
    });
    const adj = w ? sum / w : null; const se = w ? Math.sqrt(v) / w : null;
    const lo = w ? adj - 1.96 * se : null; const hi = w ? adj + 1.96 * se : null;
    const domains = ASSESSMENT_ITEMS.map((it) => {
      const f = (a) => (a.length ? r1(mean(a.map((p) => (p.b.domainScores[it.id] || 0) - (p.a.domainScores[it.id] || 0)))) : null);
      return { id: it.id, domain: it.domain, t: f(T), c: f(C) };
    });
    const sampleN = E.pairs.filter((p) => p.sample).length;
    let verdict;
    if (sampleN) verdict = { lv: 'sample', t: '효과 판단에 쓸 수 없음 — 가상데이터 포함', d: '시연용 데이터는 규칙으로 만든 값이며, 기본 설정은 수료자의 점수가 더 오르게 되어 있습니다. 화면 확인용일 뿐 정책 성과 근거로 인용할 수 없습니다.' };
    else if (T.length < 30 || C.length < 30) verdict = { lv: 'small', t: '표본 부족 — 판단 보류', d: `수료군과 비교집단이 각각 30명 이상 필요합니다(현재 ${T.length}명 · ${C.length}명).` };
    else if (!w || (lo <= 0 && hi >= 0)) verdict = { lv: 'none', t: '차이가 확인되지 않음', d: '95% 신뢰구간에 0이 포함되거나 비교할 수 있는 조건의 직원이 부족합니다.' };
    else if (hi < 0) verdict = { lv: 'none', t: '수료군의 상승폭이 더 작음', d: '교육 내용과 대상 선정을 점검하세요.' };
    else verdict = { lv: 'diff', t: '수료군의 상승폭이 더 큼 (관측된 차이)', d: '스스로 교육을 신청한 직원의 의욕 차이는 보정되지 않으므로, 교육이 원인이라고 단정할 수는 없습니다.' };
    return {
      pre: E.pre, post: E.post, rows, domains, verdict, sampleN, pairN: E.pairs.length,
      trainedN: T.length, compareN: C.length, matchedN: w,
      naive: T.length && C.length ? r1(mean(T.map((p) => p.delta)) - mean(C.map((p) => p.delta))) : null,
      adj: adj === null ? null : r1(adj), lo: lo === null ? null : r1(lo), hi: hi === null ? null : r1(hi),
      followRate: E.preN ? r1((E.pairs.length / E.preN) * 100) : null
    };
  }

  /* ---------------- 5. 데이터 점검 ---------------- */
  function quality() {
    const d = DB();
    const emp = new Set(d.employees.map((e) => e.id)); const crs = {}; d.courses.forEach((c) => { crs[c.id] = c; });
    const key = (x) => x.courseId + '|' + x.employeeId;
    const dup = (list, k) => list.length - new Set(list.map(k)).size;
    const att = new Set(d.attendances.map(key)); const comp = new Set(d.completions.map(key));
    const rd = {}; d.assessment_rounds.forEach((r) => { rd[r.id] = r; });
    const same = d.assessment_responses.filter((r) => new Set(Object.values(r.answers || {})).size === 1);
    const out = d.assessment_responses.filter((r) => { const x = rd[r.roundId]; const t = (r.submittedAt || '').slice(0, 10); return x && t && (t < x.periodStart || t > x.periodEnd); });
    const orphan = ['enrollments', 'completions', 'attendances', 'satisfaction_responses', 'assessment_responses'].reduce((a, k) => a + d[k].filter((x) => !emp.has(x.employeeId)).length, 0);
    const C = (id, name, n, total, why, fix) => ({ id, name, n, total, why, fix, lv: n === 0 ? 'ok' : n / Math.max(1, total) > 0.05 ? 'bad' : 'warn' });
    return [
      C('dupId', '교육 번호 중복', dup(d.courses, (c) => c.id), d.courses.length, '서로 다른 교육의 신청·수료가 섞임', '중복된 교육을 삭제하고 다시 등록'),
      C('dupEnr', '중복 신청', dup(d.enrollments.filter((e) => e.status === 'active'), key), d.enrollments.length, '수료율의 분모가 부풀려짐', '집계에서는 자동으로 1건만 인정'),
      C('dupComp', '중복 수료', dup(d.completions, key), d.completions.length, '수료 건수 · 이수시간이 부풀려짐', '집계에서는 자동으로 1건만 인정'),
      C('noAtt', '출석 기록 없는 수료', d.completions.filter((c) => !att.has(key(c))).length, d.completions.length, '수료 근거를 증명할 수 없음', '출석 확인 후 수동 수료 사유 기록'),
      C('hours', '인정시간 불일치', d.completions.filter((c) => crs[c.courseId] && Number(c.hours) !== Number(crs[c.courseId].hours)).length, d.completions.length, '상시학습 시간이 과정 시간과 다름', '교육 정보 수정에서 시간을 다시 저장'),
      C('satNo', '미수료자의 만족도 응답', d.satisfaction_responses.filter((s) => !comp.has(key(s))).length, d.satisfaction_responses.length, '만족도 평균이 왜곡됨', '수료 여부 확인'),
      C('orphan', '명단에 없는 사람의 기록', orphan, d.enrollments.length + d.completions.length + d.assessment_responses.length, '퇴직 · 명단 교체로 주인이 없는 기록 — 조직별 합계와 전체 합계가 달라짐', '명단을 「추가 · 갱신」으로 올리거나 기록 정리'),
      C('straight', '진단 모든 문항 같은 답', same.length, d.assessment_responses.length, '불성실 응답 가능성 — 역량 점수의 신뢰도 저하', '지식·실전 평가와 함께 해석, 재응답 안내'),
      C('late', '실시 기간 밖 진단 응답', out.length, d.assessment_responses.length, '전후 비교 시점이 흐트러짐', '회차 기간을 조정하거나 비교에서 제외')
    ];
  }

  function sourceSummary() {
    const d = DB();
    return [['교육 신청', d.enrollments], ['출석 · 수료', d.completions], ['만족도', d.satisfaction_responses], ['역량진단', d.assessment_responses], ['지식 · 실전 평가', d.skill_checks || []], ['AI 활용 체크', d.pulses || []], ['AI 활용사례', d.ax_cases || []]]
      .map(([name, l]) => ({ name, total: l.length, actual: l.filter(isActual).length }));
  }

  /* ---------------- 6. 시연용 추가 데이터 (모두 source:'sample') ---------------- */
  const CASE_SEED = [
    ['통상 동향 외신 기사 요약 자동화', '통상·국제', '프롬프트', '생성형 AI', 90, 25, 20, '영문 기사 여러 건을 같은 틀(쟁점·우리 영향·후속 조치)로 요약해 일일 동향 보고 초안을 만듭니다.', '너는 통상정책 담당자의 보좌역이다. 아래 공개 기사들을 ①핵심 쟁점 ②우리 산업 영향 ③확인이 필요한 사실로 나눠 각 2줄로 요약하고, 근거 문장을 함께 표시해줘.'],
    ['민원 답변 초안 작성 도우미', '민원·등록·심사', '프롬프트', '생성형 AI', 40, 15, 45, '자주 들어오는 질의 유형별로 관련 조문을 붙여 넣고 답변 초안을 받은 뒤 담당자가 검토합니다.', '너는 민원 담당 공무원이다. 아래 질의와 조문만 근거로 답변 초안을 작성해줘. 결론을 먼저 쓰고, 조문 번호를 표시하고, 근거가 부족하면 「확인 필요」라고 써줘.'],
    ['월간 산업통계 엑셀 정리 스크립트', '데이터·정보화', '바이브코딩', 'AI 코딩 도구', 180, 20, 2, '흩어진 엑셀 파일을 모아 표준 표와 그래프를 만드는 작은 프로그램입니다.', '여러 엑셀 파일에서 같은 이름의 시트를 합쳐 월별 합계표를 만드는 파이썬 코드를 작성해줘. 빈 칸과 단위 차이를 점검하고 오류 목록도 출력해줘.'],
    ['회의록 정리와 할 일 추출', '정책기획', '프롬프트', '생성형 AI', 60, 15, 12, '비공개 내용을 뺀 메모로 결정사항·담당·기한 표를 만듭니다.', '아래 회의 메모를 결정사항, 할 일(담당 부서·기한), 추가 논의로 나눠 표로 정리해줘. 메모에 없는 내용은 만들지 마.'],
    ['보도자료 초안 3가지 톤 비교', '홍보·소통', '프롬프트', '생성형 AI', 120, 50, 6, '같은 사실로 세 가지 톤의 초안을 받아 비교한 뒤 고릅니다.', '아래 사실관계만으로 보도자료 초안을 공식형·설명형·간결형 3가지로 써줘. 제목 후보도 3개씩 제시하고 수치는 원문 그대로 유지해줘.'],
    ['시험·인증 신청서 누락 점검표', '표준·인증·안전', '업무도구', 'AI 코딩 도구', 30, 10, 60, '필수 항목 누락 여부를 점검하는 체크 화면을 만들어 씁니다.', '신청서 항목 목록을 넣으면 빠진 항목을 표시하는 한 화면짜리 HTML 점검표를 만들어줘. 외부로 데이터를 보내지 않게 해줘.'],
    ['예산 집행 현황 요약표 생성', '행정지원', '업무도구', '생성형 AI', 100, 30, 4, '사업별 집행률과 부진 사유를 같은 양식으로 정리합니다.', '사업별 예산·집행액 표를 보고 집행률을 계산하고, 60% 미만 사업만 따로 모아 확인할 질문을 만들어줘. 계산식도 보여줘.'],
    ['에너지 수급 지표 이상값 찾기', '에너지·자원', '데이터 분석', '생성형 AI', 80, 25, 8, '공개 통계에서 전월 대비 변동이 큰 항목을 먼저 찾습니다.', '아래 월별 공개 통계에서 전월 대비 변동이 큰 항목을 순서대로 뽑고, 가능한 원인과 확인할 자료를 구분해줘. 추정은 추정이라고 표시해줘.'],
    ['투자기업 문의 유형 분류', '무역·투자', '데이터 분석', '생성형 AI', 70, 20, 10, '기업명을 지운 문의 내용을 유형별로 묶어 자주 묻는 질문을 만듭니다.', '기업명과 연락처를 지운 문의 목록이다. 비슷한 것끼리 묶어 유형 이름, 건수, 대표 질문을 표로 만들어줘.'],
    ['산업별 정책과제 비교표 작성', '산업·제조', '프롬프트', '생성형 AI', 150, 60, 3, '공개 자료를 기준으로 업종별 과제와 지원수단을 나란히 정리합니다.', '아래 공개 자료를 근거로 업종별 현안·지원수단·추진시기를 비교표로 만들어줘. 자료에 없는 칸은 비워 두고 출처를 표시해줘.']
  ];

  function ensure() {
    const d = DB(); let changed = false;
    if (!Array.isArray(d.skill_checks) || !Array.isArray(d.pulses) || !Array.isArray(d.ax_cases) || !Array.isArray(d.case_uses)) {
      const rand = createPRNG(20261222);
      const E = d.employees; const at = (i) => E[Math.floor(i) % E.length];
      if (!Array.isArray(d.pulses)) {
        d.pulses = [];
        ['2026-10', '2026-11'].forEach((month, m) => E.forEach((e) => {
          if (rand() > 0.42) return;
          d.pulses.push({ employeeId: e.id, month, freq: Math.min(5, Math.floor(rand() * 5.2 + m * 0.3)), help: 2 + Math.floor(rand() * 4), culture: 2 + Math.floor(rand() * 4), source: 'sample' });
        }));
      }
      if (!Array.isArray(d.ax_cases)) {
        d.ax_cases = [];
        for (let i = 0; i < 40; i++) {
          const s = CASE_SEED[i % CASE_SEED.length];
          const e = i === 0 ? (E.find((x) => x.id === 'EMP-0085') || E[0]) : at(rand() * E.length);
          const k = 0.7 + rand() * 0.6; const ok = i === 0 || rand() < 0.7;
          d.ax_cases.push({ id: `AXC-S${String(i + 1).padStart(3, '0')}`, employeeId: e.id, title: s[0], area: s[1], type: s[2], tool: s[3], beforeMin: Math.round(s[4] * k), afterMin: Math.round(s[5] * k), perMonth: Math.max(1, Math.round(s[6] * k)), desc: s[7], prompt: s[8], share: i < 10 || rand() < 0.3, status: ok ? '확인' : '제출', createdAt: `2026-${10 + (i % 2)}-${String(3 + (i % 25)).padStart(2, '0')} 10:00`, source: 'sample' });
        }
      }
      if (!Array.isArray(d.case_uses)) {
        d.case_uses = [];
        d.ax_cases.filter((c) => c.share && c.status === '확인').forEach((c) => {
          const seen = new Set([c.employeeId]); const n = Math.floor(rand() * 7);
          for (let i = 0; i < n; i++) { const e = at(rand() * E.length); if (!seen.has(e.id)) { seen.add(e.id); d.case_uses.push({ caseId: c.id, employeeId: e.id, at: '2026-11-15 10:00', source: 'sample' }); } }
        });
      }
      if (!Array.isArray(d.skill_checks)) {
        d.skill_checks = [];
        E.forEach((e) => {
          if (e.id !== 'EMP-0085' && rand() > 0.24) return;
          const dom = {}; let t = 0;
          ASSESSMENT_ITEMS.forEach((it) => { const ok = (rand() < 0.62 ? 1 : 0) + (rand() < 0.5 ? 1 : 0); dom[it.id] = ok * 50; t += ok; });
          d.skill_checks.push({ employeeId: e.id, kind: 'quiz', score: r1((t / 14) * 100), domain: dom, submittedAt: '2026-10-26 11:00', source: 'sample' });
        });
      }
      changed = true;
    }
    if (!Array.isArray(d.peer_orgs)) { d.peer_orgs = []; changed = true; }
    if (changed) Store.saveDB(false);
    applyOrgProfile();
  }

  /* ---------------- 7. 기관 정보 (화면 설정이 js/config.js 보다 우선) ---------------- */
  const FILE_CFG = Object.assign({}, window.AI360Config);
  function orgProfile() {
    const c = window.AI360Config;
    return Object.assign({ code: '', type: '중앙행정기관', name: c.ORG_NAME, scope: c.ORG_SCOPE }, DB().orgProfile || {});
  }
  function applyOrgProfile() {
    const p = DB().orgProfile;
    window.AI360Config.ORG_NAME = (p && p.name) || FILE_CFG.ORG_NAME;
    window.AI360Config.ORG_SCOPE = (p && p.scope) || FILE_CFG.ORG_SCOPE;
    const el = document.querySelector('.brand-org-row span');
    if (el) el.textContent = `${window.AI360Config.ORG_NAME} · AI기반의 역량관리`;
    document.title = `AI 360 — ${window.AI360Config.ORG_NAME} AI기반의 역량관리 플랫폼`;
  }

  ensure();
  const prevReset = Store.resetDatabase;
  Store.resetDatabase = function () { prevReset(); ensure(); Store.saveDB(true); };

  window.AI360Metrics = {
    VERSION, DEFS, def, txt, config, saveConfig, compute, index, effect, quality, sourceSummary, isActual, pick, nature, NATURE_LABEL,
    requiredDone, requiredStat, caseSavedHours, orgProfile, applyOrgProfile, ensure, r1, getGradeInfo
  };
})();
