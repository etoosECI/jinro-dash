/* ===========================================================
   add.mjs — 새 학교를 한 번에 추가하거나, 성적을 새 학기 자료로 갱신한다
   사용법:
     node tools/schools/add.mjs --curriculum <JSON 파일 또는 폴더> --ach <성적.tsv> [--ach <성적2.tsv> …]
                                [--list <학교목록.json>] [--term 2026-1] [--dir 의왕시=uiwang] [--replace] [--write]
     --write 를 붙이지 않으면 무엇을 할지만 보여 준다.

   입력 형식
     ① 편제표 JSON : { name, schoolinfoId, region:"경기도 용인시", schoolType:"일반고등학교", branches:[…],
                       cohorts:{ "2026":[{subject,grade,sem,credits}], "2024":[…] } }
                     학과·과정마다 편제표가 다른 학교는 cohorts 대신 departments:{ "국제과":{ "2026":[…] }, … } 로 적는다
     ② 성적 TSV    : "#학교명|학교ID앞8자리" 다음 줄부터
                       학년 <탭> 과목명 (학점) <탭> 평균 <탭> A <탭> B <탭> C <탭> D <탭> E
                     (학년 다음에 계열·학과 칸이 하나 더 있어도 읽는다)
     ③ 학교 목록   : [{ name, id, region, type, branch }]  — 편제표가 없는 학교는 여기 정보로 만든다
   둘 중 하나만 있어도 된다. 편제표가 없으면 성적 공시 과목으로 편제를 대신한다.
   사람이 직접 정리한 학교(confidence 없음)와 이미 있는 학교의 편제는 덮어쓰지 않는다.
   다만 --replace 를 붙이면, 자동으로 읽은 학교의 2022 개정 편제를 새로 읽은 편제표로 바꾼다.
   (2015 개정 비교 과정과 성적은 그대로 두고, 사람이 정리한 학교는 이때도 건드리지 않는다)
   새 편제표에 2학년만 있으면 2학년 과목만 넓히고, 3학년은 계속 '미확보'로 둔다.
   =========================================================== */
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';
import { loadAll, buildVocab, repairDoc, writeDoc, readJSON, buildAchievement, buildMetrics, cleanSubject, key, ACH_SOURCE } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const opt = { ach: [], curriculum: [], list: [], dir: [], term: ['2026-1'] };
const argv = process.argv.slice(2); let WRITE = false, REPLACE = false;
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--write') { WRITE = true; continue; }
  if (argv[i] === '--replace') { REPLACE = true; continue; }
  const k = argv[i].replace(/^--/, '');
  if (!argv[i].startsWith('--') || !opt[k] || argv[i + 1] == null) { console.error('알 수 없는 옵션: ' + argv[i] + ' (사용법은 파일 맨 위 참고)'); process.exit(2); }
  if (k === 'term') opt.term = [argv[++i]]; else opt[k].push(argv[++i]);
}
const tm = opt.term[0].match(/^(\d{4})-([12])$/);
if (!tm) { console.error('--term 은 2026-1 또는 2026-2 형식이어야 합니다'); process.exit(2); }
const TERM = `${tm[1]}학년도 ${tm[2]}학기`, SEM = 'sem' + tm[2];

const { data, regions, schools } = loadAll(ROOT);
const vocab = buildVocab(schools);

/* 성적표 과목의 교과군 — 이미 수록된 성적 자료의 분류를 따른다 */
const areaOf = new Map();
schools.forEach(({ doc }) => ((doc.subjectAchievement || {}).rows || []).forEach(r => {
  const k = key(r.subject); if (!areaOf.has(k)) areaOf.set(k, {});
  const t = r.area + '|' + r.areaGroup; areaOf.get(k)[t] = (areaOf.get(k)[t] || 0) + 1;
}));
const areaFor = s => {
  const c = areaOf.get(key(s));
  if (c) return Object.entries(c).sort((a, b) => b[1] - a[1])[0][0].split('|');
  const v = vocab.get(key(s)); const a = v ? v.area : '기타';
  return [a, a];
};

