/* 성취도별 분포비율 점검 (학생 이름·값은 모두 지어낸 보기)
   ① 해석 계산  ② 2022·2015 엑셀 양식의 칸과 작성 안내  ③ 내려받은 양식을 채워 올리면 분포비율이 살아 있는가
   ④ 화면 표에서 고치면 해석이 바뀌는가  ⑤ 잘못 적은 값을 알려 주는가  ⑥ 리포트에 실리는가  ⑦ STEP 2 과목 카드 막대
   실행: python3 -m http.server 8899  →  node tools/e2e/grade-dist.mjs */
import { chromium } from '/tmp/node_modules/playwright/index.mjs';
import fs from 'node:fs';
const BASE = process.env.BASE || 'http://localhost:8899/';
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const page = await browser.newPage({ viewport: { width: 1300, height: 1000 }, acceptDownloads: true });
const errs = []; let fail = 0;
page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
page.on('pageerror', e => errs.push(e.message));
page.on('dialog', d => d.accept());
const ok = (name, cond, extra) => { if (!cond) fail++; console.log((cond ? '✅ ' : '❌ ') + name + (extra ? ' — ' + extra : '')); };
fs.mkdirSync('/tmp/shots', { recursive: true });

await page.goto(BASE, { waitUntil: 'networkidle' });

/* ① 계산 */
const c = await page.evaluate(() => {
  const five = { A: 10, B: 20, C: 30, D: 20, E: 20 }, row = o => Object.assign({ area: '수학', subject: '공통수학1', mean: 60, achievement: 'A', dist: five, takers: 300 }, o);
  return {
    parse: Dist.parse('A(21.4) B(24.6)C(22.1) D(18.3) E(13.6)'), parse3: Dist.parse('A(48.3)B(30.2)C(21.5)'), none: Dist.parse('ㆍ'),
    b: Dist.position(row({ achievement: 'B' }), '2022'), br: Dist.position(row({ achievement: 'B', rank: 2 }), '2022'),
    bad: Dist.position(row({ rank: 5 }), '2022').conflict, rare: Dist.read(row({}), '2022').rare,
    common: Dist.read(row({ subject: '기하', dist: { A: 90, B: 8, C: 2 } }), '2015').common,
    sum: Dist.check(row({ dist: { A: 10, B: 20 } }), '2022').length, pe: Dist.check(row({ area: '체육', subject: '체육1', dist: null }), '2022').length,
    need22: Dist.check(row({ dist: null, rank: 2 }), '2022').length, gen15: Dist.check(row({ dist: null, rank: 2, stdev: 12 }), '2015').length,
    car15: Dist.check(row({ subject: '기하', dist: null }), '2015').length, peer: Dist.analyze([row({ rank: 2, credits: 4 }), row({ subject: '기하', dist: { A: 90, B: 8, C: 2 } })], '2015').items[1].peer,
    top: Dist.read(row({ dist: { A: 45, B: 25, C: 15, D: 10, E: 5 }, rank: 1 }), '2022').tone, few: Dist.read(row({ takers: 8 }), '2022').text, sem2: Dist.benchmark(row({ subject: '공통수학2' }), '2022').label };
});
ok('학생부 표기 읽기', c.parse.E === 13.6 && c.parse3.D === undefined && c.none === null);
ok('누적 위치', c.b.lo === 10 && c.b.hi === 30 && c.br.lo === 10 && c.br.hi === 30 && !c.br.byRank);
ok('등급과 어긋나면 알림', c.bad === true);
ok('전국 기준 비교', c.rare && c.common && c.sem2 === '1학기 짝 과목');
ok('같은 교과 비교·1등급·소인수', c.peer.rank === 2 && c.top === 'same' && c.few.includes('8명'));
ok('점검 대상 구분', c.sum === 1 && c.pe === 0 && c.need22 === 1 && c.gen15 === 0 && c.car15 === 1, JSON.stringify(c));

