/* 고급·심화 과목 추천 점검
   ① 편제에 고급 과목이 없는 일반고 → 공동교육과정 추천·시도 누리집  ② 담기·빼기가 설계와 리포트에 반영
   ③ 편제에 있는 학교 → 학교 과목으로 담기  ④ 3학년 편제 미확보 학교는 '미개설'이라 하지 않음  ⑤ 35개 학과 모두 추천이 나옴
   실행: python3 -m http.server 8899  →  node tools/e2e/advanced.mjs */
import { chromium } from '/tmp/node_modules/playwright/index.mjs';
import fs from 'node:fs';
const BASE = process.env.BASE || 'http://localhost:8899/';
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const page = await browser.newPage({ viewport: { width: 1300, height: 1000 } });
const errs = []; let fail = 0;
page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
page.on('pageerror', e => errs.push(e.message));
const ok = (name, cond, extra) => { if (!cond) fail++; console.log((cond ? '✅ ' : '❌ ') + name + (extra ? ' — ' + extra : '')); };
fs.mkdirSync('/tmp/shots', { recursive: true });

const norm = x => x.replace(/\s/g, '');
const all = JSON.parse(fs.readFileSync('data/regions.json', 'utf8')).sido.flatMap(s => s.sigungu.flatMap(g => g.schools.map(x => ({ ...x, sido: s.name }))));
const info = s => { const d = JSON.parse(fs.readFileSync('data/' + s.path, 'utf8')); const t = d.tracks[0] || {};
  const o = (t.phases || []).flatMap(p => (p.options || []).map(x => ({ g: p.grade, n: norm(x.subject) })));
  return { is22: t.curriculum === '2022', g3: o.some(x => x.g === 3 || x.g == null), phys: o.find(x => x.n === '고급물리학'), any: o.some(x => /고급/.test(x.n)), ran: ((d.subjectAchievement || {}).rows || []).some(r => /고급/.test(r.subject)) }; };
const pool = all.filter(s => s.type === '일반고').map(s => ({ s, i: info(s) })).filter(x => x.i.is22);
const none = pool.find(x => x.i.g3 && !x.i.any && !x.i.ran).s, has = pool.find(x => x.i.phys && x.i.phys.g === 3).s, noG3 = pool.find(x => !x.i.g3 && !x.i.any && !x.i.ran).s;

await page.goto(BASE, { waitUntil: 'networkidle' });
await page.check('#nameConsent'); await page.fill('#nameInput', '점검용'); await page.click('#toSchool');
const open = async p => { await page.evaluate(q => { const R = document.querySelector('#schoolSel'); const o = new Option('x', q); R.add(o); R.value = q; R.onchange(); }, p); await page.waitForTimeout(250); };
const step = async n => { await page.evaluate(x => document.querySelector(`#steps button[data-step=${x}]`).click(), n); await page.waitForTimeout(150); };
const card = n => page.locator('.advcard', { has: page.locator('.advtop b', { hasText: new RegExp(`^${n}$`) }) });

await open(none.path);
ok('학점 표시', await page.locator('#currGrid .pill[data-cr]').count() > 0, none.name);
ok('고급 과목 없는 학교 안내', (await page.innerText('#proSubj')).includes('공동교육과정·온라인학교로 들을 수 있습니다') && await page.locator('#proSubj a').count() > 0);
await page.screenshot({ path: '/tmp/shots/adv-school.png', fullPage: true });
await page.click('#toMajor');
await page.locator('#fields .field').first().click(); await page.waitForTimeout(200);
const progs = page.locator('#progGrid > *', { hasText: '기계공학과' }); await progs.first().click(); await page.waitForTimeout(300);
await step('design');
ok('공동교육과정 추천', (await card('고급 물리학').innerText()).includes('공동교육과정 추천'));
ok('시·도 누리집', await page.locator('.advguide a').count() > 0, await page.locator('.advguide a').first().innerText());
await card('고급 물리학').locator('button').click(); await page.waitForTimeout(150);
ok('담기', (await page.innerText('#selList')).includes('고급 물리학') && (await page.innerText('#builder')).includes('직접 추가한 과목'));
ok('추천 과목을 권장 밖으로 부르지 않음', !(await page.locator('#redesignBox').innerText()).includes('고급 물리학'));
await page.click('#genDesign'); await page.waitForTimeout(200);
ok('담은 과목에 탐구 주제 배정', (await page.innerText('#designOut')).includes('고급 물리학 —'));
await page.screenshot({ path: '/tmp/shots/adv-design.png', fullPage: true });
await step('report'); 
const rep = await page.innerText('.report');
ok('리포트에 이수 계획', rep.includes('고급·심화 과목 이수 계획') && /고급 물리학[\s\S]{0,60}공동교육과정 추천[\s\S]{0,10}담음/.test(rep));
await page.locator('.report').screenshot({ path: '/tmp/shots/adv-report.png' });
await step('design'); await card('고급 물리학').locator('button').click(); await page.waitForTimeout(150);
ok('빼기', !(await page.innerText('#selList')).includes('고급 물리학'));

