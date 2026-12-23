/* ===========================================================
   repair.mjs — 이미 수록된 학교 자료를 lib.mjs 규칙으로 다듬는다
     · 한 칸에 붙어 있는 과목 나누기, 과목명 표기 통일
     · 2015·2022 개정 과목이 한 과정에 섞인 학교 나누기
     · 편제표에서 읽지 못한 과목을 성적 공시 과목으로 채우기
     · '2·3학년 운영 과목 수'를 참조군과 같은 정의로 다시 세기
   사용법:  node tools/schools/repair.mjs           (바뀔 내용만 보여 준다)
            node tools/schools/repair.mjs --write   (파일에 저장)
   =========================================================== */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAll, buildVocab, repairDoc, writeDoc } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const WRITE = process.argv.includes('--write');
const { schools } = loadAll(ROOT);
const LABEL = { names: '과목명 정리', mixed: '섞인 교육과정 분리', plan: '학점배당표 분리', filled: '빠진 과목 보완', newTrack: '2022 개정 과정 새로 만듦', metric: '운영 과목 수 다시 셈' };
const sum = {}; let changed = 0;
/* 과목명이 정리되면 과목 사전도 또렷해지므로, 더 바뀌는 것이 없을 때까지 되풀이한다 */
for (let pass = 0, again = true; again && pass < 6; pass++) {
  const vocab = buildVocab(schools); again = false;
  schools.forEach(s => {
    const st = repairDoc(s.doc, vocab);
    Object.keys(LABEL).forEach(k => { if (st[k]) { again = true; sum[k] = sum[k] || [new Set(), 0]; sum[k][0].add(s.entry.schoolId); sum[k][1] += st[k]; } });
  });
}
schools.forEach(s => {
  if (JSON.stringify(s.doc) === JSON.stringify(JSON.parse(s.raw))) return;
  changed++;
  if (WRITE) writeDoc(s.file, s.doc, s.raw);
});
console.log(`학교 ${schools.length}곳 중 ${changed}곳 ${WRITE ? '고침' : '고칠 예정 (저장하려면 --write)'}`);
Object.entries(sum).forEach(([k, [n, c]]) => console.log(`  ${LABEL[k]}: ${n.size}교 · ${c}건`));
