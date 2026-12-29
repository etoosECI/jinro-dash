/* 대학별 서류평가 기준 대조 점검 (학생 이름·기록·성적은 모두 지어낸 보기)
   ① 계산: 고른 학생·진로가 강한 학생·기록이 약한 학생이 다르게 읽히는가, 자료가 없으면 보류하는가
   ② 화면: 표, 근거 문장, 목표 대학 고르기  ③ 학과를 바꾸면 다시 읽는가  ④ 리포트에 실리는가
   실행: python3 -m http.server 8899  →  node tools/e2e/univ-docs.mjs */
import { chromium } from '/tmp/node_modules/playwright/index.mjs';
import fs from 'node:fs';
const BASE = process.env.BASE || 'http://localhost:8899/';
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const page = await browser.newPage({ viewport: { width: 1300, height: 1000 } });
const errs = []; let fail = 0;
page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
page.on('pageerror', e => errs.push(e.message));
page.on('dialog', d => d.accept());
const ok = (name, cond, extra) => { if (!cond) fail++; console.log((cond ? '✅ ' : '❌ ') + name + (extra ? ' — ' + extra : '')); };
fs.mkdirSync('/tmp/shots', { recursive: true });
await page.goto(BASE, { waitUntil: 'networkidle' });

/* ① 계산 */
const c = await page.evaluate(() => {
  const D = UnivDocs.data, st = (subject, text, grade = 2) => ({ subject, text, grade });
  const row = (subject, area, rank, grade = 1, semester = 1) => ({ subject, area, rank, achievement: 'ABCDE'[rank - 1], credits: 4, grade, semester });
  const G = r => [row('공통국어1', '국어', r[0]), row('공통수학1', '수학', r[1]), row('통합과학1', '과학', r[2]), row('공통영어1', '영어', r[3]), row('대수', '수학', r[1], 2), row('물리학', '과학', r[2], 2)];
  const inq = '기계 진동을 줄이는 방법을 탐구하고 실험으로 검증함. 후속 탐구로 감쇠 조건을 바꾸어 원인을 분석함. 결과의 한계를 찾아 대안을 비판적으로 제시함. 주제를 스스로 정하고 직접 설계함. 수학의 관점에서 다시 설명하며 융합적으로 접근함. 궁금한 점을 질문하며 적극적으로 참여함.';
  const com = '모둠에서 의견을 경청하고 협력함. 친구를 도와 설명해 줌. 맡은 역할을 책임감 있게 성실히 해냄. 조장으로 모둠을 이끎.';
  const flat = '수업을 들음. 교과서 내용을 정리하여 제출함.';
  const mk = (a, b) => ({ setuk: ['국어', '수학', '물리학', '화학', '영어'].map(s => st(s, a)), activities: [{ area: '자율활동', grade: 1, text: b }, { area: '동아리활동', grade: 2, text: b }, { area: '진로활동', grade: 2, text: a }], behavior: [{ grade: 1, text: b }] });
  const course = d => ({ need: ['미적분Ⅱ', '기하', '물리학'], done: d, planned: [], later: [], notOffered: ['로봇과 공학세계'], grade: 2 });
  const run = (sections, rows, x = {}) => {
    const sig = UnivDocs.signals({ sections, rows, curr: '2022', target: true, isMajor: (s, a) => /수학|과학/.test(a), course: course(['기하', '물리학']), keywords: ['기계', '진동'], ...x });
    const l = UnivDocs.evaluate(D, sig); return { sig: Object.fromEntries(Object.entries(sig.map).map(([k, v]) => [k, v.level])), v: Object.fromEntries(l.map(r => [r.univId + '/' + r.trackId, r.verdict])), l };
  };
  const strong = run(mk(inq, com), G([1, 1, 1, 1])), career = run(mk(inq, flat), G([4, 1, 1, 4])), weak = run(mk(flat, flat), G([4, 4, 4, 4]), { course: course([]) });
  const low = run(mk(inq, com), G([4, 4, 4, 4]));
  const noG = run(mk(inq, com), []), noT = run(mk(inq, com), G([1, 1, 1, 1]), { target: false });
  const neg = UnivDocs.signals({ sections: { behavior: [{ grade: 1, text: '협력하는 태도가 부족하여 노력이 필요함.' }] }, rows: [], curr: '2022' }).map.team.level;
  const ofl = [row('공통국어1', '국어', 3), row('공통수학1', '수학', 3)].map(r => ({ ...r, achievement: 'A' }));
  const khu = run(mk(inq, com), ofl);
  const adv = (a, r = [1, 1, 1, 1], b = inq) => run(mk(b, com), G(r), { adv: { done: [], planned: [], open: [], missed: [], ...a } });
  const item = (o, u, t, n) => o.l.find(r => r.univId === u && r.trackId === t).axes.flatMap(a => a.items).find(i => i.name.includes(n));
  const D1 = [{ name: '고급 미적분', tier: '고급', achievement: 'B' }], yes = adv({ done: D1 });
  const deepText = '1학년 탐구에서 다룬 감쇠 진동을 고급 미적분의 미분방정식으로 다시 분석하고 후속 실험으로 검증함.';
  const deep = adv({ done: [{ ...D1[0], text: deepText }] }), axis = (o, t) => o.l.find(r => r.trackId === t).axes[0].value;
  const A = { done: yes.sig.adv, deep: deep.sig.adv, plain: adv({ done: [{ ...D1[0], text: '개념을 이해하고 문제를 풂. 발표에 참여함.' }] }).sig.adv, cDeep: adv({ done: [{ ...D1[0], achievement: 'C', text: deepText }] }).sig.adv,
    up: ['general', 'region'].map(t => [adv({}, [2, 2, 2, 2], flat), adv({ done: D1 }, [2, 2, 2, 2], flat), adv({ done: [{ ...D1[0], text: deepText }] }, [2, 2, 2, 2], flat), adv({ done: [{ ...D1[0], achievement: 'C' }] }, [2, 2, 2, 2], flat)].map(o => axis(o, t))), low: adv({ done: D1 }, [4, 4, 4, 4]).sig.adv, c: adv({ done: [{ ...D1[0], achievement: 'D' }] }).sig.adv, lab: adv({ done: [{ name: '화학 실험', tier: '실험·연구' }] }).sig.adv,
    open: adv({ open: ['고급 대수'] }).sig.adv, none: adv({}).sig.adv, missed: adv({ missed: ['고급 대수'] }).sig.adv,
    first: yes.l.find(r => r.trackId === 'general').pros[0].key, own: item(yes, 'snu', 'general', '고급·심화').signals.length, share: item(yes, 'snu', 'region', '이수한 과목의 특성').signals.length,
    gain: item(adv({ done: D1 }, [1, 1, 1, 1], flat), 'skku', 'main', '탐구주도성').value - item(adv({}, [1, 1, 1, 1], flat), 'skku', 'main', '탐구주도성').value,
    only: [...new Set(yes.l.filter(r => r.axes.some(a => a.items.some(i => i.signals.some(s => s.key === 'adv')))).map(r => r.univ))].sort().join() };
  return { A, n: D.universities.length, tracks: strong.l.length, strong: strong.v, career: career.v, weak: weak.v, noG: noG.v, low: low.v, noT: noT.v, neg, sig: { strong: strong.sig, career: career.sig, weak: weak.sig },
    ach: ['myeon', 'seo'].map(t => khu.l.find(r => r.univId === 'khu' && r.trackId === t).axes[0].items[0].level), open: strong.l.filter(r => r.verdict === 'open').map(r => r.univ) };
});
const vals = (o, k) => Object.entries(o).filter(([i]) => !/snu|hanyang/.test(i)).every(([, v]) => v === k);
ok('11개 대학', c.n === 11, `전형 ${c.tracks}개`);
ok('고른 학생은 모두 유리', vals(c.strong, 'good'), JSON.stringify(c.strong));
ok('약한 학생은 모두 보완 먼저', vals(c.weak, 'fix'), JSON.stringify(c.sig.weak));
ok('진로형 학생은 전형마다 다르게 읽힘', new Set(Object.values(c.career)).size > 2, JSON.stringify(c.career));
ok('성취도가 낮으면 글이 좋아도 유리로 읽지 않음', !Object.values(c.low).includes('good'), JSON.stringify(c.low));
ok('성적이 없으면 보류', vals(c.noG, 'hold'));
ok('학과가 없어도 고장나지 않음', Object.keys(c.noT).length === c.tracks, JSON.stringify(c.noT));
ok('비율 비공개 대학은 나누지 않음', c.open.join() === '서울대,서울대,한양대');
ok('부정적인 문장은 근거에서 뺌', c.neg === 0);
ok('경희대 서류형은 등급 없이 성취도로 읽음', c.ach[0] === 0 && c.ach[1] === 2, c.ach.join('/'));

