/* ===========================================================
   validate.mjs — data/ 폴더의 JSON이 규칙에 맞는지 검사
   사용법:  node tools/validate.mjs
   (Node.js만 있으면 됩니다. 통과하면 "모두 정상", 아니면 문제 파일과 이유를 알려 줍니다.)
   =========================================================== */
import fs from 'node:fs';
import path from 'node:path';
import { ONLY_2015, ONLY_2022, key } from './schools/lib.mjs';

const ROOT = path.resolve(process.argv.slice(2).find(a => !a.startsWith('--')) || '.');
const D = p => path.join(ROOT, 'data', p);
const errors = [], warns = [];
const err = (f, m) => errors.push(`❌ ${f} — ${m}`);
const warn = (f, m) => warns.push(`⚠️  ${f} — ${m}`);

function readJSON(rel) {
  const p = D(rel);
  if (!fs.existsSync(p)) { err(rel, '파일이 없습니다'); return null; }
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); }
  catch (e) { err(rel, 'JSON 문법 오류: ' + e.message); return null; }
}

const VERBOSE = process.argv.includes('--all');
/* 같은 종류가 수천 건씩 나오는 안내는 학교 수만 세어 한 줄로 보여 준다 (--all 을 붙이면 전부 출력) */
const bulk = {};
const note = (kind, f, m) => { (bulk[kind] = bulk[kind] || []).push(`${f} — ${m}`); };

const CATS = ['공통과목', '일반선택', '진로선택', '융합선택'];
const PLAN_CATS = [...CATS, '전문교과'];
const CORE_AREAS = ['국어', '수학', '영어', '과학', '사회'];

/* ---- regions.json ---- */
const regions = readJSON('regions.json');
const schoolPaths = [];
if (regions) {
  if (!Array.isArray(regions.sido)) err('regions.json', "'sido'가 배열이 아닙니다");
  else regions.sido.forEach((sd, i) => {
    if (!sd.name) err('regions.json', `sido[${i}]에 name이 없습니다`);
    (sd.sigungu || []).forEach((sg, j) => {
      if (!sg.name) err('regions.json', `${sd.name} sigungu[${j}]에 name이 없습니다`);
      (sg.schools || []).forEach(sc => {
        if (!sc.schoolId || !sc.name || !sc.path) err('regions.json', `${sd.name} ${sg.name}의 학교 항목에 schoolId/name/path 중 빠진 값이 있습니다`);
        else { sc.where = [sd.name, sg.name]; schoolPaths.push(sc); }
      });
    });
  });
}

/* ---- 등록되지 않은 파일 · 합쳐진 학교 ---- */
if (regions) {
  const reg = new Set(schoolPaths.map(s => s.path));
  const walk = d => fs.existsSync(D(d)) ? fs.readdirSync(D(d), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(d + '/' + e.name) : e.name.endsWith('.json') ? [d + '/' + e.name] : []) : [];
  walk('schools').filter(p => !reg.has(p)).forEach(p => err(p, 'regions.json에 등록되지 않은 파일입니다 — 화면에 나오지 않습니다'));
  Object.entries(regions.redirects || {}).forEach(([a, b]) => { if (!reg.has(b)) err('regions.json', `redirects의 도착지가 없습니다: ${a} → ${b}`); });
}

