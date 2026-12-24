/* ===========================================================
   tools/schools/lib.mjs — 학교 자료를 만들고 다듬는 공통 규칙
   add.mjs(새 학교 추가)와 repair.mjs(이미 있는 학교 다듬기)가 함께 쓴다.
   원칙: 공시 자료에 없는 값은 만들어 넣지 않는다.
   =========================================================== */
import fs from 'node:fs';
import path from 'node:path';

export const CATS = ['공통과목', '일반선택', '진로선택', '융합선택'];
export const CORE = ['국어', '수학', '영어', '사회', '과학'];
export const ACH_SOURCE = '학교알리미 교과별 학업성취 사항(4-나)';

const LANG = ['독일어', '프랑스어', '스페인어', '중국어', '일본어', '러시아어', '아랍어', '베트남어'];

/* 한쪽 교육과정에만 있는 과목 (국가 교육과정 고시 과목명).
   두 교육과정에 이름이 같은 과목(문학·기하·세계사·확률과 통계·영어Ⅰ 등)은 넣지 않는다. */
export const ONLY_2015 = new Set([
  '국어', '수학', '영어', '통합사회', '통합과학', '한국사', '과학탐구실험',
  '화법과 작문', '독서', '언어와 매체', '실용 국어', '심화 국어', '고전 읽기',
  '수학Ⅰ', '수학Ⅱ', '미적분', '실용 수학', '기본 수학',
  '영어 회화', '실용 영어', '영어권 문화', '진로 영어', '기본 영어',
  '한국지리', '세계지리', '동아시아사', '정치와 법', '사회·문화', '생활과 윤리', '고전과 윤리',
  '물리학Ⅰ', '물리학Ⅱ', '화학Ⅰ', '화학Ⅱ', '생명과학Ⅰ', '생명과학Ⅱ', '지구과학Ⅰ', '지구과학Ⅱ',
  '과학사', '생활과 과학', '융합과학', '체육', '스포츠 생활', '체육 탐구', '음악 연주',
  '공학 일반', '가정과학', '한문Ⅰ', '한문Ⅱ',
  ...LANG.flatMap(l => [l + 'Ⅰ', l + 'Ⅱ']),
].map(key));
export const ONLY_2022 = new Set([
  '공통국어1', '공통국어2', '공통수학1', '공통수학2', '공통영어1', '공통영어2', '기본수학1', '기본수학2', '기본영어1', '기본영어2',
  '통합사회1', '통합사회2', '통합과학1', '통합과학2', '한국사1', '한국사2', '과학탐구실험1', '과학탐구실험2',
  '화법과 언어', '독서와 작문', '주제 탐구 독서', '문학과 영상', '직무 의사소통', '독서 토론과 글쓰기', '매체 의사소통', '언어생활 탐구',
  '대수', '미적분Ⅰ', '미적분Ⅱ', '직무 수학', '수학과 문화',
  '실생활 영어 회화', '미디어 영어', '세계 문화와 영어', '영어 발표와 토론', '심화 영어', '심화 영어 독해와 작문', '직무 영어',
  '세계시민과 지리', '사회와 문화', '현대사회와 윤리', '한국지리 탐구', '도시의 미래 탐구', '동아시아 역사 기행', '정치', '법과 사회',
  '인문학과 윤리', '국제 관계의 이해', '역사로 탐구하는 현대 세계', '금융과 경제생활', '윤리문제 탐구', '기후변화와 지속가능한 세계',
  '물리학', '화학', '생명과학', '지구과학', '역학과 에너지', '전자기와 양자', '물질과 에너지', '화학 반응의 세계',
  '세포와 물질대사', '생물의 유전', '지구시스템과학', '행성우주과학', '과학의 역사와 문화', '기후변화와 환경생태',
  '체육1', '체육2', '스포츠 생활1', '스포츠 생활2', '스포츠 문화', '스포츠 과학', '음악 연주와 창작', '음악과 미디어', '미술과 매체',
  '로봇과 공학세계', '생활과학 탐구', '창의 공학 설계', '아동발달과 부모', '생애 설계와 자립', '데이터 과학', '소프트웨어와 생활',
  '한문', '한문 고전 읽기', '언어생활과 한자', ...LANG,
].map(key));

