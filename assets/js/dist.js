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

  /* 모든 학생이 함께 듣는 과목인가 */
  const isCommon = row => /^(공통|기본|통합|한국사)/.test(norm(row.subject)) || /^(국어|수학|영어)$/.test(norm(row.subject));

  /* 'A가 왜 많은가(적은가)' — 학생부 숫자와 학과별 과목 목록에서 읽을 수 있는 만큼만 말한다.
     학생부에는 수강생의 희망 진로가 없으므로 '진로가 같은 학생이 모였다'는 늘 추정으로 적는다.
     env.gradeMax 같은 학년에서 가장 많은 수강자수 · env.career app.js 의 careerOf() 결과 */
  function why(row, x, curr, env) {
    const c = (env && env.career) || {}, mean = blank(row.mean) ? null : Number(row.mean), out = [];
    const t = blank(row.takers) ? null : Number(row.takers), max = env && env.gradeMax;
    const share = t && max ? t / max : null;
    if (x.many) {
      const all = isCommon(row), most = !all && share != null && share >= 0.7;
      if (x.levels === 3 && curr === '2015') out.push('80점만 넘으면 모두 A를 받는 과목입니다.');
      if (all) out.push('모든 학생이 함께 듣는 과목이라, 잘하는 학생만 모여서 높아진 것은 아닙니다.');
      else if (most) out.push(`${row.grade}학년 대부분이 듣는 과목이라, 특정 진로의 학생이 몰린 영향은 작습니다.`);
      else {
        if (share != null && share <= 0.5) out.push(`${row.grade}학년에서 ${t}명만 골라 들은 과목입니다(가장 많이 듣는 과목은 ${max}명).`);
        out.push(c.crowd ? `${c.fans} 과목이라, 그 진로를 준비하는 학생이 많이 모여 A가 늘었을 수 있습니다.`
          : '직접 골라 듣는 과목이라, 관심 있는 학생이 모여 A가 늘었을 수 있습니다.');
      }
      if (mean != null && mean >= 75) out.push(`과목평균도 ${mean}점으로 높아 시험이 쉬웠거나 학생들이 전반적으로 잘한 과목입니다.`);
      else if (all || most) out.push('시험이 쉬웠거나 학교가 정한 A 기준 점수가 낮았을 수 있습니다.');
    } else if (x.rare || x.heavyE) {
      out.push(mean != null && mean <= 60 ? `과목평균이 ${mean}점으로 낮아, 학생들이 어려워한 과목입니다.`
        : x.rare ? '시험이 어려웠거나 학교가 정한 A 기준 점수가 높았을 수 있습니다.' : '학생들 사이의 실력 차이가 큰 과목입니다.');
      if (x.heavyE) out.push(`100명 중 ${Math.round(x.dist.E)}명이 가장 낮은 E를 받았습니다.`);
    } else out.push('A의 비율이 전국 보통 수준이라, 특별히 쉽거나 어려운 과목은 아니었습니다.');
    return out.join(' ');
  }

  /* 이 분포에서 이 성취도가 뜻하는 것. 학생과 학부모가 바로 이해할 말로 적는다 */
  function read(row, curr, env) {
    const d = clean(row.dist);
    if (!d || d.A == null) return null;
    const b = benchmark(row, curr), p = position(row, curr), a = row.achievement;
    const rare = !!b && d.A <= b.A[0], common = !!b && d.A >= b.A[2];
    const heavyE = !!(b && b.E && d.E != null && d.E >= b.E[2]);
    const many = common || (!rare && d.A >= 40);       // 전국 평균 수준이어도 열에 넷이 A면 A만으로는 구분되지 않는다
    const shape = !b && !many ? null
      : many && heavyE ? 'A도 많고 E도 많은 과목'
      : many ? 'A가 많은 과목'
      : rare && heavyE ? 'A가 적고 E가 많은 과목'
      : rare ? 'A가 적은 과목'
      : heavyE ? 'E가 많은 과목' : 'A 비율이 보통인 과목';
    const gap = blank(row.rawScore) || blank(row.mean) ? null : r1(Number(row.rawScore) - Number(row.mean));
    /* tone 은 대학 기준이 아니라 상담용 추정이다 (근거와 한계는 data/univ-achievement.json)
       good 강점 · more A만으로는 부족 · bad 보완 먼저 · same 참고 */
    let tone = 'same', text = '';
    const rk = blank(row.rank) ? null : Number(row.rank), topRank = rk != null && rk <= (curr === '2015' ? 2 : 1);
    if (a === 'A') {
      if (rare) { tone = 'good'; text = 'A를 받기 어려운 과목에서 받은 A입니다. 학생부종합전형에서 실력을 보여 주는 성적으로 내세울 수 있습니다.'; }
      else if (many && topRank) text = `A를 받은 학생이 많지만 그중에서도 ${rk}등급이라, 잘한 성적임이 분명합니다.`;
      else if (many) {
        tone = 'more';
        text = rk != null ? `A이지만 석차등급은 ${rk}등급입니다. A를 받은 학생이 많아서, 실제 위치는 성취도보다 등급에서 더 분명하게 드러납니다.`
          : '등급이 없는 과목이라, A라는 글자만으로는 누가 더 잘했는지 알 수 없습니다.'
            + (gap == null ? '' : gap >= 10 ? ' 다만 과목평균보다 점수가 크게 높아 잘한 성적으로 볼 수 있습니다.' : ' 과목평균과 점수 차이도 크지 않아 특별히 앞선 성적으로 보이기는 어렵습니다.');
      } else text = topRank ? `A이면서 ${rk}등급으로, 이 과목을 아주 잘한 성적입니다.` : `가장 높은 성취도를 받았습니다.${rk == null ? '' : ` 석차등급은 ${rk}등급입니다.`}`;
    } else if (/^[B-E]$/.test(a || '')) {
      if (p && p.hi <= 40 && (rare || heavyE)) { tone = 'good'; text = `높은 성취도를 받기 어려운 과목에서 위에서 ${p.hi}% 안에 들었습니다. ${a}라도 잘한 성적입니다.`; }
      else if (p && p.hi <= 40) text = `${a}이지만 위에서 ${p.hi}% 안에 드는 성적입니다. 다음 학기에는 한 단계 위를 목표로 할 만합니다.`;
      else if (p && p.lo >= 50) { tone = 'bad'; text = '절반이 넘는 학생이 나보다 높은 성적을 받았습니다. 다음 학기에 먼저 끌어올려야 할 과목입니다.'; }
      else text = many ? `A를 받은 학생이 많은 과목이라, ${a}는 다른 학생보다 뒤처져 보일 수 있습니다. 다음 학기에 성취도를 올리는 것이 좋습니다.` : '전체에서 가운데쯤인 성적입니다. 과목평균보다 높은지 낮은지를 함께 보세요.';
      if (tone === 'bad' && env && env.career && env.career.level === 'core') text += ' 지원하려는 진로의 핵심 과목이라 더 서둘러야 합니다.';
    }
    if (!blank(row.takers) && Number(row.takers) <= 12) text += ` 수강자가 ${Number(row.takers)}명뿐이라 한 명 차이로도 비율이 크게 달라집니다.`;
    if (p && p.conflict) { tone = 'same'; text = '성취도·등급·분포비율이 서로 맞지 않습니다. 입력값을 먼저 확인하세요.'; }
    const x = { dist: d, levels: levels(d), sum: sum(d), pos: p, bench: b, rare, common, many, heavyE, shape, tone, text, gap };
    x.ratio = `100명 중 ${Math.round(d.A)}명이 A를 받았습니다${b ? `(${{ '같은 과목': '전국 같은 과목은', '1학기 짝 과목': '전국 1학기 과목은' }[b.label] || '전국 전체 과목은'} 보통 ${Math.round(b.A[1])}명)` : ''}.`;
    x.why = b || many ? why(row, x, curr, env) : '';
    return x;
  }

  /* 등급이 없는 과목(진로선택·융합선택)은 같은 교과의 등급 과목과 견준다 — 연세대·경희대 안내서의 방식 */
  function peer(row, list) {
    if (!blank(row.rank) || !row.area) return null;
    const l = list.filter(r => r.area === row.area && !blank(r.rank) && isFinite(Number(r.rank)));
    let s = 0, c = 0;
    l.forEach(r => { const u = Number(r.credits) || 1; s += Number(r.rank) * u; c += u; });
    return c ? { area: row.area, n: l.length, rank: Math.round((s / c) * 100) / 100 } : null;
  }

  /* career(row) 는 그 과목이 희망 진로에서 얼마나 중요한지 알려 주는 함수 (app.js 의 careerOf, 없어도 된다) */
  function analyze(rows, curr, career) {
    const list = (rows || []).filter(r => r && r.subject);
    /* 견줄 과목이 셋은 있어야 '학년에서 몇 명이 골랐는지' 말할 수 있다 */
    const gradeMax = g => { const l = list.filter(r => String(r.grade) === String(g) && Number(r.takers) > 0).map(r => Number(r.takers)); return l.length >= 3 ? Math.max(...l) : null; };
    const info = list.map(row => (career ? career(row) : null));
    const items = list.map((row, i) => ({ i, row, career: info[i], read: read(row, curr, { career: info[i], gradeMax: gradeMax(row.grade) }), issues: check(row, curr), peer: peer(row, list) }));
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
    ['A 비율', '가장 높은 성취도를 받은 학생의 비율입니다. 낮으면 A를 받기 어려운 과목이라 A가 돋보입니다. 높으면 A를 받은 학생이 많아 A만으로는 실력 차이가 보이지 않습니다. 시험이 쉬웠을 때도, 그 진로를 준비하는 학생이 많이 모였을 때도 높아집니다. 성취도를 점수로 바꾸는 학생부교과전형은 확인한 대학 모두 이 비율과 상관없이 A에 최고점을 줍니다.'],
    ['B 비율', 'A 다음으로 높은 성취도를 받은 학생의 비율입니다. A가 10%, B가 20%라면 B를 받은 학생은 위에서 10~30% 사이에 있습니다. A가 적은 과목이라면 B도 상위권일 수 있습니다.'],
    ['C 비율', '가운데 성취도입니다. 2015 개정 진로선택과목은 A·B·C 세 단계뿐이라 C가 가장 낮은 성취도입니다.'],
    ['D 비율', '기초는 갖췄지만 보완이 필요한 학생의 비율입니다. D와 E를 더한 값이 크면 학생들이 어려워한 과목입니다.'],
    ['E 비율', '가장 낮은 성취도의 비율이며, 2022 개정에서는 미이수자도 여기에 들어갑니다. 높으면 시험이 어려웠거나 학생들 사이의 실력 차이가 큰 과목입니다.'],
  ];
  const RULES = {
    2022: '2022 개정은 전 과목에 A~E 분포비율이 적히고 표준편차는 적히지 않습니다. 체육·예술과 과학탐구실험은 성취도만, 교양은 이수 여부만 적히며, 사회·과학 융합선택은 석차등급이 없습니다.',
    2015: '2015 개정은 진로선택과목에만 A~C 분포비율이 적히고, 그 과목에는 표준편차와 석차등급이 없습니다. 공통·일반선택과목은 표준편차와 석차등급으로 읽습니다.',
  };

  global.Dist = { LV, setData, setUniv, univ, parse, clean, sum, levels, expected, isCommon, position, check, benchmark, read, analyze, MEANING, RULES, get data() { return B; } };
})(typeof window !== 'undefined' ? window : globalThis);
