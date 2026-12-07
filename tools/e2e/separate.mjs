/* 두 보드를 '붙였을 때'와 '떼어 놓았을 때' 모두 동작하는지 확인한다.

   준비 — 세 벌의 정적 서버를 띄운다 (저장소 바깥에 폴더를 만들어 복사)
     together/     jinro-dash/ + Expert-Course/   →  포트 8930
     alone-board/  jinro-dash/ 만                 →  포트 8931
     alone-clinic/ Expert-Course/ 만              →  포트 8932
   각 폴더에서  python3 -m http.server <포트>

   확인하는 것
     ① 붙여 두면 지금까지처럼 '넘기기' 단추가 뜨고 학생 목록이 그대로 읽힌다
     ② 떼어 두면 보드는 넘기기 단추를 감추고 '학생 파일 내보내기'만 남긴다
     ③ 내려받은 파일에는 학교 편제·학과 과목이 함께 담겨, 연결이 없는 진단실에서도
        편제·성적·학생부 근거가 그대로 보인다 (생기부 원문은 담지 않는다)

   실행: node tools/e2e/separate.mjs
*/
import { chromium } from '/tmp/node_modules/playwright/index.mjs';
const b = await chromium.launch({ executablePath:'/opt/pw-browsers/chromium' });
const clean=s=>(s||'').replace(/\s+/g,' ').trim();
const L=(k,v)=>console.log('  '+String(k).padEnd(30,'.'),v);
const REC = `6. 창의적 체험활동상황
1 동아리활동 30 (과학탐구반) 효소 활성 실험을 설계하고 온도별 반응 속도를 측정해 그래프로 정리함.
8. 교과학습발달상황
학기 교과 과목 학점수 원점수/과목평균(표준편차) 성취도(수강자수) 석차등급
1 과학 화학 4 92/70.1(13.5) A(210) 2
세부능력 및 특기사항
(1학기)
화학: 중화 적정 실험에서 지시약에 따른 종말점 차이를 측정하고 오차 원인을 조사함.
10. 행동특성 및 종합의견
1 모둠 활동에서 역할을 조율함.`;

async function makeStudent(page, base, name) {
  await page.goto(base+'jinro-dash/',{waitUntil:'networkidle'}); await page.waitForTimeout(700);
  await page.click('#entrySeg button[data-entry="2"]');
  await page.check('#nameConsent'); await page.fill('#nameInput',name); await page.click('#toSchool'); await page.waitForTimeout(400);
  await page.fill('#schoolSearch','경기고'); await page.waitForTimeout(500); await page.click('#acList button'); await page.waitForTimeout(800);
  await page.click('#toRecordFromSchool'); await page.waitForTimeout(300);
  await page.check('#cAgree'); await page.check('#cGuardian'); await page.click('#consentBtn'); await page.waitForTimeout(300);
  await page.fill('#recText', REC); await page.click('#analyzeBtn'); await page.waitForTimeout(1600);
  await page.click('#toMajorFromRecord'); await page.waitForTimeout(400);
  await page.click('#fields .field[data-id="eng"]'); await page.waitForTimeout(500);
  await page.locator('#progGrid .progcard:not(.soon)',{hasText:'의예'}).first().click(); await page.waitForTimeout(400);
  await page.click('#toDesign'); await page.waitForTimeout(700);
}

/* ① 함께 있을 때 — 지금까지와 똑같아야 한다 */
console.log('\n[① 두 보드가 함께 있을 때]');
{
  const ctx = await b.newContext({viewport:{width:1350,height:1100}});
  /* v7.0부터 보드는 '단독'이 기본이다 — 진단실 연결 칸은 꺼져 있다.
     붙여 쓰는 운영에서는 이 한 줄로 되살린다. 그 상태를 그대로 재현한다. */
  await ctx.addInitScript(() => { try { localStorage.setItem('jinro.link.v1','{"mode":"auto"}'); } catch (e) {} });
  const p = await ctx.newPage(); const errs=[];
  p.on('pageerror',e=>errs.push('PAGEERROR '+e.message));
  p.on('console',m=>{if(m.type()==='error' && !/Failed to load resource/.test(m.text()))errs.push('CONSOLE '+m.text().slice(0,100));});
  await makeStudent(p,'http://localhost:8930/','함께학생');
  L('연결 표시', clean(await p.locator('#ecDesignHandoff .note').first().innerText()).slice(0,46));
  L('넘기기 단추', await p.locator('#ecDesignHandoff [data-ec]').count()+'개');
  await p.goto('http://localhost:8930/Expert-Course/index.html',{waitUntil:'networkidle'}); await p.waitForTimeout(1500);
  L('진단실 연결', clean(await p.locator('#extrasTop .help').filter({hasText:'진로설계 보드'}).first().innerText()).slice(0,40));
  L('학생 목록', (await p.locator('[data-jinro-pick] option').allTextContents()).map(clean).join(' / ').slice(0,56));
  L('오류', errs.length?[...new Set(errs)].slice(0,2).join(' | '):'0건');
  await ctx.close();
}

