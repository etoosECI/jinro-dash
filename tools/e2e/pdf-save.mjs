/* 리포트를 'PDF 파일'로 내려받는 길이 실제로 동작하는지 확인한다.

   확인하는 것
     ① [PDF 파일로 저장]을 누르면 인쇄 창을 거치지 않고 파일이 받아진다
     ② 파일 이름이 고교진로설계리포트_<이름>_<날짜>.pdf 이다
     ③ 쪽이 여러 장으로 제대로 나뉘고, 내용이 담겨 있다
     ④ 단추가 눌린 상태로 남지 않고 원래 글자로 돌아온다
     ⑤ 라이브러리는 '누른 뒤'에 불려 온다 (첫 화면에서는 안 읽는다)
     ⑥ 표지에 제목·학교·이름이 있고 화면에서는 보이지 않는다
        (인쇄 결과는 /tmp/pdfsave-e2e-print.pdf 로 남으니 첫 장을 눈으로 본다)
     ⑦ 표지 뒷면(둘째 쪽)만 비어 있다 — pdfinfo·pdftoppm(poppler) 필요

   준비: 저장소 루트에서  python3 -m http.server 8899
   실행: node tools/e2e/pdf-save.mjs
*/
import { chromium } from '/tmp/node_modules/playwright/index.mjs';
import fs from 'fs';
import { execFileSync } from 'child_process';

const BASE = 'http://localhost:8899/';
const OUT = '/tmp/pdfsave-e2e.pdf';
const L = (k, v) => console.log(String(k).padEnd(30, '.'), v);

const REC = `8. 교과학습발달상황
[1학년]
학기 교과 과목 단위수 원점수/과목평균 성취도(수강자수) 석차등급
1 국어 공통국어1 4 88/71.2 B(312) 4
1 수학 공통수학1 4 82/65.4 B(312) 4
1 영어 공통영어1 4 93/74.8 A(312) 3
1 사회 통합사회1 3 79/72.5 B(312) 4
1 과학 통합과학1 3 75/69.9 C(312) 5
2 국어 공통국어2 4 86/70.8 B(312) 4
2 수학 공통수학2 4 84/66.0 B(312) 4
2 영어 공통영어2 4 94/75.5 A(312) 3
2 과학 통합과학2 3 74/69.2 C(312) 5
[2학년]
1 수학 대수 4 90/64.0 A(305) 2
1 과학 화학 4 92/70.1 A(210) 2
1 사회 사회와 문화 4 83/70.2 B(150) 4
세부능력 및 특기사항
(1학기)
화학: 중화 적정 실험에서 종말점 차이를 측정하고 오차 원인을 조사함.
10. 행동특성 및 종합의견
1 모둠 활동에서 역할을 조율함.`;

