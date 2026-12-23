/**
 * AI 360 — 생성형 AI 엔진 (모델 비종속 어댑터)
 *
 * ■ 설계 원칙 (2026 공공 AI 대전환 챌린지 「공통 개발 규칙」 반영)
 *  1) 모델 비종속: OpenAI 호환 Chat Completions 규격(/v1/chat/completions) 하나로
 *     Gemma · GPT-OSS · EXAONE · HyperCLOVA X · Solar 등 어떤 모델이든 주소·모델명만 바꿔 교체
 *  2) 항상 구동: LLM이 연결되지 않았거나 호출이 실패하면 「내장 엔진(오프라인)」이
 *     같은 근거 데이터로 결과를 생성 → 심사위원 PC에서도 키 없이 전 기능 구동
 *  3) 근거 우선(Grounded): 모든 생성 결과에 AI에 전달한 '근거 데이터'를 함께 표시,
 *     프롬프트에 "제공 데이터 밖의 수치·사실 생성 금지"를 명시하여 환각을 억제
 *  4) 개인정보 최소화: 성명·사번 등 식별정보는 AI에 전송하지 않음(직급·소속 수준으로 가명화)
 */
(function () {
  'use strict';

  const CONFIG_KEY = 'AI360_AI_CONFIG_V1';

  const PRESETS = [
    { id: 'builtin', label: '내장 엔진 (오프라인 · 키 불필요)', baseUrl: '', model: 'AI360-builtin-v1', needsKey: false, note: '규칙·템플릿 기반 생성. 네트워크·API 키 없이 항상 동작합니다.' },
    { id: 'ollama-exaone', label: 'EXAONE 3.5 (Ollama 로컬 · 한국어 추천)', baseUrl: 'http://localhost:11434/v1', model: 'exaone3.5:7.8b', needsKey: false, note: 'LG AI연구원 한국어 특화 모델. AI 업무비서 대화 품질이 가장 좋습니다. `ollama pull exaone3.5:7.8b` (PC에 Ollama가 켜져 있으면 시작 시 자동 연결)' },
    { id: 'ollama-gemma', label: 'Gemma 3 (Ollama 로컬)', baseUrl: 'http://localhost:11434/v1', model: 'gemma3:4b', needsKey: false, note: '행안부 AI 공통기반 지원 모델. PC에서 `ollama pull gemma3:4b` 후 사용.' },
    { id: 'ollama-gptoss', label: 'GPT-OSS (Ollama 로컬)', baseUrl: 'http://localhost:11434/v1', model: 'gpt-oss:20b', needsKey: false, note: '오픈 웨이트 모델. 사양이 높은 PC 권장.' },
    { id: 'solar', label: 'Solar Pro 4 (Upstage · 독자 AI 모델)', baseUrl: 'https://api.upstage.ai/v1', model: 'solar-pro4', needsKey: true, note: '국가대표 독자 AI 파운데이션 모델. OpenAI 호환 API, API 키 필요 (console.upstage.ai).' },
    { id: 'hcx', label: 'HyperCLOVA X (CLOVA Studio, OpenAI 호환)', baseUrl: 'https://clovastudio.stream.ntruss.com/v1/openai', model: 'HCX-005', needsKey: true, note: 'API 키 필요. 기관 환경에 맞게 주소·모델명 수정.' },
    { id: 'gov-common', label: '행안부 AI 공통기반 (예정 · 주소 입력)', baseUrl: '', model: '', needsKey: true, note: '공통기반 API 개통 시 주소·모델명·키만 입력하면 즉시 전환됩니다.' },
    { id: 'custom', label: '직접 입력 (OpenAI 호환 엔드포인트)', baseUrl: '', model: '', needsKey: false, note: 'vLLM · LM Studio · 사내 게이트웨이 등' }
  ];

  const DEFAULT_CONFIG = {
    presetId: 'builtin',
    baseUrl: '',
    model: 'AI360-builtin-v1',
    apiKey: '',
    temperature: 0.3,
    timeoutSec: 60
  };

  function getConfig() {
    try {
      const raw = localStorage.getItem(CONFIG_KEY);
      if (raw) return Object.assign({}, DEFAULT_CONFIG, JSON.parse(raw));
    } catch (e) { /* ignore */ }
    return Object.assign({}, DEFAULT_CONFIG);
  }

  // 담당자가 설정 화면에서 직접 저장하면 userChosen=true → 이후 자동 연결이 설정을 덮어쓰지 않음
  function saveConfig(cfg, opts = {}) {
    try {
      const v = Object.assign({}, cfg, { userChosen: opts.auto ? false : true, auto: !!opts.auto });
      localStorage.setItem(CONFIG_KEY, JSON.stringify(v));
    } catch (e) { /* ignore */ }
  }

  /* =========================================================================
   * 로컬 AI 자동 연결 (개선 1)
   *  - 담당자가 엔진을 직접 고른 적이 없고, PC에 Ollama가 켜져 있으면
   *    설치된 모델 중 한국어 품질 순(EXAONE → Gemma → GPT-OSS → 기타)으로 자동 연결
   *  - 실패해도 조용히 내장 엔진 유지 (1.5초 안에 응답 없으면 포기)
   * ========================================================================= */
  const OLLAMA_BASE = 'http://localhost:11434';
  const MODEL_PREF = [[/exaone/i, 'ollama-exaone'], [/gemma/i, 'ollama-gemma'], [/gpt-oss/i, 'ollama-gptoss'], [/qwen|llama|mistral|solar/i, 'custom']];
  async function detectLocalModels(timeoutMs = 1500) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(OLLAMA_BASE + '/api/tags', { signal: ctrl.signal });
      if (!res.ok) return [];
      const j = await res.json();
      return (j.models || []).map((m) => m.name || m.model).filter(Boolean);
    } catch (e) {
      return [];
    } finally {
      clearTimeout(timer);
    }
  }
  function pickModel(names) {
    for (const [re, presetId] of MODEL_PREF) {
      const hit = names.find((n) => re.test(n) && !/embed/i.test(n));
      if (hit) return { presetId, model: hit };
    }
    return null;
  }
  async function autoConnect(force) {
    const cur = getConfig();
    if (!force && (cur.userChosen || (isLLMMode(cur) && !cur.auto))) return { changed: false, reason: 'user' };
    const names = await detectLocalModels();
    const pick = pickModel(names);
    if (!pick) {
      // 자동 연결했던 모델이 꺼졌으면 내장 엔진으로 되돌림
      if (cur.auto && isLLMMode(cur)) { saveConfig(Object.assign({}, DEFAULT_CONFIG), { auto: true }); return { changed: true, model: null }; }
      return { changed: false, reason: names.length ? 'no-chat-model' : 'no-ollama' };
    }
    if (isLLMMode(cur) && cur.model === pick.model) return { changed: false, model: pick.model };
    saveConfig(Object.assign({}, DEFAULT_CONFIG, { presetId: pick.presetId, baseUrl: OLLAMA_BASE + '/v1', model: pick.model }), { auto: true });
    return { changed: true, model: pick.model };
  }

  function isLLMMode(cfg) {
    const c = cfg || getConfig();
    return c.presetId !== 'builtin' && !!c.baseUrl && !!c.model;
  }

  function modeLabel(cfg) {
    const c = cfg || getConfig();
    if (!isLLMMode(c)) return '내장 엔진(오프라인)';
    return `LLM · ${c.model}`;
  }

  /* =========================================================================
   * LLM 호출 (OpenAI 호환 Chat Completions)
   * ========================================================================= */
  async function callLLM(messages, cfg, opts = {}) {
    const c = cfg || getConfig();
    const url = c.baseUrl.replace(/\/+$/, '') + '/chat/completions';
    const ctrl = new AbortController();
    // 내 PC에서 도는 모델은 느릴 수 있어 최소 3분까지 기다림
    const isLocal = /\/\/(localhost|127\.0\.0\.1|\[::1\])/.test(c.baseUrl);
    const limitSec = opts.timeoutSec || Math.max(Number(c.timeoutSec) || 60, isLocal ? 180 : 0);
    const timer = setTimeout(() => ctrl.abort(), limitSec * 1000);
    const headers = { 'Content-Type': 'application/json' };
    if (c.apiKey) headers.Authorization = `Bearer ${c.apiKey}`;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers,
        signal: ctrl.signal,
        body: JSON.stringify({ model: c.model, messages, temperature: opts.temperature != null ? opts.temperature : (Number(c.temperature) || 0.3), stream: false })
      });
      if (!res.ok) {
        const t = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status} ${t.slice(0, 160)}`);
      }
      const j = await res.json();
      const text = j?.choices?.[0]?.message?.content || '';
      if (!text.trim()) throw new Error('빈 응답');
      // 추론형 모델의 <think> 블록 제거
      return text.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    } catch (e) {
      if (ctrl.signal.aborted) throw new Error(`${limitSec}초 안에 답이 오지 않음 — PC 사양에 비해 모델이 크거나 다른 작업이 진행 중일 수 있습니다`);
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  async function testConnection(cfg) {
    const t0 = performance.now();
    const text = await callLLM([
      { role: 'system', content: '당신은 연결 점검용 응답기입니다.' },
      { role: 'user', content: '한국어로 "연결 성공"이라고만 답하세요.' }
    ], cfg);
    return { text: text.slice(0, 80), ms: Math.round(performance.now() - t0) };
  }

  /* =========================================================================
   * 공통 프롬프트 가드레일
   * ========================================================================= */
  const GUARD = [
    `당신은 ${window.AI360Config.ORG_NAME} 교육 운영을 돕는 공공기관 AI 비서입니다.`,
    '반드시 아래 [근거 데이터]에 있는 사실과 수치만 사용하고, 데이터에 없는 수치·기관명·인명은 만들지 마십시오.',
    '근거가 부족한 내용은 "(데이터 부족)"이라고 표기하십시오.',
    '공문서 개조식 한국어로 간결하게 작성하고, 제목 줄은 ■, 항목은 ○, 세부는 - 로 시작하십시오.',
    '개인 성명·연락처 등 개인정보는 출력하지 마십시오.'
  ].join('\n');

  function userPrompt(instruction, ctx) {
    return `${instruction}\n\n[근거 데이터(JSON)]\n${JSON.stringify(ctx, null, 1)}`;
  }

  /* =========================================================================
   * 내장 엔진 보조 함수
   * ========================================================================= */
  const fmt1 = (n) => (Math.round(Number(n || 0) * 10) / 10).toFixed(1);
  const fmt2 = (n) => Number(n || 0).toFixed(2);

  // 만족도 자유의견 분류 사전 (내장 엔진 — 키워드 기반 주제 분류)
  const COMMENT_LEXICON = [
    { key: '실습 비중', pos: ['실습해서', '실습 중심', '바로 적용', '바로 써먹'], neg: ['실습 시간이 부족', '실습 비중', '실습 시간을 조금 더', '따라가기 바빴'] },
    { key: '업무 연계성', pos: ['업무에 바로', '실무 활용', '실제 업무', '보고서 양식', '부서 실제'], neg: [] },
    { key: '강사 전문성', pos: ['강사님의', '사례 설명이 풍부', '설명은 좋았'], neg: ['질의응답 시간이 짧'] },
    { key: '교육 환경', pos: [], neg: ['교육장이 협소', '화면이 잘 보이지', '인터넷 연결이 불안정', '실습이 자주 끊'] },
    { key: '사전 자료', pos: [], neg: ['사전에 배포', '예습'] },
    { key: '난이도', pos: [], neg: ['난이도가 다소 높', '수준별 분반'] },
    { key: '시간대 편성', pos: [], neg: ['오후 시간대', '오전 개설'] },
    { key: '운영 편의(QR)', pos: ['QR로 출석', '10초', '종이 서명부'], neg: [] },
    { key: '후속·추천 의향', pos: ['추천하고 싶은', '후속 심화과정', '다시 신청'], neg: [] },
    { key: '보안 유의사항', pos: ['보안 유의사항'], neg: [] }
  ];

  const ACTION_MAP = {
    '실습 비중': '이론:실습 비율을 3:7 → 2:8로 조정하고 실습 과제를 사전 배포',
    '교육 환경': '수용 인원 대비 넓은 교육장 확보 및 실습 PC·네트워크 사전 점검(D-1)',
    '사전 자료': '강의자료를 교육 3일 전 AI 360 알림함으로 사전 배포',
    '난이도': '사전 진단 등급 기준 입문/심화 분반 운영',
    '시간대 편성': '차기 기수는 오전(10:00~12:00) 시간대 병행 개설 검토',
    '강사 전문성': '질의응답 시간을 20분 이상 별도 확보'
  };

  function analyzeComments(comments) {
    const stat = {};
    COMMENT_LEXICON.forEach((l) => { stat[l.key] = { pos: 0, neg: 0, samplesPos: [], samplesNeg: [] }; });
    comments.forEach((c) => {
      COMMENT_LEXICON.forEach((l) => {
        if (l.neg.some((k) => c.includes(k))) { stat[l.key].neg++; if (stat[l.key].samplesNeg.length < 2) stat[l.key].samplesNeg.push(c); }
        else if (l.pos.some((k) => c.includes(k))) { stat[l.key].pos++; if (stat[l.key].samplesPos.length < 2) stat[l.key].samplesPos.push(c); }
      });
    });
    const goods = Object.entries(stat).filter(([, v]) => v.pos > 0).sort((a, b) => b[1].pos - a[1].pos);
    const bads = Object.entries(stat).filter(([, v]) => v.neg > 0).sort((a, b) => b[1].neg - a[1].neg);
    return { stat, goods, bads };
  }

  /* =========================================================================
   * 업무별 생성 태스크 정의 — { instruction(LLM), builtin(내장) }
   * ========================================================================= */
  const TASKS = {
    /* ---------- 교육생: 개인별 진단 해석 + 맞춤 학습경로 ---------- */
    diagnosis_coach: {
      label: 'AI 진단 해석 · 맞춤 학습경로',
      instruction:
        '교육생 1명의 AI 역량 진단 결과를 해석하고 맞춤 학습경로를 제시하십시오.\n' +
        '구성: ■ 진단 한눈에 보기(3줄 이내) / ■ 강점 활용 방법 / ■ 보완이 필요한 영역과 이유 / ' +
        '■ 맞춤 학습경로(1단계 이번 달, 2단계 3개월 내, 3단계 6개월 내 — 반드시 [근거 데이터]의 개설 과정명 사용) / ' +
        '■ 상시학습 연간 기준 달성 계획. 격려하는 어조로, 20줄 이내.',
      builtin(ctx) {
        const L = [];
        const a = ctx.latest;
        if (!a) {
          L.push('■ 진단 한눈에 보기');
          L.push('○ 아직 AI 역량 진단 이력이 없습니다. 7문항(약 3분) 진단을 먼저 완료하면 맞춤 학습경로가 생성됩니다.');
          L.push('■ 우선 권장 학습');
          (ctx.openCourses || []).slice(0, 2).forEach((c) => L.push(`○ 「${c.title}」 (${c.date}, ${c.hours}시간) — 공공부문 AI 기본기 과정`));
          return L.join('\n');
        }
        const delta = ctx.previous ? Math.round((a.totalScore - ctx.previous.totalScore) * 10) / 10 : null;
        L.push('■ 진단 한눈에 보기');
        L.push(`○ 종합 ${fmt1(a.totalScore)}점, 「${a.grade}」 등급${delta !== null ? ` — 직전 회차 대비 ${delta >= 0 ? '+' : ''}${fmt1(delta)}점 ${delta >= 0 ? '성장' : '하락'}` : ''}`);
        if (ctx.orgAvg) L.push(`○ 소속 기관 평균(${fmt1(ctx.orgAvg)}점) 대비 ${a.totalScore >= ctx.orgAvg ? '높은' : '낮은'} 수준이며, ${ctx.rank} 직급 기준 ${a.totalScore >= ctx.orgAvg ? '선도 그룹' : '성장 여지가 큰 그룹'}에 속합니다.`);
        L.push('■ 강점 활용 방법');
        const TIP = {
          'AI 기본 이해': '부서 회의에서 생성형 AI의 한계(환각·최신성)를 짧게 공유하는 "AI 길잡이" 역할',
          'AI 기획': '부서 업무 중 AI 적용 과제 1건을 발굴해 개선 아이디어로 제안',
          'AI 도구 활용': '자주 쓰는 보고서·요약 프롬프트를 부서 공유 템플릿으로 정리',
          '프롬프트 설계': '잘 된 프롬프트 사례를 동료와 공유하고 피드백 받기',
          'AI 결과 분석·검증': '부서 AI 산출물의 사실관계 검증 체크리스트 담당',
          '데이터 활용': '부서 통계·엑셀 자료를 AI로 분석해 시사점을 도출하는 실습 리드',
          'AI 윤리·보안': '비공개자료·개인정보 입력 금지 등 AI 활용 준수사항 점검 담당'
        };
        (ctx.strengths || []).forEach((s) => L.push(`○ ${s.domain}(${fmt1(s.score)}점) — ${TIP[s.domain] || '부서 내 활용 사례 공유'}`));
        L.push('■ 보완이 필요한 영역');
        (ctx.weaknesses || []).forEach((w) => L.push(`○ ${w.domain}(${fmt1(w.score)}점) — 연계 주제: ${w.mappedTopics.join('·')}`));
        L.push('■ 맞춤 학습경로');
        const path = ctx.path || [];
        const stepNames = ['1단계 · 이번 달', '2단계 · 3개월 내', '3단계 · 6개월 내'];
        stepNames.forEach((nm, i) => {
          const p = path[i];
          if (p) L.push(`○ ${nm}: 「${p.title}」 (${p.date || '차기 개설 예정'}${p.hours ? `, ${p.hours}시간` : ''}) — ${p.why}`);
        });
        L.push('■ 상시학습 연간 기준 달성 계획');
        const ls = ctx.learning;
        if (ls) {
          L.push(`○ 현재 ${fmt1(ls.total)}시간 / 기준 ${ls.target}시간 (달성률 ${fmt1(ls.rate)}%)`);
          if (ls.remain > 0) {
            const planned = path.reduce((acc, p) => acc + (Number(p.hours) || 0), 0);
            L.push(`- 남은 ${fmt1(ls.remain)}시간 중 위 학습경로로 ${fmt1(planned)}시간 확보 가능${planned >= ls.remain ? ' → 연간 기준 달성 예상' : ', 나머지는 사이버교육 등으로 보완 필요'}`);
          } else {
            L.push('- 연간 기준을 이미 달성했습니다. 심화 과정으로 전문성을 높여 보세요.');
          }
          L.push('- AI 360 수료 실적은 e사람에 자동 반영되므로 별도 입력이 필요 없습니다.');
        }
        return L.join('\n');
      }
    },

    /* ---------- 담당자: 만족도 주관식 의견 자동 요약 ---------- */
    satisfaction_summary: {
      label: '만족도 자유의견 AI 요약',
      instruction:
        '교육 만족도 조사 결과와 수강생 자유의견을 분석해 담당자용 요약을 작성하십시오.\n' +
        '구성: ■ 한 줄 총평 / ■ 잘된 점(빈도순) / ■ 개선 요청(빈도순, 건수 표기) / ■ 차기 과정 조치 제안(실행 가능한 문장) / ■ 대표 의견 2건 인용. 15줄 이내.',
      builtin(ctx) {
        const L = [];
        const { goods, bads } = analyzeComments(ctx.comments || []);
        const items = ctx.itemAvgs || [];
        const best = items.slice().sort((a, b) => b.avg - a.avg)[0];
        const worst = items.slice().sort((a, b) => a.avg - b.avg)[0];
        L.push('■ 한 줄 총평');
        L.push(`○ 응답 ${ctx.responseCount}명 · 평균 ${fmt2(ctx.overallAvg)}점/5점 — ${ctx.overallAvg >= 4.3 ? '매우 우수' : ctx.overallAvg >= 4.0 ? '우수' : '보통'}. 최고 문항은 「${best ? best.text : '-'}」(${best ? fmt2(best.avg) : '-'}), 최저 문항은 「${worst ? worst.text : '-'}」(${worst ? fmt2(worst.avg) : '-'})`);
        L.push('■ 잘된 점');
        if (!goods.length) L.push('○ (데이터 부족) 긍정 키워드가 확인되지 않았습니다.');
        goods.slice(0, 3).forEach(([k, v]) => L.push(`○ ${k} — ${v.pos}건 언급`));
        L.push('■ 개선 요청');
        if (!bads.length) L.push('○ 특이한 개선 요청이 없습니다.');
        bads.slice(0, 4).forEach(([k, v]) => L.push(`○ ${k} — ${v.neg}건`));
        L.push('■ 차기 과정 조치 제안');
        const acts = bads.slice(0, 3).map(([k]) => ACTION_MAP[k]).filter(Boolean);
        if (worst && worst.id === 'S4') acts.push('교육 장소·장비 문항 최저 → 교육장 사전 답사 체크리스트 적용');
        if (!acts.length) acts.push('현행 운영 방식을 유지하고 우수 사례로 공유');
        acts.slice(0, 3).forEach((a) => L.push(`○ ${a}`));
        L.push('■ 대표 의견');
        const quotes = [];
        if (goods[0]) quotes.push(goods[0][1].samplesPos[0]);
        if (bads[0]) quotes.push(bads[0][1].samplesNeg[0]);
        (quotes.length ? quotes : (ctx.comments || []).slice(0, 2)).forEach((q) => q && L.push(`- "${q}"`));
        L.push(`※ 자유의견 ${ctx.comments.length}건을 주제 사전(${COMMENT_LEXICON.length}개 범주)으로 분류한 결과입니다.`);
        return L.join('\n');
      }
    },

    /* ---------- 담당자: 교육 결과보고서 초안 ---------- */
    report_draft: {
      label: '결과보고서 AI 초안',
      instruction:
        '교육 결과보고서의 세 항목을 작성하십시오. 정확히 아래 세 개의 머리표로만 구분하십시오.\n' +
        '[주요성과]\n○ ... (3개 이내, 수치 포함)\n[시사점]\n○ ... (만족도·자유의견 근거, 2~3개)\n[향후계획]\n○ ... (2~3개, e사람 상시학습 반영 포함)',
      builtin(ctx) {
        const { bads, goods } = analyzeComments(ctx.comments || []);
        const ach = [
          `○ 신청 ${ctx.enrolled}명(정원 대비 ${fmt1(ctx.enrollRateOfCap)}%), 출석·수료 ${ctx.completed}명(수료율 ${fmt1(ctx.completionRate)}%), 1인당 ${ctx.hours}시간 이수 인정`,
          `○ 만족도 ${fmt2(ctx.satAvg)}점/5점(응답률 ${fmt1(ctx.satResponseRate)}%) — 「${ctx.bestItem}」 문항 최고 평가`,
          '○ QR 출석·만족도 자동 집계로 종이 서명부·수기 집계 업무 전면 생략'
        ];
        const imp = [];
        if (goods[0]) imp.push(`○ ${goods[0][0]}에 대한 긍정 의견이 가장 많아(${goods[0][1].pos}건) 현행 운영 방식의 효과 확인`);
        if (bads[0]) imp.push(`○ ${bads[0][0]} 개선 요청 ${bads[0][1].neg}건 → ${ACTION_MAP[bads[0][0]] || '차기 과정 설계 시 반영'}`);
        if (bads[1]) imp.push(`○ ${bads[1][0]} 관련 의견 ${bads[1][1].neg}건 → ${ACTION_MAP[bads[1][0]] || '운영 보완'}`);
        if (!imp.length) imp.push('○ 전 문항 고른 평가로 표준 운영 모델로 활용 가능');
        const fut = [
          `○ 수료생 ${ctx.completed}명의 상시학습 ${ctx.hours}시간을 e사람에 자동 전송(수기 입력 생략)`,
          `○ 차기 진단 결과와 연계하여 「${ctx.topic}」 보완 대상자에게 후속·심화 과정 자동 추천`,
          '○ 강사 강의 평가를 강사풀에 누적하여 차기 섭외 시 추천 근거로 활용'
        ];
        return `[주요성과]\n${ach.join('\n')}\n[시사점]\n${imp.join('\n')}\n[향후계획]\n${fut.join('\n')}`;
      },
      parse(text) {
        const pick = (tag, nextTags) => {
          const re = new RegExp(`\\[${tag}\\]([\\s\\S]*?)(?=${nextTags.map((t) => `\\[${t}\\]`).join('|') || '$'}|$)`);
          const m = text.match(re);
          return m ? m[1].trim() : '';
        };
        return {
          achievements: pick('주요성과', ['시사점', '향후계획']),
          implications: pick('시사점', ['향후계획']),
          futurePlan: pick('향후계획', [])
        };
      }
    },

    /* ---------- 담당자: 기관장 보고 초안 ---------- */
    exec_brief: {
      label: '기관장 보고 AI 초안',
      instruction:
        '기관장(장관·차관)에게 보고할 1페이지 분량의 AI 역량강화 추진 현황 보고 초안을 작성하십시오.\n' +
        '구성: 첫 줄에 보고 제목 / ■ 총괄 현황(핵심 수치 4개) / ■ 주요 성과 / ■ 문제점 및 리스크 / ■ 향후 조치 및 건의(결정 요청사항 1개 포함). 25줄 이내.',
      builtin(ctx) {
        const s = ctx.stats;
        const L = [];
        L.push(`「AI 역량강화 교육」 추진 현황 보고 (${ctx.period})`);
        L.push('■ 총괄 현황');
        L.push(`○ 교육 운영 ${ctx.courseCount}개 과정 · 누적 수료 ${s.totalCompletions.toLocaleString()}건 · 총 ${s.totalHours.toLocaleString()}시간`);
        L.push(`○ 직원 ${s.headcount.toLocaleString()}명 중 ${s.completedUniqueCount.toLocaleString()}명 1과정 이상 수료(${fmt1(s.empCompletionRate)}%), 필수교육 이수율 ${fmt1(s.reqCompletionRate)}%`);
        L.push(`○ AI 역량 평균 ${fmt1(s.avgCompetencyScore)}점(「${s.avgGradeInfo.grade}」) · 교육 만족도 평균 ${fmt2(ctx.satAvg)}점/5점`);
        L.push(`○ 상시학습 e사람 자동 반영 ${ctx.esaram.transferredCount.toLocaleString()}건 완료, 미전송 ${ctx.esaram.pendingCount.toLocaleString()}건`);
        L.push('■ 주요 성과');
        if (ctx.growth !== null) L.push(`○ 상·하반기 동일 응답자 역량 점수 ${ctx.growth >= 0 ? '+' : ''}${fmt1(ctx.growth)}점 변화 — 교육 효과 여부는 비교집단 분석 필요${ctx.growthIsSample ? ' (가상데이터)' : ''}`);
        L.push(`○ 교육 신청→QR 출석→만족도→결과보고까지 자동화로 과정당 행정 소요 약 ${ctx.savedHoursPerCourse}시간 절감(추정)`);
        if (ctx.topOrg) L.push(`○ 소속기관 중 ${ctx.topOrg.name} 역량 평균 ${fmt1(ctx.topOrg.score)}점으로 최고 — 우수사례 확산 대상`);
        L.push('■ 문제점 및 리스크');
        if (ctx.weakDomain) L.push(`○ 7대 영역 중 「${ctx.weakDomain.domain}」(${fmt1(ctx.weakDomain.score)}점)이 가장 낮아 집중 보완 필요`);
        if (ctx.lowOrg) L.push(`○ ${ctx.lowOrg.name} 역량 평균 ${fmt1(ctx.lowOrg.score)}점 — 기관 간 격차 ${fmt1(ctx.topOrg.score - ctx.lowOrg.score)}점`);
        L.push(`○ 미진단 ${s.gradeCounts.미진단.toLocaleString()}명 — 진단 응답 독려 필요`);
        L.push('■ 향후 조치 및 건의');
        if (ctx.weakDomain) L.push(`○ 「${ctx.weakDomain.domain}」 보완 과정 차기 분기 우선 개설 (강사 후보 AI 추천 완료 시 즉시 섭외)`);
        L.push(`○ 진행 중 강사 섭외 ${ctx.recruitInProgress}건 확정 후 연간 교육계획 반영`);
        L.push('○ (결정 요청) e사람 상시학습 이수실적 API 연계를 정보화사업으로 추진하여 전 부처 공동 활용');
        return L.join('\n');
      }
    },

    /* ---------- 담당자: 강사 추천 사유 설명 ---------- */
    instructor_rationale: {
      label: 'AI 강사 추천 사유',
      instruction:
        '교육 주제에 맞는 강사 후보 순위와 점수 근거를 바탕으로 담당자에게 추천 의견을 작성하십시오.\n' +
        '구성: ■ 추천 결론(1순위와 핵심 이유 2개) / ■ 2·3순위 비교(장단점) / ■ 섭외 시 유의사항. 종합 점수·세부 점수 수치는 쓰지 말고 근거 문장으로 설명하십시오. 12줄 이내.',
      builtin(ctx) {
        const c = ctx.candidates || [];
        const L = [];
        if (!c.length) return '■ 추천 결론\n○ 조건에 맞는 강사 후보가 없습니다. 주제·예산 조건을 완화하거나 강사를 신규 등록하세요.';
        const top = c[0];
        L.push('■ 추천 결론');
        L.push(`○ 1순위 ${top.name}(${top.org})`);
        top.evidence.slice(0, 3).forEach((e) => L.push(`- ${e}`));
        if (c.length > 1) {
          L.push('■ 2·3순위 비교');
          c.slice(1, 3).forEach((x, i) => {
            const MAX = { topic: 40, quality: 30, trust: 15 };
            const strongest = Object.entries(x.breakdown).filter(([k]) => MAX[k]).sort((a, b) => b[1] / MAX[b[0]] - a[1] / MAX[a[0]])[0][0];
            const nm = { topic: '주제 적합', quality: '강의 품질', trust: '재초빙 신뢰', avail: '일정 가용', cost: '비용' }[strongest];
            L.push(`○ ${i + 2}순위 ${x.name}(${x.org}) — 강점: ${nm} / ${x.evidence[1] || ''}`);
          });
        }
        L.push('■ 섭외 시 유의사항');
        L.push(`○ 희망 시기(${ctx.month}) 가용 여부를 섭외 요청 시 재확인`);
        if (top.sharedPool) L.push('○ 1순위는 범정부 공유 강사풀 후보로, 본 기관 첫 출강 — 강의안 사전 검토 권장');
        L.push('○ 강의 후 담당자 평가를 등록하면 다음 추천 정확도가 높아집니다.');
        return L.join('\n');
      }
    },

    /* ---------- 담당자: 섭외 요청 메일 초안 ---------- */
    recruit_letter: {
      label: '강사 섭외 요청문 AI 초안',
      instruction:
        '외부 강사에게 보낼 정중한 강의 섭외 요청 이메일 초안을 작성하십시오.\n' +
        '첫 줄은 "제목: ..." 형식, 이후 본문(인사, 교육 개요 표 형식 나열, 요청사항, 회신 기한, 담당자 서명 자리). 강사료는 "기관 강사수당 기준 등급"으로만 표기.',
      builtin(ctx) {
        return [
          `제목: [${window.AI360Config.ORG_NAME}] 「${ctx.courseTitle}」 강의 요청드립니다`,
          '',
          `${ctx.instructorName} ${ctx.instructorTitle}님께,`,
          '',
          `안녕하십니까. ${window.AI360Config.ORG_NAME} ${ctx.deptName}입니다.`,
          `${ctx.instructorTitle}님의 「${ctx.topic}」 분야 전문성과 ${ctx.reasonShort} 등을 고려하여, 아래와 같이 강의를 정중히 요청드립니다.`,
          '',
          '○ 교육명: ' + ctx.courseTitle,
          '○ 희망 일시: ' + (ctx.proposedDate || '협의 후 확정') + ' (3시간 내외)',
          '○ 대상: ' + (ctx.target || `${window.AI360Config.ORG_NAME} 및 소속기관 직원`),
          '○ 장소: ' + (ctx.place || '정부세종청사 (온라인 병행 가능)'),
          '○ 강의 구성(안): 이론 30% · 실습 70%, 공공 업무 사례 중심',
          '○ 강사료: 기관 강사수당 기준 ' + ctx.feeGrade + '등급 적용',
          '',
          '가능 여부와 가능한 일정을 ' + ctx.replyBy + '까지 회신해 주시면 세부 사항을 협의드리겠습니다.',
          '',
          '감사합니다.',
          `${window.AI360Config.ORG_NAME} ${ctx.deptName} 교육 담당자 드림`
        ].join('\n');
      }
    }
  };

  /* ---------- 담당자: 섭외 요청 문자 ---------- */
  TASKS.recruit_sms = {
    label: '섭외 요청 문자 AI 초안',
    instruction: '외부 강사에게 보낼 강의 섭외 요청 휴대전화 문자를 작성하십시오. 200자 이내, 인사·교육명·희망 일시·회신 요청·발신 부서 포함, 이모지 금지.',
    builtin(ctx) {
      return `[${window.AI360Config.ORG_NAME}] ${ctx.instructorName} ${ctx.instructorTitle}님, 안녕하십니까. ${ctx.deptName}입니다. 「${ctx.courseTitle}」(${ctx.proposedDate || '일정 협의'}) 강의를 요청드리고자 연락드립니다. 자세한 내용은 메일로 보내드렸으며, 가능 여부를 ${ctx.replyBy} 회신 부탁드립니다. 감사합니다. (문의 ${ctx.contact})`;
    }
  };

  /* ---------- 담당자: 섭외 확정 안내문 (메일) ---------- */
  TASKS.guide_notice = {
    label: '강의 확정 안내문 AI 초안',
    instruction:
      '강의가 확정된 외부 강사에게 보낼 안내 메일을 작성하십시오. 첫 줄은 "제목: ..." 형식.\n' +
      '반드시 포함: ① 확정 감사 인사 ② 교육 개요(교육명·일시·장소) ③ 교과과정(강의안·실습자료) 제출 요청과 기한 ④ 교육 당일 안내(도착 시각, 청사 출입 시 신분증 지참, 출입 등록 절차, 주차·찾아오는 길) ⑤ 강사수당 지급 서류(신분증 사본·통장 사본 등) 안내 ⑥ 담당 부서·연락처. 개조식 ○ 사용.',
    builtin(ctx) {
      return [
        `제목: [${window.AI360Config.ORG_NAME}] 「${ctx.courseTitle}」 강의 확정 및 준비사항 안내`,
        '',
        `${ctx.instructorName} ${ctx.instructorTitle}님께,`,
        '',
        `안녕하십니까. ${window.AI360Config.ORG_NAME} ${ctx.deptName}입니다.`,
        '바쁘신 가운데 강의를 수락해 주셔서 깊이 감사드립니다. 아래와 같이 교육이 확정되어 준비사항을 안내드립니다.',
        '',
        '■ 교육 개요',
        `○ 교육명: ${ctx.courseTitle}`,
        `○ 일시: ${ctx.date}`,
        `○ 장소: ${ctx.place}`,
        '',
        '■ 교과과정(강의안) 제출 요청',
        `○ 강의 시간표(세부 목차)와 강의자료(PPT·실습 파일)를 ${ctx.syllabusDue}까지 회신 메일로 보내 주시기 바랍니다.`,
        '○ 교육생 사전 배포 및 실습 PC 환경 점검(프로그램 설치·인터넷 연결)에 활용하겠습니다.',
        '',
        '■ 교육 당일 안내',
        `○ 도착: ${ctx.arrive}까지 교육장 도착 (장비 연결·리허설)`,
        '○ 신분증 지참: 정부청사 출입 시 신분증(주민등록증·운전면허증 등)이 반드시 필요합니다.',
        '○ 출입 등록: 담당자가 사전에 방문 등록을 해 두며, 안내데스크에서 신분증 확인 후 출입증을 받으시면 됩니다.',
        '○ 찾아오는 길·주차: 청사 방문 주차 등록이 필요하시면 차량번호를 회신해 주십시오.',
        '',
        '■ 강사수당 지급 서류',
        '○ 강의 당일 또는 사전 메일로 신분증 사본, 통장 사본, 강사 이력서(최초 1회)를 제출해 주십시오.',
        '',
        '궁금하신 사항은 아래 연락처로 문의해 주십시오. 다시 한 번 감사드립니다.',
        '',
        `${window.AI360Config.ORG_NAME} ${ctx.deptName} 교육 담당자 드림 (☎ ${ctx.contact})`
      ].join('\n');
    }
  };

  /* ---------- 담당자: 섭외 확정 안내 문자 ---------- */
  TASKS.guide_sms = {
    label: '강의 확정 안내 문자 AI 초안',
    instruction: '강의가 확정된 외부 강사에게 보낼 안내 문자를 작성하십시오. 250자 이내, 교육명·일시·장소, 강의안 제출 기한, 도착 시각, 신분증 지참 필수, 문의처 포함. 이모지 금지.',
    builtin(ctx) {
      return `[${window.AI360Config.ORG_NAME}] ${ctx.instructorName} ${ctx.instructorTitle}님, 「${ctx.courseTitle}」 강의가 확정되었습니다. 일시: ${ctx.date} / 장소: ${ctx.place}. 강의안·실습자료는 ${ctx.syllabusDue}까지 메일로 부탁드립니다. 당일 ${ctx.arrive}까지 도착해 주시고, 청사 출입을 위해 신분증을 꼭 지참해 주십시오. 문의 ${ctx.deptName} ${ctx.contact}`;
    }
  };

  /* ---------- 성과관리: 선택 과정 교육성과 종합 보고서 ---------- */
  TASKS.perf_report = {
    label: 'AI 교육성과 종합 보고서',
    instruction:
      '선택된 여러 교육과정의 실적·만족도·자유의견을 비교 분석하여 교육성과 종합 보고서를 작성하십시오. 첫 줄은 보고서 제목.\n' +
      '구성: ■ 개요(대상 과정 수·기간·총 신청/수료/이수율/참여율/평균 만족도) / ■ 과정별 비교(과정마다 한 줄: 수료·이수율·만족도) / ' +
      '■ 성과 분석(우수 과정과 그 이유, 낮은 과정과 원인) / ■ 시사점(3개) / ■ 개선점(자유의견·최저 문항 근거, 실행 가능한 조치 3개) / ■ 향후 계획. 40줄 이내, 수치는 근거 데이터만 사용.',
    builtin(ctx) {
      const cs = ctx.courses || [];
      const L = [];
      if (!cs.length) return '교육성과 종합 보고\n■ 개요\n○ (데이터 부족) 선택된 교육과정이 없습니다.';
      const en = cs.reduce((a, c) => a + c.enrolled, 0); const cm = cs.reduce((a, c) => a + c.completed, 0); const el = cs.reduce((a, c) => a + c.eligible, 0);
      const sats = cs.filter((c) => c.satAvg !== null);
      const satAvg = sats.length ? sats.reduce((a, c) => a + Number(c.satAvg), 0) / sats.length : 0;
      const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
      L.push(`AI 역량강화 교육 성과 종합 보고 (${cs.length}개 과정)`);
      L.push('■ 개요');
      L.push(`○ 대상: ${cs.length}개 과정 (${ctx.period}) · 필수 ${cs.filter((c) => c.required).length}개`);
      L.push(`○ 신청 ${en.toLocaleString()}명 → 수료 ${cm.toLocaleString()}명 · 이수율 ${pct(cm, en)}% · 참여율 ${pct(cm, el)}% (대상 ${el.toLocaleString()}명)`);
      if (sats.length) L.push(`○ 평균 만족도 ${fmt2(satAvg)}점/5점 (조사 완료 ${sats.length}개 과정)`);
      L.push('■ 과정별 비교');
      cs.forEach((c) => L.push(`○ ${c.title} — 수료 ${c.completed}명 · 이수율 ${c.completionRate}% · 참여율 ${c.participationRate}%${c.satAvg !== null ? ` · 만족도 ${fmt2(c.satAvg)}` : ' · 만족도 조사 전'}`));
      L.push('■ 성과 분석');
      const bySat = sats.slice().sort((a, b) => b.satAvg - a.satAvg);
      const byRate = cs.filter((c) => c.enrolled).slice().sort((a, b) => b.completionRate - a.completionRate);
      if (bySat[0]) L.push(`○ 만족도 최우수: 「${bySat[0].title}」 ${fmt2(bySat[0].satAvg)}점${bySat[0].topic ? ` (${bySat[0].topic})` : ''}`);
      if (byRate[0]) L.push(`○ 이수율 최우수: 「${byRate[0].title}」 ${byRate[0].completionRate}%`);
      if (bySat.length > 1) L.push(`○ 만족도 최저: 「${bySat[bySat.length - 1].title}」 ${fmt2(bySat[bySat.length - 1].satAvg)}점 — 과정 간 편차 ${fmt2(bySat[0].satAvg - bySat[bySat.length - 1].satAvg)}점`);
      if (byRate.length > 1) L.push(`○ 이수율 최저: 「${byRate[byRate.length - 1].title}」 ${byRate[byRate.length - 1].completionRate}% — 신청 후 미참석 관리 필요`);
      const items = (ctx.satItemAvgs || []).slice().sort((a, b) => a.avg - b.avg);
      const lab = ctx.itemLabels || {};
      const { bads, goods } = analyzeComments(ctx.comments || []);
      L.push('■ 시사점');
      if (goods[0]) L.push(`○ 「${goods[0][0]}」 긍정 의견 ${goods[0][1].pos}건 — 실무 중심 설계가 만족도를 견인`);
      if (items.length) L.push(`○ 문항별로 「${lab[items[items.length - 1].id] || items[items.length - 1].id}」(${fmt2(items[items.length - 1].avg)})가 가장 높고 「${lab[items[0].id] || items[0].id}」(${fmt2(items[0].avg)})가 가장 낮음`);
      const weak = (ctx.domainAverages || []).slice().sort((a, b) => a.score - b.score)[0];
      if (weak) L.push(`○ 역량진단 최저 영역 「${weak.domain}」(${fmt1(weak.score)}점) 연계 과정 확대 필요`);
      L.push('■ 개선점');
      const acts = bads.slice(0, 3).map(([k, v]) => `${k} 관련 의견 ${v.neg}건 → ${ACTION_MAP[k] || '운영 보완'}`);
      if (items[0] && items[0].id === 'S4') acts.push('교육 장소·환경 문항 최저 → 교육장 사전 점검 체크리스트 적용');
      if (byRate.length > 1 && byRate[byRate.length - 1].completionRate < 80) acts.push('이수율이 낮은 과정은 D-1 참석 재안내 문자와 부서 담당자 독려 병행');
      (acts.length ? acts : ['현행 운영 방식을 유지하고 우수 과정 설계를 표준 모델로 확산']).slice(0, 4).forEach((a) => L.push(`○ ${a}`));
      L.push('■ 향후 계획');
      L.push('○ 우수 과정(만족도·이수율 상위)을 차기 연도 정례 과정으로 편성하고 강사 재초빙');
      L.push('○ 진단 보완 영역 중심으로 신규 과정 개설, 수료 실적은 e사람 상시학습 자동 반영');
      L.push(`※ ${cs.length}개 과정 실적과 자유의견 ${(ctx.comments || []).length}건을 근거로 작성되었습니다.`);
      return L.join('\n');
    }
  };

  /* ---------- 담당자: 교육계획서 초안 ---------- */
  TASKS.course_plan = {
    label: '교육계획서 AI 초안',
    instruction:
      '공공기관 집합교육 계획서 초안을 작성하십시오. 첫 줄은 계획서 제목("「교육명」 운영 계획").\n' +
      '구성: ■ 추진 배경 및 목적(진단 결과 수치 근거) / ■ 교육 개요(교육명·일시·장소·대상·정원·강사) / ■ 교육 내용(시간대별 시간표, 이론·실습 구분) / ' +
      '■ 운영 방법(QR 신청·출석, 만족도 조사, 상시학습 인정) / ■ 이전 과정 개선 반영 사항(자유의견 근거) / ■ 기대 효과 / ■ 행정 사항. 개조식, 40줄 이내.',
    builtin(ctx) {
      const [sh, sm] = (ctx.time.split('~')[0] || '14:00').split(':').map(Number);
      const total = Math.max(60, Math.round(ctx.hours * 60));
      const t = (min) => { const m = sh * 60 + sm + Math.round(min / 5) * 5; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
      const blocks = [
        [0, 10, '오리엔테이션', '교육 목적 안내, QR 출석 확인'],
        [10, Math.round(total * 0.3), '이론', `${ctx.topic} 핵심 개념과 공공부문 적용 사례`],
        [Math.round(total * 0.3), Math.round(total * 0.35), '휴식', ''],
        [Math.round(total * 0.35), total - 20, '실습', `부서 실제 업무 과제로 ${ctx.topic} 실습 (개인·조별)`],
        [total - 20, total - 5, '질의응답·공유', '실습 결과 공유, 현업 적용 계획 작성'],
        [total - 5, total, '마무리', '만족도 QR 응답, 수료 안내']
      ];
      const weak = (ctx.relatedDomains || []).slice().sort((a, b) => a.orgAvgScore - b.orgAvgScore)[0];
      const L = [];
      L.push(`「${ctx.courseTitle}」 운영 계획`);
      L.push('■ 추진 배경 및 목적');
      if (weak) L.push(`○ 2026년 AI 역량 진단 결과 「${weak.domain}」 영역 기관 평균 ${weak.orgAvgScore}점으로 보완 필요 (전체 평균 ${ctx.orgAvgScore}점)`);
      L.push(`○ ${ctx.topic} 실무 교육으로 직원의 업무 적용 역량을 높이고, 진단 → 교육 → 피드백으로 이어지는 체계적 역량 관리 실현`);
      L.push('■ 교육 개요');
      L.push(`○ 교육명: ${ctx.courseTitle}`);
      L.push(`○ 일시: ${ctx.date || '(일자 확정 필요)'} ${ctx.time} (${ctx.hours}시간)`);
      L.push(`○ 장소: ${ctx.place}`);
      L.push(`○ 대상·정원: ${ctx.target} / ${ctx.capacity}명`);
      L.push(`○ 강사: ${ctx.instructor || '(섭외 중)'}${ctx.instructorStyle ? ` — ${ctx.instructorStyle} 방식` : ''}`);
      L.push('■ 교육 내용 (시간표)');
      blocks.forEach(([a, b, k, c]) => { if (b > a) L.push(`○ ${t(a)}~${t(b)} [${k}] ${c}`.trim()); });
      L.push('■ 운영 방법');
      L.push('○ AI 360 신청 QR로 사전 신청, 당일 현장 QR로 출석(장소) 인증');
      L.push('○ 종료 직후 만족도 QR(5문항+자유의견) 응답, 결과보고서 AI 초안 작성');
      L.push(`○ 수료자 상시학습 ${ctx.hours}시간 인정, e사람 자동 반영`);
      L.push('■ 이전 과정 개선 반영 사항');
      if ((ctx.previousSameTopic || []).length) ctx.previousSameTopic.forEach((pc) => L.push(`- 직전 「${pc.title}」 만족도 ${Number(pc.satAvg).toFixed(2)}점 · 수료율 ${Number(pc.completionRate).toFixed(1)}%`));
      if ((ctx.lessonsFromFeedback || []).length) ctx.lessonsFromFeedback.forEach((x) => L.push(`○ ${x.issue} 관련 의견 ${x.count}건 → ${ACTION_MAP[x.issue] || '운영 보완'}`));
      else L.push('○ 동일 주제 이전 과정 개선 요청 없음 — 표준 운영');
      L.push('■ 기대 효과');
      L.push(`○ 참여 직원의 ${ctx.topic} 업무 적용 역량 향상 및 차기 진단 시 관련 영역 점수 개선`);
      L.push('○ 우수 실습 사례를 부서 간 공유하여 기관 전반 AI 활용 확산');
      L.push('■ 행정 사항');
      L.push('○ 강사수당: 기관 강사수당 지급 기준 적용 (세부 금액 별도 산정)');
      L.push('○ 교육장·실습 PC·네트워크 사전 점검(D-1), 청사 출입 사전 등록');
      L.push(`○ 담당: ${ctx.deptName}`);
      return L.join('\n');
    }
  };

  /* ---------- 담당자: AI 업무비서 자유 질문 (LLM 연결 시) ---------- */
  // 대화용 시스템 프롬프트 (개선 4) — 문서용 GUARD(개조식 ■○-)와 분리해 자연스러운 대화체로 답변
  const CHAT_GUARD = () => [
    `당신은 ${window.AI360Config.ORG_NAME} 교육 운영 담당자를 돕는 AI 업무비서(또는 교육생을 돕는 교육 도우미)입니다.`,
    '규칙:',
    '1. [근거 데이터]에 있는 사실·수치만 사용합니다. 없는 수치·일정·인명은 절대 만들지 말고 "지금 데이터에는 없어요"라고 말합니다.',
    '2. 날짜 계산(오늘·이번 주·다음 주·마감 임박)은 근거 데이터의 today를 기준으로 합니다.',
    '3. 존댓말 대화체로 핵심부터 답합니다. 2~6문장 또는 짧은 목록(각 줄 "- "로 시작). 공문서 기호(■, ○)는 쓰지 않습니다.',
    '4. 등록·발송·신청처럼 데이터를 바꾸는 일은 직접 처리했다고 말하지 말고, 어느 화면(교육 만들기·신청받기·교육 당일·마무리·설정)에서 하면 되는지 안내합니다.',
    '5. 이전 대화의 "그 과정", "거기" 같은 말은 [대화 맥락]의 대상으로 해석합니다.',
    '6. 주민번호·연락처 등 개인정보는 출력하지 않습니다.'
  ].join('\n');

  TASKS.assistant_free = {
    label: 'AI 업무비서 답변',
    system: CHAT_GUARD,
    instruction:
      '아래 [근거 데이터]만 근거로 마지막 질문에 답하십시오. AI 360 사용법·메뉴·제도(상시학습·e사람·수료·역량진단 등)를 묻는 질문은 근거 데이터의 guide(AI 360 안내서 항목)를 근거로 답하고, 안내서에 없는 메뉴·기능은 있다고 말하지 마십시오. 답을 모르면 모른다고 하고, 확인할 수 있는 화면이나 대신 물어볼 수 있는 질문 예시 하나를 제안하십시오.',
    builtin(ctx) {
      return `「${ctx.question}」에 대해 정해진 업무 명령으로 처리하지 못했습니다.\n○ 예) 오늘 할 일 알려줘 / 바이브코딩 12월 강사 추천해줘 / 미신청자 독려해줘 / 상시학습 미반영 처리해줘`;
    }
  };

  /* =========================================================================
   * 실행 진입점
   * ========================================================================= */
  async function run(taskId, ctx, opts = {}) {
    const task = TASKS[taskId];
    if (!task) throw new Error('알 수 없는 AI 태스크: ' + taskId);
    const cfg = opts.cfg || getConfig();
    const t0 = performance.now();
    let text = '';
    let mode = 'builtin';
    let warning = '';

    if (isLLMMode(cfg) && !opts.forceBuiltin) {
      try {
        // 대화형 태스크: 별도 시스템 프롬프트 + 최근 대화 이력(ctx.history)을 메시지로 전달
        const sys = typeof task.system === 'function' ? task.system() : (task.system || GUARD);
        const hist = Array.isArray(ctx.history) ? ctx.history.slice(-6) : [];
        const body = Object.assign({}, ctx); delete body.history;
        text = await callLLM([
          { role: 'system', content: sys },
          ...hist.map((h) => ({ role: h.role === 'user' ? 'user' : 'assistant', content: String(h.text || '').slice(0, 600) })),
          { role: 'user', content: userPrompt(task.instruction, body) }
        ], cfg);
        mode = 'llm';
      } catch (e) {
        warning = `LLM 호출 실패(${e.message || e}) — 내장 엔진으로 대체 생성했습니다.`;
        text = task.builtin(ctx);
      }
    } else {
      // 내장 엔진도 체감 대기 시간을 짧게 두어 생성 흐름을 시각화
      await new Promise((r) => setTimeout(r, 450));
      text = task.builtin(ctx);
    }

    const ms = Math.round(performance.now() - t0);
    const result = {
      task: taskId,
      label: task.label,
      text,
      parsed: task.parse ? task.parse(text) : null,
      mode,
      model: mode === 'llm' ? cfg.model : 'AI360-builtin-v1',
      ms,
      warning,
      context: ctx
    };
    logUsage(result);
    return result;
  }

  function logUsage(r) {
    try {
      const Store = window.AI360Store;
      const db = Store.getDB();
      if (!Array.isArray(db.ai_logs)) db.ai_logs = [];
      db.ai_logs.unshift({ at: Store.nowStr(), task: r.label, mode: r.mode, model: r.model, ms: r.ms, warning: r.warning || '' });
      db.ai_logs = db.ai_logs.slice(0, 50);
      Store.saveDB(false);
    } catch (e) { /* ignore */ }
  }

  /* =========================================================================
   * 화면 표시 보조: 개조식 텍스트 → HTML
   * ========================================================================= */
  function renderText(text) {
    const esc = window.AI360Utils.esc;
    return String(text || '').split('\n').map((line) => {
      const t = line.trim();
      if (!t) return '<div class="ai-gap"></div>';
      if (t.startsWith('■')) return `<div class="ai-h">${esc(t)}</div>`;
      if (t.startsWith('○')) return `<div class="ai-li">${esc(t)}</div>`;
      if (t.startsWith('-')) return `<div class="ai-sub">${esc(t)}</div>`;
      if (t.startsWith('※')) return `<div class="ai-note">${esc(t)}</div>`;
      if (/^\[.+\]$/.test(t)) return `<div class="ai-h">${esc(t)}</div>`;
      return `<div class="ai-p">${esc(t)}</div>`;
    }).join('');
  }

  /**
   * 공통 결과 패널 HTML (모드 배지 + 본문 + 근거 데이터 펼치기)
   */
  function resultPanelHTML(r, extraActions = '') {
    const esc = window.AI360Utils.esc;
    return `
      <div class="ai-result">
        <div class="ai-result-head">
          <span class="ai-badge ${r.mode === 'llm' ? 'llm' : 'builtin'}">${r.mode === 'llm' ? '🤖 LLM' : '⚙️ 내장 엔진'} · ${esc(r.model)}</span>
          <span class="ai-meta">${esc(r.label)} · ${(r.ms / 1000).toFixed(1)}초</span>
          <div class="ai-result-actions">
            <button class="btn btn-xs btn-outline" data-ai-copy>📋 복사</button>
            ${extraActions}
          </div>
        </div>
        ${r.warning ? `<div class="info-Banner warn mb-8">${esc(r.warning)}</div>` : ''}
        <div class="ai-text">${renderText(r.text)}</div>
        <details class="ai-evidence">
          <summary>🔎 AI에 전달한 근거 데이터 보기 (개인 식별정보 제외)</summary>
          <pre>${esc(JSON.stringify(r.context, null, 1))}</pre>
        </details>
      </div>
    `;
  }

  function loadingHTML(label) {
    const esc = window.AI360Utils.esc;
    return `<div class="ai-loading"><span class="ai-spinner"></span> ${esc(label)} 생성 중… <small>(${esc(modeLabel())})</small></div>`;
  }

  /**
   * mountEl 안에서 태스크를 실행하고 결과 패널을 그린 뒤 결과를 반환
   */
  async function runInto(mountEl, taskId, ctx, extraActions) {
    if (!mountEl) return null;
    mountEl.innerHTML = loadingHTML(TASKS[taskId].label);
    const r = await run(taskId, ctx);
    mountEl.innerHTML = resultPanelHTML(r, extraActions || '');
    mountEl.querySelector('[data-ai-copy]')?.addEventListener('click', () => {
      window.AI360Utils.copyText(r.text);
    });
    return r;
  }

  window.AI360AI = {
    PRESETS,
    TASKS,
    getConfig,
    saveConfig,
    isLLMMode,
    modeLabel,
    testConnection,
    autoConnect,
    detectLocalModels,
    chat: (messages, opts) => callLLM(messages, null, opts),
    run,
    runInto,
    renderText,
    resultPanelHTML,
    loadingHTML,
    analyzeComments
  };
})();
