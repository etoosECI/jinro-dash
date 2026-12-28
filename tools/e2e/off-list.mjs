/* '권장 목록 밖 선택' 안내 검증
   편제 자료에 '대수' 같은 학교 지정 과목이 빠진 학교(예: 경기고)에서, 학생부로 확인된 이수 과목이
   '권장 목록 밖 선택'으로 불리지 않는지 본다. 목록에서 직접 고른 국어·수학·영어 수능 과목도 마찬가지다.
   진로와 무관한 과목을 고르면 안내가 그대로 떠야 한다.
   실행: (저장소 루트에서) python3 -m http.server 8899  →  node tools/e2e/off-list.mjs */
import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)('playwright');

const BASE = 'http://localhost:8899/';
const REC = `8. 교과학습발달상황
[2학년]
학기 교과 과목 학점수 원점수/과목평균 성취도(수강자수) 석차등급
1 수학 대수 4 90/64.0 A(305) 2
1 국어 문학 4 88/70.0 B(305) 3
1 영어 영어Ⅰ 4 91/71.0 A(305) 2
1 과학 생명과학 4 92/70.1 A(210) 2
세부능력 및 특기사항
(1학기)
대수: 지수함수와 로그함수를 이용해 약물의 반감기를 계산하고 그래프로 설명함.
문학: 현대 소설의 서술 방식을 비교하여 모둠에서 발표함.
영어Ⅰ: 의료 기사를 읽고 핵심 주장을 요약하여 발표함.
생명과학: 효소 활성 실험을 설계하고 결과를 그래프로 정리함.`;

let bad = 0;
const ok = (k, v, info) => { if (!v) bad++; console.log(String(k).padEnd(44, '.'), v ? '✅' : '❌ ' + (info || '')); };
const browser = await chromium.launch();
const errs = [];

async function start(entry, school, major, prog, rec) {
  const page = await browser.newPage({ viewport: { width: 1350, height: 1200 } });
  page.on('pageerror', e => errs.push(e.message));
  await page.goto(BASE, { waitUntil: 'networkidle' }); await page.waitForTimeout(500);
  await page.click(`#entrySeg button[data-entry="${entry}"]`);
  await page.check('#nameConsent'); await page.fill('#nameInput', '목록검사');
  await page.click('#toSchool'); await page.waitForTimeout(300);
  await page.fill('#schoolSearch', school); await page.waitForTimeout(500);
  await page.click('#acList button'); await page.waitForTimeout(800);
  if (rec) {
    await page.click('#toRecordFromSchool'); await page.waitForTimeout(300);
    await page.check('#cAgree'); await page.check('#cGuardian'); await page.click('#consentBtn'); await page.waitForTimeout(300);
    await page.fill('#recText', rec); await page.click('#analyzeBtn'); await page.waitForTimeout(1500);
  }
  await page.click('#steps button[data-step="major"]'); await page.waitForTimeout(300);
  await page.click(`#fields .field[data-id="${major}"]`); await page.waitForTimeout(500);
  await page.locator('#progGrid .progcard:not(.soon)', { hasText: prog }).first().click(); await page.waitForTimeout(500);
  await page.click('#toDesign'); await page.waitForTimeout(500);
  return page;
}
/* '권장 목록 밖 선택' 줄에 적힌 과목들 */
const offOf = async page => {
  const t = await page.locator('#redesignBox li', { hasText: '권장 목록 밖 선택' }).allInnerTexts();
  return t.length ? t[0].replace(/^.*?선택:\s*/s, '').split(' — ')[0].split(', ').map(x => x.trim()) : [];
};
const pick = async (page, name) => {
  await page.evaluate(n => {
    const b = [...document.querySelectorAll('#builder .opt')]
      .find(x => [...x.childNodes].some(c => c.textContent.trim() === n));
    if (!b) throw new Error('목록에 없음: ' + n);
    b.click();
  }, name);
  await page.waitForTimeout(300);
};

const byRecord = async entry => {
  const page = await start(entry, '경기고', 'eng', '의예', REC);
  const off = await offOf(page), group = await page.locator('#builder').innerText();
  ok(`${entry}학년 진입: 대수가 이수 과목으로 보임`, /학생부에서 확인된 이수 과목[\s\S]*대수/.test(group));
  ok(`${entry}학년 진입: 이수한 대수·문학·영어Ⅰ은 목록 밖 아님`, !off.some(x => ['대수', '문학', '영어Ⅰ'].includes(x)), off.join(', '));
  await page.click('#genDesign'); await page.waitForTimeout(600);
  const h = await page.locator('#designOut .redesign', { hasText: '권장 외 과목' }).allInnerTexts();
  ok(`${entry}학년 진입: 탐구 설계에서도 같음`, !/대수|문학|영어Ⅰ/.test(h.join(' ')), h.join(' '));
  await page.close();
};
const byPick = async () => {
  const page = await start('2', '명일여자', 'eng', '의예');
  for (const n of ['대수', '여행지리']) await pick(page, n);
  const off = await offOf(page);
  ok('목록에서 고른 대수는 목록 밖 아님', !off.includes('대수'), off.join(', '));
  ok('진로와 무관한 여행지리는 그대로 안내', off.includes('여행지리'), off.join(', ') || '안내 없음');
  await page.click('#genDesign'); await page.waitForTimeout(600);
  const h = (await page.locator('#designOut .redesign', { hasText: '권장 외 과목' }).allInnerTexts()).join(' ');
  ok('탐구 설계 안내도 여행지리만', /여행지리/.test(h) && !/대수/.test(h), h);
  await page.close();
};
await Promise.all([byRecord('2'), byRecord('3'), byPick()]);
ok('화면 오류 없음', !errs.length, errs.join(' | '));
await browser.close();
process.exit(bad ? 1 : 0);
