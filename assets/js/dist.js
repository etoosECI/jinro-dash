/* ===========================================================
   dist.js — 성취도별 분포비율 해석 (계산만, 화면은 app.js)
   학생부 표기 규칙 (교육부 기재요령·시도 학업성적관리 시행지침)
     2015 개정  공통·일반선택: 표준편차 + 9등급, 분포비율 없음
                진로선택: 분포비율(A~C)만, 표준편차·석차등급 없음
     2022 개정  전 과목: 분포비율(A~E) + 5등급, 표준편차 없음
                (사회·과학 융합선택은 석차등급이 'ㆍ')
     두 과정 공통  체육·예술, 과학탐구실험, 교양에는 분포비율이 없다
   성적 행의 dist 는 { A: 38.5, B: 40.1, C: 21.4 } — 퍼센트 숫자, 적힌 성취도만, 없으면 null
   전국 기준은 data/dist-benchmark.json (tools/schools/dist-benchmark.mjs 로 만든다)
   =========================================================== */
(function (global) {
  'use strict';
  const LV = ['A', 'B', 'C', 'D', 'E'];
  let B = null, U = null;
  const setData = d => { B = d && d.subjects && d.pool ? d : null; };
  const setUniv = d => { U = d && Array.isArray(d.items) ? d : null; };
  /* 이 교육과정 학생에게 해당하는 대학 자료 */
  const univ = curr => (U ? { ...U, items: U.items.filter(x => x.curr.includes(curr)) } : null);
  const r1 = v => Math.round(v * 10) / 10;
  const blank = v => v == null || v === '';

  const norm = s => String(s || '').replace(/\([^)]*\)/g, '').replace(/[\s·ㆍ]/g, '')
    .replace(/[ⅠⅡⅢ]/g, m => ({ 'Ⅰ': 'I', 'Ⅱ': 'II', 'Ⅲ': 'III' }[m]));

  /* "A(25.8) B(28.4) C(45.8)" 또는 "A 25.8% B 28.4%" → dist */
  function parse(text) {
    const out = {};
    for (const m of String(text || '').matchAll(/([A-E])\s*[(:]?\s*(\d{1,3}(?:\.\d+)?)\s*%?\s*\)?/g)) out[m[1]] = Number(m[2]);
    return clean(out);
  }
  /* 숫자가 아닌 칸은 버리고, 하나도 없으면 null */
  function clean(d) {
    const out = {};
    LV.forEach(k => { const v = d && d[k]; if (!blank(v) && isFinite(Number(v))) out[k] = Number(v); });
    return Object.keys(out).length ? out : null;
  }
  const sum = d => r1(LV.reduce((n, k) => n + (d[k] || 0), 0));
  const levels = d => (d.D != null || d.E != null ? 5 : 3);

  /* 학생부에 분포비율이 적히는 과목인가 */
  function expected(row, curr) {
    if (/체육|예술|음악|미술|교양/.test(String(row.area || '')) || /과학탐구실험/.test(norm(row.subject))) return false;
    if (blank(row.achievement) || blank(row.mean)) return false;     // 공동교육과정 'P' 등
    if (curr === '2022') return true;
    return blank(row.rank) && blank(row.stdev);                      // 2015 개정은 진로선택만
  }

  const CUTS = { 2022: [0, 10, 34, 66, 90, 100], 2015: [0, 4, 11, 23, 40, 60, 77, 89, 96, 100] };

  /* 분포비율과 석차등급으로 좁힌 '위에서 몇 %' 구간 */
  function position(row, curr) {
    const d = clean(row.dist), a = row.achievement;
    if (!d || d[a] == null) return null;
    let lo = 0;
    for (const k of LV) { if (k === a) break; lo += d[k] || 0; }
    const hi = Math.min(100, lo + d[a]);
    const p = { lo: r1(lo), hi: r1(hi), byRank: false, conflict: false };
    const c = CUTS[curr] || CUTS[2022], g = Number(row.rank);
    if (!blank(row.rank) && Number.isInteger(g) && g >= 1 && g < c.length) {
      const l2 = Math.max(lo, c[g - 1]), h2 = Math.min(hi, c[g]);
      /* 동점자 처리와 반올림 때문에 경계는 조금 어긋날 수 있다. 수강자가 적으면 더 크게 어긋난다 */
      const tol = !blank(row.takers) && Number(row.takers) < 50 ? 12 : 4;
      if (l2 - h2 > tol) p.conflict = true;
      else if (h2 > l2) { p.byRank = l2 > lo || h2 < hi; p.lo = r1(l2); p.hi = r1(h2); }
    }
    return p;
  }

  /* 입력값 점검 — 잘못 읽었거나 잘못 적은 숫자를 찾는다 */
  function check(row, curr) {
    const out = [], d = clean(row.dist);
    if (!d) { if (expected(row, curr)) out.push('분포비율이 비어 있습니다'); return out; }
    const s = sum(d);
    if (Math.abs(s - 100) > 1) out.push(`분포비율의 합이 ${s}%입니다 (100%여야 합니다)`);
    const a = row.achievement;
    if (/^[A-E]$/.test(a || '')) {
      if (!d[a]) out.push(`성취도는 ${a}인데 ${a}의 비율이 ${d[a] == null ? '없습니다' : '0%입니다'}`);
      else { const p = position(row, curr); if (p && p.conflict) out.push(`성취도 ${a}와 ${row.rank}등급이 분포비율과 맞지 않습니다`); }
    }
    return out;
  }

  /* 전국 같은 과목 기준. 2학기 과목은 자료가 적어 짝이 되는 1학기 과목으로 대신한다 */
  function benchmark(row, curr) {
    const d = clean(row.dist);
    if (!B || !d) return null;
    const lv = levels(d), n = norm(row.subject);
    const alt = /^(공통|통합|한국사)/.test(n) ? n.replace(/2$/, '1') : n;
    for (const k of [n, alt]) {
      const s = B.subjects[`${curr}|${k}`];
      if (s && s.levels === lv) return { ...s, label: k === n ? '같은 과목' : '1학기 짝 과목' };
    }
    const p = B.pool[`${curr}|${lv}`];
    return p ? { ...p, label: '전체 과목' } : null;
  }

  /* 이 분포에서 이 성취도가 뜻하는 것 */
  function read(row, curr) {
    const d = clean(row.dist);
    if (!d || d.A == null) return null;
    const b = benchmark(row, curr), p = position(row, curr), a = row.achievement;
    const rare = !!b && d.A <= b.A[0], common = !!b && d.A >= b.A[2];
    const heavyE = !!(b && b.E && d.E != null && d.E >= b.E[2]);
    const shape = !b ? null
      : common && heavyE ? '위아래로 갈린 분포'
      : common ? 'A가 많은 분포'
      : rare && heavyE ? 'A가 적고 E가 많은 분포'
      : rare ? 'A가 적은 분포'
      : heavyE ? 'E가 많은 분포' : '보통 분포';
    /* tone 은 대학 기준이 아니라 상담용 추정이다 (근거와 한계는 data/univ-achievement.json)
       good 강점 근거 · more 추가 근거 필요 · bad 보완 필요 · same 참고 */
    let tone = 'same', text = '';
    const rk = blank(row.rank) ? null : Number(row.rank), topRank = rk != null && rk <= (curr === '2015' ? 2 : 1);
    if (a === 'A') {
      if (rare) { tone = 'good'; text = 'A를 받은 학생이 적은 과목의 A입니다. 학생부종합에서 학업역량의 근거로 앞세울 만합니다.'; }
      else if (common && topRank) text = `A가 많은 과목이지만 ${rk}등급이 성취를 받쳐 줍니다.`;
      else if (common) { tone = 'more'; text = '학생부교과의 성취도 점수는 다른 A와 똑같이 최고점입니다. 다만 학생부종합에서는 A만으로 구분되기 어려우니 원점수와 세특을 함께 보여 주세요.'; }
      else text = '성취 기준을 충분히 채운 A입니다. 등급·원점수와 함께 제시하세요.';
    } else if (/^[B-E]$/.test(a || '')) {
      if (p && p.hi <= 40 && (rare || heavyE)) { tone = 'good'; text = `높은 성취도를 받기 어려운 과목이라, ${a}이지만 위쪽 ${p.hi}% 안입니다. 다만 학생부교과의 성취도 점수는 ${a}로만 계산됩니다.`; }
      else if (p && p.hi <= 40) text = `${a}이지만 위쪽 ${p.hi}% 안입니다. A까지 남은 거리를 원점수로 확인하세요.`;
      else if (p && p.lo >= 50) { tone = 'bad'; text = '절반 이상의 학생이 더 높은 성취도를 받았습니다. 보완이 먼저 필요한 과목입니다.'; }
      else text = common ? `A가 많은 과목의 ${a}입니다. 다음 학기에 끌어올릴 여지를 살펴보세요.` : '중간 구간입니다. 원점수와 과목평균의 차이를 함께 보세요.';
    }
    if (!blank(row.takers) && Number(row.takers) <= 12) text += ` 수강자가 ${Number(row.takers)}명이라 한 명 차이로도 비율이 크게 달라집니다.`;
    if (p && p.conflict) { tone = 'same'; text = '성취도·등급·분포비율이 서로 맞지 않습니다. 입력값을 먼저 확인하세요.'; }
    const gap = blank(row.rawScore) || blank(row.mean) ? null : r1(Number(row.rawScore) - Number(row.mean));
    return { dist: d, sum: sum(d), pos: p, bench: b, rare, common, heavyE, shape, tone, text, gap };
  }

  /* 등급이 없는 과목(진로선택·융합선택)은 같은 교과의 등급 과목과 견준다 — 연세대·경희대 안내서의 방식 */
  function peer(row, list) {
    if (!blank(row.rank) || !row.area) return null;
    const l = list.filter(r => r.area === row.area && !blank(r.rank) && isFinite(Number(r.rank)));
    let s = 0, c = 0;
    l.forEach(r => { const u = Number(r.credits) || 1; s += Number(r.rank) * u; c += u; });
    return c ? { area: row.area, n: l.length, rank: Math.round((s / c) * 100) / 100 } : null;
  }

  function analyze(rows, curr) {
    const list = (rows || []).filter(r => r && r.subject);
    const items = list.map((row, i) => ({ i, row, read: read(row, curr), issues: check(row, curr), peer: peer(row, list) }));
    const done = items.filter(x => x.read);
    return {
      items: done, issues: items.filter(x => x.issues.length),
      expected: items.filter(x => x.read || expected(x.row, curr)).length,
      strong: done.filter(x => x.read.tone === 'good').map(x => x.row.subject),
      more: done.filter(x => x.read.tone === 'more').map(x => x.row.subject),
      caution: done.filter(x => x.read.tone === 'bad').map(x => x.row.subject),
      stdevIn2022: curr === '2022' && list.some(r => !blank(r.stdev)),
    };
  }

  /* 각 성취도의 비율이 뜻하는 것 — 화면·엑셀·리포트가 함께 쓴다 */
  const MEANING = [
    ['A 비율', '이 과목에서 가장 높은 성취도를 받은 학생의 비율입니다. 학생부종합에서는 낮을수록 A가 돋보이고 높을수록 A만으로 구분되기 어렵습니다. 학생부교과는 확인한 대학 모두 성취도 점수를 줄 때 비율과 상관없이 A에 최고점을 줍니다.'],
    ['B 비율', 'A 바로 아래 층의 두께입니다. A와 B를 더한 값이 B를 받은 학생의 위치(위에서 몇 %까지)입니다. A가 적고 B가 두꺼우면 B도 상위권일 수 있습니다.'],
    ['C 비율', '중간 층입니다. 2015 개정 진로선택과목은 A·B·C 세 단계뿐이라 C가 가장 낮은 성취도입니다.'],
    ['D 비율', '기초는 갖췄으나 보완이 필요한 층입니다. D와 E를 더한 값이 크면 학생들이 어려워한 과목입니다.'],
    ['E 비율', '가장 낮은 성취도의 비율이며, 2022 개정에서는 미이수자도 여기에 들어갑니다. 높으면 시험이 어려웠거나 학습 격차가 큰 과목입니다.'],
  ];
  const RULES = {
    2022: '2022 개정은 전 과목에 A~E 분포비율이 적히고 표준편차는 적히지 않습니다. 체육·예술과 과학탐구실험은 성취도만, 교양은 이수 여부만 적히며, 사회·과학 융합선택은 석차등급이 없습니다.',
    2015: '2015 개정은 진로선택과목에만 A~C 분포비율이 적히고, 그 과목에는 표준편차와 석차등급이 없습니다. 공통·일반선택과목은 표준편차와 석차등급으로 읽습니다.',
  };

  global.Dist = { LV, setData, setUniv, univ, parse, clean, sum, levels, expected, position, check, benchmark, read, analyze, MEANING, RULES, get data() { return B; } };
})(typeof window !== 'undefined' ? window : globalThis);
