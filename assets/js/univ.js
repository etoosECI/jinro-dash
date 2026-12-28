/* ===========================================================
   univ.js — 대학별 서류평가 기준 대조 (계산만, 화면은 app.js)
   ① 학생부와 성적에서 항목(신호)별 수준을 읽는다        signals()
   ② 대학이 공개한 평가요소·비율에 그 수준을 얹는다        evaluate()
   ★ 합격 가능성은 계산하지 않는다. 대학이 공개하지 않은 비율은 추정하지 않는다.
   ★ 수준(강점·보통·보완)을 가르는 선은 대학 기준이 아니라 이 대시보드의 추정이다.
   대학 자료는 data/univ-docs.json, 관리 방법은 README 4-6절
   =========================================================== */
(function (global) {
  'use strict';
  const blank = v => v == null || v === '';
  const r2 = v => Math.round(v * 100) / 100;

  /* 글에서 읽는 항목.  hi = [최소 문장 수, 전체 칸 대비 비율] 둘 중 큰 쪽을 넘으면 강점 */
  const TEXT = {
    attitude: { label: '학업태도', hi: [3, .25], re: /적극적|성실히 (참여|수행|임)|열의|열정|몰입|집중력|꾸준|끈기|질문(하|을|이)|호기심|궁금|스스로 (공부|학습|찾아|복습|정리)|배우려|학습 의지|수업에 임/,
      next: '수업에서 생긴 질문을 스스로 찾아 해결한 과정이 과목마다 드러나게 하세요.' },
    inquiry: { label: '탐구력', hi: [3, .4], re: /탐구|실험|분석|검증|조사하|고찰|가설|모델링|시뮬레이션|측정|자료를 (수집|비교|해석)|변인|논증/,
      next: '수행평가 하나를 질문·방법·결과·한계가 보이는 탐구로 완성해 보세요.' },
    depth: { label: '탐구의 연계와 심화', hi: [2, .15], re: /후속|심화(하|된|시|탐구| 탐구)|더 나아가|나아가|이어서|연계(하|해|시)|확장(하|해|시)|추가로 (탐구|조사|실험)|한계를|보완하여|발전시/,
      next: '이미 한 탐구의 한계에서 다음 탐구를 시작해, 학기나 과목을 넘어 이어지게 하세요.' },
    solve: { label: '비판적 사고·문제해결', hi: [2, .15], re: /문제를 해결|문제 ?해결|해결 ?방안|대안|개선(안|하|점|책)|창의|비판적|반론|근거를 (들|제시)|논리적|오류를|원인을 (찾|분석|고찰|규명)|재설계/,
      next: '결론만 적지 말고 다른 해석이나 대안을 견주어 고른 이유를 남기세요.' },
    fuse: { label: '교과를 넘는 융합', hi: [2, .1], re: /융합|다학제|접목|(수학|과학|사회|역사|윤리|경제|정보|예술|언어)[^.]{0,14}관점에서|교과(를|와|의) (넘|연계)|다른 (교과|과목)/,
      next: '한 주제를 두 과목의 개념으로 설명하는 탐구를 하나 설계하세요.' },
    self: { label: '자기주도성', hi: [2, .15], re: /스스로|자발적|자기 ?주도|주도적|직접 (설계|기획|제작|선정|찾|만들)|자원하|자청|계획을 (세|수립)/,
      next: '주제 선정이나 방법 결정을 직접 한 장면이 기록에 남도록 활동하세요.' },
    team: { label: '협업과 소통', hi: [2, .15], re: /협업|협력|협동|모둠|팀원|조원|함께|의견을 (조율|경청|나누|모으)|경청|소통|토의|토론/,
      next: '모둠 활동에서 의견을 조율한 과정과 내 역할을 분명히 하세요.' },
    care: { label: '나눔과 배려', hi: [2, .08], re: /배려|나눔|나누어 ?주|도와|도움을 (주|줌)|도우|돕|멘토|봉사|가르쳐|설명해 ?주|친절|존중|공감/,
      next: '잘하는 과목의 또래 도움이나 학급 봉사를 꾸준히 이어 가세요.' },
    sincere: { label: '성실성과 규칙준수', hi: [2, .08], re: /성실|책임감|책임을|규칙|규정을|맡은 (바|일|역할|업무)|빠짐없이|약속을|솔선|꼼꼼|묵묵/,
      next: '1인 1역처럼 맡은 일을 끝까지 해낸 기록을 쌓으세요. 출결도 함께 관리합니다.' },
    lead: { label: '리더십', hi: [2, .08], re: /리더|이끌|이끎|주도하여 (모둠|팀|학급|부)|조장|부장|반장|회장|팀장|대표로|기획하|진행을 맡|조율/,
      next: '직책이 없어도 됩니다. 모둠의 목표를 정하고 끝까지 이끈 경험을 하나 만드세요.' },
  };
  const LABEL = { ach: '학업성취도', achAbs: '학업성취도(성취도만)', majorAch: '전공 관련 교과 성취도', majorAbs: '전공 관련 교과 성취도(성취도만)',
    trend: '성적의 발전 정도', course: '전공 관련 교과 이수', adv: '고급·심화 과목 이수', explore: '진로 탐색 활동' };
  Object.keys(TEXT).forEach(k => { LABEL[k] = TEXT[k].label; });
  const NEXT = {
    ach: '비중이 큰 과목부터 다음 학기 성취를 끌어올리는 것이 먼저입니다.',
    majorAch: '전공 관련 과목의 다음 학기 성취를 우선 관리하세요.',
    trend: '떨어진 과목의 원인을 찾아 다음 학기 회복을 목표로 잡으세요.',
    course: '남은 학기 편제에서 관련 과목을 확보하고, 없으면 공동교육과정을 알아보세요.',
    adv: '남은 학기에 진로와 맞는 고급·심화 과목을 하나 더하세요. 학교에 없으면 공동교육과정이나 온라인학교로 들을 수 있습니다.',
    explore: '진로활동을 희망 분야의 질문 하나로 좁혀 교과 탐구와 이으세요.',
  };
  Object.keys(TEXT).forEach(k => { NEXT[k] = TEXT[k].next; });
  NEXT.achAbs = NEXT.ach; NEXT.majorAbs = NEXT.majorAch;

  /* '협업 능력을 기르면 좋겠음' 같은 문장은 강점의 근거가 아니다 */
  const NEG = /부족|아쉬|미흡|요구됨|필요가 있|필요함|노력이 필요|기대됨|바람직하겠|좋겠|소극적|어려워/;
  const sentences = t => String(t || '').split(/(?<=[.!?])\s+|(?<=(?:함|음|임|됨|냄|줌|봄|옴|남|짐|침|김|움|킴|름|룸))\.?\s+(?=[가-힣A-Z「‘“'"])/).map(s => s.trim()).filter(s => s.length > 5);

  /* 창체·세특·행특만 읽는다. 독서활동상황과 수상경력은 대입에 반영되지 않는다 */
  function cells(sec) {
    const s = sec || {}, out = [];
    const g = x => (x.grade ? `${x.grade}학년 ` : '');
    (s.activities || []).forEach(x => out.push({ kind: 'act', area: x.area, where: g(x) + (x.area || '창의적 체험활동'), text: x.text }));
    (s.setuk || []).forEach(x => out.push({ kind: 'setuk', subject: x.subject, where: g(x) + (x.subject || '과목 미상') + ' 세특', text: x.text }));
    (s.behavior || []).forEach(x => out.push({ kind: 'beh', where: g(x) + '행동특성 및 종합의견', text: x.text }));
    out.forEach(c => { c.s = sentences(c.text); });
    return out.filter(c => c.s.length);
  }

  const clip = t => (t.length > 130 ? t.slice(0, 130).trim() + '…' : t);
  function level(n, hiAt) { return n >= hiAt ? 2 : n >= Math.max(1, Math.ceil(hiAt / 2)) ? 1 : 0; }

  function textSignal(cs, rule, pick) {
    const hits = [];
    cs.forEach(c => c.s.forEach(s => { if (pick(s, c) && !NEG.test(s)) hits.push({ s, c }); }));
    const where = new Set(hits.map(h => h.c));
    const hiAt = Math.max(rule[0], Math.ceil(cs.length * rule[1]));
    /* 한 칸에 몰린 기록만으로는 강점으로 보지 않는다 */
    let lv = level(where.size, hiAt);
    if (lv < 2 && hits.length >= hiAt && where.size >= Math.max(2, hiAt / 2)) lv = 2;
    if (!lv && hits.length) lv = where.size * 3 >= hiAt ? 1 : 0;
    const best = hits.slice().sort((a, b) => Math.min(b.s.length, 120) - Math.min(a.s.length, 120))[0];
    return { level: lv, why: hits.length ? `기록 ${cs.length}칸 중 ${where.size}칸에서 확인` : '해당하는 서술을 찾지 못함',
      quote: best ? { text: clip(best.s), where: best.c.where } : null };
  }

  /* ---------- 성적 ---------- */
  const SKIP_AREA = /체육|예술|음악|미술|교양/;
  const wavg = (rows, f) => { let s = 0, c = 0; rows.forEach(r => { const v = f(r); if (v == null || !isFinite(v)) return; const u = Number(r.credits) || 1; s += v * u; c += u; }); return c ? r2(s / c) : null; };
  const rankOf = r => (blank(r.rank) ? null : Number(r.rank));
  const CUT = { 2022: [1.5, 2.5], 2015: [2, 3.5] };      // [강점, 보통] 평균 등급의 위쪽 선

  function absSignal(rows, what) {
    const l = rows.filter(r => /^[A-E]$/.test(r.achievement || ''));
    if (!l.length) return { level: null, why: `${what} 성취도 입력 없음` };
    const p = Math.round(wavg(l, r => (r.achievement === 'A' ? 100 : 0)));
    return { level: p >= 80 ? 2 : p >= 50 ? 1 : 0, why: `${what} ${l.length}과목 중 성취도 A가 학점 기준 ${p}%` };
  }
  function rankSignal(rows, curr, what) {
    const l = rows.filter(r => rankOf(r) != null);
    if (!l.length) return absSignal(rows, what);
    const m = wavg(l, rankOf), c = CUT[curr] || CUT[2022];
    return { level: m <= c[0] ? 2 : m <= c[1] ? 1 : 0, why: `${what} ${l.length}과목 평균 ${m}등급 (${curr === '2015' ? 9 : 5}등급제)`, mean: m };
  }
  function trendSignal(rows, curr) {
    const terms = {};
    rows.filter(r => rankOf(r) != null).forEach(r => { const k = `${r.grade}-${r.semester}`; (terms[k] = terms[k] || []).push(r); });
    const ks = Object.keys(terms).sort();
    if (ks.length < 2) return { level: null, why: '두 학기 이상의 등급이 있어야 볼 수 있음' };
    const a = wavg(terms[ks[0]], rankOf), b = wavg(terms[ks[ks.length - 1]], rankOf), d = r2(a - b);
    const step = curr === '2015' ? .4 : .25, nm = k => k.replace('-', '학년 ') + '학기';
    const lv = d >= step || b <= (CUT[curr] || CUT[2022])[0] ? 2 : d <= -step ? 0 : 1;
    return { level: lv, why: `${nm(ks[0])} ${a}등급에서 ${nm(ks[ks.length - 1])} ${b}등급으로 ${Math.abs(d) < step ? '비슷함' : d > 0 ? '올라감' : '내려감'}` };
  }

  /* 고급·심화 과목 이수.  a = { done: [{ name, tier, achievement, text(세특) }], planned, open, missed } — app.js 가 만든다
     이수한 것은 '가산'이다. 그 과목 세특이 이전 탐구의 깊이를 더하면 강점으로 올린다.
     전 교과 성취가 낮거나 그 과목 성취도가 C 이하면 더하지 않고 보통으로 둔다.
     아직 들을 수 있거나 학교에 없던 학생은 부족함으로 세지 않는다 */
  const PLUS = { taken: .3, deep: .6 };                  // 요소 점수(0~2)에 더하는 값
  const DEEPER = /(이전|앞선|앞서|지난|기존|전 ?학년|[12]학년 ?(때|에서)?)[^.]{0,20}(탐구|실험|연구|활동|주제|보고서)/;
  function deeper(text) {
    const l = sentences(text).filter(s => !NEG.test(s));
    if (!l.some(s => TEXT.inquiry.re.test(s))) return null;
    return l.find(s => DEEPER.test(s)) || l.find(s => TEXT.depth.re.test(s)) || null;
  }
  function advSignal(a, ach) {
    if (!a) return { level: null, why: '이수 과목 자료 없음' };
    const list = l => l.slice(0, 4).join(', ') + (l.length > 4 ? ' 외' : '');
    const more = [];
    if (a.planned.length) more.push(`이수 예정: ${list(a.planned)}`);
    if (a.open.length) more.push(`더 들을 수 있는 과목: ${list(a.open)}`);
    const tail = more.length ? '. ' + more.join('. ') : '';
    if (a.done.length) {
      const theory = a.done.filter(d => d.tier !== '실험·연구');
      const good = theory.filter(d => !/^[C-E]$/.test(d.achievement || ''));
      const name = list(a.done.map(d => d.name + (d.achievement ? `(${d.achievement})` : '')));
      const cap = ach === 0 ? '. 다만 전 교과 성취가 낮아 더하지 않음'
        : !theory.length ? '. 실험·연구 과목이라 고급·심화 이론 과목을 더하면 가산됨'
        : !good.length ? '. 다만 그 과목의 성취도가 C 이하라 더하지 않음' : '';
      if (cap) return { level: 1, why: `${a.done.length}과목 이수: ${name}${cap}${tail}` };
      const d = good.map(x => ({ x, s: deeper(x.text) })).find(o => o.s);
      return d ? { level: 2, plus: PLUS.deep, why: `${a.done.length}과목 이수: ${name}. ${d.x.name} 세특에 이전 탐구를 깊게 이은 서술이 있음${tail}`, quote: { text: clip(d.s), where: d.x.name + ' 세특' } }
        : { level: 1, plus: PLUS.taken, why: `${a.done.length}과목 이수: ${name}. 세특에 이전 탐구를 깊게 이은 내용이 담기면 강점으로 올라감${tail}` };
    }
    if (a.planned.length || a.open.length) return { level: null, why: `아직 이수한 과목 없음${tail}` };
    if (a.missed.length) return { level: 0, why: `학교에 열린 과목을 듣지 않음: ${list(a.missed)}` };
    return { level: null, why: '이수한 과목 없음. 학교 편제에서도 확인되지 않아 부족함으로 세지 않음' };
  }

  /* x = { sections, rows, curr, target, isMajor(subject, area), course, adv, keywords }
     course = { need, done, planned, later, notOffered, grade } — app.js 가 편제와 대조해 준다 */
  function signals(x) {
    const cs = cells(x.sections), out = {};
    const has = cs.length > 0;
    Object.entries(TEXT).forEach(([k, t]) => { out[k] = has ? textSignal(cs, t.hi, s => t.re.test(s)) : { level: null, why: '학생부 기록 없음' }; });

    /* 진로 탐색: 진로활동 칸, 또는 희망 학과의 핵심 낱말이 들어간 활동·세특 */
    const kw = (x.keywords || []).filter(w => w && w.length >= 2);
    out.explore = !has ? { level: null, why: '학생부 기록 없음' }
      : !x.target ? { level: null, why: '희망 계열·학과를 고르면 읽을 수 있음' }
      : textSignal(cs, [3, .25], (s, c) => kw.some(w => s.includes(w)) || (c.area === '진로활동' && /진로|직업|전공|학과|진학/.test(s)));

    const rows = (x.rows || []).filter(r => r && r.subject && !SKIP_AREA.test(String(r.area || '')));
    const noG = { level: null, why: '교과 성적 입력 없음' };
    out.ach = rows.length ? rankSignal(rows, x.curr, '전 교과') : noG;
    out.achAbs = rows.length ? absSignal(rows, '전 교과') : noG;
    out.trend = rows.length ? trendSignal(rows, x.curr) : noG;
    const mine = x.target ? rows.filter(r => x.isMajor(r.subject, r.area)) : [];
    const noM = !x.target ? { level: null, why: '희망 계열·학과를 고르면 읽을 수 있음' }
      : !rows.length ? noG : { level: null, why: '전공 관련 과목의 성적이 2과목 이상 필요함' };
    out.majorAch = mine.length >= 2 ? rankSignal(mine, x.curr, '전공 관련') : noM;
    out.majorAbs = mine.length >= 2 ? absSignal(mine, '전공 관련') : noM;

    const c = x.course;
    if (!x.target) out.course = noM;
    else if (!c || c.need.length < 2) out.course = { level: null, why: c && c.grade <= 1 ? '1학년까지의 기록이라 선택과목 이수 전임' : '지금까지 이수를 따질 핵심 과목이 2개보다 적음' };
    else {
      const p = c.done.length / c.need.length;
      out.course = { level: p >= .6 ? 2 : p >= .3 ? 1 : 0,
        why: `이수를 따질 핵심 과목 ${c.need.length}개 중 ${c.done.length}개 이수${c.done.length ? ` (${c.done.slice(0, 5).join(', ')}${c.done.length > 5 ? ' 외' : ''})` : ''}` };
    }
    if (c && x.target) {
      const more = [];
      if (c.planned.length) more.push(`이수 예정: ${c.planned.slice(0, 5).join(', ')}`);
      if (c.later.length) more.push(`앞으로 들을 수 있음: ${c.later.slice(0, 5).join(', ')}`);
      if (c.notOffered.length) more.push(`학교 미개설이라 셈에서 뺌: ${c.notOffered.slice(0, 5).join(', ')}`);
      if (more.length) out.course.more = more.join(' · ');
    }
    out.adv = advSignal(x.adv, out.ach.level);
    Object.keys(out).forEach(k => { out[k].key = k; out[k].label = LABEL[k]; out[k].next = NEXT[k]; });
    return { map: out, cells: cs.length, subjects: rows.length, thin: cs.length < 5 };
  }

  /* ---------- 대학 기준에 얹기 ---------- */
  const mean = (list, w) => { let s = 0, c = 0; list.forEach((v, i) => { if (v == null) return; const u = w ? w[i] : 1; s += v * u; c += u; }); return c ? s / c : null; };
  const band = v => (v == null ? null : v >= 1.5 ? 2 : v >= .8 ? 1 : 0);
  const swap = { ach: 'achAbs', majorAch: 'majorAbs' };

  function evalTrack(u, t, sig) {
    const axes = t.axes.map(a => {
      const items = a.items.map(i => {
        const sg = i.sig.map(k => sig.map[t.noRank && swap[k] ? swap[k] : k]).filter(s => !(t.noRank && s.key === 'trend'));
        /* 고급·심화 과목은 이수했으면 평균에 넣지 않고 얹는다. 그 항목뿐이면 요소 전체에 얹는다(서울대 일반전형) */
        const adv = sg.find(s => s.key === 'adv' && s.level > 0), plus = (adv && adv.plus) || 0;
        const m = mean(sg.filter(s => s !== adv).map(s => s.level)), v = m == null ? null : Math.min(2, m + plus);
        return { up: m == null ? plus : 0, name: i.name, weight: i.weight, key: !!i.key, signals: sg, value: v, level: band(v) };
      });
      const w = items.every(i => i.weight != null) ? items.map(i => i.weight) : null;
      const base = mean(items.map(i => i.value), w), v = base == null ? null : Math.min(2, base + items.reduce((n, i) => n + i.up, 0));
      return { name: a.name, weight: a.weight, items, value: v, level: band(v), read: items.filter(i => i.value != null).length };
    });
    const sum = f => axes.filter(f).reduce((n, a) => n + (a.weight || 0), 0);
    const res = { univId: u.univId, univ: u.name, trackId: t.trackId, track: t.name, disclosed: t.disclosed, noRank: !!t.noRank, note: t.note || '', axes };
    res.strong = sum(a => a.level === 2); res.weak = sum(a => a.level === 0);
    /* 학업성취도를 모르면 어느 대학도 견줄 수 없다 */
    const need = (t.noRank ? sig.map.achAbs : sig.map.ach).level == null;
    /* 성취도가 낮은데 글의 표현만 많은 학생을 '유리'로 읽지 않는다 */
    res.lowAch = (t.noRank ? sig.map.achAbs : sig.map.ach).level === 0;
    const lacking = need || axes.some(a => a.level == null || a.read * 2 < a.items.length);
    res.verdict = !t.disclosed ? 'open' : lacking ? 'hold'
      : res.strong >= 50 && res.strong - res.weak >= 30 && !res.lowAch ? 'good'
      : res.weak >= 40 && res.weak > res.strong ? 'fix' : 'mid';
    const all = [];
    axes.forEach(a => a.items.forEach(i => i.signals.forEach(s => { if (!all.includes(s)) all.push(s); })));
    res.pros = all.filter(s => s.level === 2 || s.plus);
    /* 보완은 비중이 큰 요소의 항목부터 */
    res.cons = all.filter(s => s.level === 0);
    const heavy = s => ((t.focus || []).includes(s.key) ? 1000 : 0) + Math.max(...axes.map(a => (a.items.some(i => i.signals.includes(s)) ? a.weight || 0 : 0)));
    res.cons.sort((a, b) => heavy(b) - heavy(a)); res.pros.sort((a, b) => heavy(b) - heavy(a));
    return res;
  }
  const ORDER = { good: 0, mid: 1, fix: 2, open: 3, hold: 4 };
  function evaluate(data, sig) {
    const list = [];
    ((data && data.universities) || []).forEach(u => u.tracks.forEach(t => list.push(evalTrack(u, t, sig))));
    return list.map((r, i) => ({ r, i })).sort((a, b) => ORDER[a.r.verdict] - ORDER[b.r.verdict]
      || (b.r.strong - b.r.weak) - (a.r.strong - a.r.weak) || a.i - b.i).map(x => x.r);
  }

  const VERDICT = { good: '유리', mid: '보통', fix: '보완 먼저', open: '비율 비공개', hold: '판단 보류' };
  const LEVEL = ['보완', '보통', '강점'];
  global.UnivDocs = { signals, evaluate, sentences, VERDICT, LEVEL, SIGNALS: Object.keys(LABEL), data: null,
    setData(d) { this.data = d && Array.isArray(d.universities) ? d : null; } };
})(typeof window !== 'undefined' ? window : globalThis);
