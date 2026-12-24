/* 학교 자료·검색 점검
   ① 줄임말·지역 검색  ② 여러 학교를 열어 편제·성적·비교표가 그려지는지
   ③ 3학년 편제가 없는 학교 안내  ④ 합쳐진 학교의 옛 주소  ⑤ 다른 교육과정 과목이 섞이지 않는지
   실행: python3 -m http.server 8899  →  node tools/e2e/school-data.mjs */
import { chromium } from '/tmp/node_modules/playwright/index.mjs';
import fs from 'node:fs';
const BASE = process.env.BASE || 'http://localhost:8899/';
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const page = await browser.newPage({ viewport: { width: 1300, height: 1000 } });
const errs = []; let fail = 0;
page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
page.on('pageerror', e => errs.push(e.message));
const ok = (name, cond, extra) => { if (!cond) fail++; console.log((cond ? '✅ ' : '❌ ') + name + (extra ? ' — ' + extra : '')); };

await page.goto(BASE, { waitUntil: 'networkidle' });
await page.check('#nameConsent'); await page.fill('#nameInput', '점검용'); await page.click('#toSchool');
const search = async q => { await page.fill('#schoolSearch', q); await page.waitForTimeout(220); return page.locator('#acList button').allInnerTexts(); };
for (const [q, want] of [['경기여고', '경기여자고등학교'], ['중대부고', '중앙대학교사범대학부속고등학교'], ['단대부고', '단국대사대부고'], ['외대부고', '용인한국외국어대학교부설고등학교'],
  ['휘문고', '휘문고등학교'], ['숙명여고', '숙명여자고등학교'], ['영동고', '영동고등학교'], ['천안 북일고', '북일고등학교'], ['장성고', '장성고등학교'], ['서초구 청담고', '청담고등학교']]) {
  const r = await search(q); ok(`검색 "${q}"`, r[0] && r[0].includes(want), r.slice(0, 3).map(x => x.replace(/\s+/g, ' ')).join(' | '));
}
ok('검색 결과가 많을 때 안내', (await search('여자고')).some(x => /외 \d+곳/.test(x)));
ok('없는 학교', (await search('가나다라고')).some(x => x.includes('일치하는 학교가 없습니다')));

const regions = JSON.parse(fs.readFileSync('data/regions.json', 'utf8'));
const all = regions.sido.flatMap(s => s.sigungu.flatMap(g => g.schools));
/* 모든 시·도에서 고르게 뽑아 연다 */
const pick = regions.sido.flatMap(s => { const l = s.sigungu.flatMap(g => g.schools); return [0, .35, .7].map(f => l[Math.floor(l.length * f)]); });
const open = async p => { await page.evaluate(q => {
  const R = document.querySelector('#schoolSel'); const o = new Option('x', q); R.add(o); R.value = q; R.onchange(); }, p); await page.waitForTimeout(90); };
let drawn = 0;
for (const s of pick) {
  await open(s.path);
  const r = await page.evaluate(() => ({ t: document.querySelector('#hSchool').textContent, n: document.querySelectorAll('#currGrid .pill').length, c: document.querySelectorAll('#achBody .scard').length }));
  if (r.t.includes(s.name) && r.n > 0 && (!s.hasAchievement || r.c > 0)) drawn++; else console.log('   그려지지 않음:', s.name, JSON.stringify(r));
}
ok('학교 화면', drawn === pick.length, `${drawn}/${pick.length}교`);