/* ② 떼어 놓았을 때 — 각자 혼자 돌고, 파일로 건넌다 */
console.log('\n[② 두 보드를 떼어 놓았을 때]');
{
  const ctx = await b.newContext({viewport:{width:1350,height:1100}, acceptDownloads:true});
  const p0 = await ctx.newPage(); const errs=[];
  p0.on('pageerror',e=>errs.push('PAGEERROR '+e.message));
  p0.on('console',m=>{if(m.type()==='error' && !/Failed to load resource/.test(m.text()))errs.push('CONSOLE '+m.text().slice(0,100));});
  await makeStudent(p0,'http://localhost:8931/','따로학생');
  await p0.waitForTimeout(1200);
  /* v7.0 기본값 — 단독 보드에서는 진단실 칸 자체가 화면에 없다 */
  L('연결 칸 자체가 없음', await p0.locator('#ecDesignHandoff').count()===0 ? '✅' : '❌ 남아 있음');
  L('넘기기 단추 감춤', await p0.locator('#ecDesignHandoff [data-ec]').count()===0 ? '✅' : '❌ 남아 있음');
  await ctx.close();

  /* 운영자가 연결을 켜 두었지만 짝 보드가 없을 때 — 파일 내보내기만 남는다 */
  const ctx2 = await b.newContext({viewport:{width:1350,height:1100}, acceptDownloads:true});
  await ctx2.addInitScript(() => { try { localStorage.setItem('jinro.link.v1','{"mode":"auto"}'); } catch (e) {} });
  const p = await ctx2.newPage();
  p.on('pageerror',e=>errs.push('PAGEERROR '+e.message));
  p.on('console',m=>{if(m.type()==='error' && !/Failed to load resource/.test(m.text()))errs.push('CONSOLE '+m.text().slice(0,100));});
  await makeStudent(p,'http://localhost:8931/','따로학생');
  await p.waitForTimeout(1500);
  L('보드 연결 표시', clean(await p.locator('#ecDesignHandoff .note').last().innerText()).slice(0,50));
  L('넘기기 단추 없음', await p.locator('#ecDesignHandoff [data-ec]').count()===0 ? '✅' : '❌ 남아 있음');
  const dl = p.waitForEvent('download');
  await p.locator('#ecDesignHandoff [data-link="export"]').first().click();
  const file = await dl;
  const path = '/tmp/sep/handoff.json';
  await file.saveAs(path);
  L('내려받은 파일', file.suggestedFilename());
  const data = JSON.parse((await import('fs')).readFileSync(path,'utf8'));
  L('파일 내용', `학생 ${data.profile.studentName} · 학교 ${data.school?.name} · 편제 ${data.school?.subjects.length}과목 · 학과 ${data.program?.name}`);
  L('원문 미포함', data.profile.record?.raw ? '❌ 들어 있음' : '✅');
  // 진단실(다른 주소)에서 파일로 불러오기
  const p2 = await ctx2.newPage();
  p2.on('pageerror',e=>errs.push('EC PAGEERROR '+e.message));
  /* 짝 보드를 두드려 보는 404는 '연결 안 됨'을 확인하는 정상 동작이라 거른다 */
  p2.on('console',m=>{if(m.type()==='error' && !/Failed to load resource/.test(m.text()))errs.push('EC CONSOLE '+m.text().slice(0,100));});
  await p2.goto('http://localhost:8932/Expert-Course/index.html',{waitUntil:'networkidle'}); await p2.waitForTimeout(1600);
  L('진단실 연결 표시', clean(await p2.locator('#extrasTop .help').filter({hasText:'진로설계 보드'}).first().innerText()).slice(0,44));
  L('파일 불러오기 칸', await p2.locator('[data-link="file"]').count()===1 ? '✅' : '❌');
  await p2.locator('[data-link="file"]').setInputFiles(path);
  await p2.waitForTimeout(2000);
  L('학생 목록', (await p2.locator('[data-jinro-pick] option').allTextContents()).map(clean).join(' / ').slice(0,60));
  await p2.click('[data-step="2"]'); await p2.waitForTimeout(900);
  const body = clean(await p2.locator('#extrasTop').innerText());
  L('편제 카드', body.includes('경기고등학교') ? '✅ 학교 편제 보임' : '❌');
  L('학과', body.includes('의예과') ? '✅' : '❌');
  await p2.click('[data-step="1"]'); await p2.waitForTimeout(800);
  L('교과 성적', await p2.locator('#extrasTop table.gtable').count()+'개 표');
  L('오류', errs.length?[...new Set(errs)].slice(0,3).join(' | '):'0건');
  await ctx2.close();
}
await b.close();
