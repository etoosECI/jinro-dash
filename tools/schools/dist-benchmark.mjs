/* ===========================================================
   dist-benchmark.mjs — 과목별 성취도 분포비율의 전국 기준 만들기
   수록 학교의 학교알리미 공시(subjectAchievement)에서 과목마다 A·E 비율의 사분위를 낸다.
   사용법: node tools/schools/dist-benchmark.mjs           (미리보기)
           node tools/schools/dist-benchmark.mjs --write   (data/dist-benchmark.json 저장)
   새 학기 성적을 추가하면 TERM과 G2015를 고쳐 다시 돌린다.
   =========================================================== */
import fs from 'node:fs';
import { loadAll } from './lib.mjs';

const TERM = '2026학년도 1학기';
const G2015 = ['3'];          // 이 학년도에 2015 개정을 배우는 학년
const MIN_N = 50;             // 이보다 적은 학교가 연 과목은 기준으로 쓰지 않는다

const norm = s => String(s).replace(/\([^)]*\)/g, '').replace(/[\s·ㆍ]/g, '')
  .replace(/[ⅠⅡⅢ]/g, m => ({ 'Ⅰ': 'I', 'Ⅱ': 'II', 'Ⅲ': 'III' }[m]));
const q = (a, p) => { const s = a.slice().sort((x, y) => x - y), i = (s.length - 1) * p, l = Math.floor(i);
  return Math.round((s[l] + (s[Math.min(l + 1, s.length - 1)] - s[l]) * (i - l)) * 10) / 10; };
const quart = a => [q(a, .25), q(a, .5), q(a, .75)];

const groups = new Map();
for (const { doc } of loadAll('.').schools) {
  const sa = doc.subjectAchievement;
  if (!sa || !String(sa.source || '').includes(TERM)) continue;
  for (const r of sa.rows || []) {
    const v = r.sem1;
    if (!v || !v.dist || v.dist.A == null) continue;
    if (/체육|예술|음악|미술|예체능|교양/.test(`${r.area} ${r.areaGroup}`) || /과학탐구실험/.test(r.subject)) continue;   // 학생부에는 분포비율이 적히지 않는 과목
    const k = `${G2015.includes(String(r.grade)) ? '2015' : '2022'}|${norm(r.subject)}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(v);
  }
}
/* D·E가 있는 학교가 다섯에 하나를 넘으면 5단계 과목, 거의 없으면 3단계(진로선택) 과목 */
const levelsOf = l => (l.filter(v => v.dist.D || v.dist.E).length / l.length > 0.2 ? 5 : 3);
const stat = l => ({ n: l.length, levels: levelsOf(l), A: quart(l.map(v => v.dist.A)),
  E: levelsOf(l) === 5 ? quart(l.map(v => v.dist.E || 0)) : null });

const subjects = {}, pool = {};
for (const [k, l] of [...groups].sort((a, b) => b[1].length - a[1].length)) {
  const s = stat(l), pk = `${k.split('|')[0]}|${s.levels}`;
  (pool[pk] = pool[pk] || []).push(...l);
  if (l.length >= MIN_N) subjects[k] = s;
}
const out = { term: TERM, source: '학교알리미 교과별 학업성취 사항(4-나), 수록 학교 집계',
  note: '값은 [하위 25%, 중앙, 상위 25%] 학교의 비율(%)입니다. 학교 한 곳을 한 건으로 셌고 수강자수로 보정하지 않았습니다.',
  pool: Object.fromEntries(Object.entries(pool).map(([k, l]) => [k, { ...stat(l), levels: Number(k.split('|')[1]) }])), subjects };
console.log(`과목 ${Object.keys(subjects).length}개`, out.pool);
if (process.argv.includes('--write')) {
  const lines = Object.entries(subjects).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n');
  const { subjects: _, ...head } = out;
  fs.writeFileSync('data/dist-benchmark.json', JSON.stringify(head, null, 2).replace(/\n}$/, `,\n  "subjects": {\n${lines}\n  }\n}\n`));
  console.log('저장: data/dist-benchmark.json');
}
