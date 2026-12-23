/**
 * AI 360 — 메인 애플리케이션 컨트롤러
 * 1. 상단 글로벌 바 (5단계 시연 사용자 전환, 나의 화면 ↔ 관리 화면 전환, 샘플 데이터 초기화, 발표 시연 가이드)
 * 2. 좌측 상단 AI 360 클릭 시 "플랫폼 특장점 소개 페이지"
 * 3. 캘린더 날짜 범위 설정 기반 "대시보드 & 기관장 1페이지 보고서 PDF 다운로드" 엔진
 *    - PDF 파일 직접 다운로드 (html2pdf) 및 A4 인쇄 지원
 *    - 기관장 보고서 엄격한 A4 단 1장 규격 (2페이지 초과 방지 및 요약)
 * 4. 모바일 반응형 사이드 드로어 및 하단 탭 바 (Bottom Navigation Bar)
 * 5. 모바일 QR 스캔 시뮬레이터 모달, 구성원 드릴다운 모달, A4 공문서 인쇄 제어
 */
(function () {
  'use strict';

  const { esc, showToast, exportToXLSX } = window.AI360Utils;
  const { SATISFACTION_ITEMS, ASSESSMENT_ITEMS, getGradeInfo, formatTargetSummary } = window.AI360Seed;
  const Store = window.AI360Store;
  const Charts = window.AI360Charts;

  // (v8) 메뉴 구성은 flow-config.js 한 곳에서 정의 — 총괄 5개 · 교육생 4개 · 담당자 1개
  const MENUS = {
    personal: window.AI360Flow.PERSONAL_MENUS,
    manager: window.AI360Flow.MANAGER_MENUS,
    admin: window.AI360Flow.ADMIN_MENUS
  };

  // 모바일 사이드바 드로어 제어 함수
  function openSidebar() {
    const sidebar = document.getElementById('app-sidebar');
    const backdrop = document.getElementById('sidebar-backdrop');
    const btn = document.getElementById('mobile-menu-btn');
    if (sidebar) sidebar.classList.add('open');
    if (backdrop) backdrop.classList.add('open');
    if (btn) btn.classList.add('active');
    document.body.classList.add('sidebar-locked');
  }

  function closeSidebar() {
    const sidebar = document.getElementById('app-sidebar');
    const backdrop = document.getElementById('sidebar-backdrop');
    const btn = document.getElementById('mobile-menu-btn');
    if (sidebar) sidebar.classList.remove('open');
    if (backdrop) backdrop.classList.remove('open');
    if (btn) btn.classList.remove('active');
    document.body.classList.remove('sidebar-locked');
  }

  function toggleSidebar() {
    const sidebar = document.getElementById('app-sidebar');
    if (sidebar && sidebar.classList.contains('open')) {
      closeSidebar();
    } else {
      openSidebar();
    }
  }

  function demoToolsOpen() {
    try { return localStorage.getItem('ai360.demoTools') === '1'; } catch (e) { return false; }
  }

  function getMenuListForSession(session) {
    if (session.role === 'student' || session.viewMode === 'personal') {
      return MENUS.personal;
    }
    if (session.role === 'admin') {
      return MENUS.admin;
    }
    return MENUS.manager;
  }

  function renderApp() {
    const db = Store.getDB();
    const session = Store.getSession();
    const emp = Store.getEmployeeById(session.employeeId) || db.employees[0];
    const roleMeta = Store.ROLE_META[session.role];
    const unitInfo = Store.getManagerUnitForEmployee(session.role, emp.id);

    renderHeaderControls(db, session, emp, roleMeta, unitInfo);
    renderSidebar(session, emp, roleMeta, unitInfo);
    renderTopNav(session, emp, roleMeta, unitInfo);
    renderBottomNav(session);

    const mainEl = document.getElementById('app-main-view');
    if (!mainEl) return;

    // AI 360 특장점 소개 페이지 선택 시
    if (session.activeMenu === 'platform-intro') {
      renderPlatformIntro(mainEl);
      return;
    }

    if (session.role === 'student' || session.viewMode === 'personal') {
      window.AI360StudentViews.renderStudentMenu(session.activeMenu, mainEl);
    } else if (session.role === 'admin') {
      window.AI360AdminViews.renderAdminMenu(session.activeMenu, mainEl);
    } else {
      window.AI360ManagerViews.renderManagerMenu(session.activeMenu, mainEl);
    }
    // (v8) 사이드 메뉴에서 뺀 보조 화면(진단 · 교재 · 성장기록 / 구성원 · 독려)을 화면 안 탭으로 연결
    if (window.AI360FlowViews && window.AI360FlowViews.decorate) window.AI360FlowViews.decorate(session, mainEl);
  }

  function renderHeaderControls(db, session, emp, roleMeta, unitInfo) {
    const switcherMount = document.getElementById('header-controls-mount');
    if (!switcherMount) return;

    let personaOptions = [];
    if (session.role === 'student') {
      const presets = ['EMP-0085', 'EMP-0086', 'EMP-0002', 'EMP-0145', 'EMP-0780', 'EMP-0999'];
      personaOptions = presets.map((id) => Store.getEmployeeById(id)).filter(Boolean).map((e) => ({
        id: e.id,
        label: `${e.name} ${e.rank} (${e.org} · ${e.dept})${e.id === 'EMP-0086' ? ' [진단미응답]' : ''}`
      }));
      if (!personaOptions.some((p) => p.id === emp.id)) {
        personaOptions.unshift({ id: emp.id, label: `${emp.name} ${emp.rank} (${emp.org} · ${emp.dept})` });
      }
    } else if (session.role === 'admin') {
      personaOptions = [{ id: emp.id, label: `${emp.name} ${emp.rank} (전 기관 교육 총괄)` }];
    } else {
      personaOptions = db.org_managers
        .filter((m) => m.level === session.role && m.employeeId)
        .slice(0, 35)
        .map((m) => {
          const e = Store.getEmployeeById(m.employeeId);
          return e ? { id: e.id, label: `[${m.unitLabel}] ${e.name} ${e.rank}` } : null;
        })
        .filter(Boolean);
    }

    switcherMount.innerHTML = `

      <!-- 시연용 샘플 데이터 상시 배지 -->
      <div class="sample-global-badge" title="모든 수치는 고정 시드 기반 가상 샘플 데이터입니다.">
        <span class="pulse-dot"></span> <span class="badge-txt">시연용 샘플</span>
      </div>

      <!-- (v8) 시연 도구(권한 전환 · 가이드 · 초기화)는 접어 두고 필요할 때만 엽니다 -->
      <button type="button" id="btn-demo-tools" class="btn btn-sm btn-demo-tools" aria-expanded="${demoToolsOpen()}" title="시연용 도구 열기/닫기">🎯 <span class="hdr-btn-text">시연 도구</span> ${demoToolsOpen() ? '▴' : '▾'}</button>
      <!-- 5단계 시연 사용자 전환 바 -->
      <div class="role-switcher-group demo-only ${demoToolsOpen() ? '' : 'demo-hidden'}">
        <span class="switcher-label">시연 전환:</span>
        <select id="global-role-select" class="hdr-select role-sel" aria-label="시연 권한 단계 선택">
          <option value="student" ${session.role === 'student' ? 'selected' : ''}>A. 교육생 (본인)</option>
          <option value="dept" ${session.role === 'dept' ? 'selected' : ''}>B. 부서 담당자 (부서)</option>
          <option value="bureau" ${session.role === 'bureau' ? 'selected' : ''}>C. 실·국 담당자 (실·국)</option>
          <option value="org" ${session.role === 'org' ? 'selected' : ''}>D. 소속기관 담당자 (기관)</option>
          <option value="admin" ${session.role === 'admin' ? 'selected' : ''}>E. 총괄 관리자 (전체)</option>
        </select>

        <select id="global-persona-select" class="hdr-select persona-sel" aria-label="세부 시연 인물 선택">
          ${personaOptions.map((p) => `<option value="${esc(p.id)}" ${p.id === emp.id ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}
        </select>
      </div>

      <!-- 담당자일 때 「나의 화면 ↔ 관리 화면」 전환 토글 (PDF p.2 필수 요건) -->
      ${session.role !== 'student' ? `
        <div class="mode-toggle-pill" title="담당자도 본인은 교육생이므로 나의 화면과 관리 화면을 전환해 사용합니다.">
          <button class="mode-btn ${session.viewMode === 'manage' ? 'active' : ''}" data-view-mode="manage">관리 화면</button>
          <button class="mode-btn ${session.viewMode === 'personal' ? 'active' : ''}" data-view-mode="personal">나의 화면</button>
        </div>
      ` : ''}

      <div class="hdr-btn-group demo-only ${demoToolsOpen() ? '' : 'demo-hidden'}">
        <button id="btn-open-demo-guide" class="btn btn-sm btn-guide" title="발표·시연 가이드">🎯 <span class="hdr-btn-text">시연 가이드</span></button>
        <button id="btn-reset-sample" class="btn btn-sm btn-reset" title="모든 샘플 데이터를 초기 시드 상태로 되돌립니다.">↺ <span class="hdr-btn-text">초기화</span></button>
      </div>
    `;

    switcherMount.querySelector('#btn-demo-tools')?.addEventListener('click', () => {
      try { localStorage.setItem('ai360.demoTools', demoToolsOpen() ? '0' : '1'); } catch (e) { /* ignore */ }
      renderApp();
    });

    switcherMount.querySelector('#hdr-btn-intro')?.addEventListener('click', () => {
      Store.setActiveMenu('platform-intro');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    switcherMount.querySelector('#global-role-select')?.addEventListener('change', (e) => {
      Store.switchRole(e.target.value);
      const nextRoleMeta = Store.ROLE_META[e.target.value];
      showToast(`시연 권한 전환: ${nextRoleMeta.badge}`, 'info');
    });

    switcherMount.querySelector('#global-persona-select')?.addEventListener('change', (e) => {
      Store.switchRole(session.role, e.target.value);
      const nextEmp = Store.getEmployeeById(e.target.value);
      if (nextEmp) showToast(`${nextEmp.name} ${nextEmp.rank}(${nextEmp.dept}) 화면으로 전환되었습니다.`, 'info');
    });

    switcherMount.querySelectorAll('[data-view-mode]').forEach((b) => {
      b.addEventListener('click', () => {
        Store.setViewMode(b.dataset.viewMode);
        showToast(b.dataset.viewMode === 'personal' ? '담당자 본인의 「나의 화면(교육생)」으로 전환했습니다.' : '조직 「관리 화면」으로 전환했습니다.', 'info');
      });
    });

    switcherMount.querySelector('#btn-open-demo-guide')?.addEventListener('click', openDemoGuideModal);

    switcherMount.querySelector('#btn-reset-sample')?.addEventListener('click', () => {
      if (!confirm('시연 중 변경한 모든 데이터(신규 교육, 신청·출석, 진단, 명단 변경 등)를 초기 샘플 상태로 되돌리시겠습니까?')) return;
      Store.resetDatabase();
      showToast('모든 시연용 샘플 데이터가 초기 상태로 복원되었습니다.', 'success');
    });
  }

  function renderSidebar(session, emp, roleMeta, unitInfo) {
    const navEl = document.getElementById('app-sidebar');
    if (!navEl) return;
    const menuItems = getMenuListForSession(session);
    const isPersonalOnMgr = session.role !== 'student' && session.viewMode === 'personal';

    navEl.innerHTML = `
      <!-- 모바일 드로어 전용 상단 닫기 바 -->
      <div class="sidebar-drawer-header">
        <div class="sdh-title">
          <span class="brand-emblem-sm">360°</span>
          <strong>AI 360 메뉴</strong>
        </div>
        <button id="btn-sidebar-close" class="sidebar-close-btn" aria-label="메뉴 닫기">✕</button>
      </div>

      <div class="sidebar-profile-card">
        <div class="sp-role-row">
          <span class="sp-role-badge role-${esc(session.role)}">${esc(roleMeta.badge)}</span>
          ${unitInfo.managerRecord?.autoAssigned ? '<span class="sp-auto-tag">샘플 자동지정</span>' : ''}
        </div>
        <div class="sp-name">${esc(emp.name)} <span>${esc(emp.rank)}</span><button type="button" class="sp-toggle" aria-expanded="false" aria-controls="sp-detail" title="소속 · 조회 범위 보기">▾</button></div>
        <div class="sp-detail" id="sp-detail" hidden>
          <div class="sp-org">${esc(emp.org)} &gt; ${esc(emp.bureau)} &gt; ${esc(emp.dept)}</div>
          <div class="sp-scope">
            <strong>조회 범위:</strong>
            ${isPersonalOnMgr ? '본인 (나의 화면 전환 중)' : esc(unitInfo.label)}
          </div>
        </div>
      </div>

      <!-- 모바일 퀵 역할 전환기 -->
      <div class="sidebar-mobile-quick-switch">
        <div class="smq-label">⚡ 빠른 권한 단계 전환:</div>
        <div class="smq-role-grid">
          <button class="smq-chip ${session.role === 'student' ? 'active' : ''}" data-smq-role="student">교육생</button>
          <button class="smq-chip ${session.role === 'dept' ? 'active' : ''}" data-smq-role="dept">부서</button>
          <button class="smq-chip ${session.role === 'bureau' ? 'active' : ''}" data-smq-role="bureau">실·국</button>
          <button class="smq-chip ${session.role === 'org' ? 'active' : ''}" data-smq-role="org">기관</button>
          <button class="smq-chip ${session.role === 'admin' ? 'active' : ''}" data-smq-role="admin">총괄관리자</button>
        </div>
        ${session.role !== 'student' ? `
          <div class="smq-mode-toggle mt-8">
            <button class="btn btn-xs ${session.viewMode === 'manage' ? 'btn-primary' : 'btn-outline'} btn-block" data-smq-mode="manage">🏢 관리 화면 보기</button>
            <button class="btn btn-xs ${session.viewMode === 'personal' ? 'btn-primary' : 'btn-outline'} btn-block" data-smq-mode="personal">👤 나의 화면(개인) 보기</button>
          </div>
        ` : ''}
      </div>

      <div class="sidebar-menu-label">
        ${isPersonalOnMgr ? '개인 학습 메뉴 (나의 화면)' : session.role === 'student' ? '교육생 메뉴' : session.role === 'admin' ? '총괄 관리자 메뉴' : '조직 담당자 메뉴'}
      </div>

      <nav class="sidebar-nav-list">
        ${menuItems.map((m) => m.section ? `<div class="side-nav-section">${esc(m.section)}</div>` : `
          <button class="side-nav-btn ${window.AI360Flow.parentOf(session.activeMenu) === m.id ? 'active' : ''}" data-side-menu="${esc(m.id)}">
            <span class="nav-ico">${m.icon}</span>
            <span class="nav-label-txt">${esc(m.label)}</span>
          </button>
        `).join('')}
      </nav>

      <div class="sidebar-slogan-box">
        <div class="slogan-kicker">AI 360</div>
        <div class="slogan-main">“교육 업무, AI가 한 바퀴에”</div>
        <div class="slogan-sub">※ 인원 · 실적은 시연용 가상 데이터</div>
      </div>
    `;

    // 프로필 상세(소속 · 조회 범위) 펼치기
    navEl.querySelector('.sp-toggle')?.addEventListener('click', (ev) => {
      const btn = ev.currentTarget;
      const box = navEl.querySelector('.sp-detail');
      const open = btn.getAttribute('aria-expanded') !== 'true';
      btn.setAttribute('aria-expanded', String(open));
      if (box) box.hidden = !open;
    });

    // 특장점 소개 버튼
    navEl.querySelector('#side-btn-intro')?.addEventListener('click', () => {
      Store.setActiveMenu('platform-intro');
      closeSidebar();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    // 메뉴 클릭 이벤트
    navEl.querySelectorAll('[data-side-menu]').forEach((b) => {
      b.addEventListener('click', () => {
        Store.setActiveMenu(b.dataset.sideMenu, window.AI360Flow.firstPatch(b.dataset.sideMenu));
        closeSidebar();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });

    // 닫기 버튼 이벤트
    navEl.querySelector('#btn-sidebar-close')?.addEventListener('click', closeSidebar);

    // 모바일 퀵 스위처 이벤트
    navEl.querySelectorAll('[data-smq-role]').forEach((b) => {
      b.addEventListener('click', () => {
        Store.switchRole(b.dataset.smqRole);
        closeSidebar();
      });
    });

    navEl.querySelectorAll('[data-smq-mode]').forEach((b) => {
      b.addEventListener('click', () => {
        Store.setViewMode(b.dataset.smqMode);
        closeSidebar();
      });
    });
  }

  /**
   * 상단 메뉴바 (데스크탑) — 주 메뉴(가로). 사용자·권한 표시는 헤더 오른쪽 끝
   *  - 플랫폼 소개는 메뉴에 두지 않고, 좌측 상단 「AI 360」 로고를 누르면 열림
   *  - 920px 이하에서는 CSS로 숨기고 기존 햄버거 드로어(app-sidebar)를 사용
   */
  function renderTopNav(session, emp, roleMeta, unitInfo) {
    const el = document.getElementById('app-topnav');
    if (!el) return;
    // 헤더 높이에 맞춰 상단 메뉴바를 바로 아래에 고정
    const syncTop = () => { const hd = document.querySelector('.global-header'); if (hd) document.documentElement.style.setProperty('--hdr-h', hd.getBoundingClientRect().height + 'px'); };
    syncTop();
    if (!renderTopNav._resizeBound) { renderTopNav._resizeBound = true; window.addEventListener('resize', syncTop); }
    const menuItems = getMenuListForSession(session).filter((m) => !m.section);
    const isPersonalOnMgr = session.role !== 'student' && session.viewMode === 'personal';
    const activeParent = window.AI360Flow.parentOf(session.activeMenu);
    el.innerHTML = `
      <div class="topnav-inner">
        <div class="topnav-menu" role="menubar">
          ${menuItems.map((m) => `
            <button type="button" role="menuitem" class="topnav-btn ${activeParent === m.id ? 'active' : ''}" data-top-menu="${esc(m.id)}" ${activeParent === m.id ? 'aria-current="page"' : ''}>
              <span class="nav-ico">${m.icon}</span><span>${esc(m.label)}</span>
            </button>`).join('')}
        </div>
      </div>`;

    const um = document.getElementById('header-user-mount');
    if (um) um.innerHTML = `
        <div class="topnav-user">
          <button type="button" class="topnav-user-btn" aria-expanded="false" aria-controls="topnav-user-pop" title="소속 · 조회 범위 보기">
            <span class="sp-role-badge role-${esc(session.role)}">${esc(roleMeta.badge)}</span>
            <strong>${esc(emp.name)}</strong> <span class="topnav-rank">${esc(emp.rank)}</span> <span class="topnav-caret">▾</span>
          </button>
          <div class="topnav-user-pop" id="topnav-user-pop" hidden>
            <div class="sp-org">${esc(emp.org)} &gt; ${esc(emp.bureau)} &gt; ${esc(emp.dept)}</div>
            <div class="sp-scope"><strong>조회 범위:</strong> ${isPersonalOnMgr ? '본인 (나의 화면 전환 중)' : esc(unitInfo.label)}</div>
            ${unitInfo.managerRecord?.autoAssigned ? '<div class="sp-scope">샘플 자동지정 담당자</div>' : ''}
          </div>
        </div>`;
    el.querySelectorAll('[data-top-menu]').forEach((b) => {
      b.addEventListener('click', () => {
        Store.setActiveMenu(b.dataset.topMenu, window.AI360Flow.firstPatch(b.dataset.topMenu));
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });
    const ubtn = um && um.querySelector('.topnav-user-btn');
    const pop = um && um.querySelector('.topnav-user-pop');
    ubtn?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const open = ubtn.getAttribute('aria-expanded') !== 'true';
      ubtn.setAttribute('aria-expanded', String(open));
      pop.hidden = !open;
    });
    if (!renderTopNav._docBound) {
      renderTopNav._docBound = true;
      document.addEventListener('click', (ev) => {
        const p = document.querySelector('.topnav-user-pop');
        if (p && !p.hidden && !ev.target.closest('.topnav-user')) {
          p.hidden = true;
          document.querySelector('.topnav-user-btn')?.setAttribute('aria-expanded', 'false');
        }
      });
    }
  }

  /**
   * 모바일 하단 네이티브 스타일 탭바 동적 렌더링
   */
  function renderBottomNav(session) {
    const bottomNav = document.getElementById('app-bottom-nav');
    if (!bottomNav) return;

    let tabs = [];
    const isPersonal = session.role === 'student' || session.viewMode === 'personal';

    if (isPersonal) {
      tabs = [
        { id: 'student-dashboard', icon: '🏠', label: '홈' },
        { id: 'student-courses', icon: '📚', label: '교육' },
        { id: 'student-qr', icon: '📱', label: 'QR인증' },
        { id: 'student-ai-coach', icon: '🤖', label: '코치' },
        { id: 'menu-more', icon: '☰', label: '전체' }
      ];
    } else if (session.role === 'admin') {
      tabs = [
        { id: 'admin-home', icon: '🏠', label: '홈' },
        { id: 'admin-work', icon: '🎓', label: '교육 진행' },
        { id: 'admin-analysis', icon: '📊', label: '분석·보고' },
        { id: 'admin-settings', icon: '⚙️', label: '설정' },
        { id: 'menu-more', icon: '☰', label: '전체' }
      ];
    } else {
      tabs = [
        { id: 'mgr-overview', icon: '📊', label: '현황·독려' },
        { id: 'toggle-personal', icon: '👤', label: '나의화면' },
        { id: 'menu-more', icon: '☰', label: '전체' }
      ];
    }

    bottomNav.innerHTML = `
      <div class="bottom-nav-inner">
        ${tabs.map((t) => {
          const isActive = (window.AI360Flow.parentOf(session.activeMenu) === t.id);
          return `
            <button type="button" class="bottom-nav-tab ${isActive ? 'active' : ''}" data-bottom-tab="${esc(t.id)}">
              <span class="bnav-icon">${t.icon}</span>
              <span class="bnav-label">${esc(t.label)}</span>
            </button>
          `;
        }).join('')}
      </div>
    `;

    bottomNav.querySelectorAll('[data-bottom-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tabId = btn.dataset.bottomTab;
        if (tabId === 'menu-more') {
          toggleSidebar();
        } else if (tabId === 'toggle-personal') {
          Store.setViewMode('personal');
          showToast('나의 화면(교육생)으로 전환했습니다.', 'info');
        } else {
          Store.setActiveMenu(tabId, window.AI360Flow.firstPatch(tabId));
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      });
    });
  }

  /* =========================================================================
   * 1. AI 360 플랫폼 핵심 특장점 소개 페이지 렌더링
   * ========================================================================= */
  let introTimeOpen = false; // 단계별 업무시간 펼침 상태 (뒤로 돌아와도 유지)
  function renderPlatformIntro(container) {
    const SV = (window.AI360V5 && window.AI360V5.SAVING) || [];
    const before = SV.reduce((x, r) => x + r[2], 0);
    const after = SV.reduce((x, r) => x + r[3], 0);
    const h = (m) => Math.round(m / 6) / 10;
    const pct = before ? Math.round((1 - after / before) * 100) : 0;
    const card = (badge, cls, icon, title, desc, bullets, nav, btn) => `
      <div class="intro-feat-card">
        <span class="intro-feat-badge ${cls}">${badge}</span>
        <div class="intro-feat-icon">${icon}</div>
        <h3 class="intro-feat-title">${title}</h3>
        <p class="intro-feat-desc">${desc}</p>
        <ul class="intro-feat-bullets">${bullets.map((x) => `<li>${x}</li>`).join('')}</ul>
        <button class="btn btn-sm btn-outline btn-block mt-auto" data-intro-nav="${nav}">${btn} →</button>
      </div>`;
    const Loop = window.AI360Loop;
    const PS = [
      ['🦾', '1. AI 업무 에이스', '업무단계가 많아 누락 · 지연<br>교육 문의(민원) 응대 부담', '교육 1건 필수 4단계 → 오늘 할 일만 한눈에<br>교육 만들기~마무리 AI가 처리 / QR 하나로 신청 · 출석 · 만족도', `업무시간 ▼${pct}%`, 'admin-home'],
      ['🔎', '2. AI 분석가', '교육 이력 관리 분산<br>현황 보고 부담', '실시간 교육 수료현황 비교 분석 및 이력관리<br>묻는 대로 원하는 분석 보고서 자동 작성', '스마트 교육관리', 'admin-edu-status'],
      ['🧑‍🏫', '3. AI 역량 코치', '직원 AI 역량 파악 곤란<br>맞춤 교육 부재', '역량진단 → 조직 · 직급별 분석<br>개인별 맞춤 학습경로 코칭', 'AI 역량 제고', 'admin-comp-status']
    ];
    const DBS = [['🗂️', '교육생 DB', '인사 명부 · 소속 · 직급', 'admin-roster'], ['📋', '교육과정 · 교재 DB', '과정 · 강사 · 교재', 'list-courses'], ['🎓', '수료생 DB', '출석 · 수료 · 이수시간', 'list-completions'], ['🔁', '업무처리 단계 DB', '4단계마다 쌓이는 신청 · 응답 · 보고', 'admin-home']];
    const MODELS = ['Solar Pro 4', 'EXAONE', 'HyperCLOVA X', 'Gemma', '내장 엔진'];
    const DIFF = [
      ['🧭', '업무 내비게이션', 'AI가 홈에서 「오늘 할 일」을 먼저 안내', 'admin-home'],
      ['💬', '말로 시키는 업무비서', '"강사 추천해줘" 한마디로 조회 · 초안 · 실행', 'admin-assistant'],
      ['🔁', '쓸수록 똑똑해지는 강사 추천', '강의평가가 쌓일수록 정확해지고, 범정부 강사풀로 공유', 'admin-instructors'],
      ['🙋', '민원 자동응답 → 담당자 접수', 'AI가 먼저 답하고, 못 답한 문의만 담당자에게', 'admin-assistant'],
      ['⚖️', '검증 가능한 AI', '근거 데이터 공개 · 두 AI 모델 결과 비교', 'admin-ai-settings'],
      ['📱', 'QR 원스톱', '신청 · 출석 · 만족도를 휴대폰 하나로 (종이 0장)', 'student-qr']
    ];
    const SPREAD = ['🔌 모델 비종속 (Gemma · EXAONE · HyperCLOVA X 등)', '🔑 API 키 없이도 구동', '🏛️ 설정 파일 1곳으로 타 기관 이식', '📚 직무 · 법정교육까지 확장'];
    container.innerHTML = `
      <div class="intro-container">
        <div class="intro-hero intro-hero-360">
          <div class="intro-hero-main">
            <h1 class="intro-hero-title">교육 업무 ${SV.length}단계,<br><span>AI 360</span>이 한 바퀴에</h1>
            <p class="intro-hero-desc">DB와 AI 모델 위에서, 세 AI 비서가 교육 업무를 처리합니다.</p>
            <div class="ix-stat-row">
            <div class="intro-hero-stats">
              <div class="intro-stat-item s1 is-card" data-intro-nav="admin-home" title="AI 업무 에이스 — 홈 · 오늘 할 일로 이동"><div class="intro-stat-num">업무시간 단축 <button type="button" class="is-pct" id="ix-time-toggle" aria-expanded="${introTimeOpen}" aria-controls="ix-time-panel" title="단계별 업무시간 보기 · 접기">▼${pct}%<i aria-hidden="true">${introTimeOpen ? '▴' : '▾'}</i></button></div><div class="intro-stat-lbl">교육 1과정 ${h(before)}h → ${h(after)}h</div><button type="button" class="is-svc is-link">🦾 AI 업무 에이스 →</button></div>
              <div class="intro-stat-item s2 is-card" data-intro-nav="admin-edu-status" title="AI 분석가 — 분석 · 보고로 이동"><div class="intro-stat-num">스마트 교육관리</div><div class="intro-stat-lbl">수료현황 분석 · 묻는 대로 보고서</div><button type="button" class="is-svc is-link">🔎 AI 분석가 →</button></div>
              <div class="intro-stat-item s3 is-card" data-intro-nav="admin-comp-status" title="AI 역량 코치 — 연간 업무(역량진단)로 이동"><div class="intro-stat-num">AI 역량 제고</div><div class="intro-stat-lbl">역량진단 → 맞춤 학습경로</div><button type="button" class="is-svc is-link">🧑‍🏫 AI 역량 코치 →</button></div>
              <div class="intro-stat-item s4 is-card" data-intro-nav="admin-assistant" title="AI 업무비서 열기"><div class="intro-stat-num">묻는 대로 답변</div><div class="intro-stat-lbl">업무 명령 · 데이터 · 사용법, 모델 없이도</div><button type="button" class="is-svc is-link">🤖 AI 업무비서 →</button></div>
            </div>
            </div>
        <div class="card p-20 ix-time-panel" id="ix-time-panel" ${introTimeOpen ? '' : 'hidden'}>
          <div class="card-header mb-12">
            <div>
              <span class="section-eyebrow">교육 1과정 · 담당자 실무 기준</span>
              <h2 class="intro-h2">업무시간 ${h(before)}시간 → ${h(after)}시간</h2>
            </div>
            <button class="btn btn-ai" data-intro-nav="admin-home">홈 · 오늘 할 일 →</button>
          </div>
          <div class="intro-steps">
            ${SV.map(([id, lb, b, a], i) => `
              <button class="intro-step" data-intro-nav="${id}">
                <span class="is-no">${i + 1}</span>
                <strong>${lb}</strong>
                <span class="is-time"><s>${b < 60 ? b + '분' : h(b) + 'h'}</s> → <b>${a < 60 ? a + '분' : h(a) + 'h'}</b></span>
              </button>`).join('')}
          </div>
          <p class="text-muted mt-8">교육 1건의 필수 4단계 기준 · 현황보고 · 역량진단은 연간 업무로 분리 — ${((window.AI360V5 && window.AI360V5.ANNUAL_WORK) || []).map(([, lb, b, a]) => `${lb} ${b < 60 ? b + '분' : h(b) + 'h'} → ${a < 60 ? a + '분' : h(a) + 'h'}`).join(' · ')} (필요할 때 따로 실행)</p>
        </div>
          </div>
        </div>

        <div class="card p-20 mb-16">
          <span class="section-eyebrow">문제 → 해결 → 기대효과 · 업무비서 3종</span>
          <h2 class="intro-h2">현장의 불편, 담당 공무원이 AI로 직접 해결</h2>
          <div class="ixm-wrap">
          <div class="intro-hero-ring ixm-ring">${Loop.ringSVG()}</div>
          <div class="ixm">
            <div class="ixm-lab prob">문제</div>${PS.map((x) => `<div class="ixm-cell ix-prob">${x[2]}</div>`).join('')}
            <div class="ixm-gap"></div>${PS.map(() => '<div class="ixm-arw">↓</div>').join('')}
            <div class="ixm-lab sol">해결</div>${PS.map((x) => `<div class="ixm-cell ix-sol">${x[3]}</div>`).join('')}
            <div class="ixm-gap"></div>${PS.map(() => '<div class="ixm-arw">↓</div>').join('')}
            <div class="ixm-lab eff">기대효과</div>${PS.map((x) => `<div class="ixm-cell ix-eff">${x[4]}</div>`).join('')}
            <div class="ixm-gap"></div>${PS.map(() => '<div class="ixm-arw up">▲</div>').join('')}
            <div class="ixm-lab svc">AI 업무비서</div>${PS.map(([ic, svc, , , , nav], i) => `<button class="ixm-svc svc-${i + 1}" data-intro-nav="${nav}"><i>${ic}</i><strong>${svc}</strong><span>→</span></button>`).join('')}
            <div class="ixm-gap"></div>${PS.map(() => '<div class="ixm-arw up">▲</div>').join('')}
            <div class="ixm-lab base">기반</div>
            <div class="ixm-base">
              <div class="ixm-db">
                <div class="ixm-db-head"><span class="ixm-cyl"></span><strong>DB</strong><small>업무가 돌아갈수록 쌓이는 하나의 데이터</small></div>
                <div class="ixm-db-grid">${DBS.map(([ic, t, d, nav]) => `<button class="ixm-db-box" data-intro-nav="${nav}"><i>${ic}</i><strong>${t}</strong><small>${d}</small></button>`).join('')}</div>
              </div>
              <div class="ixm-plus">＋</div>
              <button class="ixm-ai" data-intro-nav="admin-ai-settings">
                <div class="ixm-db-head"><span class="ixm-chip-ico">🧠</span><strong>AI 모델</strong><small>호환 가능 · 주소 · 모델명만 교체</small></div>
                <div class="ixm-models">${MODELS.map((m, i) => `<span class="${i === 0 ? 'hot' : ''}">${m}${i === 0 ? ' <em>독자 AI</em>' : ''}</span>`).join('')}</div>
              </button>
            </div>
          </div>
          </div>
        </div>

        <div class="card p-20 mb-16">
          <span class="section-eyebrow">창의성 · 차별점</span>
          <h2 class="intro-h2">AI 360만의 방식</h2>
          <div class="ix-feats">
            ${DIFF.map(([ic, t, d, nav]) => `<button class="ix-feat" data-intro-nav="${nav}"><span class="ix-feat-ico">${ic}</span><span><strong>${t}</strong><small>${d}</small></span></button>`).join('')}
          </div>
        </div>

        <div class="card p-20 mb-16">
          <span class="section-eyebrow">확산</span>
          <h2 class="intro-h2">어느 기관이든 바로 이식</h2>
          <div class="ix-chips">${SPREAD.map((x) => `<span class="ix-chip">${x}</span>`).join('')}</div>
        </div>
      </div>
    `;

    // 이벤트 리스너 연결
    // ▼% 를 누를 때만 단계별 업무시간을 펼치고, 배너의 나머지 부분은 해당 화면으로 이동
    const tt = container.querySelector('#ix-time-toggle');
    const tp = container.querySelector('#ix-time-panel');
    tt?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      introTimeOpen = tp.hidden;
      tp.hidden = !introTimeOpen;
      tt.setAttribute('aria-expanded', String(introTimeOpen));
      tt.querySelector('i').textContent = introTimeOpen ? '▴' : '▾';
    });
    tt?.addEventListener('keydown', (ev) => ev.stopPropagation());
    container.querySelectorAll('[data-intro-nav]').forEach((btn) => {
      btn.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); btn.dispatchEvent(new Event('click')); } });
      btn.addEventListener('click', () => {
        const targetMenu = btn.dataset.introNav;
        if (/^(admin|edu|perf|list)-/.test(targetMenu)) {
          Store.switchRole('admin');
          Store.setActiveMenu(targetMenu);
        } else if (targetMenu.startsWith('mgr-')) {
          Store.switchRole('bureau', 'EMP-0053');
          Store.setActiveMenu(targetMenu);
        } else {
          Store.switchRole('student', 'EMP-0085');
          Store.setActiveMenu(targetMenu);
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });

    container.querySelector('#btn-intro-open-guide')?.addEventListener('click', () => {
      openDemoGuideModal();
    });

    container.querySelector('#btn-intro-go-dash')?.addEventListener('click', () => {
      Store.switchRole('admin');
      Store.setActiveMenu('admin-home');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  /* =========================================================================
   * 2. PDF 다운로드 엔진 (html2pdf 라이브러리 연동 및 인쇄 백업 지원)
   * ========================================================================= */
  function downloadHTMLAsPDF(htmlContent, filename) {
    showToast('PDF 파일 생성 중입니다. 잠시만 기다려주세요...', 'info');

    const wrapper = document.createElement('div');
    wrapper.style.position = 'fixed';
    wrapper.style.left = '-9999px';
    wrapper.style.top = '0';
    wrapper.style.width = '210mm';
    wrapper.style.backgroundColor = '#ffffff';
    wrapper.innerHTML = htmlContent;
    document.body.appendChild(wrapper);

    // html2pdf 라이브러리 활용
    if (window.html2pdf) {
      const opt = {
        margin: [4, 4, 4, 4],
        filename: filename,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true, logging: false },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
      };

      window.html2pdf().set(opt).from(wrapper).save().then(() => {
        if (wrapper.parentNode) wrapper.parentNode.removeChild(wrapper);
        showToast(`「${filename}」 파일 다운로드가 완료되었습니다.`, 'success');
      }).catch((err) => {
        console.warn('html2pdf fallback to window.print', err);
        if (wrapper.parentNode) wrapper.parentNode.removeChild(wrapper);
        printA4Document(htmlContent);
      });
    } else {
      // 라이브러리 부재 시 브라우저 인쇄(PDF로 저장)로 안전하게 연결
      if (wrapper.parentNode) wrapper.parentNode.removeChild(wrapper);
      printA4Document(htmlContent);
      showToast('브라우저 인쇄 대화상자에서 [PDF로 저장]을 선택하세요.', 'info');
    }
  }

  /* =========================================================================
   * 3. 캘린더 날짜 범위 설정 기반 통합 다운로드 모달 (대시보드 & 기관장 1페이지 보고서)
   * ========================================================================= */
  function openReportDownloadModal(initialReportType = 'dashboard') {
    const db = Store.getDB();

    const html = `
      <div class="modal-header">
        <div>
          <span class="section-eyebrow">날짜 지정 보고서 및 대시보드 PDF 추출</span>
          <h3>📥 대시보드 &amp; 보고서 다운로드 (캘린더 기간 설정)</h3>
        </div>
        <button class="modal-close-btn" data-close-modal="1">✕</button>
      </div>
      <div class="modal-body modal-dash-download">
        
        <!-- 보고서 유형 선택 -->
        <div class="mb-14">
          <label class="font-bold text-navy block mb-6">📑 다운로드 대상 보고서 선택:</label>
          <div class="form-grid-2">
            <label class="target-check-pill ${initialReportType === 'dashboard' ? 'active' : ''}" style="cursor:pointer;">
              <input type="radio" name="report_type_sel" value="dashboard" ${initialReportType === 'dashboard' ? 'checked' : ''}>
              <div>
                <strong>📊 AI 360 운영 대시보드 리포트</strong>
                <div class="text-sub text-xs">기간 내 개설 집합교육 과정 목록 및 종합 실적</div>
              </div>
            </label>
            <label class="target-check-pill ${initialReportType === 'exec' ? 'active' : ''}" style="cursor:pointer;">
              <input type="radio" name="report_type_sel" value="exec" ${initialReportType === 'exec' ? 'checked' : ''}>
              <div>
                <strong>📄 기관장 보고용 1페이지 요약서</strong>
                <div class="text-sub text-xs">A4 단 1장 엄격 준수 (2페이지 초과 방지 압축)</div>
              </div>
            </label>
          </div>
        </div>

        <!-- 캘린더 날짜 범위 설정 섹션 -->
        <div class="download-date-section">
          <label class="font-bold text-navy mb-8 block">📅 다운로드 대상 기간 (캘린더 날짜 범위 설정)</label>
          
          <div class="date-presets-row">
            <button type="button" class="preset-chip active" data-preset="year">2026년 전체</button>
            <button type="button" class="preset-chip" data-preset="h1">상반기 (1~6월)</button>
            <button type="button" class="preset-chip" data-preset="h2">하반기 (7~12월)</button>
            <button type="button" class="preset-chip" data-preset="recent3m">최근 3개월</button>
            <button type="button" class="preset-chip" data-preset="recent1m">최근 1개월</button>
          </div>

          <div class="date-pickers-grid">
            <div class="date-input-group">
              <label for="dash-start-date">시작일 (From):</label>
              <input type="date" id="dash-start-date" class="form-input" value="2026-01-01" min="2025-01-01" max="2027-12-31">
            </div>
            <span class="date-sep">~</span>
            <div class="date-input-group">
              <label for="dash-end-date">종료일 (To):</label>
              <input type="date" id="dash-end-date" class="form-input" value="2026-12-31" min="2025-01-01" max="2027-12-31">
            </div>
          </div>
        </div>

        <div class="card p-12 bg-page border-dashed mb-16">
          <div class="font-bold text-navy mb-4">💡 다운로드 안내</div>
          <div class="text-sub text-xs">
            • <strong>📥 PDF 다운로드:</strong> 설정한 날짜 기간 데이터가 자동 계산 반영된 PDF 파일이 브라우저 다운로드 폴더로 즉시 저장됩니다.<br>
            • <strong>기관장 보고서:</strong> A4 1페이지 규격을 초과하지 않도록 핵심 지표 위주로 정밀 요약 편성됩니다.
          </div>
        </div>

        <div class="download-action-grid">
          <button id="btn-exec-pdf-dl" class="btn btn-primary btn-lg" style="font-weight:800;">
            📥 PDF 파일 다운로드 (.pdf)
          </button>
          <button id="btn-exec-dash-print" class="btn btn-outline btn-lg">
            🖨️ A4 인쇄 / 브라우저 저장
          </button>
          <button id="btn-exec-dash-excel" class="btn btn-accent btn-lg" style="grid-column: span 2;">
            📊 통계 엑셀(.xlsx) 파일 다운로드
          </button>
        </div>
      </div>
    `;

    const modal = openModal(html, 'modal-lg');
    const startInput = modal.querySelector('#dash-start-date');
    const endInput = modal.querySelector('#dash-end-date');

    // 라디오 클릭 스타일
    modal.querySelectorAll('input[name="report_type_sel"]').forEach((r) => {
      r.addEventListener('change', () => {
        modal.querySelectorAll('.target-check-pill').forEach((p) => p.classList.remove('active'));
        r.closest('.target-check-pill').classList.add('active');
      });
    });

    // 프리셋 버튼 클릭 이벤트
    modal.querySelectorAll('[data-preset]').forEach((chip) => {
      chip.addEventListener('click', () => {
        modal.querySelectorAll('[data-preset]').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
        const p = chip.dataset.preset;
        if (p === 'year') {
          startInput.value = '2026-01-01';
          endInput.value = '2026-12-31';
        } else if (p === 'h1') {
          startInput.value = '2026-01-01';
          endInput.value = '2026-06-30';
        } else if (p === 'h2') {
          startInput.value = '2026-07-01';
          endInput.value = '2026-12-31';
        } else if (p === 'recent3m') {
          startInput.value = '2026-08-01';
          endInput.value = '2026-11-02';
        } else if (p === 'recent1m') {
          startInput.value = '2026-10-01';
          endInput.value = '2026-11-02';
        }
      });
    });

    const getSelectedType = () => {
      const sel = modal.querySelector('input[name="report_type_sel"]:checked');
      return sel ? sel.value : 'dashboard';
    };

    // 1. PDF 파일 직접 다운로드
    modal.querySelector('#btn-exec-pdf-dl')?.addEventListener('click', () => {
      const sDate = startInput.value || '2026-01-01';
      const eDate = endInput.value || '2026-12-31';
      const type = getSelectedType();
      closeModal();

      if (type === 'exec') {
        const html = buildExecutiveOnePageHTML(sDate, eDate);
        downloadHTMLAsPDF(html, `AI360_기관장_1페이지_보고서_${sDate}_${eDate}.pdf`);
      } else {
        const html = buildDashboardReportHTML(sDate, eDate);
        downloadHTMLAsPDF(html, `AI360_대시보드_보고서_${sDate}_${eDate}.pdf`);
      }
    });

    // 2. A4 인쇄 / 브라우저 저장 창
    modal.querySelector('#btn-exec-dash-print')?.addEventListener('click', () => {
      const sDate = startInput.value || '2026-01-01';
      const eDate = endInput.value || '2026-12-31';
      const type = getSelectedType();
      closeModal();

      if (type === 'exec') {
        printA4Document(buildExecutiveOnePageHTML(sDate, eDate));
      } else {
        printA4Document(buildDashboardReportHTML(sDate, eDate));
      }
    });

    // 3. 엑셀 다운로드 실행
    modal.querySelector('#btn-exec-dash-excel')?.addEventListener('click', () => {
      const sDate = startInput.value || '2026-01-01';
      const eDate = endInput.value || '2026-12-31';
      closeModal();
      exportDashboardExcel(sDate, eDate);
    });
  }

  /**
   * 기관장 보고용 1페이지 요약 보고서 (엄격한 A4 단 1장 규격 / 날짜 범위 필터링)
   */
  function buildExecutiveOnePageHTML(startDate = '2026-01-01', endDate = '2026-12-31') {
    const db = Store.getDB();
    const wholeStats = Store.getWholeStats();

    // 기간 내 과정 필터링
    const periodCourses = db.courses.filter((c) => {
      const d = c.date || '2026-01-01';
      return d >= startDate && d <= endDate;
    });

    const periodCourseIds = new Set(periodCourses.map((c) => c.id));
    const periodCompletions = db.completions.filter((comp) => periodCourseIds.has(comp.courseId));
    const periodSats = db.satisfaction_responses.filter((s) => periodCourseIds.has(s.courseId));

    const totalHours = periodCompletions.reduce((acc, c) => acc + (c.hours || 0), 0);
    const avgSat = periodSats.length
      ? (periodSats.reduce((a, s) => { const v = Object.values(s.scores || {}).map(Number); return a + (v.length ? v.reduce((x, y) => x + y, 0) / v.length : 0); }, 0) / periodSats.length).toFixed(2)
      : '-';

    // 소속기관별 통계 요약 (콤팩트 7개 기관)
    const orgSummaries = (db.orgs || []).map((o) => o.name || o).map((orgName) => {
      const orgEmps = db.employees.filter((e) => e.org === orgName);
      const orgEmpIds = new Set(orgEmps.map((e) => e.id));
      const orgComps = periodCompletions.filter((comp) => orgEmpIds.has(comp.employeeId));
      const orgCompCount = orgComps.length;
      const orgRate = orgEmps.length > 0 ? Math.round((new Set(orgComps.map((c) => c.employeeId)).size / orgEmps.length) * 100) : 0; // 수료 실인원 ÷ 재적인원
      
      // 역량 점수
      const orgAss = orgEmps.map((e) => Store.getLatestAssessmentForEmployee(e.id)).filter(Boolean); // 개인별 최근 회차만 (회차 중복 집계 방지)
      const avgScore = orgAss.length > 0 ? (orgAss.reduce((sum, a) => sum + a.totalScore, 0) / orgAss.length).toFixed(1) : '0';
      const gInfo = getGradeInfo(Number(avgScore));

      return {
        org: orgName,
        headcount: orgEmps.length,
        compCount: orgCompCount,
        rate: orgRate,
        score: avgScore,
        grade: gInfo.grade
      };
    });

    return `
      <div class="official-doc-sheet exec-summary-sheet one-page-strict">
        <div class="doc-header-band" style="margin-bottom:4px;padding-bottom:4px;border-bottom:1.5px solid #0f2942;display:flex;justify-content:space-between;align-items:flex-end;">
          <div>
            <div class="doc-header-org" style="font-size:10px;color:#1e3a8a;font-weight:800;letter-spacing:1px;">${window.AI360Config.ORG_NAME.split('').join(' ')} · AI 역량 육성 보고</div>
            <h1 class="doc-main-title" style="font-size:17px;margin:2px 0;font-weight:900;color:#09192b;">2026년도 「AI 360」 집합교육 및 직원 역량 성과 보고 (기관장 요약)</h1>
          </div>
          <div style="font-size:9.5px;text-align:right;color:#475569;line-height:1.3;">
            <div><strong>보고 대상:</strong> ${window.AI360Config.ORG_NAME} 장관 및 각급 소속기관장</div>
            <div><strong>보고 기준일:</strong> 2026. 11. 02. | <strong>조회 기간:</strong> ${esc(startDate)} ~ ${esc(endDate)}</div>
          </div>
        </div>

        <!-- 1. 핵심 총괄 지표 -->
        <div class="doc-section">
          <div class="doc-sec-title">1. 기간 내 핵심 총괄 지표 (Key Highlights)</div>
          <table class="doc-table compact text-center">
            <thead>
              <tr>
                <th>총 관리 인원</th>
                <th>개설 집합과정 수</th>
                <th>누적 수료 건수</th>
                <th>누적 이수시간</th>
                <th>평균 만족도</th>
                <th>전사 평균 AI 역량</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>${wholeStats.headcount.toLocaleString()}명</strong></td>
                <td><strong>${periodCourses.length}개 과정</strong></td>
                <td><strong style="color:#1d4ed8;">${periodCompletions.length.toLocaleString()}건</strong></td>
                <td><strong>${totalHours.toLocaleString()}h</strong></td>
                <td><strong>${avgSat} / 5.0점</strong></td>
                <td><strong>${wholeStats.avgCompetencyScore}점 (${esc(wholeStats.avgGradeInfo.grade)})</strong></td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- 2. 소속기관별 현황 요약 (7개 기관 한눈에 비교) -->
        <div class="doc-section">
          <div class="doc-sec-title">2. 소속기관별 교육 이수 실적 및 역량 수준 비교</div>
          <table class="doc-table compact">
            <thead>
              <tr style="background:#f1f5f9;">
                <th>소속기관명</th>
                <th class="text-center">재적인원</th>
                <th class="text-center">수료실적</th>
                <th class="text-center">이수율(실인원)</th>
                <th class="text-center">평균 역량점수</th>
                <th class="text-center">역량 등급</th>
              </tr>
            </thead>
            <tbody>
              ${orgSummaries.map((og) => `
                <tr>
                  <td><strong>${esc(og.org)}</strong></td>
                  <td class="text-center">${og.headcount}명</td>
                  <td class="text-center">${og.compCount}건</td>
                  <td class="text-center"><strong>${og.rate}%</strong></td>
                  <td class="text-center">${og.score}점</td>
                  <td class="text-center"><span class="badge-subtle">${esc(og.grade)}</span></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>

        <!-- 3. 교육 전후 역량 상승 효과 분석 -->
        <div class="doc-section">
          <div class="doc-sec-title">3. 교육 전후 AI 역량 점수 변화 (비교집단 대비)</div>
          ${(() => {
            const G = window.AI360Loop.growth();
            if (!G) return '<p>진단 회차가 2회 이상 쌓이면 자동으로 분석됩니다.</p>';
            return `<table class="doc-table compact text-center">
            <thead>
              <tr style="background:#f1f5f9;">
                <th>수료 구분</th>
                <th>분석 대상자</th>
                <th>${esc(G.roundLabels[0])}</th>
                <th>${esc(G.roundLabels[1])}</th>
                <th>역량 향상폭 (Δ)</th>
              </tr>
            </thead>
            <tbody>
              ${G.rows.map((r, i) => `<tr>
                <td><strong>${esc(r.label)}</strong></td>
                <td>${r.n.toLocaleString()}명</td>
                <td>${r.before}점</td>
                <td><strong>${r.after}점</strong></td>
                <td><strong style="${i < 2 ? 'color:#059669;' : ''}">${r.delta >= 0 ? '+' : ''}${r.delta}점</strong></td>
              </tr>`).join('')}
            </tbody>
          </table>
          <div style="font-size:9.5px;color:#64748b;margin-top:3px;">※ 두 회차에 모두 응답한 직원 기준, 두 응답 사이에 수료한 교육으로 구분 · <strong>${esc(G.verdict.t)}</strong></div>`;
          })()}
        </div>

        <!-- 4. 주요 성과 및 향후 추진 계획 (단 1페이지 규격 내 엄격 요약) -->
        <div class="doc-section">
          <div class="doc-sec-title">4. 주요 성과 및 향후 계획 (종합 의견)</div>
          <div class="doc-pre">○ [행정 혁신] 단일 과정 등록으로 QR 3종, 계획서·안내문 공문서, 현장 출결, 결과보고서 자동 생성하여 교육 1과정 담당자 업무 ${window.AI360Loop.savingSummary().pct}% 절감(담당자 실무 기준)
${(() => { const G = window.AI360Loop.growth(); return G ? `○ [역량 변화] 수료군 ${G.doneDelta >= 0 ? '+' : ''}${G.doneDelta}점, 비교집단 ${G.noneDelta >= 0 ? '+' : ''}${G.noneDelta}점 — ${esc(G.verdict.t)}` : '○ [역량 변화] 재진단 결과 축적 후 자동 분석'; })()}
○ [향후 계획] 보완 영역(프롬프트 설계·공공데이터 분석) 중심 소규모 맞춤 클리닉을 확대하고 미이수 단위 집중 독려 추진</div>
        </div>

        <div class="doc-footer-meta">
          <div>발행: ${window.AI360Config.ORG_NAME} AI 360 플랫폼 (AI기반의 역량관리) · 고정 시드 기반 가상 샘플 데이터</div>
          <div>※ 본 보고서는 캘린더 날짜 기간을 반영하여 <strong>A4 단 1장</strong>으로 자동 요약된 공식 보고서입니다.</div>
        </div>
      </div>
    `;
  }

  /**
   * 대시보드 운영 종합 보고서 (기간 내 전체 과정 및 실적 요약)
   */
  function buildDashboardReportHTML(startDate = '2026-01-01', endDate = '2026-12-31') {
    const db = Store.getDB();
    const wholeStats = Store.getWholeStats();

    const filteredCourses = db.courses.filter((c) => {
      const d = c.date || '2026-01-01';
      return d >= startDate && d <= endDate;
    });

    let totalCap = 0;
    let totalEnrolled = 0;
    let totalCompleted = 0;
    let satScores = [];

    // 과정 목록이 너무 길어지면 상위 12개 과정 위주로 표시하고 요약
    const displayCourses = filteredCourses.slice(0, 12);

    const courseRows = displayCourses.map((c, idx) => {
      const enrolled = db.enrollments.filter((e) => e.courseId === c.id && e.status === 'active').length;
      const completed = db.completions.filter((comp) => comp.courseId === c.id).length;
      const sats = db.satisfaction_responses.filter((s) => s.courseId === c.id);
      let satAvg = '-';
      if (sats.length > 0) {
        const sum = sats.reduce((acc, cur) => acc + (cur.scores.S1 + cur.scores.S2 + cur.scores.S3 + cur.scores.S4 + cur.scores.S5) / 5, 0);
        satAvg = (sum / sats.length).toFixed(1);
        satScores.push(Number(satAvg));
      }
      totalCap += (c.capacity || 0);
      totalEnrolled += enrolled;
      totalCompleted += completed;

      return `
        <tr>
          <td>${idx + 1}</td>
          <td>${esc(c.date)}</td>
          <td style="text-align:left;"><strong>${esc(c.title)}</strong></td>
          <td>${esc(c.place)}</td>
          <td>${c.hours}h</td>
          <td>${c.capacity}명</td>
          <td>${enrolled}명</td>
          <td><strong>${completed}명</strong> (${enrolled > 0 ? ((completed / enrolled) * 100).toFixed(1) : 0}%)</td>
          <td>${satAvg}</td>
        </tr>
      `;
    }).join('');

    const periodSatAvg = satScores.length > 0 ? (satScores.reduce((a, b) => a + b, 0) / satScores.length).toFixed(1) : '4.6';
    const compRate = totalEnrolled > 0 ? ((totalCompleted / totalEnrolled) * 100).toFixed(1) : '94.2';

    return `
      <div class="official-doc-sheet exec-summary-sheet one-page-strict">
        <div class="doc-header-band" style="margin-bottom:6px;padding-bottom:4px;border-bottom:1.5px solid #0f2942;display:flex;justify-content:space-between;align-items:flex-end;">
          <div>
            <div class="doc-header-org" style="font-size:10px;color:#1e3a8a;font-weight:800;letter-spacing:1px;">${window.AI360Config.ORG_SCOPE} AI 360 대시보드 리포트</div>
            <h1 class="doc-main-title" style="font-size:17px;margin:2px 0;font-weight:900;color:#09192b;">AI 360 대시보드 종합 운영 실적 보고서</h1>
          </div>
          <div style="font-size:9.5px;text-align:right;color:#475569;">
            <div><strong>출력 일시:</strong> 2026. 11. 02.</div>
            <div><strong>조회 기간:</strong> ${esc(startDate)} ~ ${esc(endDate)}</div>
          </div>
        </div>

        <div class="doc-section">
          <div class="doc-sec-title">1. 기간 내 대시보드 핵심 종합 지표</div>
          <table class="doc-table compact text-center">
            <thead>
              <tr style="background:#f1f5f9;">
                <th>조회 대상 기간</th>
                <th>개설 과정 수</th>
                <th>총 정원</th>
                <th>참가 신청 인원</th>
                <th>현장 수료 인원</th>
                <th>수료율</th>
                <th>평균 만족도</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>${esc(startDate)} ~ ${esc(endDate)}</strong></td>
                <td><strong>${filteredCourses.length}개 과정</strong></td>
                <td>${totalCap.toLocaleString()}명</td>
                <td>${totalEnrolled.toLocaleString()}명</td>
                <td><strong style="color:#1d4ed8;">${totalCompleted.toLocaleString()}명</strong></td>
                <td><strong>${compRate}%</strong></td>
                <td><strong>${periodSatAvg} / 5.0점</strong></td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="doc-section">
          <div class="doc-sec-title">2. 기간 내 집합교육 과정별 세부 운영 현황 (${filteredCourses.length}건 중 ${displayCourses.length}건 표시)</div>
          <table class="doc-table compact text-center">
            <thead>
              <tr style="background:#f1f5f9;">
                <th>연번</th>
                <th>교육일자</th>
                <th style="text-align:left;">교육 과정명</th>
                <th>장소</th>
                <th>시간</th>
                <th>정원</th>
                <th>신청</th>
                <th>수료(수료율)</th>
                <th>만족도</th>
              </tr>
            </thead>
            <tbody>
              ${courseRows || '<tr><td colspan="9" class="text-center">해당 기간 내 개설된 교육 과정이 없습니다.</td></tr>'}
              ${filteredCourses.length > 12 ? `<tr><td colspan="9" class="text-center text-muted">... 외 ${filteredCourses.length - 12}개 과정 운영 실적 요약 포함</td></tr>` : ''}
            </tbody>
          </table>
        </div>

        <div class="doc-section">
          <div class="doc-sec-title">3. 소속기관별 누적 교육 수료 및 AI 역량 비교</div>
          <table class="doc-table compact text-center">
            <thead>
              <tr style="background:#f1f5f9;">
                <th>기관명</th>
                <th>재적인원</th>
                <th>수료건수</th>
                <th>필수교육 이수율</th>
                <th>평균 역량점수</th>
                <th>선도·심화 비율</th>
              </tr>
            </thead>
            <tbody>
              ${(wholeStats.orgComparison || (db.orgs || []).map((o) => {
                const st = Store.computeUnitAnalytics({ org: o.name });
                const g = st.gradeCounts || {};
                const assessed = Object.keys(g).filter((k) => k !== '미진단').reduce((a, k) => a + g[k], 0);
                return { org: o.name, headcount: st.headcount, completionCount: st.completedUniqueCount, requiredRate: st.reqCompletionRate, avgScore: Number(st.avgCompetencyScore || 0), saRatio: assessed ? Math.round(((g['선도'] || 0) + (g['심화'] || 0)) / assessed * 1000) / 10 : 0 };
              })).slice(0, 7).map((og) => `
                <tr>
                  <td style="text-align:left;"><strong>${esc(og.org)}</strong></td>
                  <td>${og.headcount}명</td>
                  <td>${og.completionCount}명</td>
                  <td><strong>${og.requiredRate}%</strong></td>
                  <td>${og.avgScore.toFixed(1)}점</td>
                  <td>${og.saRatio}%</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>

        <div class="doc-footer-meta">
          <div>발행 시스템: ${window.AI360Config.ORG_NAME} AI 360 플랫폼 (AI기반의 역량관리)</div>
          <div>※ 본 대시보드 리포트는 캘린더 기간 데이터를 기반으로 자동 집계된 A4 1장 요약 보고서입니다.</div>
        </div>
      </div>
    `;
  }

  /**
   * 캘린더 날짜 범위 대시보드 통계 엑셀 다운로드
   */
  function exportDashboardExcel(startDate, endDate) {
    const db = Store.getDB();

    const filteredCourses = db.courses.filter((c) => {
      const d = c.date || '2026-01-01';
      return d >= startDate && d <= endDate;
    });

    const headers = ['연번', '과정코드', '교육일자', '과정명', '주제', '교육장소', '인정시간', '정원', '신청인원', '수료인원', '수료율(%)', '만족도평균(5점)'];
    const rows = filteredCourses.map((c, idx) => {
      const enrolled = db.enrollments.filter((e) => e.courseId === c.id && e.status === 'active').length;
      const completed = db.completions.filter((comp) => comp.courseId === c.id).length;
      const sats = db.satisfaction_responses.filter((s) => s.courseId === c.id);
      let satAvg = '-';
      if (sats.length > 0) {
        const sum = sats.reduce((acc, cur) => acc + (cur.scores.S1 + cur.scores.S2 + cur.scores.S3 + cur.scores.S4 + cur.scores.S5) / 5, 0);
        satAvg = (sum / sats.length).toFixed(1);
      }
      const rate = enrolled > 0 ? ((completed / enrolled) * 100).toFixed(1) : '0';
      return [idx + 1, c.id, c.date, c.title, c.topic, c.place, c.hours, c.capacity, enrolled, completed, rate, satAvg];
    });

    const filename = `AI360_대시보드운영실적_${startDate}_${endDate}.xlsx`;
    exportToXLSX([headers, ...rows], filename, '대시보드실적');
    showToast(`설정하신 기간(${startDate} ~ ${endDate})의 대시보드 실적 엑셀 다운로드가 완료되었습니다.`, 'success');
  }

  /* =========================================================================
   * 공통 모달 & 모바일 QR 스캔 시뮬레이터 (신청 / 출석 / 만족도 모바일 화면)
   * ========================================================================= */
  function openModal(innerHTML, sizeClass = '') {
    let backdrop = document.getElementById('global-modal-backdrop');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'global-modal-backdrop';
      backdrop.className = 'modal-backdrop';
      document.body.appendChild(backdrop);
    }
    backdrop.innerHTML = `<div class="modal-dialog ${sizeClass}" role="dialog" aria-modal="true">${innerHTML}</div>`;
    backdrop.classList.add('open');
    document.body.classList.add('modal-open');

    backdrop.onclick = (e) => {
      if (e.target === backdrop || e.target.closest('[data-close-modal]')) {
        closeModal();
      }
    };
    return backdrop;
  }

  function closeModal() {
    const backdrop = document.getElementById('global-modal-backdrop');
    if (backdrop) {
      backdrop.classList.remove('open');
      backdrop.innerHTML = '';
      document.body.classList.remove('modal-open');
    }
  }

  /**
   * 휴대폰 없이도 QR을 찍은 것처럼 동작하는 모바일 최적화 스캔 시뮬레이터
   */
  function openQRSimulatorModal(courseId, qrType = 'apply', forcedActorId = null) {
    const db = Store.getDB();
    const session = Store.getSession();
    const course = db.courses.find((c) => c.id === courseId);
    if (!course) {
      showToast('해당 교육 과정을 찾을 수 없습니다.', 'warning');
      return;
    }

    const actorId = forcedActorId || session.employeeId;
    const actor = Store.getEmployeeById(actorId) || db.employees[0];

    const isEnrolled = db.enrollments.some((e) => e.courseId === courseId && e.employeeId === actor.id && e.status === 'active');
    const attRec = db.attendances.find((a) => a.courseId === courseId && a.employeeId === actor.id);
    const isCompleted = db.completions.some((c) => c.courseId === courseId && c.employeeId === actor.id);
    const satRec = db.satisfaction_responses.find((s) => s.courseId === courseId && s.employeeId === actor.id);

    const demoCandidates = [
      Store.getEmployeeById(session.employeeId),
      Store.getEmployeeById('EMP-0085'),
      Store.getEmployeeById('EMP-0060'),
      Store.getEmployeeById('EMP-0002')
    ].filter((v, idx, arr) => v && arr.findIndex((x) => x && x.id === v.id) === idx);

    let bodyContent = '';
    if (qrType === 'apply') {
      bodyContent = `
        <div class="qr-sim-tag blue">📲 신청 QR 스캔 화면 (모바일 최적화)</div>
        <h3 class="qr-sim-title">${esc(course.title)}</h3>
        <div class="qr-sim-info">
          <div><strong>주제:</strong> ${esc(course.topic)} ${course.required ? '(필수)' : '(선택)'}</div>
          <div><strong>일시:</strong> ${esc(course.date)} ${esc(course.startTime)}~${esc(course.endTime)} (${course.hours}시간)</div>
          <div><strong>장소:</strong> ${esc(course.place)}</div>
          <div><strong>대상:</strong> ${esc(formatTargetSummary(course))}</div>
        </div>
        ${isEnrolled ? `
          <div class="qr-done-banner">
            <div class="qr-done-icon">✓</div>
            <strong>이미 참가 신청이 완료되었습니다!</strong>
            <p>교육 당일 현장에 게시된 「출석 QR」을 스캔해 주세요.</p>
          </div>
          <button class="btn btn-sm btn-outline btn-block mt-8" data-switch-qr-type="attend">출석 QR 화면으로 바로 전환 →</button>
          <button id="qr-modal-cancel-btn" class="btn btn-sm btn-danger-outline btn-block mt-8">참가 신청 취소하기</button>
        ` : `
          <button id="qr-modal-apply-btn" class="btn btn-primary btn-lg btn-block">원터치 교육 참가 신청하기</button>
        `}
      `;
    } else if (qrType === 'attend') {
      bodyContent = `
        <div class="qr-sim-tag green">📍 현장 출석(장소 인증) QR 스캔 화면</div>
        <h3 class="qr-sim-title">${esc(course.title)}</h3>
        <div class="qr-sim-info">
          <div><strong>교육장소:</strong> ${esc(course.place)}</div>
          <div><strong>인정시간:</strong> ${course.hours}시간 (출석 즉시 수료 처리)</div>
          <div><strong>사전신청 상태:</strong> ${isEnrolled ? '<span class="text-success font-bold">사전신청 확인됨</span>' : `<span class="text-warning font-bold">미신청 (${course.allowWalkIn ? '현장 신청 후 출석 허용' : '현장 출석 차단'})</span>`}</div>
        </div>
        ${attRec ? `
          <div class="qr-done-banner">
            <div class="qr-done-icon">✓</div>
            <strong>출석 및 수료 인증 완료!</strong>
            <p>「${esc(course.title)}」 출석이 인증되었습니다.<br>수료 처리되었습니다.</p>
            <small>인증 시각: ${esc(attRec.checkedAt)} (${esc(attRec.method)})</small>
          </div>
          <button class="btn btn-sm btn-accent btn-block mt-8" data-switch-qr-type="satisfaction">이어서 만족도 응답하기 →</button>
          <p class="text-muted mt-6" style="font-size:11.5px">같은 QR 하나로 출석 → 만족도까지 이어집니다.</p>
        ` : `
          <button id="qr-modal-attend-btn" class="btn btn-primary btn-lg btn-block">📍 현장 출석 · 수료 인증하기</button>
        `}
      `;
    } else {
      bodyContent = `
        <div class="qr-sim-tag indigo">📝 만족도 조사 QR 스캔 화면 (5문항)</div>
        <h3 class="qr-sim-title">${esc(course.title)}</h3>
        ${!isCompleted ? `
          <div class="qr-lock-banner">
            <strong>🔒 수료자만 만족도 응답 가능</strong>
            <p>출석·수료 처리된 직원만 응답할 수 있습니다 (1인 1회).</p>
            <button class="btn btn-xs btn-primary mt-8" data-switch-qr-type="attend">먼저 출석 QR 인증하기</button>
          </div>
        ` : satRec ? `
          <div class="qr-done-banner">
            <div class="qr-done-icon">★</div>
            <strong>만족도 조사 응답 완료 (1인 1회)</strong>
            <p>응답해 주신 점수가 결과보고서에 실시간 반영되었습니다.</p>
            <small>제출 시각: ${esc(satRec.submittedAt)}</small>
          </div>
        ` : `
          <form id="qr-modal-sat-form" class="sat-form compact">
            ${SATISFACTION_ITEMS.map((it) => `
              <div class="sat-q-block">
                <label class="sat-q-label"><strong>${esc(it.id)}.</strong> ${esc(it.text)}</label>
                <div class="rating-5-group">
                  ${[1, 2, 3, 4, 5].map((sc) => `
                    <label class="rating-pill">
                      <input type="radio" name="${esc(it.id)}" value="${sc}" ${sc === 5 ? 'checked' : ''}>
                      <span>${sc}</span>
                    </label>
                  `).join('')}
                </div>
              </div>
            `).join('')}
            <div class="sat-q-block">
              <textarea name="comment" rows="2" class="form-textarea" placeholder="좋았던 점, 개선할 점 (선택)">현장 실습 구성이 체계적이어서 실무 보고서 작성에 큰 도움이 되었습니다.</textarea>
            </div>
            <button type="submit" class="btn btn-primary btn-block">만족도 응답 제출하기</button>
          </form>
        `}
      `;
    }

    const html = `
      <div class="qr-phone-modal-shell">
        <div class="phone-top-bar">
          <span>📱 QR 스캔 시뮬레이터 (모바일)</span>
          <button type="button" class="modal-close-btn light" data-close-modal="1">✕</button>
        </div>

        <div class="phone-actor-switcher">
          <label>스캔 사용자:</label>
          <select id="qr-sim-actor-sel" class="form-select select-xs">
            ${demoCandidates.map((c) => `
              <option value="${esc(c.id)}" ${c.id === actor.id ? 'selected' : ''}>
                ${esc(c.name)} ${esc(c.rank)} (${esc(c.dept)})
              </option>
            `).join('')}
          </select>
        </div>

        <div class="phone-type-tabs">
          <button class="${qrType === 'apply' ? 'active' : ''}" data-switch-qr-type="apply">신청 QR</button>
          <button class="${qrType === 'attend' ? 'active' : ''}" data-switch-qr-type="attend">출석 QR</button>
          <button class="${qrType === 'satisfaction' ? 'active' : ''}" data-switch-qr-type="satisfaction">만족도 QR</button>
        </div>

        <div class="phone-screen-body">
          ${bodyContent}
        </div>
      </div>
    `;

    const modal = openModal(html, 'modal-phone');

    modal.querySelector('#qr-sim-actor-sel')?.addEventListener('change', (e) => {
      openQRSimulatorModal(courseId, qrType, e.target.value);
    });

    modal.querySelectorAll('[data-switch-qr-type]').forEach((b) => {
      b.addEventListener('click', () => {
        openQRSimulatorModal(courseId, b.dataset.switchQrType, actor.id);
      });
    });

    modal.querySelector('#qr-modal-cancel-btn')?.addEventListener('click', () => {
      if (!confirm('정말 이 교육 신청을 취소하시겠습니까?')) return;
      const res = Store.cancelEnrollment(courseId, actor.id);
      showToast(res.message, res.ok ? 'info' : 'warning');
      openQRSimulatorModal(courseId, 'apply', actor.id);
    });
    modal.querySelector('#qr-modal-apply-btn')?.addEventListener('click', () => {
      const res = Store.enrollCourse(courseId, actor.id, 'QR신청');
      showToast(res.message, res.ok ? 'success' : 'warning');
      openQRSimulatorModal(courseId, 'apply', actor.id);
    });

    modal.querySelector('#qr-modal-attend-btn')?.addEventListener('click', () => {
      const res = Store.checkInAttendanceQR(courseId, actor.id);
      showToast(res.message, res.ok ? 'success' : 'error');
      // (v8) 교육이 끝난 뒤(마무리 중)라면 같은 QR에서 곧바로 만족도 응답으로 이어집니다
      const c2 = Store.getDB().courses.find((c) => c.id === courseId);
      const satOpen = c2 && (['만족도 조사', '결과보고 완료'].includes(c2.status));
      openQRSimulatorModal(courseId, res.ok && satOpen ? 'satisfaction' : 'attend', actor.id);
    });

    modal.querySelector('#qr-modal-sat-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const scores = {};
      SATISFACTION_ITEMS.forEach((it) => { scores[it.id] = Number(fd.get(it.id) || 5); });
      const res = Store.submitSatisfaction(courseId, actor.id, scores, fd.get('comment'));
      showToast(res.message, res.ok ? 'success' : 'warning');
      openQRSimulatorModal(courseId, 'satisfaction', actor.id);
    });
  }

  /**
   * 개인 드릴다운 상세 모달 (구성원 클릭 시)
   */
  function openEmployeeDetailModal(empId) {
    const profile = Store.getEmployeeProfileSummary(empId);
    if (!profile) return;
    const { emp, latestAssessment } = profile;
    const db = Store.getDB();
    const gInfo = latestAssessment ? getGradeInfo(latestAssessment.totalScore) : { grade: '미진단', bg: '#f1f5f9', color: '#64748b' };

    const labels = ASSESSMENT_ITEMS.map((i) => i.domain);
    const series = latestAssessment ? [{
      name: `${emp.name} 역량 점수`,
      values: ASSESSMENT_ITEMS.map((i) => latestAssessment.domainScores[i.id] || 0),
      color: '#2563eb',
      fillOpacity: 0.22
    }] : [];

    const html = `
      <div class="modal-header">
        <div>
          <span class="section-eyebrow">구성원 개인 역량 · 이수 드릴다운</span>
          <h3>${esc(emp.name)} ${esc(emp.rank)} (${esc(emp.org)} &gt; ${esc(emp.bureau)} &gt; ${esc(emp.dept)})</h3>
        </div>
        <div class="btn-row">
          <button class="btn btn-xs btn-outline" id="btn-impersonate-emp">이 직원의 화면으로 전환</button>
          <button class="modal-close-btn" data-close-modal="1">✕</button>
        </div>
      </div>
      <div class="modal-body">
        <div class="kpi-grid kpi-grid-4 mb-14">
          <div class="kpi-card">
            <div class="kpi-label">최근 역량 점수</div>
            <div class="kpi-value-row">
              <span class="kpi-value">${latestAssessment ? latestAssessment.totalScore + '점' : '미진단'}</span>
              <span class="grade-pill-sm" style="background:${gInfo.bg};color:${gInfo.color}">${esc(gInfo.grade)}</span>
            </div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">신청 / 수료 과정</div>
            <div class="kpi-value">${profile.myEnrollments.length} / ${profile.myCompletions.length}건</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">누적 이수시간</div>
            <div class="kpi-value">${profile.totalHours}시간</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">필수교육 이수</div>
            <div class="kpi-value ${profile.hasCompletedRequired ? 'text-success' : 'text-danger'}">${profile.hasCompletedRequired ? '이수 완료' : '미이수'}</div>
          </div>
        </div>

        <div class="grid-2-cols">
          <div class="chart-box center">
            ${latestAssessment ? Charts.renderRadarChartSVG(labels, series, 260) : '<div class="empty-hint">진단 응답 이력이 없습니다.</div>'}
          </div>
          <div>
            <h4 class="sub-heading">수료 집합교육 목록</h4>
            <div class="table-wrap" style="max-height:220px;overflow:auto">
              <table class="data-table compact">
                <thead><tr><th>일자</th><th>과정명</th><th>시간</th></tr></thead>
                <tbody>
                  ${profile.myCompletions.length === 0 ? '<tr><td colspan="3" class="text-center">수료 내역 없음</td></tr>' :
                    profile.myCompletions.map((cm) => {
                      const c = db.courses.find((x) => x.id === cm.courseId);
                      return `<tr><td>${esc(c ? c.date : '')}</td><td>${esc(c ? c.title : cm.courseId)}</td><td>${cm.hours}h</td></tr>`;
                    }).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    `;

    const modal = openModal(html, 'modal-lg');
    modal.querySelector('#btn-impersonate-emp')?.addEventListener('click', () => {
      closeModal();
      Store.switchRole('student', emp.id);
      showToast(`${emp.name} ${emp.rank}(교육생) 시연 화면으로 전환되었습니다.`, 'info');
    });
  }

  /**
   * 발표·보고자용 원클릭 시연 시나리오 가이드 모달
   */
  function openDemoGuideModal() {
    const html = `
      <div class="modal-header">
        <div>
          <span class="section-eyebrow">시연 가이드</span>
          <h3>🎯 핵심 시연 시나리오</h3>
        </div>
        <button class="modal-close-btn" data-close-modal="1">✕</button>
      </div>
      <div class="modal-body guide-steps-list">
        <div class="guide-step-card" style="border-color:#bfdbfe;background:#eff6ff">
          <div class="gs-num">360°</div>
          <div class="gs-body">
            <h4>AI 360 한눈에 보기</h4>
            <p>교육 1건 4단계 · 단축 효과</p>
          </div>
          <button class="btn btn-sm btn-primary" data-guide-act="loop">소개 →</button>
        </div>
        <div class="guide-step-card" style="border-color:#a7f3d0;background:#ecfdf5">
          <div class="gs-num">START</div>
          <div class="gs-body">
            <h4>홈 · 오늘 할 일 · 업무비서</h4>
            <p>${window.AI360Loop.savingSummary().beforeH}h → ${window.AI360Loop.savingSummary().afterH}h · 말로 시키는 업무</p>
          </div>
          <button class="btn btn-sm btn-primary" data-guide-act="start">업무 절감 →</button>
        </div>
        <div class="guide-step-card" style="border-color:#c7d2fe;background:#f5f7ff">
          <div class="gs-num">AI ①</div>
          <div class="gs-body">
            <h4>① 교육 만들기</h4>
            <p>AI 강사 추천 · 교육등록 · 교육명을 눌러 계획서 초안 · 안내발송</p>
          </div>
          <button class="btn btn-sm btn-primary" data-guide-act="ai1">교육 만들기 →</button>
        </div>

        <div class="guide-step-card" style="border-color:#c7d2fe;background:#f5f7ff">
          <div class="gs-num">AI ②</div>
          <div class="gs-body">
            <h4>만족도 요약 → 결과보고</h4>
            <p>결과보고서 AI 초안 · 한 번에 확정</p>
          </div>
          <button class="btn btn-sm btn-primary" data-guide-act="ai2">만족도 →</button>
        </div>

        <div class="guide-step-card" style="border-color:#c7d2fe;background:#f5f7ff">
          <div class="gs-num">AI ③</div>
          <div class="gs-body">
            <h4>AI 학습 코치 (교육생)</h4>
            <p>진단 해석 · 3단계 학습경로</p>
          </div>
          <button class="btn btn-sm btn-primary" data-guide-act="ai3">학습 코치 →</button>
        </div>

        <div class="guide-step-card" style="border-color:#c7d2fe;background:#f5f7ff">
          <div class="gs-num">AI ④</div>
          <div class="gs-body">
            <h4>AI 교육 도우미 (교육생)</h4>
            <p>교육 문의 즉시 응답 · 신청 처리</p>
          </div>
          <button class="btn btn-sm btn-primary" data-guide-act="ai4">교육 도우미 →</button>
        </div>

        <div class="guide-step-card">
          <div class="gs-num">STEP 1</div>
          <div class="gs-body">
            <h4>교육 등록</h4>
            <p>교육명 · 일자 · 강사 → QR · 계획서 · 안내문 자동 생성</p>
          </div>
          <button class="btn btn-sm btn-primary" data-guide-act="step1">이동 →</button>
        </div>

        <div class="guide-step-card">
          <div class="gs-num">STEP 2</div>
          <div class="gs-body">
            <h4>QR 출석 · 만족도</h4>
            <p>스캔 즉시 수료 · 자동 집계</p>
          </div>
          <button class="btn btn-sm btn-primary" data-guide-act="step2">QR 시뮬레이터 →</button>
        </div>

        <div class="guide-step-card">
          <div class="gs-num">STEP 3</div>
          <div class="gs-body">
            <h4>결과보고서 출력</h4>
            <p>실적 · 사진 자동 배치 · A4/PDF</p>
          </div>
          <button class="btn btn-sm btn-primary" data-guide-act="step3">결과보고서 →</button>
        </div>

        <div class="guide-step-card">
          <div class="gs-num">STEP 4</div>
          <div class="gs-body">
            <h4>역량진단 (교육생)</h4>
            <p>7개 영역 진단 · 맞춤 교육 추천</p>
          </div>
          <button class="btn btn-sm btn-primary" data-guide-act="step4">교육생 화면 →</button>
        </div>

        <div class="guide-step-card">
          <div class="gs-num">STEP 5</div>
          <div class="gs-body">
            <h4>권한별 화면</h4>
            <p>기관 · 실국 · 부서 범위 조회 · 독려</p>
          </div>
          <button class="btn btn-sm btn-primary" data-guide-act="step5">실·국 담당자 →</button>
        </div>

        <div class="guide-step-card">
          <div class="gs-num">STEP 6</div>
          <div class="gs-body">
            <h4>성과 보고</h4>
            <p>역량 상승 분석 · 기관장 보고서 PDF</p>
          </div>
          <button class="btn btn-sm btn-primary" data-guide-act="step6">성과 보고서 →</button>
        </div>
      </div>
    `;

    const modal = openModal(html, 'modal-lg');
    modal.querySelectorAll('[data-guide-act]').forEach((b) => {
      b.addEventListener('click', () => {
        const act = b.dataset.guideAct;
        closeModal();
        if (act === 'loop') {
          Store.switchRole('admin');
          Store.setActiveMenu('platform-intro');
          window.scrollTo({ top: 0 });
        } else if (act === 'ai4') {
          Store.switchRole('student', 'EMP-0085');
          Store.setActiveMenu('student-dashboard');
          setTimeout(() => { if (window.AI360Assistant) { window.AI360Assistant.open(); window.AI360Assistant.ask('상시학습 몇 시간 채웠어?'); } }, 400);
        } else if (act === 'start') {
          Store.switchRole('admin');
          Store.setActiveMenu('admin-home');
          setTimeout(() => window.AI360Assistant && window.AI360Assistant.open(), 400);
        } else if (act === 'ai1') {
          Store.switchRole('admin');
          Store.setActiveMenu('admin-instructors');
        } else if (act === 'ai2') {
          Store.switchRole('admin');
          Store.setActiveMenu('edu-satisfaction', { selectedCourseId: 'CRS-002' });
          setTimeout(() => document.querySelector('[data-ws-tab="report"]')?.click(), 50);
        } else if (act === 'ai3') {
          Store.switchRole('student', 'EMP-0085');
          Store.setActiveMenu('student-ai-coach');
        } else if (act === 'step1') {
          Store.switchRole('admin');
          Store.setActiveMenu('edu-plan');
        } else if (act === 'step2') {
          Store.switchRole('admin');
          Store.setActiveMenu('edu-attend', { selectedCourseId: 'CRS-008' });
          openQRSimulatorModal('CRS-008', 'attend', 'EMP-0085');
        } else if (act === 'step3') {
          Store.switchRole('admin');
          Store.setActiveMenu('edu-report', { selectedCourseId: 'CRS-007' });
          setTimeout(() => {
            document.querySelector('[data-ws-tab="report"]')?.click();
          }, 50);
        } else if (act === 'step4') {
          Store.switchRole('student', 'EMP-0085');
        } else if (act === 'step5') {
          Store.switchRole('bureau', 'EMP-0053');
        } else if (act === 'step6') {
          Store.switchRole('admin');
          Store.setActiveMenu('perf-annual');
        }
      });
    });
  }

  /**
   * A4 공문서 전용 인쇄 컨테이너 출력 (window.print)
   */
  function printA4Document(sheetHTML) {
    let printRoot = document.getElementById('a4-print-root');
    if (!printRoot) {
      printRoot = document.createElement('div');
      printRoot.id = 'a4-print-root';
      document.body.appendChild(printRoot);
    }
    printRoot.innerHTML = sheetHTML;
    document.body.classList.add('printing-a4-doc');
    // 한글 서식 문서는 모든 쪽의 여백을 한글 파일과 같게 (위 · 좌우 25mm)
    let pageStyle = null;
    if (printRoot.querySelector('.plan-hwp')) {
      pageStyle = document.createElement('style');
      pageStyle.textContent = '@page { size: A4 portrait; margin: 25mm 25mm 20mm; }';
      document.head.appendChild(pageStyle);
    }
    setTimeout(() => {
      window.print();
      setTimeout(() => {
        document.body.classList.remove('printing-a4-doc');
        if (pageStyle) pageStyle.remove();
      }, 400);
    }, 120);
  }

  /* 브라우저 「뒤로 · 앞으로」 — 화면을 옮길 때마다 이동 기록을 남기고, 되돌아오면 그때의 화면 · 권한 · 스크롤 위치를 복원 */
  const NAV_TAB = { 'admin-analysis': 'analysisTab', 'admin-annual': 'annualTab', 'admin-settings': 'settingsTab', 'admin-home': 'wsTab' };
  let navKey = ''; let navTimer = null; let navY = 0; let navRestoring = false;
  const navKeyOf = (s) => [s.role, s.viewMode, s.activeMenu, s[NAV_TAB[s.activeMenu]] || '', s.activeMenu === 'admin-work' ? `${s.workStep || ''}/${s.evidence ? `${s.selectedCourseId}/${s.evidence}` : ''}` : ''].join('|');
  function trackNav() {
    if (navTimer) return;
    const y = navY; // 옮기기 직전의 스크롤 위치
    navTimer = setTimeout(() => { // 권한 전환 + 메뉴 이동이 이어서 일어나도 기록은 한 번만
      navTimer = null;
      const snap = Store.getNavSnapshot(); const key = navKeyOf(snap);
      try {
        if (key === navKey) history.replaceState({ ai360: snap, y: navY }, '');
        else {
          history.replaceState(Object.assign({}, history.state, { y }), '');
          history.pushState({ ai360: snap, y: 0 }, '');
          navKey = key;
        }
      } catch (e) { /* 이동 기록을 쓸 수 없는 환경에서는 기존처럼 동작 */ }
    }, 0);
  }
  function initNav() {
    const snap = Store.getNavSnapshot(); navKey = navKeyOf(snap);
    try { history.scrollRestoration = 'manual'; history.replaceState({ ai360: snap, y: 0 }, ''); } catch (e) { return; }
    Store.subscribe(() => { if (!navRestoring) trackNav(); });
    window.addEventListener('scroll', () => { navY = window.scrollY; }, { passive: true });
    window.addEventListener('popstate', (e) => {
      const st = e.state; if (!st || !st.ai360) return;
      closeModal();
      if (window.AI360Assistant && window.AI360Assistant.close) window.AI360Assistant.close();
      navRestoring = true;
      try { Store.restoreNavSnapshot(st.ai360); } finally { navRestoring = false; }
      navKey = navKeyOf(Store.getNavSnapshot());
      navY = st.y || 0;
      window.scrollTo({ top: navY, behavior: 'instant' });
    });
  }

  function checkHashQRDeepLink() {
    const hash = location.hash || '';
    const m = hash.match(/^#qr=(apply|attend|satisfaction):(CRS-\d+)/);
    if (m) {
      openQRSimulatorModal(m[2], m[1]);
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    Store.subscribe(renderApp);
    renderApp();
    initNav();
    checkHashQRDeepLink();
    window.addEventListener('hashchange', checkHashQRDeepLink);

    // 좌측 상단 AI 360 브랜드 클릭 시 플랫폼 특장점 소개 페이지로 이동
    const brandBtn = document.getElementById('brand-home-btn');
    if (brandBtn) {
      brandBtn.addEventListener('click', () => {
        Store.setActiveMenu('platform-intro');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
      brandBtn.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          Store.setActiveMenu('platform-intro');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      });
    }

    // 모바일 햄버거 토글 버튼
    const menuBtn = document.getElementById('mobile-menu-btn');
    if (menuBtn) {
      menuBtn.addEventListener('click', toggleSidebar);
    }

    // 모바일 사이드바 백드롭 클릭 시 닫기
    const backdrop = document.getElementById('sidebar-backdrop');
    if (backdrop) {
      backdrop.addEventListener('click', closeSidebar);
    }

    // 모바일 ESC 키 닫기 지원
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeSidebar();
        closeModal();
      }
    });

    // 화면 크기 변경 시 (PC <-> 모바일 전환 시) 처리
    window.addEventListener('resize', () => {
      if (window.innerWidth > 920) {
        closeSidebar();
      }
    });
  });

  window.AI360App = {
    openModal,
    closeModal,
    openQRSimulatorModal,
    openEmployeeDetailModal,
    openDemoGuideModal,
    openDashboardDownloadModal: openReportDownloadModal,
    openReportDownloadModal,
    renderPlatformIntro,
    printA4Document,
    downloadHTMLAsPDF,
    buildExecutiveOnePageHTML,
    buildDashboardReportHTML,
    toggleSidebar,
    openSidebar,
    closeSidebar
  };
})();
