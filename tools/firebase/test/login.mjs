/* 로그인 화면 점검 (에뮬레이터 + 실제 브라우저). 실제 서버에는 닿지 않는다.
   준비: 에뮬레이터(auth, firestore)를 켜고 upload.mjs 로 자료와 관리자 boss@example.com 을 올린 뒤
         emulator 설정을 넣은 배포본(dist)을 8930 에서 연다. 자세한 순서는 tools/firebase/README.md */
import { chromium } from '/tmp/node_modules/playwright/index.mjs';
const BASE = 'http://127.0.0.1:8930/', SHOT = process.env.SHOT;
const T = 10000;
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
let bad = 0;
const ok = (label, cond, extra) => { if (!cond) bad++; console.log((cond ? '✅ ' : '❌ ') + label + (cond || extra === undefined ? '' : ' — ' + JSON.stringify(extra))); };
const errs = [];
async function open(ctx) {
  const p = await ctx.newPage(); p.setDefaultTimeout(T);
  p.on('pageerror', e => errs.push(e.message));
  p.on('request', r => { if (/\/data\/.*\.json/.test(r.url()) && r.url().startsWith(BASE)) errs.push('정적 자료 요청 ' + r.url()); });
  await p.goto(BASE); await p.waitForSelector('#authId'); return p;
}
const newCtx = () => browser.newContext({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 2 });
async function login(p, o) {
  await p.fill('#authId', o.id || 'gongyong'); await p.fill('#authPw', o.pw);
  if (o.name) { await p.fill('#authName', o.name); await p.selectOption('#authGrade', o.grade); if (o.school) await p.fill('#authSchool', o.school); }
  await p.check('#authAgree'); await p.click('#authGate button[type=submit]');
}
/* 자료를 다 읽은 뒤 ① 단계가 켜지면 준비가 끝난 것이다 */
const started = p => p.waitForSelector('#steps button.on');
async function toSchool(p) {
  await started(p); await p.click('#entrySeg [data-entry="2"]'); await p.check('#nameConsent'); await p.fill('#nameInput', '상담학생'); await p.click('#toSchool');
}
const inside = p => p.waitForSelector('.wrap', { state: 'visible', timeout: 15000 }).then(() => true, () => false);
const msg = async (p, re) => { await p.waitForFunction(r => new RegExp(r).test(document.querySelector('#authMsg')?.textContent || ''), re.source, { timeout: 10000 }).catch(() => {}); return p.textContent('#authMsg'); };
const shot = (p, n, o) => SHOT && p.screenshot({ path: `${SHOT}/${n}.png`, ...o });

/* 관리자 */
const boss = await newCtx();
/* 구글 로그인 창은 apis.google.com 이 있어야 떠서 여기서는 시험하지 않는다.
   창을 통과한 뒤의 상태를 에뮬레이터용 구글 신분으로 만들어, 그다음 관리자 확인만 본다. */
let googleMail = '';
await boss.route(/firebase-auth\.js$/, r => r.fulfill({ contentType: 'text/javascript', body: `
  export * from './firebase-auth.js?real';
  import { GoogleAuthProvider, signInWithCredential } from './firebase-auth.js?real';
  export const signInWithPopup = async auth => signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify(await window.testGoogle())));` }));
await boss.exposeFunction('testGoogle', () => ({ sub: googleMail, email: googleMail, email_verified: true }));
const adm = await open(boss);
async function google(email) { googleMail = email; await adm.click('text=관리자 로그인'); }
await google('other@example.com');
await adm.waitForSelector('.auth-notice');
ok('등록 안 된 구글 계정은 막힘', /등록되지 않은/.test(await adm.textContent('.auth-notice')) && !(await adm.isVisible('.wrap')));
await google('boss@example.com');
ok('관리자로 들어감', await inside(adm));
await adm.click('text=아이디·사용자 관리');
await adm.fill('#accId', 'gongyong'); await adm.fill('#accPw', 'short'); await adm.click('text=아이디 만들기');
ok('짧은 비밀번호 거절', /8자/.test(await adm.textContent('#authAdmin .auth-msg')));
await adm.fill('#accPw', 'first-pass-1'); await adm.fill('#accMemo', '공용'); await adm.click('text=아이디 만들기');
await adm.waitForSelector('tr[data-account=gongyong]');

