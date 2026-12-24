/* ===========================================================
   pick.mjs — 편제표에서 읽은 선택 묶음(택N)을 이미 있는 학교에 넣는다
   사용법: node tools/schools/pick.mjs <묶음.json> [--write]      (--write 가 없으면 무엇을 할지만 보여 준다)

   입력: { "<학교ID 앞 8자리>": { "2": [{ sem, pick, credits, subjects:[과목명] }], "3": [ … ], "add": [3] } }
     sem     1·2 = 그 학기에 고른다, null = 1년 동안 고른다
     pick    묶음에서 고를 과목 수 — 편제표의 '택N'·'선택 과목 수', 또는 묶음 총학점 ÷ 한 과목 학점
     credits 한 과목 학점 (없어도 된다)
     choiceCredits  { "2": [21, 21] } 편제표의 '학생자율·학생선택 소계' 학점 — [1학기, 2학기]. 묶음을 다 읽었는지 견주는 데도 쓴다
     (어느 학년이 빈 목록 []이면 그 학년의 묶음을 지운다)
     rules   편제표의 '유의사항'에 적힌 선택 규칙 문장 (없어도 된다) — 과정의 pickRules 로 들어간다
     add     화면에 그 학년 선택 과목이 통째로 빠져 있어 묶음의 과목을 새로 넣을 학년 (같은 표의 다른 학년이 맞는 것을 확인한 경우만)
   규칙
     · 자동 정리 학교의 2022 개정 과정에만 넣는다 (사람이 정리한 학교는 그대로 둔다)
     · 묶음 과목의 80% 이상이 화면에 있어야 같은 표로 본다. 학과별로 과정이 나뉜 학교는 전부 있어야 한다
     · '학년 미표기'였던 과목은 묶음이 알려 주는 학년으로 옮긴다
     · 화면에 빠진 과목은 과목 사전에 있는 확실한 이름일 때만 채운다
   =========================================================== */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAll, readJSON, writeDoc, buildVocab, addOptions, syncGroups, dropEmptyPhases, key, COMMON_N, ONLY_2015 } from './lib.mjs';

const [file, flag] = process.argv.slice(2);
if (!file || (flag && flag !== '--write')) { console.error('사용법: node tools/schools/pick.mjs <묶음.json> [--write]'); process.exit(2); }
const input = readJSON(file), WRITE = flag === '--write';
const { schools } = loadAll(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'));
const vocab = buildVocab(schools);
const byId = new Map(schools.filter(s => s.doc.schoolinfoId).map(s => [s.doc.schoolinfoId.slice(0, 8), s]));
const bare = s => key(String(s).replace(/\([^)]*\)/g, ''));      // 괄호 속 덧붙임은 빼고 비교한다
const OLD_NOTE = '묶음 선택(택N)은 표시하지 않았습니다', NEW_NOTE = '묶음 선택(택N)은 편제표에 적힌 수를 옮겼습니다';
const n = { 학교: 0, 학년: 0, 묶음: 0, 옮긴과목: 0, 채운과목: 0, 유의사항: 0, 고를학점: 0 }, skip = [];

/* 한 과정의 한 학년에 묶음을 넣는다. 넣은 묶음 수를 돌려준다 */
function apply(doc, t, grade, list, { add, strict }) {
  const inGrade = g => new Map(t.phases.filter(p => p.grade === g).flatMap(p => p.options).map(o => [bare(o.subject), o]));
  const here = inGrade(grade), loose = inGrade(null);
  const known = k => here.has(k) || loose.has(k);
  const plan = ((((doc.creditPlan || {}).byTrack || {})[t.trackId] || doc.creditPlan || {}).byGrade || {});
  const groups = list.filter(g => {
    const hit = g.subjects.filter(s => known(bare(s))).length;
    return add || hit >= (strict ? 1 : 0.8) * g.subjects.length;
  }).map(g => {
    const names = g.subjects.map(s => {
      const k = bare(s), v = vocab.get(k);
      if (here.has(k)) return here.get(k).subject;
      let o = loose.get(k);
      if (o) {
        t.phases.forEach(p => { if (p.grade === null) p.options = p.options.filter(x => x !== o); });
        loose.delete(k); n.옮긴과목++;
      } else {
        if (!v || v.n < COMMON_N || v.category === '공통과목' || ONLY_2015.has(k)) return null;
        o = { subject: v.name, area: v.area, category: v.category, credits: g.credits || null };
      }
      addOptions(t, grade, [o], true);      // 두 학년에 모두 열리는 과목은 양쪽에 둔다
      if (!(plan[grade] || []).some(x => bare(x.subject) === k)) {
        (plan[grade] = plan[grade] || []).push({ subject: o.subject, area: o.area, category: o.category, credits: String(o.credits ?? '-') });
      }
      here.set(k, o); n.채운과목++;
      return o.subject;
    }).filter(Boolean);
    return { sem: g.sem, pick: g.pick, subjects: names };
  });
  const p = t.phases.find(x => x.grade === grade);
  if (!p || !groups.length) return 0;
  p.groups = groups; syncGroups(p);
  return (p.groups || []).length;
}

for (const [id, item] of Object.entries(input)) {
  const s = byId.get(id);
  if (!s) { skip.push(`${id} — 없는 학교`); continue; }
  const { doc } = s, tracks = doc.tracks.filter(t => t.curriculum === '2022');
  if (!doc.confidence || !tracks.length) { skip.push(`${doc.name} — 직접 정리했거나 2022 개정 과정이 없음`); continue; }
  let hit = 0;
  tracks.forEach(t => [2, 3].forEach(g => {
    const cr = (item.choiceCredits || {})[g], p = t.phases.find(x => x.grade === g);
    if (cr && p) { p.choiceCredits = cr; hit++; n.고를학점++; }
    if (!item[g]) return;
    if (!item[g].length) { if (p && p.groups) { delete p.groups; hit++; } return; }      // 빈 목록 = 잘못 읽은 묶음을 지운다
    const c = apply(doc, t, g, item[g], { add: (item.add || []).includes(g), strict: tracks.length > 1 });
    if (c) { hit++; n.묶음 += c; }
  }));
  if (hit && (item.rules || []).length) { tracks.forEach(t => { t.pickRules = item.rules; }); n.유의사항++; }
  if (!hit) { skip.push(`${doc.name} — 화면 과목과 맞는 묶음이 없음`); continue; }
  dropEmptyPhases(doc);
  if (doc.creditPlan && doc.creditPlan.note) doc.creditPlan.note = doc.creditPlan.note.replace(OLD_NOTE, NEW_NOTE);
  n.학교++; n.학년 += hit;
  if (WRITE) writeDoc(s.file, doc, s.raw);
}
n.채운과목 -= n.옮긴과목;
console.log(Object.entries(n).map(([k, v]) => `${k} ${v}`).join(' · ') + (WRITE ? ' 저장' : ' (미리보기 — 저장하려면 --write)'));
if (skip.length) console.log('건너뜀 ' + skip.length + '곳\n  ' + skip.join('\n  '));