const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const ctx = await browser.newContext({ viewport: { width: 1300, height: 1000 }, acceptDownloads: true });
const page = await ctx.newPage();
const errs = [];
const libs = [];
page.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('CONSOLE ' + m.text().slice(0, 140)); });
page.on('request', r => { if (/vendor\/pdf\//.test(r.url())) libs.push(r.url().split('/').pop().split('?')[0]); });

await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(600);
L('첫 화면에서 라이브러리', libs.length === 0 ? '안 읽음 ✅' : '❌ ' + libs.join(','));

await page.click('#entrySeg button[data-entry="3"]');
await page.check('#nameConsent'); await page.fill('#nameInput', '가나다');
await page.click('#addStudentBtn'); await page.waitForTimeout(500);
await page.click('#toSchool'); await page.waitForTimeout(400);
await page.fill('#schoolSearch', '경기고'); await page.waitForTimeout(500);
await page.click('#acList button'); await page.waitForTimeout(900);
await page.click('#toRecordFromSchool'); await page.waitForTimeout(300);
await page.check('#cAgree'); await page.check('#cGuardian'); await page.click('#consentBtn'); await page.waitForTimeout(300);
await page.fill('#recText', REC); await page.click('#analyzeBtn'); await page.waitForTimeout(2200);
await page.click('#toMajorFromRecord'); await page.waitForTimeout(400);
await page.click('#fields .field[data-id="eng"]'); await page.waitForTimeout(500);
await page.locator('#progGrid .progcard:not(.soon)', { hasText: '의예' }).first().click(); await page.waitForTimeout(400);
await page.click('#toDesign'); await page.waitForTimeout(800);
await page.click('#applyRec'); await page.waitForTimeout(900);
await page.click('[data-step="report"]'); await page.waitForTimeout(2500);

const front = page.locator('#report > .front');
L('화면에서 표지', await front.isVisible() ? '❌ 보임' : '숨김 ✅');
const ft = await front.evaluate(n => n.textContent);
L('표지 글', ['고교 진로 설계 리포트', '경기고등학교', '가나다'].every(t => ft.includes(t)) ? '✅' : '❌ ' + ft);
fs.writeFileSync(OUT.replace('.pdf', '-print.pdf'), await page.pdf({ preferCSSPageSize: true, printBackground: true }));

const label = (await page.locator('#pdfBtn').innerText()).trim();
L('단추', label);

/* 헤드리스에서는 download 이벤트의 suggestedFilename 이 'download' 로 오는 일이 있다.
   앱이 실제로 어떤 이름을 붙였는지는 <a download> 를 들여다봐야 확실하다. */
await page.evaluate(() => {
  window.__dl = [];
  const de = HTMLAnchorElement.prototype.dispatchEvent;
  HTMLAnchorElement.prototype.dispatchEvent = function (e) {
    if (this.download) window.__dl.push(this.download);
    return de.call(this, e);
  };
});

const t0 = Date.now();
const wait = page.waitForEvent('download', { timeout: 180000 });
await page.click('#pdfBtn');
const file = await wait;
await file.saveAs(OUT);
const secs = ((Date.now() - t0) / 1000).toFixed(1);

await page.waitForTimeout(800);
const name = (await page.evaluate(() => window.__dl))[0] || file.suggestedFilename();
L('파일 이름', /^고교진로설계리포트_.+_\d{4}-\d{2}-\d{2}\.pdf$/.test(name) ? name + ' ✅' : '❌ ' + name);
L('걸린 시간', secs + '초');

const buf = fs.readFileSync(OUT);
const size = buf.length;
const pages = (buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
L('파일 크기', (size / 1024 / 1024).toFixed(2) + 'MB ' + (size > 50000 ? '✅' : '❌ 너무 작음'));
L('쪽 수', pages + '쪽 ' + (pages >= 3 ? '✅' : '❌ 너무 적음'));
/* 표지 뒷면 — 둘째 쪽만 비어 있어야 한다 */
const blanks = f => {
  const n = +/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [f]).toString())[1], out = [];
  for (let i = 1; i <= n; i++) {
    const px = execFileSync('pdftoppm', ['-r', '20', '-gray', '-f', i, '-l', i, f], { maxBuffer: 1e8 });
    const body = px.subarray(px.indexOf('255\n') + 4);
    if (body.every(v => v > 250)) out.push(i);
  }
  return out.join(',');
};
for (const [k, f] of [['PDF 저장', OUT], ['인쇄', OUT.replace('.pdf', '-print.pdf')]]) {
  const b = blanks(f);
  L(k + ' 빈 쪽', b === '2' ? '표지 뒷면만 ✅' : '❌ ' + (b || '없음'));
}
L('PDF 서명', buf.slice(0, 5).toString() === '%PDF-' ? '✅' : '❌');

await page.waitForTimeout(800);
L('단추 복구', (await page.locator('#pdfBtn').innerText()).trim() === label ? '✅' : '❌');
L('단추 다시 눌림', await page.locator('#pdfBtn').isEnabled() ? '✅' : '❌ 잠긴 채');
L('누른 뒤 라이브러리', libs.sort().join(', ') || '❌ 안 읽음');
L('안내 배너', (await page.locator('#banners').innerText()).replace(/\s+/g, ' ').includes('PDF') ? '✅' : '(다른 안내가 덮음)');
L('콘솔 오류', errs.length ? [...new Set(errs)].slice(0, 3).join(' | ') : '0건');

await browser.close();
