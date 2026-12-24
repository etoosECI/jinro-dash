/* 학생부 성적표 읽기 검증 — 가상 학생부(fixtures/record-pdf.mjs)를 PDF로 만들어 읽고 정답과 칸마다 맞춰 본다.
     ① 과목마다 선이 있는 표   ② 학기끼리만 선이 있는 표(정부24 발급본 모양)
     ③ PDF에서 복사해 붙여넣어 줄이 쪼개진 글   ④ 이수학점 합계로 빠진 과목 찾기
     ⑤ 세특 문장 속 숫자 보존·이름 가리기      ⑥ --scan 을 주면 그림으로 바꾼 PDF의 OCR (20초쯤 걸린다)
   실제 학생부 파일은 저장소에 넣지 않는다.
   실행: (저장소 루트에서) python3 -m http.server 8899  →  node tools/e2e/record-grades.mjs [--scan] */
import { createRequire } from 'module';
import { recordHtml, truth, compare } from './fixtures/record-pdf.mjs';

let chromium;
try { ({ chromium } = await import('playwright')); } catch (e) { ({ chromium } = createRequire('/opt/node-tools/')('playwright')); }
const browser = await chromium.launch();
const page = await browser.newPage();
let failed = 0;
const check = (name, ok, more) => { if (!ok) failed += 1; console.log(`${ok ? '통과' : '실패'}  ${name}${ok ? '' : '\n      ' + more}`); };

const pdfs = {};
for (const [k, opt] of [['ruled', {}], ['open', { noRowRules: true }]]) {
  await page.setContent(recordHtml('about:blank', opt));
  pdfs[k] = (await page.pdf({ preferCSSPageSize: true })).toString('base64');
}
await page.goto('http://localhost:8899/', { waitUntil: 'networkidle' });
await page.evaluate(() => {
  window.asFile = b64 => new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], 'record.pdf', { type: 'application/pdf' });
});

for (const [k, label] of [['ruled', '① 과목마다 선이 있는 표'], ['open', '② 학기끼리만 선이 있는 표']]) {
  const rows = await page.evaluate(async b => Record.parseGrades(await Record.readFile(window.asFile(b))), pdfs[k]);
  const c = compare(rows, truth);
  check(`${label} — ${c.cells}칸`, !c.bad.length, c.bad.join('\n      '));
}

const BROKEN = `[1학년]
학기 교과 과목 학점수
원점수/과목평균
성취도
1
국어 공통국어1 4 88/71.2 B
A(24.4) B(27.6) C(20.2)
D(14.7) E(13.1)
3 312
사회(역사/도덕
포함)
통합사회1 3 79/70.0 C
A(22.1) B(25.3) C(21.8)
D(13.8) E(17.0)
3 312
2
수학 공통수학2 4 7/55.2 E
A(10.0) B(13.6) C(16.5) D(17.8) E(42.1)
5 309
이수학점 합계 11`;
const broken = await page.evaluate(t => { const r = Record.parseGrades(t); return { rows: r, gaps: r.gaps }; }, BROKEN);
const pick = n => truth.find(r => r.subject === n);
const bc = compare(broken.rows, ['공통국어1', '통합사회1', '공통수학2'].map(pick));
check('③ 줄이 쪼개진 붙여넣기', !bc.bad.length && !broken.gaps.length, JSON.stringify([bc.bad, broken.gaps]));

const gaps = await page.evaluate(() => Record.parseGrades('[2학년]\n1 국어 문학 4 91/75.2(13.4) A(259) 2\n이수학점 합계 8').gaps);
check('④ 이수학점 합계가 다르면 알린다', gaps.length === 1 && gaps[0].want === 8 && gaps[0].got === 4, JSON.stringify(gaps));

const NOTE = `6. 교과학습발달상황
[1학년]
세부능력 및 특기사항
공통수학1: 참여자 312명 중 3/4이 답한 결과를 정리하고 농도를
1:2 비율로 바꾸어 다시 재고, 평균이
3.5점 오른 까닭을 설명함.
반 7 번호 19 이름 가나다 한빛고등학교 8/25 2026년 1월 2일
문서확인번호 : 1234-5678-1234-5678 (신청인 : 가나다)
과목 세 부 능 력 및 특 기 사 항
2학년 후배 12명에게 풀이를 알려 줌.`;
const note = await page.evaluate(t => Record.parseRecord(Record.mask(t), ['공통수학1']), NOTE);
const body = (note.setuk[0] || {}).text || '';
check('⑤ 세특 속 숫자 보존', note.setuk.length === 1 && ['312명', '3/4', '1:2', '3.5점', '2학년 후배', '12명'].every(x => body.includes(x)), JSON.stringify(note.setuk));
check('⑤ 쪽마다 찍힌 이름이 남지 않음', !JSON.stringify(note).includes('가나다'), JSON.stringify(note));

if (process.argv.includes('--scan')) {
  const got = await page.evaluate(async b => {
    await Record.readFile(window.asFile(b));                       // pdf.js 를 불러 둔다
    const add = src => new Promise(done => { const s = document.createElement('script'); s.src = src; s.onload = done; document.head.appendChild(s); });
    await add('assets/vendor/pdf/jspdf.umd.min.js');
    const doc = await pdfjsLib.getDocument({ data: await window.asFile(b).arrayBuffer() }).promise;
    const out = new jspdf.jsPDF({ unit: 'pt', format: 'a4' });
    for (let i = 1; i <= doc.numPages; i++) {
      const p = await doc.getPage(i), vp = p.getViewport({ scale: 200 / 72 }), cv = document.createElement('canvas');
      cv.width = vp.width; cv.height = vp.height;
      await p.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
      if (i > 1) out.addPage();
      out.addImage(cv.toDataURL('image/jpeg', 0.8), 'JPEG', 0, 0, 595.28, 841.89);
    }
    const f = new File([out.output('blob')], 'scan.pdf', { type: 'application/pdf' });
    return Record.parseGrades(await Record.ocrFile(f));
  }, pdfs.open);
  const c = compare(got, truth);
  /* 글자 인식은 완벽할 수 없다 — 과목은 모두 찾고, 틀린 칸은 2% 이하여야 한다 */
  check(`⑥ 스캔본 — ${c.cells}칸 중 ${c.wrong}칸 다름`, !c.missing && c.wrong <= c.cells * 0.02, c.bad.join('\n      '));
  if (c.bad.length) console.log('      ' + c.bad.join('\n      '));
}
await browser.close();
if (failed) { console.log(`${failed}건 실패`); process.exit(1); }