/* ---------- 입력 읽기 ---------- */
const input = new Map();                 // id8 → { meta, cohorts, rows }
const slot = id8 => { if (!input.has(id8)) input.set(id8, {}); return input.get(id8); };
opt.curriculum.forEach(p => {
  const files = fs.statSync(p).isDirectory() ? fs.readdirSync(p).filter(f => f.endsWith('.json')).map(f => path.join(p, f)) : [p];
  files.forEach(f => {
    const d = readJSON(f); if (!d.schoolinfoId) return;
    const s = slot(d.schoolinfoId.slice(0, 8));
    s.meta = { name: d.name, id: d.schoolinfoId, region: d.region, type: d.schoolType, branches: d.branches || [] };
    s.cohorts = d.cohorts || {}; s.departments = d.departments || null;
  });
});
opt.list.forEach(p => readJSON(p).forEach(x => {
  const s = slot(x.id.slice(0, 8));
  s.meta = s.meta || { name: x.name, id: x.id, region: x.region, type: x.type, branches: [].concat(x.branches || x.branch || []) };
}));
const warn = [];
opt.ach.forEach(p => {
  let cur = null;
  fs.readFileSync(p, 'utf8').split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    if (line.startsWith('#')) {
      const m = line.match(/^#(.+)\|([0-9a-f]{8})/);
      if (!m) { if (cur && /공시제외/.test(line)) cur.excluded = true; return; }
      cur = slot(m[2]); cur.rows = []; cur.achName = m[1]; return;
    }
    const c = line.split('\t');
    if (!/\([\d.]+\)\s*$/.test(c[1] || '') && /\([\d.]+\)\s*$/.test(c[2] || '')) c.splice(1, 1);   // 계열·학과 칸이 있는 학교
    const m = (c[1] || '').match(/^(.*?)\s*\(([\d.]+)\)\s*$/);
    if (!cur || !/^[123]$/.test(c[0]) || !m) { warn.push(`${path.basename(p)} ${i + 1}번째 줄을 읽지 못했습니다: ${line.slice(0, 50)}`); return; }
    const avg = c[2] === '' ? null : Number(c[2]), vals = c.slice(3).filter(x => x !== '' && x !== '-').map(Number);
    if (avg != null && !(avg >= 0 && avg <= 100)) { warn.push(`${cur.achName} ${m[1]}: 평균 ${c[2]} — 0~100 밖이라 건너뜀`); return; }
    const total = vals.reduce((a, b) => a + b, 0);
    if (vals.length && Math.abs(total - 100) > 1.5) warn.push(`${cur.achName} ${c[0]}학년 ${m[1]}: 성취도 합계 ${total.toFixed(1)}%`);
    const dist = Object.fromEntries(vals.map((v, j) => ['ABCDE'[j], v]));
    const [area, areaGroup] = areaFor(m[1]);
    cur.rows.push({ grade: c[0], area, areaGroup, subject: m[1], credits: Number(m[2]), sem1: null, sem2: null, [SEM]: { avg, A: dist.A ?? null, B: dist.B ?? null, dist } });
  });
});