ok('고급 과목 이수는 가산, 이전 탐구를 이은 세특이면 강점, C 이하는 보통', c.A.done === 1 && c.A.deep === 2 && c.A.plain === 1 && c.A.cDeep === 1 && c.A.low === 1 && c.A.c === 1 && c.A.lab === 1, JSON.stringify(c.A));
ok('이수 < 깊은 세특 순으로 올라가고 C 이하는 그대로, 일반전형이 더 크게', c.A.up.every(([n, t, d, l]) => t > n && d > t && l === n) && c.A.up[0][1] - c.A.up[0][0] > c.A.up[1][1] - c.A.up[1][0], JSON.stringify(c.A.up));
ok('아직 들을 수 있거나 학교에 없으면 부족함이 아님', c.A.open === null && c.A.none === null && c.A.missed === 0);
ok('서울대 일반전형은 따로, 지역균형은 함께 읽음', c.A.first === 'adv' && c.A.own === 1 && c.A.share === 2);
ok('성균관대 탐구주도성이 올라감, 두 대학에만 적용', c.A.gain > 0 && c.A.only === '서울대,성균관대');

/* ② 화면 */
await page.click('#entrySeg button[data-entry="3"]');
await page.check('#nameConsent'); await page.fill('#nameInput', '보기학생');
await page.click('#toSchool');
await page.fill('#schoolSearch', '경기고'); await page.waitForTimeout(400);
await page.click('#acList button'); await page.waitForTimeout(700);
await page.click('#toRecordFromSchool');
await page.check('#cAgree'); await page.check('#cGuardian'); await page.click('#consentBtn');
await page.fill('#recText', `창의적 체험활동상황
1 자율활동 30 학급 토론에서 의견을 조율하며 협력함. 맡은 역할을 책임감 있게 수행함.
2 동아리활동 30 기계 진동 실험을 직접 설계하고 후속 탐구로 감쇠 조건을 비교함.
2 진로활동 20 로봇 공학 진로 특강을 듣고 제어 원리를 조사하여 발표함.
세부능력 및 특기사항
(2학년) (1학기)
「물리학」 단진자의 주기를 측정하는 실험을 설계하고 오차의 원인을 분석함. 결과의 한계를 보완하여 다시 실험함.
「대수」 지수함수로 냉각 과정을 모델링하고 스스로 자료를 찾아 검증함.
「고급 대수」 1학년 때 탐구한 냉각 모델을 행렬의 고윳값으로 다시 분석하고 후속 탐구로 오차를 검증함.
「문학」 작품 속 갈등을 다른 관점에서 해석하고 근거를 들어 토론함.
행동특성 및 종합의견
1 성실하고 배려심이 깊어 친구에게 수학 문제를 설명해 줌.
2 학급 부장으로 행사를 기획하고 친구들을 이끎.`);
await page.click('#analyzeBtn'); await page.waitForTimeout(900);
ok('성적·학과가 없다는 안내', /교과 성적을 넣어야/.test(await page.innerText('#univBox')) && /희망 계열·학과를 고르고/.test(await page.innerText('#univBox')));
await page.evaluate(() => { const r = (g, s, area, subject, rank) => ({ grade: g, semester: s, area, subject, rank, credits: 4, achievement: 'ABCDE'[rank - 1], rawScore: 90, mean: 65, dist: null, takers: 300, stdev: null });
  JinroHost.S.grades = { source: '보기', at: '', rows: [r(1, 1, '국어', '공통국어1', 3), r(1, 1, '수학', '공통수학1', 2), r(1, 1, '영어', '공통영어1', 3), r(1, 1, '과학', '통합과학1', 1), r(2, 1, '수학', '대수', 1), r(2, 1, '과학', '물리학', 1), r(2, 1, '국어', '문학', 3), r(2, 1, '수학', '고급 대수', 2)] }; });
