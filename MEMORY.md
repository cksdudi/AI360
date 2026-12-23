# AI360 프로젝트 메모

- 원본(읽기전용 취급): C:\Users\user\.antigravity-ide\AI360 (바닐라 JS SPA, index.html 열면 실행, 제출서류 zip 43MB는 읽지 말 것)
- 목표: 9단계 교육관리 흐름을 필수 4단계로 줄이고 나머지는 필요 시 열어보는 구조로 개편. 수정본은 이 프로젝트 폴더에 저장(원본 보존).
- 2026-12-18: 코드 분석 후 개선안 1차 제시(번호 A1~E3). 사용자 승인 전에는 파일 수정 금지. 승인 받은 항목만 수정.
- 핵심 코드 위치: js/app.js MENUS(메뉴), js/views-v5.js EDU_FLOW/STAGES(흐름바), js/views-ai.js 강사섭외·교육계획(planRecs가 섭외 수락건을 교육계획 전제로 요구), js/ace-v7.js STEPS(9단계 체계도), js/views-admin.js 과정 워크스페이스(안내발송·결과보고 확정 등).
- 승인되면: 원본을 이 폴더로 복사 → 승인 항목만 수정 → README 업무시간 표 재산정.

- 2026-12-18 개편 완료(승인 항목 A1~D5 전체, D2 파일명 버전 정리는 보류). 흐름 4단계: 교육 만들기→신청받기→교육 당일→마무리(내부 id edu-plan/edu-demand/edu-attend/edu-report). 메뉴 정의는 js/flow-config.js(AI360Flow), 홈·분석·연간·설정 탭은 js/views-flow.js. 예전 메뉴 id는 LEGACY 매핑으로 자동 연결. 자동 상태 전환은 autoStatus 플래그 신규 교육만. README 시간표 14.3h→2h(▼86%)로 재산정.
- 검증 방법: file:// 불가, 서버 실행 불가 → REPL에서 index.html을 about:blank 탭에 인라인 주입(localStorage 메모리 대체, DOMContentLoaded 수동 발송)하여 모든 메뉴 순회, 콘솔 오류 0건 확인.
- 남은 잔재(동작 무관): ace-v7.js의 9단계 체계도(renderAce)는 홈 교체로 미사용 상태.
- 2026-12-21: AI 업무비서 지식베이스 추가 — js/knowledge.js(AI360KB, 항목 ENTRIES·search·STRONG 4/WEAK 2.5), index.html에서 assistant.js 앞에 로드. assistant.js: 사용법 말투(HOWTO_RE·물음표) + 데이터 말투 아님(DATA_RE) + 과정명 없음 + 안내서 점수≥4 + 업무 의도 점수<8이면 안내서 답변(guideAnswer). 교육생은 점수≥7이고 개인 데이터 의도(qr·mat·rec·mine·register)가 아닐 때만. freeAnswer·stuFree는 LLM에 snapshot.guide로 안내서 항목 전달, LLM 없으면 안내서 그대로 답변. ai-engine.js assistant_free 지시문에 guide 근거 규칙 추가. 검증: jsdom으로 index.html 로드 후 관리자 30여 개·교육생 15개 질문 라우팅 확인, 오류 0건.
- 2026-12-22: 왼쪽 사이드 메뉴를 헤더 아래 상단 메뉴바(#app-topnav, renderTopNav)로 이동 — 데스크탑(921px 이상)은 사이드바 숨김, 920px 이하는 기존 햄버거 드로어 유지. 사이드바의 [플랫폼 소개] 버튼 삭제, 플랫폼 소개는 좌측 상단 AI 360 로고(#brand-home-btn)로만 진입. 시연 가이드 버튼은 상단 [시연 도구] 한 곳만 남기고 플랫폼 소개 화면의 큰 버튼 삭제.
- 2026-12-22: 헤더 로고 옆 슬로건(교육 업무, AI가 한 바퀴에) 삭제, 사용자·권한 표시(이름 칩)를 상단 메뉴바에서 헤더 오른쪽 끝(#header-user-mount)으로 이동. 플랫폼 소개의 360 원(Loop.ringSVG)을 히어로에서 빼서 「문제→해결」 표 왼쪽(.ixm-wrap > .ixm-ring)으로 이동.
- 2026-12-22: 플랫폼 소개의 「업무시간 14.3시간 → 2시간」 단계별 카드를 독립 카드에서 삭제하고, 히어로의 「업무시간 단축」 카드(#ix-time-toggle)를 누르면 바로 아래에 펼쳐지는 패널(#ix-time-panel)로 이동.
- 2026-12-22: 플랫폼 소개 카드의 AI 업무 에이스·AI 분석가·AI 역량 코치 배지를 각 메뉴 링크(admin-home·admin-edu-status·admin-comp-status)로 변경. 교육 만들기(views-ai.js)에 「교육 구분: 선택교육/필수교육」 선택 추가 → course.required 저장(이전엔 항상 false).
- 2026-12-22: 등록된 교육 정보 수정 기능 추가 — Store.updateCourse(courseId, patch)(이수시간 재계산·수료자 인정시간 정정·안내문 문안 갱신·정원<신청인원 차단·감사로그), 교육 워크스페이스 상단 [✏️ 정보 수정] 버튼 → openCourseEditModal(views-admin.js). 안내서 항목 edit-course 추가.
- 2026-12-22: 교육 정보 수정 진입점 추가 — 교육과정 목록(views-v5.js) 각 행 교육명 옆 [✏️ 수정](data-ls-edit), ① 교육 만들기(views-ai.js) 상단 「이미 등록한 교육을 고치려면」 선택+[정보 수정](#cr-edit-pick/#cr-edit-open). 모두 AI360AdminViews.openCourseEditModal 사용.
- 2026-12-22: 외부 평가서의 개선 로드맵 3~6단계 반영(1·2단계 SSO/서버/실연계는 미착수). 새 파일 js/metrics.js(AI360Metrics: 지표 DEFS·compute·effect·quality, 가상/입력 구분 source), js/growth.js(AI360Curate 추천·AI360Growth 여권/평가/활용사례), js/ax-views.js(AI360AX 히트맵·AX 성과·지표 기준), js/gov-share.js(AI360Share 표준 파일), css/growth.css, data/ai360-exchange.schema.json. 메뉴 수는 그대로, SUBTABS(views-flow.js)에 탭만 추가. 추천은 AI360Curate 한 곳으로 통합(홈·도우미·학습 코치 공용). 교육 전후 비교는 Metrics.effect() 한 곳(Loop.growth·보고서·엑셀 공용)이며 가상데이터가 섞이면 「효과 판단에 쓸 수 없음」 표시. DB 추가 키: ax_cases·case_uses·pulses·skill_checks·peer_orgs·metricConfig·orgProfile·work_areas(기존 저장 데이터는 자동 보강).
- 2026-12-22 함께 고친 오류: 교육 삭제 후 새 교육 번호 중복, 대시보드 엑셀 만족도 NaN·다운로드 인자 순서, 기관장 보고서의 총원 1,000명 고정·역량점수 회차 중복 집계·이수율(건수→실인원).
- 검증 방법 추가: Playwright로 file:// 직접 열어 권한 5종 전 메뉴 순회 + 등록→확인→집계, 내보내기→가져오기 시나리오 점검.
- 2026-12-23: 필수교육 이수율을 그룹별 기준으로 변경. js/required.js(AI360Req) 신설 — db.groupConfig{groups(name·need), ranks(직급→그룹), members(개인 지정)}, course.reqGroups(비어 있으면 신청 대상 직급의 그룹). 이수율 계산은 AI360Req.stat() 한 곳(Metrics.requiredStat·Store.computeUnitAnalytics 공용). 화면: 분석·보고 › 필수교육 이수(그래프 1/2/3개 이상 + 설정), 교육생 명단의 그룹 선택·엑셀 7번째 「그룹」 열, 교육 만들기/수정의 필수 대상 그룹, 담당자·교육생 화면 반영. metricConfig.reqRule은 폐지(기존 「전부」 설정은 그룹 기준으로 승계), 지표 버전 1.1.
- 2026-12-23: 플랫폼 소개 배너 4개는 배너 전체가 이동 버튼(▼86%만 단계별 업무시간 펼침·접힘). 브라우저 뒤로/앞으로 지원(app.js initNav + Store.getNavSnapshot/restoreNavSnapshot: 화면·권한·스크롤 복원, 전 화면 공통). AI 모델 연결 설정 오른쪽 안내는 프리셋별(views-ai.js AI_GUIDES)이며 프리셋을 바꾸면 API 키 칸을 비움(다른 회사 키 전송 방지). EXAONE 3.5는 비상업·연구용 라이선스라 안내에 확인 문구 표시.
- 2026-12-23: 필수교육 그룹 A·B·C → 교육대상 구분 T 전체·E 간부·L AI리더·O 기타로 교체(db.groupConfig v:2 {need, exeRanks, members:{직원id:{T,E,L,O}}}, 이전 A·B·C 설정은 자동 변환). 한 사람이 여러 구분에 해당 가능, 교육생 명단에 체크 칸 4개. 교육 만들기·수정의 「교육 구분(선택/필수)」은 「필수교육 여부」 체크 하나로 변경. 지표 버전 1.2.
- 2026-12-23: 가상 교육생 1,000명·강사 20명 이름을 고려·조선 역사 인물 이름으로 교체(employees-data.js, seed.js, ext-store.js POOL_SEED, 엑셀 2종, 예시 문구). 예전 이름이 저장된 브라우저는 ext-store.js refreshSampleNames()가 한 번 자동 교체(db.meta.nameSet='history', 확인값 비교라 직접 올린 이름은 유지). 새 예시 이름을 추가할 때도 역사 인물 이름을 사용할 것.
- 2026-12-23: index.html의 js·css 주소에 ?v=날짜 표시 추가(브라우저가 예전 파일을 쓰는 것 방지). js·css를 고쳐 배포할 때 이 값도 함께 올릴 것.
- 2026-12-23: ollama-connect.bat가 한글(UTF-8)과 LF 줄바꿈 때문에 cmd에서 깨져 실행되던 문제 수정. 이 파일은 영문(ASCII)과 CRLF 줄바꿈만 사용할 것(.gitattributes로 줄바꿈 변환 방지).
- 2026-12-23: 교육 만들기 오른쪽에 「전체 강의」 목록(views-ai.js courseSideHTML) 추가. 등록 후 ② 신청받기로 자동 이동하지 않고 이 화면에 남아 「방금 등록」 표시와 생성 확인 상자(목록·QR·안내문·발송 여부를 저장 데이터로 확인)를 보여 줌. 1180px 이하는 아래로 배치.
- 2026-12-23: 교육 만들기 상단 「이미 등록한 교육」 줄 삭제(수정은 오른쪽 목록). 하단 버튼을 [교육등록]·[교육계획서 초안]·[안내발송] 3개로 분리하고 계획서 자동 작성은 없앰(버튼을 누를 때만). 등록하면 입력칸은 잠기고 state.create.courseId로 이어짐, 다른 화면으로 가면 초기화. AI 초안은 course_reports[].plan.aiText에 저장.