/* ---------- 편제표 → 과정(track) ---------- */
const CUR_SOURCE = '학교알리미 교육과정 편성·운영(2-가) 첨부파일 자동 정리', CUR_CONFIDENCE = '자동 추출 — 원본 대조 권장';
const PLAN_SOURCE = '학교알리미 교육과정 편성·운영(2-가) 첨부 학점배당표 · ';
const PLAN_NOTE = '첨부 문서에서 자동으로 읽어 정리했습니다. 학년·학기 배치와 학점은 원본과 대조해 주세요. 묶음 선택(택N)은 표시하지 않았습니다.';   // pick.mjs 가 묶음을 넣으면 이 문장을 바꾼다
const label = (c, cur) => /^\d{4}$/.test(c) ? `${cur} 개정 (${c} 입학생)` : `${cur} 개정 (입학연도 미상)`;
function pickCohorts(cohorts) {
  const has = k => (cohorts[k] || []).length;
  const years = Object.keys(cohorts).filter(k => /^\d{4}$/.test(k) && has(k)).sort();
  const y22 = years.filter(y => y >= '2025' && y <= tm[1]).pop() || years.filter(y => y >= '2025').shift();
  const y15 = years.filter(y => y <= '2024').pop();
  return { 2022: y22 || ['입학연도 미상(2022개정)'].find(has), 2015: y15 || ['입학연도 미상(2015개정)'].find(has), x: has('입학연도 미상') ? '입학연도 미상' : null };
}
function merged(list) {
  const m = new Map();
  list.forEach(x => cleanSubject(x.subject, vocab).forEach(n => {
    const v = vocab.get(key(n)) || {}, k = `${x.grade}|${key(n)}`;
    if (!m.has(k)) m.set(k, { grade: x.grade ?? null, subject: n, area: v.area || '기타', category: v.category || '일반선택', credits: null });
    if (x.credits) m.get(k).credits = (m.get(k).credits || 0) + x.credits;
  }));
  return [...m.values()];
}
const isCommon = n => /^공통(국어|수학|영어)|^통합(사회|과학)|^한국사\d?$|^과학탐구실험|^기본(수학|영어)\d$/.test(key(n));
function toTrack(list, id, cur, lab) {
  const phases = [[2, 'g2', '2학년 선택 과목'], [3, 'g3', '3학년 선택 과목'], [null, 'gx', '학년 미표기 과목']].map(([g, phaseId, l]) => ({
    phaseId, label: l, grade: g, requiredPickCount: null, totalCredits: null,
    options: list.filter(x => x.grade === g && !isCommon(x.subject)).map(({ grade, ...o }) => o),
  })).filter(p => p.options.length);
  return phases.length ? { trackId: id, label: lab, phases, curriculum: cur } : null;
}
const planOf = list => Object.fromEntries([1, 2, 3].map(g => [g, list.filter(x => x.grade === g)
  .map(x => ({ subject: x.subject, area: x.area, category: isCommon(x.subject) ? '공통과목' : x.category, credits: String(x.credits ?? '-') }))]));

function buildTracks(doc, cohorts) {
  const c = pickCohorts(cohorts || {});
  const l22 = c[2022] && merged(cohorts[c[2022]]), l15 = c[2015] && merged(cohorts[c[2015]]);
  const lx = !l22 && !l15 && c.x && merged(cohorts[c.x]);
  doc.tracks = [
    l22 && toTrack(l22, 'y2022', '2022', label(c[2022], 2022)),
    l15 && toTrack(l15, 'y2015', '2015', label(c[2015], 2015) + (l22 ? ' · 비교용' : '')),
    lx && toTrack(lx, 'yx', null, '편제 (입학연도 미상)'),
  ].filter(Boolean);
  const main = l22 || l15 || lx;
  doc.creditPlan = main && doc.tracks.length ? {
    source: PLAN_SOURCE + doc.tracks[0].label, note: PLAN_NOTE,
    byGrade: planOf(main), ...(l22 && l15 ? { alt: { source: PLAN_SOURCE + label(c[2015], 2015), label: label(c[2015], 2015), byGrade: planOf(l15) } } : {}),
  } : null;
}

/* 학과·과정마다 편제표가 다른 학교 → 2022 개정 과정을 학과 수만큼 만든다. 학점배당표도 과정별로 둔다(byTrack) */
function departmentTracks(departments) {
  const list = Object.entries(departments).map(([dept, cohorts], i) => {
    const c = pickCohorts(cohorts)[2022]; if (!c) return null;
    const l = merged(cohorts[c]), t = toTrack(l, 'y2022' + (i ? '-' + (i + 1) : ''), '2022', `${dept} · ${label(c, 2022)}`);
    return t && { t, plan: planOf(l) };
  }).filter(Boolean);
  return { tracks: list.map(x => x.t), plans: Object.fromEntries(list.map(x => [x.t.trackId, x.plan])) };
}