/* ---- 학교 파일 ---- */
const sameName = new Map(), seenInfo = new Map();
const seenIds = new Set();
for (const entry of schoolPaths) {
  const doc = readJSON(entry.path);
  if (!doc) continue;
  const f = entry.path;
  if (!doc.schoolId) err(f, 'schoolId가 없습니다');
  else if (doc.schoolId !== entry.schoolId) err(f, `schoolId가 regions.json(${entry.schoolId})과 다릅니다: ${doc.schoolId}`);
  if (seenIds.has(doc.schoolId)) err(f, `schoolId가 중복됩니다: ${doc.schoolId}`);
  seenIds.add(doc.schoolId);
  if (!doc.name) err(f, 'name이 없습니다');
  if (doc.name !== entry.name) err(f, `학교명이 regions.json(${entry.name})과 다릅니다: ${doc.name}`);
  if (doc.schoolType !== entry.type) warn(f, `학교 유형이 regions.json(${entry.type})과 다릅니다: ${doc.schoolType}`);
  if (doc.region && (doc.region.sido !== entry.where[0] || doc.region.sigungu !== entry.where[1])) err(f, `지역이 regions.json(${entry.where.join(' ')})과 다릅니다: ${doc.region.sido} ${doc.region.sigungu}`);
  if (!!doc.subjectAchievement !== !!entry.hasAchievement && !!doc.achievement !== !!entry.hasAchievement) warn(f, `hasAchievement 표시(${entry.hasAchievement})가 실제 자료와 다릅니다`);
  const nk = entry.where[0] + String(doc.name).replace(/\(.*?\)|\s/g, '');
  if (sameName.has(nk)) warn(f, `같은 시·도에 같은 이름의 학교가 또 있습니다 — 중복인지 확인하세요 (${sameName.get(nk)})`); else sameName.set(nk, f);
  if (doc.schoolinfoId) { if (seenInfo.has(doc.schoolinfoId)) err(f, `같은 학교알리미 ID의 학교가 또 있습니다 (${seenInfo.get(doc.schoolinfoId)})`); else seenInfo.set(doc.schoolinfoId, f); }
  if (!Array.isArray(doc.tracks) || !doc.tracks.length) { err(f, 'tracks(개설 과정)가 비어 있습니다'); continue; }

  doc.tracks.forEach(t => {
    if (!t.trackId || !t.label) err(f, '트랙에 trackId/label이 없습니다');
    if (!Array.isArray(t.phases) || !t.phases.length) { err(f, `${t.label}: phases가 비어 있습니다`); return; }
    if (t.pickRules && !(Array.isArray(t.pickRules) && t.pickRules.every(x => typeof x === 'string' && x.trim()))) err(f, `${t.label}: pickRules는 문장 목록이어야 합니다`);
    t.phases.forEach(p => {
      // grade가 null이면 "학년 공통·학교지정 구간"으로 보고 통과시킨다 (앱은 두 학년 모두에 노출)
      if (p.grade != null && ![2, 3].includes(p.grade)) err(f, `${t.label} / ${p.label}: grade는 2, 3 또는 null이어야 합니다 (${p.grade})`);
      if (t.curriculum !== '2015' && p.grade != null && !p.requiredPickCount && !(p.groups || []).length && !p.choiceCredits) note('선택 과목 수(requiredPickCount·groups)가 없는 구간', f, `${t.label} / ${p.label}: 선택 과목 수가 없습니다`);
      if (p.choiceCredits && !(p.choiceCredits.length === 2 && p.choiceCredits.every(x => x > 0 && x <= 32))) err(f, `${t.label} / ${p.label}: choiceCredits는 [1학기 학점, 2학기 학점]이어야 합니다`);
      (p.groups || []).forEach((g, i) => {
        const at = `${t.label} / ${p.label} / ${i + 1}번째 선택 묶음`, has = new Set((p.options || []).map(o => o.subject));
        if (![1, 2, null].includes(g.sem)) err(f, `${at}: sem은 1, 2 또는 null(1년)이어야 합니다 (${g.sem})`);
        if (!Number.isInteger(g.pick) || g.pick < 1 || g.pick >= (g.subjects || []).length) err(f, `${at}: ${(g.subjects || []).length}과목 중 ${g.pick}과목 선택은 맞지 않습니다`);
        (g.subjects || []).filter(s => !has.has(s)).forEach(s => err(f, `${at}: "${s}"이(가) options에 없습니다`));
      });
      if (!Array.isArray(p.options) || !p.options.length) { warn(f, `${t.label} / ${p.label}: 개설 과목(options)이 비어 있습니다`); return; }
      p.options.forEach(o => {
        if (!o.subject) err(f, `${p.label}: subject 없는 과목 항목이 있습니다`);
        if (!CATS.includes(o.category)) err(f, `${p.label} / ${o.subject}: category는 ${CATS.join('|')} 중 하나여야 합니다 (현재 "${o.category}")`);
        if (o.credits != null && typeof o.credits !== 'number') err(f, `${p.label} / ${o.subject}: credits는 숫자여야 합니다`);
      });
      const names = p.options.map(o => o.subject);
      const dup = names.filter((n, i) => names.indexOf(n) !== i);
      if (dup.length) warn(f, `${p.label}: 같은 과목이 중복 개설되어 있습니다 — ${[...new Set(dup)].join(', ')}`);
    });
  });

  /* 교육과정이 섞였는지 · 빠진 과목이 많은지 */
  doc.tracks.forEach(t => {
    if (!t.curriculum || !doc.confidence) return;
    const wrong = t.curriculum === '2022' ? ONLY_2015 : ONLY_2022;
    const mix = (t.phases || []).flatMap(p => p.options || []).map(o => o.subject).filter(n => wrong.has(key(n)));
    if (mix.length) warn(f, `${t.label}: 다른 교육과정 과목이 섞여 있습니다 — ${mix.slice(0, 4).join(', ')}${mix.length > 4 ? ' 외' : ''} (tools/schools/repair.mjs 로 정리)`);
  });
  const t22 = doc.tracks.filter(t => t.curriculum === '2022');
  if (doc.confidence && !t22.length) note('2022 개정 편제가 없는 학교', f, doc.name);
  else if (t22.length && !t22.some(t => (t.phases || []).some(p => p.grade !== 2 && (p.options || []).length))) note('3학년(2022 개정) 편제를 확보하지 못한 학교', f, doc.name);

  if (doc.achievement && doc.achievement.byGrade) {
    for (const [g, sems] of Object.entries(doc.achievement.byGrade))
      for (const [sem, areas] of Object.entries(sems))
        for (const [area, v] of Object.entries(areas)) {
          const sum = ['A', 'B', 'C', 'D', 'E'].reduce((s, k) => s + (Number((v.dist || {})[k]) || 0), 0);
          if (sum && Math.abs(sum - 100) > 1.5) warn(f, `학업성취 ${g} ${sem} ${area}: 성취도 분포 합이 ${sum.toFixed(1)}%입니다 (100% 근처여야 함)`);
        }
  }
  if (doc.gradeStats && Object.keys(doc.gradeStats).length) {
    for (const [k, v] of Object.entries(doc.gradeStats))
      if (!v.confidence) warn(f, `gradeStats.${k}: confidence(출처 신뢰도) 표기가 없습니다. 운영자 입력값은 "운영자입력"으로 표시하세요.`);
  }
  if (!Array.isArray(doc.professionalSubjects)) warn(f, 'professionalSubjects는 배열이어야 합니다 (없으면 빈 배열 [])');

  /* 과목 단위 성취 */
  if (doc.subjectAchievement) {
    const rows = doc.subjectAchievement.rows;
    if (!Array.isArray(rows)) err(f, 'subjectAchievement.rows는 배열이어야 합니다');
    else rows.forEach(r => {
      if (!r.subject) err(f, 'subjectAchievement에 subject 없는 항목이 있습니다');
      else if (!['1', '2', '3'].includes(String(r.grade))) warn(f, `과목 성취 "${r.subject}": grade가 1·2·3이 아닙니다 (${r.grade})`);
      ['sem1', 'sem2'].forEach(k => {
        const v = r[k]; if (!v) return;
        if (v.avg != null && (v.avg < 0 || v.avg > 100)) err(f, `과목 성취 "${r.subject}" ${k}: 원점수평균이 0~100 범위를 벗어납니다 (${v.avg})`);
        ['A', 'B'].forEach(g => { if (v[g] != null && (v[g] < 0 || v[g] > 100)) err(f, `과목 성취 "${r.subject}" ${k}: ${g}비율이 0~100 범위를 벗어납니다`); });
      });
    });
  }

  /* 참조 바스켓 비교축 지표 */
  if (doc.metrics) {
    const m = doc.metrics;
    if (!m.byArea || typeof m.byArea !== 'object') err(f, 'metrics.byArea가 객체가 아닙니다');
    else CORE_AREAS.forEach(k => { if (!m.byArea[k]) warn(f, `metrics.byArea에 "${k}" 교과가 없어 참조 바스켓 비교에서 빠집니다`); });
    if (m.coreAvg == null) warn(f, 'metrics.coreAvg가 없어 종합 비교가 표시되지 않습니다');
  } else note('학업성취 자료가 없는 학교', f, 'metrics가 없어 참조 바스켓 비교를 할 수 없습니다 (비교 화면에 "미입력"으로 표시됨)');

  /* 학점배당표 */
  if (doc.creditPlan) {
    const cp = doc.creditPlan;
    if (!cp.source) warn(f, 'creditPlan.source(출처)가 없습니다');
    Object.entries(cp.byGrade || {}).forEach(([g, arr]) => (arr || []).forEach(x => {
      if (!x.subject) err(f, `creditPlan ${g}학년: subject 없는 항목이 있습니다`);
      if (!PLAN_CATS.includes(x.category)) err(f, `creditPlan ${g}학년 "${x.subject}": category는 ${PLAN_CATS.join('|')} 중 하나여야 합니다 (현재 "${x.category}")`);
    }));
  }
}