await step('school'); await open(has.path); await step('design');
ok('학교에 있는 과목은 학교에서', (await card('고급 물리학').innerText()).includes('우리 학교 편제'), has.name);
if ((await card('고급 물리학').locator('button').innerText()) === '설계에서 빼기') await card('고급 물리학').locator('button').click();
await card('고급 물리학').locator('button').click(); await page.waitForTimeout(150);
ok('학교 과목은 직접 추가로 넣지 않음', (await page.innerText('#selList')).includes('고급 물리학') && !(await page.innerText('#builder')).includes('직접 추가한 과목'));
await step('school'); await open(noG3.path); await step('design');
ok('3학년 편제 미확보 학교는 확인 필요로 표시', (await card('고급 물리학').innerText()).includes('확인 필요'), noG3.name);

await step('major'); await page.click('#fields .field[data-id="nat"]'); await page.waitForTimeout(200);
await page.locator('#progGrid > *', { hasText: '수학과' }).first().click(); await page.waitForTimeout(300); await step('design');
for (const [n, t] of [['고급 대수', '웹페이지 순위'], ['이산 수학', '재귀 알고리즘'], ['고급 미적분', '사인 값'], ['고급 기하', '작도']]) {
  const c = await card(n).innerText();
  ok(`${n} — 배우는 내용과 수학과 탐구 예`, c.includes('이 진로의 탐구 예') && c.includes(t) && await card(n).locator('.advunits li').count() >= 3);
  if ((await card(n).locator('button').innerText()) !== '설계에서 빼기') await card(n).locator('button').click();
}
await page.click('#genDesign'); await page.waitForTimeout(200);
const des = await page.innerText('#designOut');
ok('네 과목 모두 전용 주제 배정', ['고급 대수', '이산 수학', '고급 미적분', '고급 기하'].every(n => des.includes(`${n} —`)) && ['12고대', '12이수', '12고미', '12고기'].every(x => des.includes(x)));
await page.screenshot({ path: '/tmp/shots/adv-math.png', fullPage: true });
await step('report'); const rep2 = await page.innerText('.report');
ok('리포트에 네 과목 탐구 설계', ['12고대', '12이수', '12고미', '12고기'].every(x => rep2.includes(x)));
for (const [prog, subs] of [['천문우주학과', [['고급 물리학', '분해능', '12고물'], ['고급 지구과학', '성단', '12고지']]], ['생명과학과', [['고급 생명과학', '플라스미드', '12고생'], ['고급 화학', '해양 산성화', '12고화']]]]) {
  await step('major'); await page.locator('#progGrid > *', { hasText: prog }).first().click(); await page.waitForTimeout(300); await step('design');
  for (const [n, t] of subs) {
    const c = await card(n).innerText();
    ok(`${prog} ${n}`, c.includes(t) && await card(n).locator('.advunits li').count() >= 3);
    if ((await card(n).locator('button').innerText()) !== '설계에서 빼기') await card(n).locator('button').click();
  }
  await page.click('#genDesign'); await page.waitForTimeout(200);
  const o = await page.innerText('#designOut');
  ok(`${prog} 전용 주제 배정`, subs.every(([n, , c]) => o.includes(`${n} —`) && o.includes(c)));
}
const loose = await page.evaluate(() => { const D = Advanced.data, out = [];
  Object.entries(D.programs).forEach(([id, l]) => l.forEach(n => { const s = Advanced.find(n); if (!s.topics) return;
    if (!Advanced.topicsFor(n, id)[0].fit.includes(id)) out.push(id + ':' + n); })); return out; });
console.log('ℹ️ 학과 전용으로 지정한 주제가 없는 조합: ' + (loose.join(', ') || '없음'));
const miss = await page.evaluate(async () => {
  const idx = await (await fetch('data/programs/index.json')).json(); return idx.programs.filter(p => Advanced.recommend(p.programId).length < 3).map(p => p.name); });
ok('모든 학과에 추천 3과목 이상', !miss.length, miss.join(', '));
await step('design');   // 리포트는 A4 폭 표라 휴대폰에서 원래 옆으로 넘친다
await page.setViewportSize({ width: 390, height: 844 });
ok('휴대폰 폭에서 넘치지 않음', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
ok('콘솔 오류 없음', !errs.length, errs.slice(0, 3).join(' | '));
await browser.close(); process.exit(fail ? 1 : 0);