/* 이미 있는 학교의 2022 개정 편제를 새로 읽은 편제표로 바꾼다. 과목이 줄어드는 자료는 받지 않는다 */
function replaceCurriculum(doc, cohorts, departments) {
  const count = (list, g) => new Set(list.flatMap(x => x.phases).filter(p => p.grade === g).flatMap(p => p.options.map(o => key(o.subject)))).size;
  const old = doc.tracks.filter(x => x.curriculum === '2022');
  let tracks, plan, byTrack = null;
  if (departments) {
    const d = departmentTracks(departments); tracks = d.tracks;
    if (tracks.length) { plan = d.plans[tracks[0].trackId]; byTrack = d.plans; }
  } else {
    const c = pickCohorts(cohorts || {})[2022];
    if (c) { const list = merged(cohorts[c]); tracks = [toTrack(list, 'y2022', '2022', label(c, 2022))].filter(Boolean); plan = planOf(list); }
  }
  if (!tracks || !tracks.length) return '2022 개정 편제표가 아닙니다';
  if (count(tracks, 3) < count(old, 3)) return '지금 자료보다 3학년 과목이 적습니다';
  if (!count(tracks, 3)) {
    /* 2학년까지만 있는 표 — 실제 운영이 확인된 기존 과목은 남기고 더한다 */
    const g2 = tracks[0].phases.find(p => p.grade === 2); if (!g2) return '2·3학년 과목이 없습니다';
    const had = new Set(g2.options.map(o => key(o.subject))), before = count(old, 2);
    const keep = old.flatMap(x => x.phases).filter(p => p.grade === 2).flatMap(p => p.options).filter(o => !had.has(key(o.subject)));
    g2.options.push(...keep);
    if (g2.options.length <= before) return '지금 자료보다 2학년 과목이 늘지 않습니다';
    plan[2].push(...keep.map(o => ({ subject: o.subject, area: o.area, category: o.category, credits: String(o.credits ?? '-') })));
  }
  doc.tracks = [...tracks, ...doc.tracks.filter(x => !old.includes(x))];
  doc.tracks.forEach(x => { if (x.curriculum === '2015' && !/비교용/.test(x.label)) x.label += ' · 비교용'; });
  if (/성적 공시/.test(doc.confidence)) { doc.source = CUR_SOURCE; doc.confidence = CUR_CONFIDENCE; }
  if (departments) doc.professionalSubjects = [];   // 학과 구분 없이 뽑아 둔 목록은 비우고, 화면이 학과별 편제에서 찾게 한다
  const cp = doc.creditPlan, was15 = cp && /2015 개정/.test(cp.source || '');
  if (cp && !was15 && plan[1].length < ((cp.byGrade || {})[1] || []).length) plan[1] = cp.byGrade[1];
  const alt = (cp && cp.alt) || (was15 ? { source: cp.source, label: '2015 개정', byGrade: cp.byGrade } : null);
  doc.creditPlan = { source: PLAN_SOURCE + tracks[0].label, note: PLAN_NOTE, byGrade: plan,
    ...(byTrack ? { byTrack: Object.fromEntries(tracks.map(t => [t.trackId, { source: PLAN_SOURCE + t.label, byGrade: byTrack[t.trackId] }])) } : {}),
    ...(alt ? { alt } : {}) };
  return null;
}

/* ---------- 성적 넣기 (같은 학년도면 학기만 더하고, 다른 학년도면 새 자료로 바꾼다) ---------- */
function putAchievement(doc, rows) {
  const old = doc.subjectAchievement, sameYear = old && (old.source || '').includes(tm[1] + '학년도');
  /* 계열별로 같은 과목이 여러 줄인 학교(외고·예고·종합고)는 첫 줄(주 계열)만 쓴다 */
  const uniq = l => { const seen = new Set(); return l.filter(r => { const k = r.grade + '|' + key(r.subject); return !seen.has(k) && seen.add(k); }); };
  let out = uniq(rows);
  if (sameYear) {
    const OTHER = SEM === 'sem1' ? 'sem2' : 'sem1', m = new Map(out.map(r => [r.grade + '|' + key(r.subject), { ...r }]));
    old.rows.filter(r => r[OTHER]).forEach(r => {
      const k = r.grade + '|' + key(r.subject);
      if (m.has(k)) m.get(k)[OTHER] = r[OTHER]; else m.set(k, { ...r, [SEM]: null });
    });
    out = [...m.values()].sort((x, y) => x.grade - y.grade);
    if (isDeepStrictEqual(out, old.rows)) return false;
  }
  const both = out.some(r => r.sem1) && out.some(r => r.sem2), term = both ? `${tm[1]}학년도 1·2학기` : TERM;
  doc.subjectAchievement = { source: `${ACH_SOURCE} ${term}`, confidence: '학교알리미 공시 원자료(화면 수집)',
    note: `${term} 1~3학년 전 과목입니다. 표준편차는 공시되지 않습니다.`, rows: out };
  doc.achievement = buildAchievement(out, term);
  doc.metrics = buildMetrics(doc, term);
  return true;
}