/* ---- 계열 ---- */
const midx = readJSON('majors/index.json');
if (midx) {
  if (!Array.isArray(midx.majors)) err('majors/index.json', "'majors'가 배열이 아닙니다");
  else midx.majors.forEach(m => {
    const doc = readJSON(m.path);
    if (!doc) return;
    if (doc.majorId !== m.majorId) err(m.path, `majorId가 index.json(${m.majorId})과 다릅니다`);
    if (!Array.isArray(doc.recommendedSubjects) || !doc.recommendedSubjects.length) err(m.path, 'recommendedSubjects가 비어 있습니다');
    if (!doc.roadmap || !Object.keys(doc.roadmap).length) warn(m.path, 'roadmap이 비어 있습니다');
    if (!Array.isArray(doc.diagnosisKeywords) || !doc.diagnosisKeywords.length) warn(m.path, 'diagnosisKeywords가 비어 있어 생기부 진단의 진로역량 판정이 약해집니다');
  });
}

/* ---- 탐구 자료 (환각 방지 점검) ---- */
const res = readJSON('research/subjects.json');
if (res) {
  if (!res.subjects || typeof res.subjects !== 'object') err('research/subjects.json', "'subjects'가 객체가 아닙니다");
  else for (const [subject, v] of Object.entries(res.subjects)) {
    const f = `research/subjects.json (${subject})`;
    if (!Array.isArray(v.topics) || !v.topics.length) warn(f, '탐구 주제가 없습니다');
    (v.books || []).forEach(b => {
      if (!b.t || !b.a) err(f, `도서 항목에 제목(t)/저자(a)가 빠졌습니다: ${JSON.stringify(b)}`);
      else if (!b.p) warn(f, `도서 "${b.t}": 출판사(p)가 없어 실재 확인이 어렵습니다`);
    });
    (v.papers || []).forEach(p => {
      if (!p.t) err(f, '논문 항목에 제목(t)이 없습니다');
      else if (!p.u && !p.s) warn(f, `논문 "${p.t}": 검색 경로(s) 또는 링크(u)가 없습니다. 확인 불가능한 자료는 넣지 마세요.`);
    });
  }
}