/* 비교용 열쇠 — 띄어쓰기·로마자 표기 흔들림을 무시한다 */
export function key(s) {
  return String(s || '').replace(/\s/g, '').replace(/[·ㆍ‧∙・⋅]+/g, '·')
    .replace(/Ⅲ|III/g, '3').replace(/Ⅱ|II/g, '2').replace(/Ⅰ|Ι|I(?![A-Z])/g, '1');
}

export const readJSON = p => JSON.parse(fs.readFileSync(p, 'utf8'));

export function loadAll(root) {
  const data = path.join(root, 'data');
  const regions = readJSON(path.join(data, 'regions.json'));
  const schools = [];
  regions.sido.forEach(sd => sd.sigungu.forEach(sg => sg.schools.forEach(entry => {
    const file = path.join(data, entry.path);
    const raw = fs.readFileSync(file, 'utf8');
    schools.push({ sd, sg, entry, file, raw, doc: JSON.parse(raw) });
  })));
  return { data, regions, schools };
}
/* 원래 파일의 들여쓰기 방식을 그대로 따른다 (바뀐 줄만 보이도록) */
export function writeDoc(file, doc, raw) {
  const m = raw && raw.match(/^\{\n( +)/);
  const out = JSON.stringify(doc, null, raw ? (m ? m[1].length : 0) : 1) + (raw && !raw.endsWith('\n') ? '' : '\n');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, out);
}

export const COMMON_N = 20;          // 이 횟수 이상 나온 이름만 '확실한 과목명'으로 본다
/* ---------- 과목 사전 : 이미 수록된 학교들이 쓰는 표준 표기·교과군·과목 유형 ---------- */
export function buildVocab(schools) {
  const seen = new Map();     // key → { names:{}, tags:{}, n }
  const put = (name, area, cat) => {
    const k = key(name); if (!k) return;
    if (!seen.has(k)) seen.set(k, { names: {}, tags: {}, n: 0 });
    const v = seen.get(k); v.n++;
    v.names[name] = (v.names[name] || 0) + 1;
    if (area && CATS.includes(cat)) { const t = area + '|' + cat; v.tags[t] = (v.tags[t] || 0) + 1; }
  };
  schools.forEach(({ doc }) => doc.tracks.forEach(t => t.phases.forEach(p => p.options.forEach(o => put(o.subject, o.area, o.category)))));
  const top = o => Object.entries(o).sort((a, b) => b[1] - a[1])[0];
  const vocab = new Map();
  seen.forEach((v, k) => {
    const [area, category] = (top(v.tags) || ['기타|일반선택'])[0].split('|');
    vocab.set(k, { name: pickName(v.names, v.n), area, category, n: v.n });
  });
  return vocab;
}