/* ---------- 지역 ---------- */
const dirArg = new Map(opt.dir.map(x => x.split('=')));
const SIDO = { 서울: '서울특별시', 부산: '부산광역시', 대구: '대구광역시', 인천: '인천광역시', 대전: '대전광역시', 울산: '울산광역시', 세종: '세종특별자치시',
  경기: '경기도', 강원: '강원특별자치도', 강원도: '강원특별자치도', 충북: '충청북도', 충남: '충청남도', 전북: '전북특별자치도', 전라북도: '전북특별자치도',
  광주광역시: '전남광주통합특별시', 전라남도: '전남광주통합특별시', 경북: '경상북도', 경남: '경상남도', 제주: '제주특별자치도', 제주도: '제주특별자치도' };
function locate(region) {
  const [first, ...rest] = String(region || '').split(/\s+/), sido = SIDO[first] || first;
  const sd = regions.sido.find(x => x.name === sido);
  if (!sd) return { err: `시·도 "${sido}"가 regions.json에 없습니다` };
  const sgName = sido === '세종특별자치시' ? '세종시' : rest[0];
  const sg = sd.sigungu.find(x => x.name === sgName);
  if (sg) return { sd, sg };
  const dir = dirArg.get(sgName);
  if (!dir) return { err: `새 시·군·구입니다. --dir ${sgName}=영문이름 을 붙여 주세요` };
  const fresh = { name: sgName, dir, schools: [] };
  sd.sigungu.push(fresh); sd.sigungu.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  return { sd, sg: fresh };
}
const TYPE = { 일반고등학교: '일반고', 자율고등학교: '자율고', 특수목적고등학교: '특목고', 특성화고등학교: '특성화고' };
const bare = n => String(n).replace(/\(.*?\)|\s/g, '').replace(/사범대학/g, '사대').replace(/대학교/g, '대').replace(/고등학교$/, '고').replace(/부속고$|부설고$/, '부고');