/* 성적 상자 열기 */
await page.click('#entrySeg button[data-entry="2"]');
await page.check('#nameConsent'); await page.fill('#nameInput', '점검용'); await page.click('#toSchool');
await page.waitForTimeout(300);
await page.fill('#schoolSearch', '유성여'); await page.waitForTimeout(500);
await page.click('#acList button'); await page.waitForTimeout(800);
ok('STEP 2 과목 카드에 분포 막대', await page.locator('#achBody .scard .ach-bar').count() > 3);
await page.locator('#achBody').screenshot({ path: '/tmp/shots/dist-school.png' });
await page.click('#toRecordFromSchool'); await page.waitForTimeout(300);
await page.check('#cAgree'); await page.check('#cGuardian'); await page.click('#consentBtn'); await page.waitForTimeout(300);
await page.fill('#recText', `8. 교과학습발달상황\n[1학년]\n1 국어 공통국어1 4 88/71.2 B(312) 2\n세부능력 및 특기사항\n공통국어1: 비문학 지문의 논증 구조를 도식화하여 정리하고 반론 가능성을 스스로 제기함.`);
await page.click('#analyzeBtn'); await page.waitForTimeout(1500);

/* ② 양식 */
const curr = async v => { await page.evaluate(x => document.querySelector(`#currSeg button[data-curr="${x}"]`).click(), v); await page.waitForTimeout(200); };
const sheet = rows => page.evaluate(async ({ rows, cur }) => {
  let blob; const o = URL.createObjectURL; URL.createObjectURL = b => (blob = b, o.call(URL, b));
  await Record.downloadGradeTemplate(rows, 'x.xlsx', cur); URL.createObjectURL = o;
  const wb = XLSX.read(await blob.arrayBuffer(), { type: 'array' });
  const back = await Record.readGradeFile(blob);
  return { names: wb.SheetNames, head: XLSX.utils.sheet_to_json(wb.Sheets['교과성적'], { header: 1 })[0], back };
}, rows);
const t22 = await sheet({ rows: [], cur: '2022' }), t15 = await sheet({ rows: [], cur: '2015' });
ok('2022 양식: 분포비율 5칸, 표준편차 없음', ['A', 'B', 'C', 'D', 'E'].every(k => t22.head.includes(`${k}비율(%)`)) && !t22.head.includes('표준편차'), t22.head.join(' '));
ok('2015 양식: 표준편차와 분포비율', t15.head.includes('표준편차') && t15.head.includes('A비율(%)') && t15.back[1].dist.C === 21.5 && t15.back[0].dist === null);
ok('작성 안내 시트', t22.names.includes('작성 안내'));
ok('양식 왕복', t22.back[0].dist.A === 21.4 && t22.back[0].dist.E === 13.6 && t22.back[0].takers === 312 && t22.back[0].rank === 2);

/* ③ 올리기 — 칸별, 백분율 서식, 한 칸에 통째로 */
const variants = await page.evaluate(async () => {
  const mk = async aoa => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '교과성적'); return (await Record.readGradeFile(new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })])))[0].dist; };
  return { pct: await mk([['과목', '성취도', 'A비율(%)', 'B비율(%)', 'C비율(%)'], ['기하', 'A', 0.483, 0.302, 0.215]]),
    txt: await mk([['과목', '성취도', 'A비율(%)', 'B비율(%)', 'C비율(%)'], ['기하', 'A', '48.3%', '30.2%', '21.5%']]),
    one: await mk([['과목', '성취도', '성취도별 분포비율'], ['기하', 'A', 'A(48.3)B(30.2)C(21.5)']]),
    old: await mk([['과목', '성취도', '석차등급'], ['기하', 'A', 2]]) };
});
ok('백분율 서식·% 글자·한 칸 표기·옛 양식', ['pct', 'txt', 'one'].every(k => variants[k].A === 48.3 && variants[k].C === 21.5) && variants.old === null, JSON.stringify(variants));