/* ---- 참조 바스켓 ---- */
const ref = readJSON('reference-groups.json');
if (ref) {
  if (!Array.isArray(ref.groups) || !ref.groups.length) err('reference-groups.json', 'groups가 비어 있습니다');
  else ref.groups.forEach(g => {
    const f = `reference-groups.json (${g.label || g.groupId})`;
    if (!g.schoolType) err(f, 'schoolType이 없습니다 (일반고/자사고 등)');
    if (!Array.isArray(g.members) || !g.members.length) warn(f, '참조군 구성 학교(members)가 비어 있습니다');
    CORE_AREAS.forEach(k => { if (!(g.byArea || {})[k]) err(f, `byArea에 "${k}" 교과가 없습니다`); });
    if (g.coreAvg == null) warn(f, 'coreAvg가 없습니다');
  });
}

/* ---- 학과 (탐구 주제 풀) ---- */
const pidx = readJSON('programs/index.json');
if (pidx) {
  const majorIds = new Set(((midx && midx.majors) || []).map(m => m.majorId));
  (pidx.programs || []).forEach(p => {
    const doc = readJSON(p.path);
    if (!doc) return;
    const f = p.path;
    if (doc.programId !== p.programId) err(f, `programId가 index.json(${p.programId})과 다릅니다`);
    if (doc.majorId && !majorIds.has(doc.majorId)) err(f, `majorId "${doc.majorId}"에 해당하는 계열이 data/majors에 없습니다`);
    if (JSON.stringify([p.core, p.rec]) !== JSON.stringify([doc.coreSubjects, doc.recommendedSubjects])) err('programs/index.json', `${p.name}: core·rec가 ${p.path}의 핵심·권장 과목과 다릅니다`);
    const pools = doc.topicPools || {};
    if (!Object.keys(pools).length) err(f, 'topicPools가 비어 있습니다');
    Object.entries(pools).forEach(([area, arr]) => (arr || []).forEach(t => {
      ['title', 'background', 'question', 'output', 'setuk', 'extend'].forEach(k => {
        if (!t[k]) err(f, `${area} 영역 주제 "${t.title || '(제목없음)'}": ${k} 항목이 비어 있습니다`);
      });
      if (!Array.isArray(t.method) || !t.method.length) err(f, `${area} 영역 주제 "${t.title}": method(탐구 방법 단계)가 비어 있습니다`);
    }));
    if (!Array.isArray(doc.focusAreas) || !doc.focusAreas.length)
      err(f, 'focusAreas가 비어 있습니다 — 계열이 뒤섞이지 않게 하는 필수 항목입니다');
    const total = Object.values(pools).reduce((n, a) => n + (a || []).length, 0);
    if (total < 8) warn(f, `탐구 주제가 ${total}개뿐입니다. 학생이 보통 8~12과목을 고르므로 12개 이상을 권합니다`);
    (doc.areaMap ? Object.keys(doc.areaMap) : []).forEach(a => {
      if (!pools[a]) warn(f, `areaMap의 "${a}" 영역에 대응하는 topicPools가 없습니다`);
    });
    (doc.resources || []).forEach(rr => {
      if (!rr.title || !rr.author) err(f, `자료 항목에 제목/저자가 빠졌습니다: ${JSON.stringify(rr).slice(0, 60)}`);
      else if (!rr.find) warn(f, `자료 "${rr.title}": 찾는 법(find)이 없어 실재 확인이 어렵습니다`);
    });
  });
}