/* ---------- 실행 ---------- */
const byId = new Map(schools.filter(s => s.doc.schoolinfoId).map(s => [s.doc.schoolinfoId.slice(0, 8), s]));
const res = { 추가: [], '편제 교체': [], '성적 갱신': [], '그대로 둠': [], 실패: [] };
for (const [id8, s] of input) {
  const name = (s.meta && s.meta.name) || s.achName;
  const hit = byId.get(id8);
  if (hit) {
    if (REPLACE && s.cohorts) {
      const no = hit.doc.confidence ? replaceCurriculum(hit.doc, s.cohorts, s.departments) : '직접 정리한 학교';
      if (no) res['그대로 둠'].push(`${name} — ${no}`);
      else {
        repairDoc(hit.doc, vocab);
        if (WRITE) writeDoc(hit.file, hit.doc, hit.raw);
        res['편제 교체'].push(name);
      }
      if (!s.rows) continue;
    }
    if (!s.rows || !s.rows.length) { res['그대로 둠'].push(`${name} — 이미 있음`); continue; }
    if (!hit.doc.confidence) { res['그대로 둠'].push(`${name} — 직접 정리한 학교`); continue; }
    if (!putAchievement(hit.doc, s.rows)) { res['그대로 둠'].push(`${name} — 바뀐 내용 없음`); continue; }
    repairDoc(hit.doc, vocab);
    hit.entry.hasAchievement = true;
    if (isDeepStrictEqual(hit.doc, JSON.parse(hit.raw))) { res['그대로 둠'].push(`${name} — 바뀐 내용 없음`); continue; }
    if (WRITE) writeDoc(hit.file, hit.doc, hit.raw);
    res['성적 갱신'].push(name); continue;
  }
  if (!s.meta) { res.실패.push(`${name} — 지역·유형 정보가 없습니다 (--list 또는 --curriculum 필요)`); continue; }
  const loc = locate(s.meta.region);
  if (loc.err) { res.실패.push(`${name} — ${loc.err}`); continue; }
  const same = loc.sd.sigungu.flatMap(g => g.schools.map(x => [g, x])).find(([, x]) => bare(x.name) === bare(name));
  if (same) { res['그대로 둠'].push(`${name} — ${same[0].name}에 같은 이름의 학교가 이미 있습니다 (${same[1].schoolId})`); continue; }

  const schoolId = `${loc.sd.dir}-${loc.sg.dir}-${id8}`, rel = `schools/${loc.sd.dir}/${loc.sg.dir}/${schoolId}.json`;
  const type = TYPE[s.meta.type] || s.meta.type;
  const doc = { schemaVersion: '4.1', schoolId, name, schoolType: type, region: { sido: loc.sd.name, sigungu: loc.sg.name },
    source: CUR_SOURCE, confidence: CUR_CONFIDENCE, schoolinfoId: s.meta.id,
    branches: s.meta.branches, referenceGroup: null, programs: [], professionalSubjects: [], tracks: [], achievement: null, gradeStats: {},
    subjectAchievement: null, metrics: null, creditPlan: null };
  buildTracks(doc, s.cohorts);
  if (s.rows && s.rows.length) putAchievement(doc, s.rows);
  if (!doc.tracks.length) {
    doc.source = `${ACH_SOURCE} 개설 과목으로 구성 (편제표 첨부 없음)`; doc.confidence = '성적 공시 과목으로 추정 — 1학기 과목만 반영';
    const plan1 = ((doc.subjectAchievement || {}).rows || []);
    if (plan1.length) {
      const l = plan1.filter(r => r.grade !== '3').map(r => ({ ...((vocab.get(key(r.subject))) || { category: '일반선택' }), grade: Number(r.grade), subject: r.subject, area: r.areaGroup, credits: r.credits }));
      doc.creditPlan = { source: `${ACH_SOURCE} ${TERM} 개설 과목`, note: '교육과정 편제표 첨부가 없어 성적 공시에 나온 과목으로 대신 만들었습니다. 2학기 과목과 선택 묶음은 빠져 있습니다.', byGrade: planOf(l) };
    }
  }
  repairDoc(doc, vocab);
  if (!doc.tracks.length) { res.실패.push(`${name} — 편제표와 성적 어느 쪽에서도 과목을 찾지 못했습니다`); continue; }
  loc.sg.schools.push({ schoolId, name, type, path: rel, hasAchievement: !!doc.subjectAchievement });
  loc.sg.schools.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  if (WRITE) writeDoc(path.join(data, rel), doc);
  res.추가.push(`${name} (${loc.sd.name} ${loc.sg.name}) → data/${rel}`);
}
if (WRITE && (res.추가.length || res['편제 교체'].length || res['성적 갱신'].length)) {
  if (tm) regions.updatedAt = new Date().toISOString().slice(0, 7);
  fs.writeFileSync(path.join(data, 'regions.json'), JSON.stringify(regions, null, 2) + '\n');
}
Object.entries(res).forEach(([k, l]) => { if (l.length) { console.log(`\n[${k}] ${l.length}교`); l.slice(0, 40).forEach(x => console.log('  ' + x)); if (l.length > 40) console.log(`  … 외 ${l.length - 40}교`); } });
if (warn.length) { console.log(`\n[확인 필요] ${warn.length}건`); warn.slice(0, 20).forEach(x => console.log('  ' + x)); }
console.log(WRITE ? '\n저장했습니다. 이어서 node tools/validate.mjs 로 검사하세요.' : '\n미리보기입니다. 저장하려면 --write 를 붙이세요.');
if (res.실패.length) process.exitCode = 1;
