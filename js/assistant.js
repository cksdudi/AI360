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
    '올해 교육 실적 요약해줘'
  ];

  const state = { msgs: [], busy: false, open: false };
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

  /* ---------------- 의도별 처리 ---------------- */
  const INTENTS = [
    { id: 'help', test: (t) => /도움|뭘 할 수|무엇을 할|사용법|help/i.test(t), run: helpAnswer },
    { id: 'todo', test: (t) => /할 ?일|뭐 해야|해야 ?할|밀린|우선|오늘/.test(t), run: todoAnswer },
    { id: 'recruit', test: (t) => /강사/.test(t) && /추천|찾아|섭외|누구/.test(t), run: recruitAnswer },
    { id: 'esaram', test: (t) => /상시학습|e사람|이사람/.test(t), run: esaramAnswer },
    { id: 'remind', test: (t) => /독려|미신청|안 ?한 사람|미응답|재안내/.test(t), run: remindAnswer },
    { id: 'report', test: (t) => /결과 ?보고/.test(t), run: reportAnswer },
    { id: 'sat', test: (t) => /만족도/.test(t), run: satAnswer },
    { id: 'annual', test: (t) => /실적|연간|올해|성과|기관장|요약/.test(t), run: annualAnswer },
    { id: 'plan', test: (t) => /새 ?교육|교육.*(만들|개설|기획)|계획/.test(t), run: planAnswer },
    { id: 'status', test: (t) => /현황|몇 ?명|신청자|출석|어때|진행/.test(t) || !!findCourse(t), run: statusAnswer }
  ];

  function helpAnswer() {
    return { html: `<p>교육 담당자 업무를 말로 시키시면, 데이터를 찾아 정리하고 <strong>실행 버튼</strong>까지 준비합니다. 실행은 항상 담당자님이 눌러야 진행됩니다.</p>
      <ul class="asst-ul"><li>할 일 정리 · 과정별 신청/출석 현황</li><li>강사 추천 → 섭외 요청 등록</li><li>미신청자 독려 알림 · 상시학습 일괄 반영</li><li>결과보고서 초안 · 연간 실적 요약</li></ul>`, saved: 0 };
  }

  function todoAnswer() {
    const d = db();
    const rows = [];
    const unsent = d.courses.filter((c) => ['등록', '안내', '신청 중'].includes(c.status) && !c.noticeSent);
    if (unsent.length) rows.push(['3. 수요조사', `안내 미발송 ${unsent.length}과정`, unsent[0].title, go('edu-demand', unsent[0].id)]);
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
    const topic = findTopic(t) || '생성형 AI 활용';
    const m = t.match(/(\d{1,2})\s*월/);
    const month = m ? `${Number(m[1])}월` : '12월';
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
    const c = findCourse(t);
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
        .concat(['신청 중', '안내', '등록'].includes(c.status) && !c.noticeSent ? [act('수요조사 안내 발송하기', go('edu-demand', c.id))] : [])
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
    let c = findCourse(t);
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
    if (!c.noticeSent) return { html: `<p>「${esc(c.title)}」은 아직 수요조사 안내를 보내지 않았습니다. 독려 전에 안내부터 발송하세요.</p>`, actions: [act('3. 수요조사 · 안내 발송', go('edu-demand', c.id), 'btn-primary')], saved: 5, what: '미신청자 조회' };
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
    const c = findCourse(t);
    const rows = db().courses.map((x) => ({ x, s: Store.getCourseSummary(x.id) })).filter((r) => r.s.satList.length)
      .sort((a, b) => Number(a.s.satOverallAvg) - Number(b.s.satOverallAvg));
    if (c) {
      const s = Store.getCourseSummary(c.id);
      return { html: `<p>「${esc(c.title)}」 만족도 <strong>${s.satOverallAvg || '-'}</strong> / 5 (응답 ${s.satList.length}명, 응답률 ${s.satResponseRate}%)</p>`, actions: [act('5. 만족도 화면 (AI 의견 요약)', go('edu-satisfaction', c.id), 'btn-primary')], saved: 20, what: '만족도 조회' };
    }
    return {
      html: `<p>만족도가 낮은 순서입니다.</p><div class="asst-list">${rows.slice(0, 4).map(({ x, s }) => `<div class="asst-li"><span class="asst-tag">${s.satOverallAvg}</span><div><strong>${esc(x.title)}</strong><small>응답 ${s.satList.length}명 · ${esc(x.instructorName)} 강사</small></div></div>`).join('')}</div>`,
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
        <p class="asst-sub">상시학습 인정 누적 ${Math.round(hours).toLocaleString()}시간 · 기관장 보고용 문서는 AI 교육성과 보고비서에서 바로 만들 수 있습니다.</p>`,
      actions: [act('성과관리 2. 연간 교육현황', go('perf-annual'), 'btn-primary'), act('3. AI 교육성과 보고비서', go('admin-ai-report'))],
      saved: 90, what: '연간 실적 요약'
    };
  }

  function planAnswer() {
    return {
      html: `<p>새 교육은 이 순서로 진행됩니다.</p><ol class="asst-ul"><li><strong>강사섭외</strong> — 강사풀/AI 추천에서 선택 → 섭외 요청</li><li><strong>교육계획</strong> — 확정된 섭외 건으로 AI 계획서 초안 → 교육 등록</li><li><strong>수요조사</strong> — 안내 발송 · 신청 QR · 참석자 명부</li></ol><p class="asst-sub">"○○ 주제 강사 추천해줘"라고 말씀하시면 바로 시작합니다.</p>`,
      actions: [act('1. 강사섭외 시작', go('admin-instructors'), 'btn-primary')], saved: 0
    };
  }

  async function freeAnswer(t) {
    const d = db();
    if (!AI().isLLMMode()) {
      return { html: `<p>정확히 이해하지 못했어요. 이렇게 물어보세요.</p>`, chips: SUGGEST.slice(0, 4), saved: 0 };
    }
    const snapshot = {
      courses: d.courses.map((c) => { const s = Store.getCourseSummary(c.id); return { title: c.title, date: c.date, status: L(c.status), enrolled: s.enrollList.length, completed: s.completeList.length, sat: s.satOverallAvg }; }),
      pendingEsaram: Ext().getPendingTransfers().length,
      recruitments: (d.recruitments || []).map((r) => ({ course: r.courseTitle, stage: r.stage }))
    };
    const r = await AI().run('assistant_free', { question: t, snapshot });
    return { html: `<div class="asst-quote">${esc(r.text).replace(/\n/g, '<br>')}</div><p class="asst-sub">🤖 ${esc(r.model)}</p>`, saved: 10, what: '자유 질문' };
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
      const it = INTENTS.find((x) => x.test(t));
      let a = it ? it.run(t) : await freeAnswer(t);
      await new Promise((r) => setTimeout(r, 350));
      if (a.async) a = await a.async();
      const acts = (a.actions || []);
      if (a.rowActs) a.rowIds = a.rowActs.map((fn) => act('', fn).id);
      if (a.saved) addSaved(a.saved, a.what || (it ? it.id : '질문'));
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
    if (!state.msgs.length) state.msgs.push({ role: 'bot', html: `<p>안녕하세요, <strong>AI 업무비서</strong>입니다. 교육 담당 업무를 말로 시켜 주세요.</p><p class="asst-sub">조회·초안은 바로 처리하고, 발송·등록처럼 실제로 바뀌는 일은 버튼으로 확인받은 뒤 실행합니다.</p>`, chips: SUGGEST });
    const msgs = state.msgs;
    return `
      <div class="asst ${page ? 'asst-page' : ''}">
        <div class="asst-head">
          <div><strong>🤖 AI 업무비서</strong><small>${esc(AI().modeLabel())} · 처리 ${s.count}건 · 절감 약 ${Math.round(s.savedMin / 6) / 10}시간</small></div>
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
          <input type="text" placeholder="예) 바이브코딩 12월 강사 추천해줘" autocomplete="off" ${state.busy ? 'disabled' : ''}>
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
    root.querySelectorAll('[data-asst-act]').forEach((b) => b.addEventListener('click', () => { const fn = actions[b.dataset.asstAct]; if (fn) { b.disabled = true; fn(); } }));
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
          <p class="page-desc">말로 시키면 찾고, 정리하고, 실행 버튼까지 준비합니다. 어느 화면에서든 오른쪽 아래 🤖 버튼으로 부를 수 있습니다.</p>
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
    const show = s && s.role === 'admin' && s.viewMode !== 'personal' && s.activeMenu !== 'admin-assistant';
    let fab = document.getElementById('asst-fab');
    if (!fab) {
      fab = document.createElement('button');
      fab.id = 'asst-fab'; fab.type = 'button';
      fab.innerHTML = '🤖<span>AI 업무비서</span>';
      fab.addEventListener('click', () => toggleDrawer(!state.open));
      document.body.appendChild(fab);
    }
    fab.style.display = show && !state.open ? '' : 'none';
    if (!show && state.open) toggleDrawer(false);
  }

  function init() {
    Store.subscribe(() => setTimeout(updateFab, 0));
    setTimeout(updateFab, 300);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  window.AI360Assistant = { renderPage, ask: handle, open: () => toggleDrawer(true), stats };
})();