const rows = [
  { grade: 1, semester: 1, area: '국어', subject: '공통국어1', credits: 4, rawScore: 93, mean: 71.2, achievement: 'A', dist: { A: 12.1, B: 24.6, C: 28.1, D: 20.3, E: 14.9 }, takers: 312, rank: 1 },
  { grade: 1, semester: 1, area: '수학', subject: '공통수학1', credits: 4, rawScore: 84, mean: 58.4, achievement: 'B', dist: { A: 9.2, B: 14.8, C: 18.5, D: 24.4, E: 33.1 }, takers: 312, rank: 2 },
  { grade: 1, semester: 1, area: '영어', subject: '공통영어1', credits: 4, rawScore: 91, mean: 82, achievement: 'A', dist: { A: 42.3, B: 25.1, C: 14.6, D: 9, E: 9 }, takers: 312, rank: 3 },
  { grade: 1, semester: 1, area: '과학', subject: '통합과학1', credits: 4, rawScore: 71, mean: 73, achievement: 'C', dist: { A: 28, B: 27, C: 20, D: 15, E: 10 }, takers: 312, rank: 3 },
  { grade: 1, semester: 1, area: '사회', subject: '통합사회1', credits: 4, rawScore: 82, mean: 73, achievement: 'B', dist: { A: 22, B: 27, C: 20, D: 15, E: 26 }, takers: 312, rank: 2 },
  { grade: 1, semester: 1, area: '체육', subject: '체육1', credits: 2, achievement: 'A' },
];
const file = await page.evaluate(async rows => { let blob; const o = URL.createObjectURL; URL.createObjectURL = b => (blob = b, o.call(URL, b));
  await Record.downloadGradeTemplate(rows, 'x.xlsx', '2022'); URL.createObjectURL = o; return [...new Uint8Array(await blob.arrayBuffer())]; }, rows);
await curr('2022');
await page.setInputFiles('#gradeFile', { name: '성적.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(file) });
await page.waitForTimeout(500);
const panel = () => page.innerText('#distPanel');
let p = await panel();
ok('해석 표', await page.locator('#distPanel .distT:not(.univT) tbody tr').count() === 5 && p.includes('A를 받은 학생이 적은 과목의 A') && p.includes('추가 근거 필요') && p.includes('똑같이 최고점'));
ok('표준편차 칸 숨김(2022)', !(await page.innerText('#gradeBox .ach-table >> nth=0')).includes('표준편차'));
ok('합이 100이 아니면 알림', /통합사회1: 분포비율의 합이 110%/.test(p));
await page.locator('#gradeBox').screenshot({ path: '/tmp/shots/dist-grade.png' });

/* ④ 화면에서 고치기 */
const e = page.locator('#gradeBox tr[data-gi="4"] [data-gk="dist.E"]');
await e.fill('16'); await e.blur(); await page.waitForTimeout(150);
ok('고치면 바로 다시 해석', !(await panel()).includes('110%'));
await page.click('#gradeSave');
await curr('2015');
ok('2015로 바꾸면 표준편차 칸이 보임', (await page.innerText('#gradeBox .ach-table >> nth=0')).includes('표준편차'));
await curr('2022');

/* ⑥ 리포트 */
await page.evaluate(() => document.querySelector('#steps button[data-step=report]').click()); await page.waitForTimeout(500);
const rep = await page.innerText('.report');
ok('리포트에 해석', rep.includes('성취도별 분포비율 해석') && /앞세울 과목 공통국어1, 공통수학1/.test(rep) && rep.includes('보완할 과목') && rep.includes('근거를 더할 과목 공통영어1'));
const repU = await page.locator('#report .univT').innerText();     // 서류평가 기준 대조 표에도 대학 이름이 나오므로 이 표만 본다
ok('리포트에 대학별 방식(2028)', /서강대[\s\S]*고려대|고려대[\s\S]*서강대/.test(repU) && !repU.includes('서울시립대') && rep.includes('추정한 구분'));
await page.locator('.report table.univT').screenshot({ path: '/tmp/shots/dist-univ.png' });
await page.addStyleTag({ content: '#banners,.banner{display:none!important}' });
await page.locator('.report table.distT').first().screenshot({ path: '/tmp/shots/dist-report.png' });

/* ⑤ 저장본 이어하기 */
const saved = await page.evaluate(() => JSON.stringify(localStorage).includes('dist'));
ok('저장에 분포비율 포함', saved);
await page.evaluate(() => document.querySelector('#steps button[data-step=record]').click());
await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(200);
ok('휴대폰 폭에서 넘치지 않음', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
ok('콘솔 오류 없음', !errs.length, errs.slice(0, 3).join(' | '));
await browser.close(); process.exit(fail ? 1 : 0);