/* 이용자 */
const c1 = await newCtx(), s1 = await open(c1);
ok('로그인 전에는 화면이 가려짐', !(await s1.isVisible('.wrap')));
await shot(s1, '1-login', { fullPage: true });
await login(s1, { pw: 'wrong-pass-1', name: '김가상', grade: '고1', school: '경기고등학교' });
ok('틀린 비밀번호 막힘', /맞지 않습니다/.test(await msg(s1, /맞지 않습니다/)) && !(await s1.isVisible('.wrap')));
await login(s1, { pw: 'first-pass-1' });
ok('맞는 비밀번호로 들어감', await inside(s1));
ok('이용자에게는 관리 단추 없음', !(await s1.isVisible('text=아이디·사용자 관리')));
ok('시·도 목록이 채워짐', await s1.waitForFunction(() => document.querySelectorAll('#sidoSel option').length > 10).then(() => true, () => false));
await toSchool(s1); await s1.fill('#schoolSearch', '경기고'); await s1.click('#acList button');
ok('학교 자료가 열림', await s1.waitForSelector('.curr-col', { timeout: 8000 }).then(() => true, () => false));
await shot(s1, '2-inside');
await s1.reload(); ok('새로고침해도 유지', await inside(s1));
await toSchool(s1); await s1.fill('#schoolSearch', '경기고'); await s1.click('#acList button'); await s1.waitForSelector('.curr-col');

const s2 = await open(await newCtx());
await login(s2, { pw: 'first-pass-1', name: '박선생', grade: '학생 아님' });
ok('학생 아님은 학교 없이 들어감', await inside(s2));

/* 목록과 비밀번호 바꾸기 */
await adm.click('#authAdmin .mclose'); await adm.click('text=아이디·사용자 관리');
await adm.waitForSelector('tr[data-person=김가상]');
ok('관리자가 이름·학교·학년 확인', /김가상.*경기고등학교.*고1/.test(await adm.textContent('tr[data-person=김가상]')));
await shot(adm, '3-admin');
await adm.fill('tr[data-account=gongyong] input', 'second-pass-2'); await adm.click('tr[data-account=gongyong] >> text=비밀번호 바꾸기');
await adm.waitForFunction(() => /바꿨습니다/.test(document.querySelector('#authAdmin .auth-msg').textContent));
await s1.fill('#schoolSearch', '강서고'); await s1.click('#acList button');
ok('쓰던 사람이 바로 막힘', await s1.waitForSelector('.auth-notice', { timeout: 10000 }).then(() => true, () => false) && !(await s1.isVisible('.wrap')));
await shot(s1, '4-changed', { fullPage: true });
ok('이름은 다시 채워져 있음', await s1.inputValue('#authName') === '김가상');
await login(s1, { pw: 'first-pass-1' });
ok('옛 비밀번호 막힘', /맞지 않습니다/.test(await msg(s1, /맞지 않습니다/)));
await login(s1, { pw: 'second-pass-2' });
ok('새 비밀번호로 이어서 사용', await inside(s1) && await s1.waitForFunction(() => /강서/.test(document.querySelector('#hSchool').textContent), null, { timeout: 8000 }).then(() => true, () => false), await s1.textContent('#hSchool'));
await s2.evaluate(() => { const t = Date.now; Date.now = () => t() + 6 * 60 * 1000; document.dispatchEvent(new Event('visibilitychange')); });
ok('아무것도 누르지 않아도 다시 확인할 때 막힘', await s2.waitForSelector('.auth-notice').then(() => true, () => false) && !(await s2.isVisible('.wrap')));
await s2.reload(); await s2.waitForSelector('.auth-notice');
ok('새로고침해도 막힘', !(await s2.isVisible('.wrap')));

/* 삭제 */
await adm.click('#authAdmin .mclose'); await adm.click('text=아이디·사용자 관리');
await adm.click('tr[data-person=박선생] >> text=삭제'); await adm.click('tr[data-person=박선생] >> text=정말 삭제');
ok('사용자 삭제', await adm.waitForSelector('tr[data-person=박선생]', { state: 'detached' }).then(() => true, () => false));
await s1.click('text=로그아웃'); ok('로그아웃하면 로그인 화면', await s1.waitForSelector('#authId').then(() => true, () => false));
await login(s1, { pw: 'second-pass-2', name: '이다른', grade: '고2', school: '경기고등학교' }); await inside(s1); await started(s1);
ok('같은 PC의 다른 사람에게 앞사람 학생 명단이 안 보임', !/상담학생/.test(await s1.textContent('#profileSel')));
await s1.click('text=로그아웃'); await s1.waitForSelector('#authId');
await login(s1, { pw: 'second-pass-2', name: '김가상', grade: '고1', school: '경기고등학교' }); await inside(s1); await started(s1);
ok('본인이 다시 들어오면 학생 명단이 남아 있음', /상담학생/.test(await s1.textContent('#profileSel')));
const phone = await open(await browser.newContext({ viewport: { width: 390, height: 844 } }));
ok('휴대폰 폭에서 가로로 넘치지 않음', await phone.evaluate(() => document.documentElement.scrollWidth <= 390));
ok('화면 오류 없음', !errs.length, errs);
await browser.close();
console.log(bad ? `\n실패 ${bad}건` : '\n모두 통과');
process.exit(bad ? 1 : 0);