/* ---- 고급·심화 과목과 공동교육과정 안내 ---- */
const adv = readJSON('advanced.json');
if (adv) {
  const f = 'advanced.json', names = new Set((adv.subjects || []).map(s => s.name));
  (adv.subjects || []).forEach(s => { if (!(adv.tiers || {})[s.tier]) err(f, `"${s.name}": 구분 "${s.tier}"이(가) tiers에 없습니다`);
    (s.topics || []).forEach(t => ['title', 'background', 'question', 'method', 'output', 'setuk', 'extend', 'codes', 'fit'].forEach(k => { if (!t[k] || !t[k].length) err(f, `"${s.name}" 주제 "${t.title}": ${k} 항목이 비어 있습니다`); })); });
  [['programs', (pidx && pidx.programs || []).map(p => p.programId)], ['majors', (midx && midx.majors || []).map(m => m.majorId)]].forEach(([k, ids]) => {
    Object.entries(adv[k] || {}).forEach(([id, l]) => {
      if (!ids.includes(id)) err(f, `${k}의 "${id}"은(는) 없는 학과·계열입니다`);
      l.forEach(n => { if (!names.has(n)) err(f, `${k}.${id}: "${n}"이(가) subjects에 없습니다`); });
    });
    ids.forEach(id => { if (!(adv[k] || {})[id]) warn(f, `${k}에 "${id}" 추천 과목이 없습니다`); });
  });
  ((regions && regions.sido) || []).forEach(s => { if (!((adv.regions || {})[s.name] || []).length) warn(f, `${s.name}: 공동교육과정 신청 누리집이 없습니다`); });
}