const est = all.find(s => s.name === '덕암고등학교');          // 학교가 공시한 첨부에 편제표가 없는 곳
await open(est.path);
ok('3학년 편제 미확보 안내', (await page.innerText('#currGrid')).includes('아직 확보하지 못했습니다'));
ok('1학기만 센 과목 수는 판정하지 않음', (await page.innerText('#compareBoard')).includes('1학기만'));
const [from, to] = Object.entries(regions.redirects)[0];
await open(from);
ok('합쳐진 학교의 옛 주소', (await page.innerText('#hSchool')).includes(all.find(s => s.path === to).name));
await open(all.find(s => s.name === '부산강서고등학교').path);
const chips = await page.locator('#currGrid .pill').allInnerTexts();
ok('2022 과정에 2015 과목이 없음', !chips.some(x => ['수학Ⅰ', '물리학Ⅰ', '사회·문화', '언어와 매체'].includes(x)) && chips.includes('대수'), `${chips.length}과목`);
await page.screenshot({ path: '/tmp/shots/sd-gangseo.png', fullPage: true });
/* 학과마다 편제표가 다른 학교 — 단추를 누르면 과목과 학점배당표가 함께 바뀐다 */
await open(all.find(s => s.name === '인천외국어고등학교').path);
const seg = page.locator('#trackSeg button'), labels = await seg.allInnerTexts();
ok('인천외고 학과별 과정', ['국제과', '영·스페인어과', '영·일본어과', '영·중국어과'].every((x, i) => (labels[i] || '').startsWith(x)), labels.join(' | '));
const dept = [];
for (let i = 0; i < 4; i++) { await seg.nth(i).click(); dept.push([await page.innerText('#currGrid'), await page.innerText('#creditPlan')]); }
ok('학과를 바꾸면 과목이 바뀜', dept[0].every(t => t.includes('국제법')) && dept[1].every(t => t.includes('스페인어권 문화') && !t.includes('국제법'))
  && dept[2].every(t => t.includes('일본어 독해와 작문Ⅱ')) && dept[3].every(t => t.includes('중국어 독해와 작문Ⅱ') && !t.includes('일본어 독해')));
/* 선택 묶음(택N) — 편제표에 적힌 수만큼만 고르게 되어 있는지 */
ok('묶음이 없는 학교 안내', await (async () => { await open(est.path); return (await page.innerText('#pickGuide')).includes('확인하지 못했습니다'); })());
await open(all.find(s => s.name === '동작고등학교').path);
ok('편제표에 적힌 학교 규칙', (await page.innerText('#pickGuide')).includes('예술 교과에서 2과목 이상'));
await open(all.find(s => s.path.includes('93054274')).path);
ok('고를 학점만 적힌 학교 (부산 양식)', (await page.innerText('#pickGuide')).includes('1학기 22학점 · 2학기 22학점'));
await open(all.find(s => s.name === '브니엘예술고등학교').path);
ok('묶음을 일부만 읽은 학교는 그렇게 알림', (await page.innerText('#pickGuide')).includes('읽지 못한 묶음이 더 있을 수 있으니'));
await open(all.find(s => s.name === '남성고등학교').path);
const ns = await page.innerText('#pickGuide'), nsGrid = await page.innerText('#currGrid');
ok('남성고 선택 과목 수 (선택과목수 열)', /2학년 1학기 5과목 · 2학기 5과목/.test(ns) && nsGrid.includes('1학기 2과목 선택'), ns.split('\n').slice(0, 2).join(' / '));
await open(all.find(s => s.name === '인천연송고등학교').path);
const ys = await page.innerText('#pickGuide'), ysGrid = await page.innerText('#currGrid');
ok('인천연송고 선택 과목 수 (택N 칸)', /2학년 1학기 5과목 · 2학기 5과목/.test(ys) && /3학년 1학기 6과목 · 2학기 6과목/.test(ys) && ysGrid.includes('1학기 3과목 선택'), ys.split('\n').slice(0, 2).join(' / '));
await page.locator('#schoolBody').screenshot({ path: '/tmp/shots/sd-pick.png' });
await open(all.find(s => s.name === '인천외국어고등학교').path);
await seg.nth(3).click();
await page.evaluate(() => document.querySelector('#currSeg [data-curr="2022"]').click());
ok('교육과정 단추를 눌러도 학과 유지', (await page.locator('#trackSeg button.on').innerText()).startsWith('영·중국어과'));
ok('과정 단추가 화면 밖으로 나가지 않음', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
await page.screenshot({ path: '/tmp/shots/sd-incheonfl.png', fullPage: true });
/* 무학년제 학교 — 개설 과목을 모아 2·3학년 선택 과목으로 보여 준다 */
await open(all.find(s => s.name === '민족사관고등학교').path);
const kmla = await page.innerText('#currGrid');
ok('민족사관고 선택 가능한 과목', ['역학과 에너지', 'AP 통계학Ⅰ', '이산 수학', '무학년제'].every(x => kmla.includes(x)) && !kmla.includes('아직 확보하지 못했습니다'));
await page.screenshot({ path: '/tmp/shots/sd-kmla.png', fullPage: true });
await open(est.path); await page.screenshot({ path: '/tmp/shots/sd-deogam.png', fullPage: true });
ok('콘솔 오류 없음', !errs.length, errs.slice(0, 3).join(' / '));
await browser.close();
process.exit(fail ? 1 : 0);