await page.click('#toMajorFromRecord');
await page.click('#fields .field[data-id="eng"]'); await page.waitForTimeout(500);
await page.click('#progGrid .progcard:not(.soon)'); await page.waitForTimeout(700);
await page.click('#steps button[data-step="record"]'); await page.waitForTimeout(500);
const txt = await page.innerText('#univBox');
ok('③ 학과를 고르면 다시 읽음', !/희망 계열·학과를 고르고/.test(txt) && /기준/.test(txt));
ok('요약 표', await page.locator('#univBox .uniT tbody tr').count() === c.tracks);
await page.click('#univBox .udet summary');
ok('근거 문장', /“[^”]+” \([^)]*(세특|활동|종합의견)\)/.test(await page.innerText('#univBox .udet')));
await page.click('#univBox .upick button[data-u="khu"]'); await page.click('#univBox .upick button[data-u="cau"]');
ok('목표 대학 펼치기', await page.locator('#univBox .uout .diag-card').count() === 2);
await page.click('#univBox .upick button[data-u="khu"]'); await page.click('#univBox .upick button[data-u="cau"]');
await page.click('#univBox .upick button[data-u="snu"]'); await page.click('#univBox .upick button[data-u="skku"]');
const pick = await page.innerText('#univBox .uout');
ok('서울대 두 전형과 이수한 고급 과목이 보임', /서울대 일반전형/.test(pick) && /서울대 지역균형전형/.test(pick) && /1과목 이수: 고급 대수\(B\)/.test(pick), (pick.match(/고급·심화 과목 이수:.*/) || [''])[0]);
ok('긴 설명이 표 밖으로 잘리지 않음', await page.evaluate(() => [...document.querySelectorAll('#univBox .uout .diag-card')].every(e => e.scrollWidth <= e.clientWidth + 1)));
await page.waitForTimeout(300);
await page.locator('#univBox .uout').screenshot({ style: '#banners{display:none!important}', path: '/tmp/shots/univ-adv.png' });
await page.click('#univBox .upick button[data-u="snu"]'); await page.click('#univBox .upick button[data-u="skku"]');
await page.click('#univBox .upick button[data-u="khu"]'); await page.click('#univBox .upick button[data-u="cau"]');
await page.locator('#univBox').screenshot({ path: '/tmp/shots/univ.png' });