/* ---- 성취도별 분포비율 전국 기준 ---- */
const bench = readJSON('dist-benchmark.json');
if (bench) {
  const f = 'dist-benchmark.json', asc = q => Array.isArray(q) && q.length === 3 && q[0] <= q[1] && q[1] <= q[2] && q[0] >= 0 && q[2] <= 100;
  Object.entries({ ...bench.pool, ...bench.subjects }).forEach(([k, v]) => {
    if (!/^20(15|22)\|/.test(k) || ![3, 5].includes(v.levels) || !asc(v.A) || (v.levels === 5 && !asc(v.E))) err(f, `"${k}": 값이 올바르지 않습니다`); });
}

/* ---- 대학별 성취도 반영 방식 ---- */
const univ = readJSON('univ-achievement.json');
if (univ) (univ.items || []).forEach(x => { const f = 'univ-achievement.json';
  ['univ', 'year', 'name', 'text', 'source', 'url'].forEach(k => { if (!x[k]) err(f, `${x.univ || '(대학 없음)'}: ${k} 항목이 비어 있습니다`); });
  if (!['정성', '정량'].includes(x.type) || typeof x.usesDist !== 'boolean' || !(x.curr || []).length) err(f, `${x.univ}: type·usesDist·curr 값이 올바르지 않습니다`); });

/* ---- 대학별 서류평가 기준 ---- */
const udoc = readJSON('univ-docs.json');
if (udoc) {
  const f = 'univ-docs.json';
  await import('../assets/js/univ.js');
  const known = new Set(globalThis.UnivDocs.SIGNALS), ids = new Set();
  (udoc.universities || []).forEach(u => {
    if (ids.has(u.univId)) err(f, `univId "${u.univId}"이(가) 겹칩니다`); ids.add(u.univId);
    [u.rubric, u.plan2028].forEach(x => { if (!x || !x.title || !/^https:/.test(x.url || '')) err(f, `${u.name}: 출처의 제목이나 주소가 없습니다`); });
    if (!(u.rubric || {}).year || !(u.plan2028 || {}).text) err(f, `${u.name}: 기준 학년도나 2028 안내가 없습니다`);
    (u.tracks || []).forEach(t => {
      const n = `${u.name} ${t.name}`, sum = l => l.reduce((a, x) => a + (x.weight || 0), 0);
      if (t.disclosed ? sum(t.axes) !== 100 : t.axes.some(a => a.weight != null)) err(f, `${n}: 요소 비율의 합이 100이 아니거나, 비공개인데 비율이 적혀 있습니다`);
      t.axes.forEach(a => {
        if (a.items.some(i => i.weight != null) && sum(a.items) !== a.weight) err(f, `${n} ${a.name}: 항목 비율의 합이 ${a.weight}이(가) 아닙니다`);
        a.items.forEach(i => i.sig.forEach(k => { if (!known.has(k)) err(f, `${n} ${i.name}: "${k}"은(는) 없는 신호입니다`); }));
      });
    });
  });
}

/* ---- 결과 ---- */
console.log(`\n검사 대상: 학교 ${schoolPaths.length}곳 · 계열 ${midx ? (midx.majors || []).length : 0}개 · 학과 ${pidx ? (pidx.programs || []).length : 0}개 · 탐구과목 ${res && res.subjects ? Object.keys(res.subjects).length : 0}개 · 참조군 ${ref ? (ref.groups || []).length : 0}개\n`);
Object.entries(bulk).forEach(([k, l]) => {
  console.log(`ℹ️  ${k}: 학교 ${new Set(l.map(x => x.split(' — ')[0])).size}곳`);
  if (VERBOSE) l.forEach(x => console.log('     ' + x));
});
warns.forEach(w => console.log(w));
errors.forEach(e => console.log(e));
if (!errors.length && !warns.length) console.log('✅ 모두 정상입니다.');
else console.log(`\n오류 ${errors.length}건 / 경고 ${warns.length}건 — 오류는 반드시 고쳐야 하고, 경고는 확인이 필요한 항목입니다.`);
if (Object.keys(bulk).length && !VERBOSE) console.log('ℹ️ 항목의 학교 목록은 node tools/validate.mjs --all 로 볼 수 있습니다.');
process.exit(errors.length ? 1 : 0);
