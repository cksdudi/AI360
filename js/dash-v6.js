/**
 * AI 360 — 대시보드 v6
 *  - 조직 계층별 한눈에 보기: 소속기관 · 실·국 · 부서 전체를 클릭 없이 꺾은선그래프로 동시 표시
 *  - 직급별 비교: 소속기관(가로축) × 직급(선) 꺾은선그래프
 *  - 엑셀 원시데이터 다운로드 (시트: 기관별 · 실국별 · 부서별 · 직급별 · 원시데이터)
 *  - 3. 역량진단 대시보드
 */
(function () {
  'use strict';

  const Store = window.AI360Store;
  const { esc, showToast } = window.AI360Utils;
  const RANKS = ['과장', '서기관', '사무관', '주무관'];
  const RANK_COLORS = { 과장: '#1d4ed8', 서기관: '#7c3aed', 사무관: '#0d9488', 주무관: '#f59e0b' };
  const r1 = (x) => Math.round(x * 10) / 10;
  const today = () => new Date().toISOString().slice(0, 10).replace(/-/g, '');

  /* ---------------- 조직 단위 목록 · 직원 그룹 ---------------- */
  function units() {
    const db = Store.getDB();
    const orgs = []; const bureaus = []; const depts = [];
    db.orgs.forEach((o) => {
      orgs.push({ label: o.name, path: o.name, key: o.name });
      o.bureaus.forEach((b) => {
        bureaus.push({ label: b.name, group: o.name, path: `${o.name} > ${b.name}`, key: `${o.name}|${b.name}` });
        b.depts.forEach((d) => {
          depts.push({ label: d, group: o.name, sub: b.name, path: `${o.name} > ${b.name} > ${d}`, key: `${o.name}|${b.name}|${d}` });
        });
      });
    });
    const by = {};
    const push = (k, e) => { (by[k] = by[k] || []).push(e); };
    db.employees.forEach((e) => {
      push(e.org, e); push(`${e.org}|${e.bureau}`, e); push(`${e.org}|${e.bureau}|${e.dept}`, e);
    });
    [orgs, bureaus, depts].forEach((list) => list.forEach((u) => { u.emps = by[u.key] || []; }));
    return { orgs, bureaus, depts, all: db.employees };
  }

  /* ---------------- 지표 계산기 ---------------- */
  function eduCalc(courseIds) {
    const db = Store.getDB();
    const comp = {}; const enr = {};
    db.completions.forEach((c) => { if (courseIds.has(c.courseId)) comp[c.employeeId] = (comp[c.employeeId] || 0) + 1; });
    db.enrollments.forEach((e) => { if (e.status === 'active' && courseIds.has(e.courseId)) enr[e.employeeId] = (enr[e.employeeId] || 0) + 1; });
    return (emps) => {
      let c = 0; let n = 0; let people = 0;
      emps.forEach((e) => { c += comp[e.id] || 0; n += enr[e.id] || 0; if (comp[e.id]) people++; });
      return { headcount: emps.length, enrolled: n, completed: c, people, rate: n ? r1((c / n) * 100) : null };
    };
  }

  function compCalc() {
    const db = Store.getDB();
    const latest = {};
    db.employees.forEach((e) => { const a = Store.getLatestAssessmentForEmployee(e.id); if (a) latest[e.id] = a; });
    const round = Store.getActiveRound();
    const responded = new Set(round ? db.assessment_responses.filter((r) => r.roundId === round.id).map((r) => r.employeeId) : []);
    const fn = (emps) => {
      let sum = 0; let n = 0; let resp = 0;
      emps.forEach((e) => { const a = latest[e.id]; if (a) { sum += Number(a.totalScore); n++; } if (responded.has(e.id)) resp++; });
      return { headcount: emps.length, assessed: n, score: n ? r1(sum / n) : null, respRate: emps.length ? r1((resp / emps.length) * 100) : 0 };
    };
    fn.latest = latest; fn.round = round; fn.responded = responded;
    return fn;
  }

  /* ---------------- 꺾은선 그래프 (SVG) ---------------- */
  function niceMax(v) {
    if (v <= 0) return 10;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    const m = v / p;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
  }

  /**
   * series: [{ name, color, values: [number] }]
   * labels: [{ label, group, title }]
   */
  function lineChartSVG(labels, series, opt = {}) {
    const n = labels.length;
    if (!n) return '<div class="empty-hint">데이터가 없습니다.</div>';
    const unit = opt.unit || '';
    const slot = Math.max(30, Math.min(150, 1000 / n));
    const padL = 46; const padR = 18; const padT = opt.groups ? 38 : 22;
    const rot = n > 8 || labels.some((l) => l.label.length * 11 > slot);
    const padB = rot ? 84 : 40;
    const W = Math.round(padL + slot * n + padR);
    const H = (opt.height || 230) + (rot ? 44 : 0);
    const plotH = H - padT - padB;
    const allVals = series.flatMap((s) => s.values).filter((v) => v != null).concat(opt.avg != null ? [opt.avg] : []);
    const max = opt.max || niceMax(Math.max(...allVals, 1) * 1.1);
    const x = (i) => padL + slot * i + slot / 2;
    const y = (v) => padT + plotH - (Math.max(0, Math.min(max, v)) / max) * plotH;
    let g = '';
    // 그룹 띠 (소속기관 구분)
    if (opt.groups) {
      let start = 0;
      for (let i = 1; i <= n; i++) {
        if (i === n || labels[i].group !== labels[start].group) {
          const x0 = padL + slot * start; const w = slot * (i - start);
          const odd = g.split('lc-band').length % 2 === 0;
          g += `<rect class="lc-band" x="${x0.toFixed(1)}" y="${padT - 18}" width="${w.toFixed(1)}" height="${plotH + 18}" fill="${odd ? '#f1f5ff' : '#f8fafc'}"/>`;
          const maxCh = Math.max(2, Math.floor(w / 11));
          const gl = labels[start].group || '';
          g += `<text x="${(x0 + w / 2).toFixed(1)}" y="${padT - 6}" text-anchor="middle" font-size="10.5" font-weight="800" fill="#4338ca">${esc(gl.length > maxCh ? gl.slice(0, maxCh - 1) + '…' : gl)}</text>`;
          start = i;
        }
      }
    }
    // 눈금
    for (let t = 0; t <= 4; t++) {
      const v = (max / 4) * t; const yy = y(v).toFixed(1);
      g += `<line x1="${padL}" y1="${yy}" x2="${W - padR}" y2="${yy}" stroke="#e8edf5"/>`;
      g += `<text x="${padL - 7}" y="${Number(yy) + 4}" text-anchor="end" font-size="10.5" fill="#94a3b8">${Math.round(v * 10) / 10}</text>`;
    }
    // 평균선
    if (opt.avg != null) {
      const ya = y(opt.avg).toFixed(1);
      g += `<line x1="${padL}" y1="${ya}" x2="${W - padR}" y2="${ya}" stroke="#ef4444" stroke-width="1.3" stroke-dasharray="5 4"/>`;
    }
    // 선 · 점
    const showVals = n <= 24;
    series.forEach((s) => {
      // 값이 없는 지점(해당 인원 0명)은 선을 끊음
      let run = [];
      const flush = () => { if (run.length > 1) g += `<polyline points="${run.join(' ')}" fill="none" stroke="${s.color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>`; run = []; };
      s.values.forEach((v, i) => { if (v == null) flush(); else run.push(`${x(i).toFixed(1)},${y(v).toFixed(1)}`); });
      flush();
      s.values.forEach((v, i) => {
        if (v == null) return;
        const tt = `${labels[i].title || labels[i].label}${series.length > 1 ? ` · ${s.name}` : ''}: ${v}${unit}`;
        g += `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="${n > 30 ? 3 : 3.8}" fill="#fff" stroke="${s.color}" stroke-width="2"><title>${esc(tt)}</title></circle>`;
        if (showVals && series.length === 1) g += `<text x="${x(i).toFixed(1)}" y="${(y(v) - 8).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#1e293b">${v}</text>`;
      });
    });
    // 가로축 라벨
    labels.forEach((l, i) => {
      const lb = l.label.length > 8 ? l.label.slice(0, 8) + '…' : l.label;
      const ly = padT + plotH + 14;
      g += rot
        ? `<text x="${x(i).toFixed(1)}" y="${ly}" text-anchor="end" font-size="10.5" fill="#334155" transform="rotate(-45 ${x(i).toFixed(1)} ${ly})"><title>${esc(l.title || l.label)}</title>${esc(lb)}</text>`
        : `<text x="${x(i).toFixed(1)}" y="${ly + 4}" text-anchor="middle" font-size="11" font-weight="600" fill="#334155">${esc(lb)}</text>`;
    });
    const legend = series.length > 1 && !opt.noLegend
      ? `<div class="lc-legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>` : '';
    return `${legend}<div class="lc-scroll"><svg class="lc-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opt.aria || '꺾은선 그래프')}">${g}</svg></div>`;
  }

  /* 조직 계층 3단(소속기관 · 실·국 · 부서) 꺾은선 묶음 */
  function hierarchyHTML(U, calc, key, opt) {
    const block = (title, list, groups) => {
      const vals = list.map((u) => calc(u.emps)[key]);
      return `<div class="lc-level">${opt.avg != null ? `<div class="lc-level-head"><small><span class="lc-avg">┅ ${esc(opt.avgLabel || '평균')} ${opt.avg}${opt.unit}</span></small></div>` : ''}
        ${lineChartSVG(list.map((u) => ({ label: u.label, group: u.group, title: u.path })), [{ name: opt.label, color: opt.color, values: vals }],
          { unit: opt.unit, max: opt.max, avg: opt.avg, avgLabel: opt.avgLabel, groups, aria: `${title} ${opt.label}` })}</div>`;
    };
    const L = [['소속기관별', U.orgs, false], ['실·국별', U.bureaus, true], ['부서별', U.depts, true]];
    return tabsHTML('h', L.map(([t, list]) => `${t} <small>${list.length}</small>`), L.map(([t, list, g]) => block(t, list, g)));
  }

  /* 탭 묶음 — 선택 탭은 화면을 다시 그려도 유지 */
  const tabState = { h: 0, r: 0 };
  function tabsHTML(id, heads, panels) {
    const on = Math.min(tabState[id] || 0, panels.length - 1);
    return `<div class="lc-tabs" role="tablist">${heads.map((h, i) => `<button type="button" role="tab" class="lc-tab ${i === on ? 'on' : ''}" aria-selected="${i === on}" data-lc-tab="${id}:${i}">${h}</button>`).join('')}</div>
      ${panels.map((p, i) => `<div class="lc-panel" data-lc-panel="${id}:${i}" ${i === on ? '' : 'hidden'}>${p}</div>`).join('')}`;
  }
  function bindTabs(root) {
    root.querySelectorAll('[data-lc-tab]').forEach((b) => b.addEventListener('click', () => {
      const [id, i] = b.dataset.lcTab.split(':');
      tabState[id] = Number(i);
      root.querySelectorAll(`[data-lc-tab^="${id}:"]`).forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-selected', String(on)); });
      root.querySelectorAll(`[data-lc-panel^="${id}:"]`).forEach((p) => { p.hidden = p.dataset.lcPanel !== `${id}:${i}`; });
    }));
  }

  /* 직급별: 가로축 소속기관, 선 = 직급 */
  function rankHTML(U, calc, key, opt) {
    const series = RANKS.map((rk) => ({
      name: rk, color: RANK_COLORS[rk],
      values: U.orgs.map((o) => { const es = o.emps.filter((e) => e.rank === rk); return es.length ? calc(es)[key] : null; })
    }));
    const total = RANKS.map((rk) => {
      const st = calc(U.all.filter((e) => e.rank === rk));
      return `<span class="rk-chip"><i style="background:${RANK_COLORS[rk]}"></i>${rk} <strong>${st[key] == null ? '-' : st[key] + opt.unit}</strong><small>${st.headcount}명</small></span>`;
    }).join('');
    return `<div class="rk-chips">전체 기관 ${total}</div>${lineChartSVG(U.orgs.map((o) => ({ label: o.label, title: o.path })), series, { unit: opt.unit, max: opt.max, noLegend: true, aria: `직급별 ${opt.label}` })}<small class="text-muted">※ 해당 직급 인원(진단·신청)이 없는 기관은 점을 표시하지 않음</small>`;
  }

  /* 막대(누적) + 꺾은선(오른쪽 축 %) 겸용 그래프 */
  function comboChartSVG(labels, stacks, line, opt = {}) {
    const n = labels.length;
    if (!n) return '<div class="empty-hint">데이터가 없습니다.</div>';
    const slot = Math.max(34, Math.min(250, 1000 / n));
    const padL = 46; const padR = 44; const padT = opt.groups ? 40 : 24;
    const rot = n > 8 || labels.some((l) => l.label.length * 11 > slot);
    const padB = rot ? 84 : 40;
    const W = Math.round(padL + slot * n + padR);
    const H = 250 + (rot ? 44 : 0);
    const plotH = H - padT - padB;
    const totals = labels.map((_, i) => stacks.reduce((a, s) => a + (s.values[i] || 0), 0));
    const max = niceMax(Math.max(...totals, 1) * 1.15);
    const x = (i) => padL + slot * i + slot / 2;
    const y = (v) => padT + plotH - (Math.max(0, Math.min(max, v)) / max) * plotH;
    const yr = (v) => padT + plotH - (Math.max(0, Math.min(100, v)) / 100) * plotH;
    const barW = Math.min(40, slot * 0.55);
    let g = '';
    if (opt.groups) {
      let start = 0; let k = 0;
      for (let i = 1; i <= n; i++) {
        if (i === n || labels[i].group !== labels[start].group) {
          const x0 = padL + slot * start; const w = slot * (i - start);
          g += `<rect x="${x0.toFixed(1)}" y="${padT - 20}" width="${w.toFixed(1)}" height="${plotH + 20}" fill="${k++ % 2 ? '#f1f5ff' : '#f8fafc'}"/>`;
          const maxCh = Math.max(2, Math.floor(w / 11)); const gl = labels[start].group || '';
          g += `<text x="${(x0 + w / 2).toFixed(1)}" y="${padT - 7}" text-anchor="middle" font-size="10.5" font-weight="800" fill="#4338ca">${esc(gl.length > maxCh ? gl.slice(0, maxCh - 1) + '…' : gl)}</text>`;
          start = i;
        }
      }
    }
    for (let t = 0; t <= 4; t++) {
      const yy = (padT + plotH - (plotH / 4) * t).toFixed(1);
      g += `<line x1="${padL}" y1="${yy}" x2="${W - padR}" y2="${yy}" stroke="#e8edf5"/>`;
      g += `<text x="${padL - 7}" y="${Number(yy) + 4}" text-anchor="end" font-size="10.5" fill="#64748b">${Math.round((max / 4) * t * 10) / 10}</text>`;
      g += `<text x="${W - padR + 7}" y="${Number(yy) + 4}" font-size="10.5" fill="#0d9488">${25 * t}%</text>`;
    }
    g += `<text x="${padL - 7}" y="${padT - (opt.groups ? 26 : 10)}" text-anchor="end" font-size="10" font-weight="700" fill="#64748b">명</text>`;
    // 누적 막대
    labels.forEach((l, i) => {
      let acc = 0;
      stacks.forEach((s) => {
        const v = s.values[i] || 0; if (!v) return;
        const y0 = y(acc); const y1 = y(acc + v); acc += v;
        g += `<rect x="${(x(i) - barW / 2).toFixed(1)}" y="${y1.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(1, y0 - y1).toFixed(1)}" fill="${s.color}" opacity="0.85"><title>${esc(`${l.title || l.label} · ${s.name}: ${v}명${s.rates && s.rates[i] != null ? ` (수료율 ${s.rates[i]}%)` : ''}`)}</title></rect>`;
      });
      if (totals[i] && n <= 24) g += `<text x="${x(i).toFixed(1)}" y="${(y(totals[i]) - 5).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#1e293b">${totals[i]}</text>`;
    });
    // 수료율 꺾은선
    let run = [];
    const flush = () => { if (run.length > 1) g += `<polyline points="${run.join(' ')}" fill="none" stroke="${line.color}" stroke-width="2.4" stroke-linejoin="round"/>`; run = []; };
    line.values.forEach((v, i) => { if (v == null) flush(); else run.push(`${x(i).toFixed(1)},${yr(v).toFixed(1)}`); });
    flush();
    line.values.forEach((v, i) => {
      if (v == null) return;
      g += `<circle cx="${x(i).toFixed(1)}" cy="${yr(v).toFixed(1)}" r="3.6" fill="#fff" stroke="${line.color}" stroke-width="2"><title>${esc(`${labels[i].title || labels[i].label} · ${line.name}: ${v}%`)}</title></circle>`;
      if (n <= 12) g += `<text x="${x(i).toFixed(1)}" y="${(yr(v) - 8).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="${line.color}">${v}%</text>`;
    });
    labels.forEach((l, i) => {
      const lb = l.label.length > 8 ? l.label.slice(0, 8) + '…' : l.label; const ly = padT + plotH + 14;
      g += rot
        ? `<text x="${x(i).toFixed(1)}" y="${ly}" text-anchor="end" font-size="10.5" fill="#334155" transform="rotate(-45 ${x(i).toFixed(1)} ${ly})"><title>${esc(l.title || l.label)}</title>${esc(lb)}</text>`
        : `<text x="${x(i).toFixed(1)}" y="${ly + 4}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#334155">${esc(lb)}</text>`;
    });
    return `<div class="lc-scroll"><svg class="lc-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opt.aria || '수료 인원과 수료율')}">${g}</svg></div>`;
  }

  /* 직급별 수료 — 수료 인원 + 수료율 (직급별 › 실·국별 › 소속기관별) */
  function rankEduHTML(U, calc) {
    const legend = `<div class="lc-legend">${RANKS.map((rk) => `<span><i style="background:${RANK_COLORS[rk]}"></i>${rk}</span>`).join('')}<span><i class="lc-line-key"></i>수료율 (오른쪽 축)</span></div>`;
    const RATE = { name: '수료율', color: '#0d9488' };
    // ① 직급별
    const rs = RANKS.map((rk) => calc(U.all.filter((e) => e.rank === rk)));
    const p0 = comboChartSVG(RANKS.map((rk, i) => ({ label: rk, title: `${rk} (${rs[i].headcount}명)` })),
      RANKS.map((rk, i) => ({ name: rk, color: RANK_COLORS[rk], values: RANKS.map((_, j) => (j === i ? rs[i].completed : 0)), rates: RANKS.map((_, j) => (j === i ? rs[i].rate : null)) })),
      { ...RATE, values: rs.map((s) => s.rate) }, { aria: '직급별 수료 인원과 수료율' });
    // ② 실·국별, ③ 소속기관별 — 막대는 직급별로 쌓고, 선은 단위 전체 수료율
    const byUnit = (list, groups) => comboChartSVG(list.map((u) => ({ label: u.label, group: u.group, title: u.path })),
      RANKS.map((rk) => {
        const st = list.map((u) => { const es = u.emps.filter((e) => e.rank === rk); return es.length ? calc(es) : null; });
        return { name: rk, color: RANK_COLORS[rk], values: st.map((s) => (s ? s.completed : 0)), rates: st.map((s) => (s ? s.rate : null)) };
      }),
      { ...RATE, values: list.map((u) => calc(u.emps).rate) }, { groups });
    const chips = rs.map((s, i) => `<span class="rk-chip"><i style="background:${RANK_COLORS[RANKS[i]]}"></i>${RANKS[i]} <strong>${s.completed}명</strong><small>수료율 ${s.rate == null ? '-' : s.rate + '%'}</small></span>`).join('');
    return `<div class="rk-chips">전체 기관 ${chips}</div>${legend}
      ${tabsHTML('r', [`직급별 <small>${RANKS.length}</small>`, `직급별 소속기관 <small>${U.orgs.length}</small>`, `직급별 실·국 <small>${U.bureaus.length}</small>`, `직급별 부서 <small>${U.depts.length}</small>`], [p0, byUnit(U.orgs, false), byUnit(U.bureaus, true), byUnit(U.depts, true)])}`;
  }

  /* 교육 수료현황(by직급) — 직급 그룹 탭 › 소속기관 · 실·국 · 부서 */
  const RANK_GROUPS = [
    { key: 'exec', label: '간부(팀장 이상)', short: '간부', color: '#1d4ed8', test: (r) => /과장|팀장|국장|실장|관$|부이사관|고위/.test(r) && !/서기관|사무관|주무관/.test(r) },
    { key: 'sg', label: '서기관', short: '서기관', color: '#7c3aed', test: (r) => r === '서기관' },
    { key: 'sm', label: '사무관', short: '사무관', color: '#0d9488', test: (r) => r === '사무관' },
    { key: 'jm', label: '주무관', short: '주무관', color: '#f59e0b', test: (r) => r === '주무관' }
  ];
  function rankGroupOf(rank) { const g = RANK_GROUPS.find((x) => x.test(rank || '')); return g ? g.key : 'etc'; }
  const GROUPS_ALL = RANK_GROUPS.concat([{ key: 'etc', label: '기타', short: '기타', color: '#64748b' }]);

  function rankGroupHTML(U, calc) {
    const panels = GROUPS_ALL.map((g, gi) => {
      const inG = (e) => rankGroupOf(e.rank) === g.key;
      const emps = U.all.filter(inG);
      if (!emps.length) return `<div class="rg-empty">해당 직급 인원이 없습니다. <small>(직급 데이터: 과장 · 서기관 · 사무관 · 주무관 — 별정 · 임기제 등은 여기에 집계)</small></div>`;
      const st = calc(emps);
      const chart = (list, groups) => {
        const rows = list.map((u) => { const es = u.emps.filter(inG); return es.length ? calc(es) : null; });
        const idx = rows.map((r, i) => (r ? i : -1)).filter((i) => i >= 0);
        return comboChartSVG(idx.map((i) => ({ label: list[i].label, group: list[i].group, title: list[i].path })),
          [{ name: g.short + ' 수료', color: g.color, values: idx.map((i) => rows[i].completed), rates: idx.map((i) => rows[i].rate) }],
          { name: '수료율', color: '#0d9488', values: idx.map((i) => rows[i].rate) }, { groups, aria: `${g.label} 수료 인원과 수료율` });
      };
      return `<div class="rg-sum">
          <span class="rg-badge" style="background:${g.color}">${esc(g.label)}</span>
          <span>인원 <strong>${st.headcount.toLocaleString()}</strong>명</span>
          <span>신청 <strong>${st.enrolled.toLocaleString()}</strong>건</span>
          <span>수료 <strong>${st.completed.toLocaleString()}</strong>명</span>
          <span>수료 실인원 <strong>${st.people.toLocaleString()}</strong>명</span>
          <span>수료율 <strong>${st.rate == null ? '-' : st.rate + '%'}</strong></span>
          <button type="button" class="btn btn-xs btn-accent" data-rg-xlsx="${g.key}">📥 ${esc(g.short)} 엑셀 원시데이터</button>
        </div>
        ${tabsHTML('rg' + gi, ['소속기관별', '실·국별', '부서별'], [chart(U.orgs, false), chart(U.bureaus, true), chart(U.depts, true)])}
        <small class="text-muted">막대 = ${esc(g.short)} 수료 인원 · 선 = ${esc(g.short)} 수료율 · 해당 직급 인원이 없는 단위는 제외</small>`;
    });
    const heads = GROUPS_ALL.map((g) => { const n = U.all.filter((e) => rankGroupOf(e.rank) === g.key).length; return `<i class="rg-dot" style="background:${g.color}"></i>${esc(g.label)} <small>${n}</small>`; });
    return `<div class="rg-wrap">${tabsHTML('rg', heads, panels)}</div>`;
  }

  function exportRankGroup(courseIds, key) {
    const db = Store.getDB();
    const U = units(); const calc = eduCalc(courseIds);
    const g = GROUPS_ALL.find((x) => x.key === key) || GROUPS_ALL[0];
    const inG = (e) => rankGroupOf(e.rank) === g.key;
    const head = ['인원', '신청(연인원)', '수료(연인원)', '수료 실인원', '수료율(%)'];
    const pick = (s) => [s.headcount, s.enrolled, s.completed, s.people, s.rate];
    const f = (list) => list.map((u) => ({ u, es: u.emps.filter(inG) })).filter((x) => x.es.length);
    const comp = {}; const enr = {}; const hrs = {};
    db.completions.forEach((c) => { if (courseIds.has(c.courseId)) { comp[c.employeeId] = (comp[c.employeeId] || 0) + 1; hrs[c.employeeId] = (hrs[c.employeeId] || 0) + Number(c.hours || 0); } });
    db.enrollments.forEach((e) => { if (e.status === 'active' && courseIds.has(e.courseId)) enr[e.employeeId] = (enr[e.employeeId] || 0) + 1; });
    const people = [['소속기관', '실·국', '부서', '직급', '성명', '신청 과정 수', '수료 과정 수', '이수시간', '수료 여부']];
    U.all.filter(inG).forEach((e) => people.push([e.org, e.bureau, e.dept, e.rank, e.name, enr[e.id] || 0, comp[e.id] || 0, hrs[e.id] || 0, comp[e.id] ? '수료' : (enr[e.id] ? '미수료' : '미신청')]));
    const emp = {}; db.employees.forEach((e) => { emp[e.id] = e; });
    const crs = {}; db.courses.forEach((c) => { crs[c.id] = c; });
    const raw = [['과정코드', '과정명', '교육일', '주제', '소속기관', '실·국', '부서', '직급', '성명', '이수시간', '수료일시', '수료방법']];
    db.completions.filter((c) => courseIds.has(c.courseId) && emp[c.employeeId] && inG(emp[c.employeeId])).forEach((c) => {
      const e = emp[c.employeeId]; const k = crs[c.courseId] || {};
      raw.push([k.code || k.id || c.courseId, k.title || '', k.date || '', k.topic || '', e.org, e.bureau, e.dept, e.rank, e.name, Number(c.hours || 0), c.completedAt || '', c.method || '']);
    });
    exportSheets(`AI360_교육수료현황_${g.short}_${today()}.xlsx`, [
      { name: '소속기관별', rows: [['소속기관', ...head]].concat(f(U.orgs).map(({ u, es }) => [u.label, ...pick(calc(es))])) },
      { name: '실국별', rows: [['소속기관', '실·국', ...head]].concat(f(U.bureaus).map(({ u, es }) => [u.group, u.label, ...pick(calc(es))])) },
      { name: '부서별', rows: [['소속기관', '실·국', '부서', ...head]].concat(f(U.depts).map(({ u, es }) => [u.group, u.sub, u.label, ...pick(calc(es))])) },
      { name: '대상자별', rows: people },
      { name: '수료 원시데이터', rows: raw }
    ]);
  }

  /* ---------------- 엑셀 (여러 시트) ---------------- */
  function exportSheets(filename, sheets) {
    if (window.XLSX && window.XLSX.utils) {
      const wb = window.XLSX.utils.book_new();
      sheets.forEach((s) => {
        const ws = window.XLSX.utils.aoa_to_sheet(s.rows);
        ws['!cols'] = (s.rows[0] || []).map((_, ci) => ({ wch: Math.min(40, Math.max(8, ...s.rows.slice(0, 60).map((r) => String(r[ci] ?? '').length * 1.8))) }));
        window.XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
      });
      window.XLSX.writeFile(wb, filename);
    } else {
      // 라이브러리가 없으면 원시데이터 시트만 내장 생성기로 저장
      const raw = sheets[sheets.length - 1];
      window.AI360Utils.downloadExcel(filename, raw.name, raw.rows);
      showToast('엑셀 라이브러리가 없어 원시데이터 시트만 저장했습니다.', 'info');
    }
  }

  function unitRows(U, calc, head, pick) {
    return {
      orgs: [['소속기관', ...head]].concat(U.orgs.map((u) => [u.label, ...pick(calc(u.emps))])),
      bureaus: [['소속기관', '실·국', ...head]].concat(U.bureaus.map((u) => [u.group, u.label, ...pick(calc(u.emps))])),
      depts: [['소속기관', '실·국', '부서', ...head]].concat(U.depts.map((u) => [u.group, u.sub, u.label, ...pick(calc(u.emps))])),
      ranks: [['소속기관', '직급', ...head]].concat(
        RANKS.map((rk) => ['전체', rk, ...pick(calc(U.all.filter((e) => e.rank === rk)))]),
        U.orgs.flatMap((o) => RANKS.map((rk) => [o.label, rk, ...pick(calc(o.emps.filter((e) => e.rank === rk)))]))
      )
    };
  }

  function exportEdu(courseIds) {
    const db = Store.getDB();
    const U = units(); const calc = eduCalc(courseIds);
    const t = unitRows(U, calc, ['인원', '신청(연인원)', '수료(연인원)', '수료 실인원', '수료율(%)'], (s) => [s.headcount, s.enrolled, s.completed, s.people, s.rate]);
    const emp = {}; db.employees.forEach((e) => { emp[e.id] = e; });
    const crs = {}; db.courses.forEach((c) => { crs[c.id] = c; });
    const raw = [['과정코드', '과정명', '교육일', '주제', '소속기관', '실·국', '부서', '직급', '성명', '이수시간', '수료일시', '수료방법']];
    db.completions.filter((c) => courseIds.has(c.courseId)).forEach((c) => {
      const e = emp[c.employeeId] || {}; const k = crs[c.courseId] || {};
      raw.push([k.code || k.id || c.courseId, k.title || '', k.date || '', k.topic || '', e.org || '', e.bureau || '', e.dept || '', e.rank || '', e.name || '', Number(c.hours || 0), c.completedAt || '', c.method || '']);
    });
    exportSheets(`AI360_교육수료현황_${today()}.xlsx`, [
      { name: '기관별', rows: t.orgs }, { name: '실국별', rows: t.bureaus }, { name: '부서별', rows: t.depts },
      { name: '직급별', rows: t.ranks }, { name: '수료 원시데이터', rows: raw }
    ]);
  }

  function exportComp() {
    const db = Store.getDB();
    const U = units(); const calc = compCalc();
    const ITEMS = (window.AI360Seed && window.AI360Seed.ASSESSMENT_ITEMS) || [];
    const t = unitRows(U, calc, ['인원', '진단 인원', '평균 역량 점수', '현 회차 응답률(%)'], (s) => [s.headcount, s.assessed, s.score, s.respRate]);
    const rounds = {}; (db.assessment_rounds || []).forEach((r) => { rounds[r.id] = r.title || r.id; });
    const raw = [['소속기관', '실·국', '부서', '직급', '성명', '최근 진단 회차', '총점', '등급', ...ITEMS.map((it) => it.domain)]];
    db.employees.forEach((e) => {
      const a = calc.latest[e.id];
      raw.push([e.org, e.bureau, e.dept, e.rank, e.name, a ? rounds[a.roundId] || a.roundId : '미진단', a ? Number(a.totalScore) : '', a ? a.grade : '',
        ...ITEMS.map((it) => (a && a.domainScores ? Number(a.domainScores[it.id] || 0) : ''))]);
    });
    exportSheets(`AI360_역량진단현황_${today()}.xlsx`, [
      { name: '기관별', rows: t.orgs }, { name: '실국별', rows: t.bureaus }, { name: '부서별', rows: t.depts },
      { name: '직급별', rows: t.ranks }, { name: '진단 원시데이터', rows: raw }
    ]);
  }

  /* ---------------- 3. 역량진단 대시보드 ---------------- */
  let compMetric = 'score';
  function renderCompetencyDashboard(container) {
    const U = units(); const calc = compCalc();
    const whole = Store.computeUnitAnalytics({});
    const all = calc(U.all);
    const G = window.AI360Loop ? window.AI360Loop.growth() : null;
    const M = {
      score: { label: '평균 역량 점수', unit: '점', color: '#4f46e5', max: 100, avg: all.score, avgLabel: '전 기관 평균' },
      respRate: { label: '진단 응답률', unit: '%', color: '#0d9488', max: 100, avg: all.respRate, avgLabel: '전 기관' }
    };
    const m = M[compMetric] ? compMetric : 'score';
    const gi = whole.avgGradeInfo || {};
    const domains = whole.domainAverages || [];
    container.innerHTML = `
      <div class="page-head">
        <div>
          <span class="section-eyebrow">업무비서 3 · AI</span>
          <h1 class="page-title">AI 역량 코치</h1>
          <p class="page-desc">조직 · 직급별 AI 역량을 한눈에</p>
        </div>
        <div class="head-actions">
          <button class="btn btn-accent" data-comp-xlsx>📥 엑셀 원시데이터</button>
          <button class="btn btn-outline" data-comp-go="admin-assessments">진단 회차 관리 →</button>
        </div>
      </div>

      <div class="kpi-grid kpi-grid-4">
        <div class="kpi-card">
          <div class="kpi-label">진단 응답률 (현 회차)</div>
          <div class="kpi-value">${whole.diagResponseRate}%</div>
          <div class="kpi-sub">${whole.diagRespondedCount.toLocaleString()} / ${whole.headcount.toLocaleString()}명 · ${esc((calc.round && calc.round.title) || '')}</div>
        </div>
        <div class="kpi-card highlight">
          <div class="kpi-label">평균 AI 역량 점수</div>
          <div class="kpi-value-row"><span class="kpi-value">${whole.avgCompetencyScore}점</span><span class="grade-pill" style="background:${gi.bg};color:${gi.color}">${esc(gi.grade || '')}</span></div>
          <div class="kpi-sub">진단 인원 ${whole.assessedCount.toLocaleString()}명 기준</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">교육 전후 점수 변화</div>
          <div class="kpi-value">${G ? `${G.doneDelta >= 0 ? '+' : ''}${G.doneDelta}점` : '-'}</div>
          <div class="kpi-sub">${G ? `수료군 · 비교집단 ${G.noneDelta >= 0 ? '+' : ''}${G.noneDelta}점${G.verdict.lv === 'sample' ? ' · 가상데이터' : ''}` : '재진단 후 자동 계산'}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">선도 · 심화 등급</div>
          <div class="kpi-value">${((whole.gradeCounts['선도'] || 0) + (whole.gradeCounts['심화'] || 0)).toLocaleString()}명</div>
          <div class="kpi-sub">진단 인원 대비 ${whole.assessedCount ? r1((((whole.gradeCounts['선도'] || 0) + (whole.gradeCounts['심화'] || 0)) / whole.assessedCount) * 100) : 0}%</div>
        </div>
      </div>

      <div class="card mb-16">
        <div class="card-header">
          <div><h3>조직 계층별 비교</h3><small class="text-muted">탭을 눌러 소속기관 · 실·국 · 부서 · 점 위에 올리면 상세</small></div>
          <div class="drill-crumbs-inline">
            ${Object.entries(M).map(([k, v]) => `<button class="crumb-btn ${k === m ? 'active' : ''}" data-comp-metric="${k}">${v.label}</button>`).join('')}
          </div>
        </div>
        ${hierarchyHTML(U, calc, m, M[m])}
      </div>

      <div class="card mb-16">
        <div class="card-header">
          <div><h3>직급별 비교 — ${M[m].label}</h3><small class="text-muted">소속기관별 · 직급별 선</small></div>
        </div>
        ${rankHTML(U, calc, m, M[m])}
      </div>

      <div class="grid-2-cols mb-16">
        <div class="card">
          <div class="card-header"><h3>역량 등급 분포 (${whole.headcount.toLocaleString()}명)</h3></div>
          ${window.AI360Charts.renderGradeDistributionHTML(whole.gradeCounts, whole.headcount)}
        </div>
        <div class="card">
          <div class="card-header"><h3>7개 영역 평균</h3></div>
          <div class="dom-bars">${domains.map((d) => `<div class="dom-row"><span>${esc(d.domain)}</span><div class="dom-track"><i style="width:${Math.min(100, d.score)}%"></i></div><strong>${d.score}</strong></div>`).join('')}</div>
        </div>
      </div>`;

    bindTabs(container);
    container.querySelector('[data-comp-xlsx]')?.addEventListener('click', exportComp);
    container.querySelectorAll('[data-comp-go]').forEach((b) => b.addEventListener('click', () => Store.setActiveMenu(b.dataset.compGo)));
    container.querySelectorAll('[data-comp-metric]').forEach((b) => b.addEventListener('click', () => { compMetric = b.dataset.compMetric; renderCompetencyDashboard(container); }));
  }

  window.AI360Dash = { RANK_GROUPS: GROUPS_ALL, rankGroupOf, rankGroupHTML, exportRankGroup, units, eduCalc, compCalc, lineChartSVG, comboChartSVG, hierarchyHTML, rankHTML, rankEduHTML, bindTabs, exportEdu, exportComp, exportSheets, renderCompetencyDashboard };
})();