await page.evaluate(() => { JinroHost.S.sections.setuk.find(s => s.subject === '고급 대수').text = '행렬의 고윳값을 이해하고 문제를 풂.'; });
await page.click('#steps button[data-step="major"]'); await page.click('#steps button[data-step="record"]'); await page.waitForTimeout(400);
await page.click('#univBox .upick button[data-u="snu"]');
ok('세특에 깊이가 없으면 가산으로 표시', /가산\s*고급·심화 과목 이수: 1과목 이수: 고급 대수\(B\)/.test(await page.innerText('#univBox .uout')));
await page.locator('#univBox .uout .diag-card').filter({ hasText: '서울대 일반전형' }).screenshot({ path: '/tmp/shots/univ-plus.png', style: '#banners{display:none!important}' });
await page.click('#univBox .upick button[data-u="snu"]');

/* ④ 리포트 */
await page.click('#steps button[data-step="report"]'); await page.waitForTimeout(1200);
const rep = await page.innerText('#report');
ok('④ 리포트에 요약과 목표 대학이 실림', /대학별 서류평가 기준 대조/.test(rep) && /네오르네상스 서류형/.test(rep) && await page.locator('#report .uniD').count() === 5);
await page.locator('#report').screenshot({ path: '/tmp/shots/univ-report.png' });
const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.click('#pdfBtn')]);
await dl.saveAs('/tmp/shots/univ-report.pdf');
ok('PDF 저장', fs.statSync('/tmp/shots/univ-report.pdf').size > 100000);
await page.setViewportSize({ width: 390, height: 800 });
await page.click('#steps button[data-step="record"]'); await page.waitForTimeout(400);
ok('휴대폰 폭에서 옆으로 넘치지 않음', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
await page.locator('#univBox').screenshot({ path: '/tmp/shots/univ-m.png' });
ok('콘솔 오류 없음', !errs.length, errs.join(' | '));
await browser.close();
console.log(fail ? `\n실패 ${fail}건` : '\n모두 통과');
process.exit(fail ? 1 : 0);