/* 대표 표기 고르기 — 드문 과목은 다수결이 믿을 만하지 않으므로, 한쪽이 뚜렷하게 많지 않으면 띄어 쓴 쪽을 쓴다 */
function tidyRoman(n) {
  return n.replace(/\s*(Ⅰ|Ⅱ|Ⅲ)$/, '$1').replace(/\s*(Ι|I{1,3})$/, (m, r) => ({ 1: 'Ⅰ', 2: 'Ⅱ', 3: 'Ⅲ' }[r.length])).replace(/\s+\(/g, '(');
}
function pickName(names, n) {
  const l = Object.entries(names).sort((a, b) => b[1] - a[1]);
  if (n >= COMMON_N || l.length === 1 || l[0][1] >= 3 * l[1][1]) return tidyRoman(l[0][0]);
  const sp = x => tidyRoman(x).split(' ').length;
  return tidyRoman(l.sort((a, b) => sp(b[0]) - sp(a[0]) || b[1] - a[1])[0][0]);
}

/* ---------- 과목명 다듬기 ----------
   반환: 과목명 배열. 한 칸에 여러 과목이 붙어 있으면 나누고, 과목이 아니라 교과 이름만 있으면 빈 배열. */
const AREA_WORDS = new Set(['국어', '사회', '윤리', '종교', '영어', '수학', '과학']);
export function cleanSubject(raw, vocab) {
  let s = String(raw).replace(/[*＊※]+/g, '').replace(/\s*\[미개설\]\s*/g, '').replace(/\s+/g, ' ').trim();
  if (!s || /\[미개설\]/.test(raw)) return [];
  const known = vocab.get(key(s));
  if (known && known.n >= COMMON_N) return [known.name];
  const sure = x => { const v = vocab.get(key(x)); return v && v.n >= COMMON_N ? v.name : null; };

  if (/[,，]/.test(s)) {
    const parts = s.split(/\s*[,，]\s*/).filter(Boolean);
    if (parts.length > 1 && parts.some(p => AREA_WORDS.has(p))) return [];
    if (parts.length > 1 && parts.every(sure)) return parts.map(sure);
    return [s];
  }
  const w = s.split(' ');
  if (w.length >= 2) {
    /* 띄어쓰기로 이어 붙은 여러 과목 — 전부 확실한 과목명으로 나뉠 때만 나눈다 */
    const split = i => {
      if (i === w.length) return [];
      for (let j = w.length; j > i; j--) {
        const n = sure(w.slice(i, j).join(' '));
        if (!n || AREA_WORDS.has(n)) continue;
        const rest = split(j);
        if (rest) return [n, ...rest];
      }
      return null;
    };
    const parts = split(0);
    if (parts && parts.length > 1) return parts;
  }
  return [known ? known.name : tidyRoman(s)];
}

function cleanOptions(list, vocab, stat) {
  const out = [], seen = new Set();
  list.forEach(o => {
    const names = cleanSubject(o.subject, vocab);
    if (names.length !== 1 || names[0] !== o.subject) stat.names++;
    names.forEach(n => {
      const k = key(n); if (seen.has(k)) return; seen.add(k);
      if (names.length === 1) { out.push(n === o.subject ? o : { ...o, subject: n }); return; }
      const v = vocab.get(k);
      out.push({ ...o, subject: n, area: v.area, category: v.category });
    });
  });
  return out;
}

/* ---------- 두 교육과정이 한 표에 섞인 학교 나누기 ---------- */
const PHASE = {
  2: { phaseId: 'g2', label: '2학년 선택 과목', grade: 2 },
  3: { phaseId: 'g3', label: '3학년 선택 과목', grade: 3 },
  null: { phaseId: 'gx', label: '학년 미표기 과목', grade: null },
};
const newPhase = g => ({ ...PHASE[g], requiredPickCount: null, totalCredits: null, options: [] });
const track = (doc, c) => doc.tracks.find(t => t.curriculum === c);
const subjects = t => t.phases.flatMap(p => p.options.map(o => o.subject));
const orderPhases = t => t.phases.sort((a, b) => (a.grade || 9) - (b.grade || 9));

export function addOptions(t, grade, list, onlyThisGrade = false) {
  let p = t.phases.find(x => x.grade === grade);
  const have = new Set((onlyThisGrade ? (p ? p.options.map(o => o.subject) : []) : subjects(t)).map(key));
  const fresh = list.filter(o => !have.has(key(o.subject)));
  if (!fresh.length) return 0;
  if (!p) { p = newPhase(grade); t.phases.push(p); orderPhases(t); }
  p.options.push(...fresh);
  return fresh.length;
}

function separateCurricula(doc, stat) {
  /* 교육과정을 알 수 없던 과정은 과목명으로 판정한다 */
  doc.tracks.forEach(t => {
    if (t.curriculum) return;
    const n = subjects(t).map(key), a = n.filter(k => ONLY_2015.has(k)).length, b = n.filter(k => ONLY_2022.has(k)).length;
    if (a === b) return;
    const c = a > b ? '2015' : '2022';
    if (track(doc, c)) return;
    t.curriculum = c; t.trackId = 'y' + c; t.label = `${c} 개정 (입학연도 미상)`;
  });
  [['2022', ONLY_2015, '2015'], ['2015', ONLY_2022, '2022']].forEach(([cur, wrong, other]) => {
    const t = track(doc, cur); if (!t) return;
    const moved = [];
    t.phases.forEach(p => {
      moved.push(...p.options.filter(o => wrong.has(key(o.subject))).map(o => [p.grade, o]));
      p.options = p.options.filter(o => !wrong.has(key(o.subject)));
    });
    if (!moved.length) return;
    stat.mixed += moved.length;
    let dst = track(doc, other);
    /* 한두 과목은 읽기 오류일 수 있어 새 과정을 만들지 않고 빼기만 한다 */
    if (!dst && moved.length >= 3) {
      dst = { trackId: 'y' + other, label: `${other} 개정 (입학연도 미상)`, phases: [], curriculum: other };
      doc.tracks.push(dst);
    }
    if (dst) [2, 3, null].forEach(g => addOptions(dst, g, moved.filter(m => m[0] === g).map(m => m[1])));
    t.phases = t.phases.filter(p => p.options.length);
  });
  doc.tracks = doc.tracks.filter(t => t.phases.length);
}

/* ---------- 학점배당표도 같은 기준으로 나눈다 ---------- */
function separatePlan(doc, stat) {
  const cp = doc.creditPlan; if (!cp || !cp.byGrade) return;
  const filt = (by, bad) => {
    const keep = {}, out = {};
    Object.entries(by).forEach(([g, l]) => {
      keep[g] = l.filter(x => !bad.has(key(x.subject)));
      out[g] = l.filter(x => bad.has(key(x.subject)));
    });
    return [keep, out, Object.values(out).flat().length];
  };
  const mainIs2015 = /2015 개정/.test(cp.source || '');
  if (mainIs2015) return;
  const [keep, out, n] = filt(cp.byGrade, ONLY_2015);
  if (n) {
    cp.byGrade = keep; stat.plan += n;
    if (!cp.alt && n >= 3) cp.alt = { source: cp.source, label: '2015 개정 (입학연도 미상)', byGrade: out };
  }
  if (cp.alt && cp.alt.byGrade) {
    const [k2, , n2] = filt(cp.alt.byGrade, ONLY_2022);
    if (n2) { cp.alt.byGrade = k2; stat.plan += n2; }
  }
}

/* ---------- 편제표에서 빠진 과목을 성적 공시로 보완 ----------
   2026학년도 1학기 성적 공시에 나온 2학년 과목(2022 개정)·3학년 과목(2015 개정)은
   그 학교가 실제로 운영한 과목이다. 편제표 추출본에 그 과목의 70%도 없으면
   표를 제대로 읽지 못한 것이므로 빠진 과목을 채우고 출처를 남긴다. */
export const COVER_MIN = 0.7;
function achOptions(doc, grade, vocab) {
  const rows = ((doc.subjectAchievement || {}).rows || []).filter(r => String(r.grade) === String(grade));
  const bad = grade === 2 ? ONLY_2015 : ONLY_2022;
  const seen = new Set();
  return rows.flatMap(r => {
    const k = key(r.subject), v = vocab.get(k);
    if (seen.has(k) || bad.has(k) || (v && v.category === '공통과목') || /^공통|^통합(사회|과학)|^한국사/.test(k)) return [];
    seen.add(k);
    return [{ subject: cleanSubject(r.subject, vocab)[0] || r.subject, area: r.areaGroup || (v && v.area) || '기타', category: v ? v.category : '일반선택', credits: r.credits ?? null, from: '성적공시' }];
  });
}
function supplement(doc, vocab, stat) {
  [['2022', 2], ['2015', 3]].forEach(([cur, grade]) => {
    const list = achOptions(doc, grade, vocab);
    if (list.length < 5) return;
    let t = track(doc, cur);
    if (!t) {
      if (cur === '2015') {
        /* 편제표가 아예 없어 성적 공시로만 만든 학교는 현 3학년 과정도 같은 방법으로 만든다 */
        const y22 = track(doc, '2022');
        if (!y22 || !/1학기 개설 과목 기준/.test(y22.label)) return;
        t = { trackId: 'y2015', label: '2015 개정 (2024 입학생 · 1학기 개설 과목 기준) · 비교용', phases: [], curriculum: '2015' };
        addOptions(t, 3, list); doc.tracks.push(t); stat.newTrack++;
        return;
      }
      t = { trackId: 'y2022', label: '2022 개정 (2025 입학생 · 1학기 개설 과목 기준)', phases: [], curriculum: '2022',
        note: '편제표에서 2022 개정 과정을 찾지 못해 2026학년도 1학기 2학년 성적 공시 과목으로 만들었습니다. 2학기 과목과 3학년 과목은 빠져 있습니다.' };
      addOptions(t, 2, list);
      doc.tracks.unshift(t);
      stat.newTrack++;
      const cp = doc.creditPlan;
      if (cp && cp.byGrade && /2015 개정|미상/.test(cp.source || '')) {
        const g1 = ((doc.subjectAchievement || {}).rows || []).filter(r => String(r.grade) === '1' && !ONLY_2015.has(key(r.subject)));
        const plan = (l) => l.map(o => ({ subject: o.subject, area: o.area, category: o.category, credits: String(o.credits ?? '-') }));
        doc.creditPlan = {
          source: `${ACH_SOURCE} 2026학년도 1학기 개설 과목`,
          note: '2022 개정 편제표를 찾지 못해 성적 공시에 나온 과목으로 대신 만들었습니다. 2학기 과목과 선택 묶음은 빠져 있습니다.',
          byGrade: {
            1: plan(g1.map(r => { const v = vocab.get(key(r.subject)); return { subject: r.subject, area: r.areaGroup, category: /^공통|^통합|^한국사|^과학탐구실험/.test(r.subject) ? '공통과목' : (v ? v.category : '일반선택'), credits: r.credits }; })),
            2: plan(list),
          },
          alt: { source: cp.source, label: '2015 개정', byGrade: cp.byGrade },
        };
      }
      return;
    }
    /* 학과별로 과정이 나뉜 학교는 어느 학과 과목인지 알 수 없으므로 채우지 않는다 */
    if (doc.tracks.filter(x => x.curriculum === cur).length > 1) return;
    const have = new Set(subjects(t).map(key));
    const hit = list.filter(o => have.has(key(o.subject))).length;
    if (hit / list.length >= COVER_MIN) return;
    const n = addOptions(t, grade, list);
    if (n) {
      stat.filled += n; stat.filledTrack++;
      t.note = `편제표에서 읽지 못한 ${grade}학년 과목 ${n}개를 2026학년도 1학기 성적 공시로 채웠습니다. 2학기에만 여는 과목은 빠져 있을 수 있습니다.`;
    }
  });
  doc.tracks.sort((a, b) => (b.curriculum === '2022') - (a.curriculum === '2022'));
}

/* ---------- 성적 집계 : 과목 → 교과군 → 비교 지표 ---------- */
const r1 = x => Math.round(x * 10) / 10;
const wavg = (l, f) => { const t = l.reduce((s, x) => s + x.w, 0); return t ? r1(l.reduce((s, x) => s + x.w * f(x), 0) / t) : null; };
/* 5단계(A~E) 과목만 교과군으로 묶는다. 3단계(A~C) 과목은 A비율 기준이 달라 섞지 않는다. */
export function buildAchievement(rows, term) {
  const byGrade = {};
  ['1', '2', '3'].forEach(g => [['sem1', '1학기'], ['sem2', '2학기']].forEach(([sk, label]) => {
    const areas = {};
    rows.filter(r => r.grade === g && r[sk] && Object.keys(r[sk].dist || {}).length === 5)
      .forEach(r => (areas[r.areaGroup] = areas[r.areaGroup] || []).push({ w: r.credits || 0, s: r[sk] }));
    const out = {};
    Object.entries(areas).forEach(([a, l]) => {
      out[a] = { credits: l.reduce((s, x) => s + x.w, 0), avgScore: wavg(l, x => x.s.avg),
        dist: Object.fromEntries(['A', 'B', 'C', 'D', 'E'].map(k => [k, wavg(l, x => x.s.dist[k])])) };
    });
    if (Object.keys(out).length) (byGrade[g + '학년'] = byGrade[g + '학년'] || {})[label] = out;
  }));
  return { source: `학교알리미 교과별 학업성취 사항 ${term}`, confidence: '과목 자료에서 학점 가중 집계',
    note: '원본은 과목 단위입니다. 교과군 값은 학점 가중 평균이며 수강자수 보정은 하지 않았습니다.', byGrade };
}
/* 2·3학년에 실제 운영한 과목 수 — 참조군·18개교와 같은 정의 */
export function countOperated(doc) {
  const rows = (doc.subjectAchievement || {}).rows || [];
  if (!rows.length) return null;
  return { n: new Set(rows.filter(r => Number(r.grade) >= 2).map(r => key(r.subject))).size, oneTerm: !rows.some(r => r.sem2) };
}
export function buildMetrics(doc, term) {
  const byArea = {}, all = [];
  CORE.forEach(a => {
    const l = Object.values(doc.achievement.byGrade).flatMap(s => Object.values(s)).map(s => s[a]).filter(v => v && v.avgScore != null)
      .map(v => ({ w: v.credits, v }));
    if (!l.length) return;
    byArea[a] = { avg: wavg(l, x => x.v.avgScore), A: wavg(l, x => x.v.dist.A) };
    all.push(...l);
  });
  const m = { byArea, coreAvg: wavg(all, x => x.v.avgScore), coreArate: wavg(all, x => x.v.dist.A) };
  const op = countOperated(doc);
  m.elective23 = op ? op.n : null;
  if (op && op.oneTerm) m.elective23Basis = '1학기';
  m.source = `${term} 교과별 학업성취 사항에서 집계 (학점 가중 평균)`;
  m.confidence = '학교알리미 공시 집계 — 수강자수가 공개되지 않아 학점으로 가중한 근사치';
  return m;
}

/* ---------- 한 학교 다듬기 (여러 번 돌려도 결과가 같다) ---------- */
/* 선택 묶음(groups)의 과목명을 지금 과목 목록(options)에 맞춘다. 목록에 없는 과목은 묶음에서 빼고, 고를 것이 없어진 묶음은 지운다 */
export function syncGroups(p) {
  if (!p.groups) return;
  const name = new Map((p.options || []).map(o => [key(o.subject), o.subject]));
  p.groups = p.groups.map(g => ({ ...g, subjects: [...new Set(g.subjects.map(s => name.get(key(s))).filter(Boolean))] }))
    .filter(g => g.pick >= 1 && g.subjects.length > g.pick);
  if (!p.groups.length) delete p.groups;
}

export function dropEmptyPhases(doc) {
  doc.tracks.forEach(t => { t.phases = t.phases.filter(p => p.options.length); });
}

export function repairDoc(doc, vocab) {
  const stat = { names: 0, mixed: 0, plan: 0, filled: 0, filledTrack: 0, newTrack: 0, metric: 0 };
  const auto = !!doc.confidence;          // 사람이 정리한 학교는 편제를 건드리지 않는다
  if (auto) {
    doc.tracks.forEach(t => t.phases.forEach(p => { p.options = cleanOptions(p.options, vocab, stat); }));
    [doc.creditPlan, (doc.creditPlan || {}).alt].filter(x => x && x.byGrade).forEach(cp =>
      Object.keys(cp.byGrade).forEach(g => { cp.byGrade[g] = cleanOptions(cp.byGrade[g], vocab, { names: 0 }); }));
    separateCurricula(doc, stat);
    separatePlan(doc, stat);
    supplement(doc, vocab, stat);
    separatePlan(doc, stat);     // 배당표를 새로 만든 학교는 옛 배당표도 같은 기준으로 나눈다
  }
  if (auto) doc.tracks.forEach(t => t.phases.forEach(syncGroups));
  const op = countOperated(doc);
  if (op && doc.metrics) {
    if (doc.metrics.elective23 !== op.n) { doc.metrics.elective23 = op.n; stat.metric++; }
    if (op.oneTerm) doc.metrics.elective23Basis = '1학기'; else delete doc.metrics.elective23Basis;
  }
  return stat;
}
