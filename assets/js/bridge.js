/* ===========================================================
   bridge.js — Expert-Course(입시 전문가 과정 실습 도구) 연결
   두 사이트가 같은 주소(etooseci.github.io) 아래 있어 브라우저 저장소를 함께 읽는다.
     - Expert-Course 학생 기록: localStorage 'expertCourse.students.v1'  (과목별 성적 record.courses)
     - Expert-Course 학생부 정밀분석: localStorage 'expertCourse.hakjong.v1' (학생부 원문 sections, 최종평가 final)
   ★ 읽기만 한다. jinro-dash 쪽 데이터 구조·개인정보 원칙(원문 기본 미저장)은 바꾸지 않는다.
   ★ app.js는 window.JinroHost(상태 S와 몇 개 함수)를 열어 주고, 렌더 끝에서 onBuilder/onReport를 부른다.
   =========================================================== */
(function (global) {
  'use strict';
  /* 진단실 주소는 link.js가 정한다 (같은 주소 / 다른 주소 / 연결 끊김) */
  const EC = () => (global.JinroLink ? JinroLink.partnerUrl() : '../Expert-Course/');
  const L = () => (global.JinroLink ? JinroLink.state() : { state: 'linked-same' });
  const canShare = () => !global.JinroLink || JinroLink.shareStorage();
  const isLinked = () => !global.JinroLink || JinroLink.linked();
  /* 연결을 꺼 두면(기본값) 진단실 관련 화면을 아예 만들지 않는다 —
     단추도 안내문도 뜨지 않고, 이미 만들어진 것이 있으면 지운다. */
  const off = () => !!(global.JinroLink && JinroLink.isOff && JinroLink.isOff());
  function clearAll() {
    ['ecImport', 'ecDesignHandoff', 'ecTaken', 'ecLink'].forEach(id => {
      const n = document.getElementById(id); if (n) n.remove();
    });
    Array.prototype.forEach.call(document.querySelectorAll('.ec-report'), n => n.remove());
  }
  const AREA_HEAD = { 자율: '자율활동', 동아리: '동아리활동', 진로: '진로활동', 세특: '세부능력 및 특기사항', 개인별세특: '세부능력 및 특기사항', 독서: '독서활동상황', 행특: '행동특성 및 종합의견', 기타: '' };

  function read(key) { try { const v = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
  const ecStudents = () => (canShare() ? read('expertCourse.students.v1').filter(r => r && r.record && r.record.values) : []);
  const ecAnalyses = () => (canShare() ? read('expertCourse.hakjong.v1').filter(r => r && r.record && Array.isArray(r.record.sections)) : []);
  const pad = n => String(n).padStart(2, '0');
  const norm = s => String(s || '').replace(/\s+/g, '').replace(/Ⅰ/g, 'I').replace(/Ⅱ/g, 'II').toLowerCase();
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const host = () => global.JinroHost || null;
  const banner = (...a) => (global.Core && Core.banner ? Core.banner(...a) : null);

  /* 정밀분석 원문 → jinro-dash 진단이 읽을 수 있는 텍스트 (영역 제목 + 「과목」) */
  function composeText(rec) {
    const out = [];
    [1, 2, 3].forEach(y => {
      let last = '';
      rec.sections.filter(s => s.year === y && s.text).forEach(s => {
        const head = AREA_HEAD[s.area] || '';
        if (head && head !== last) { out.push(head); last = head; }
        out.push(s.subject && (s.area === '세특' || s.area === '개인별세특') ? `「${s.subject}」 ${s.text}` : s.text);
      });
    });
    return out.join('\n');
  }

  /* 현재 설계를 들고 정밀분석 보드로 넘어가는 주소.
     Expert-Course가 ?jinro=<학생 이름>을 읽어 학교·과정·학과를 자동으로 연결한다. */
  const profileKey = () => {
    const h = host();
    return (h && h.S.profile && h.S.profile.studentKey) || '';
  };
  /* 넘길 수 있는 두 보드 — 상담 진단실이 학생 기록의 본체, 정밀분석은 학생부 전용 보드 */
  const EC_BOARDS = [
    { id: 'clinic', page: '', label: '상담 진단실로 넘기기',
      why: '학생 이름·고교·희망 학과·교육편제와 선택 과목·교과 성적이 상담 기록에 채워집니다.' },
    { id: 'hakjong', page: 'hakjong.html', label: '학생부 정밀분석으로',
      why: '학교 편제와 학과 핵심·권장 과목이 정밀분석 M4(교육과정)에 채워집니다.' },
  ];
  function handoffUrl(boardId) {
    const k = profileKey();
    const b = EC_BOARDS.find(x => x.id === boardId) || EC_BOARDS[0];
    return EC() + b.page + (k ? `?jinro=${encodeURIComponent(k)}` : '');
  }
  /* 넘기기 전에 반드시 저장한다 — 저장이 안 돼 있으면 정밀분석 쪽에서 설계를 못 찾는다 */
  function handoff(boardId) {
    const h = host();
    if (!h || !profileKey()) {
      banner('warn', '먼저 ① 시작에서 학생을 선택해 주세요.', 'Expert-Course는 저장된 학생을 이름으로 찾습니다.');
      return;
    }
    const b = EC_BOARDS.find(x => x.id === boardId) || EC_BOARDS[0];
    h.persist('Expert-Course', b.label);
    const S = h.S;
    const what = [S.profile && S.profile.studentName, S.school && S.school.name,
                  S.program ? S.program.name : (S.major && S.major.name)].filter(Boolean).join(' · ');
    banner('info', b.label.replace('로 넘기기', '').replace('으로', '') + '(으)로 넘깁니다.',
      (what ? what + ' — ' : '') + b.why + ' 이미 적혀 있는 칸은 덮지 않습니다.', { replaceKey: 'ec-handoff' });
    global.open(handoffUrl(b.id), '_blank', 'noopener');
  }

  /* ---------- 연결 상태 줄 ----------
     붙어 있으면 지금까지처럼 '넘기기', 떨어져 있으면 '파일로 내보내기'를 보여 준다. */
  function linkRow() {
    if (!global.JinroLink) return '';
    const st = L().state;
    const cls = st === 'off' ? 'warn' : 'ok';
    return `<p class="note" style="margin-top:6px">
        <span class="linkdot ${esc(cls)}"></span><b>진단실 ${esc(JinroLink.label())}</b> — ${JinroLink.describe()}
        <button class="btn sm ghost" type="button" data-link="settings" style="margin-left:6px">연결 설정</button></p>
      <div data-link="panel" hidden style="margin-top:8px"></div>`;
  }

  function linkPanelHTML() {
    const c = JinroLink.cfg();
    return `<div class="redesign" style="margin:0">
      <h4>진단실 연결 설정</h4>
      <p class="note">두 보드를 한 주소 아래 나란히 두면 저절로 이어집니다. 따로 떼어 두었다면 아래에서 주소를 넣거나, 연결을 꺼 두세요.</p>
      <div class="row" style="margin-top:8px;align-items:flex-end;gap:8px;flex-wrap:wrap">
        <div class="fld"><label for="linkMode">연결 방식</label>
          <select id="linkMode">
            <option value="auto"${c.mode === 'auto' ? ' selected' : ''}>자동 — 바로 옆(../Expert-Course/)에서 찾기</option>
            <option value="url"${c.mode === 'url' ? ' selected' : ''}>주소 직접 입력</option>
            <option value="off"${c.mode === 'off' ? ' selected' : ''}>연결 끄기 (이 보드만 사용)</option>
          </select></div>
        <div class="fld" style="flex:1;min-width:260px"><label for="linkUrl">진단실 주소</label>
          <input id="linkUrl" type="text" placeholder="예: https://계정이름.github.io/Expert-Course/" value="${esc(c.url || '')}"></div>
        <button class="btn sm" type="button" data-link="save">확인</button>
        <button class="btn sm ghost" type="button" data-link="test">연결 확인</button>
      </div>
      <p class="note" style="margin-top:8px">주소가 다르면 브라우저 규칙상 <b>학생 목록을 함께 읽을 수 없습니다.</b>
        그때는 아래 <b>[학생 파일 내보내기]</b>로 내려받아 진단실에서 <b>[진로설계 파일 불러오기]</b>로 올리면 똑같이 이어집니다.</p>
      <div class="row" style="margin-top:6px"><button class="btn sm ghost" type="button" data-link="export">⬇ 학생 파일 내보내기</button></div>
    </div>`;
  }

  /* 넘기기 버튼 — 생기부 진단 화면과 설계 화면 양쪽에 같은 모양으로 단다 */
  function handoffRow() {
    const k = profileKey();
    const off = !isLinked();
    const cross = L().state === 'linked-cross';
    const buttons = off ? '' : `<div class="row" style="margin-top:10px;align-items:center;gap:8px;flex-wrap:wrap">
        ${EC_BOARDS.map(b => `<button class="btn sm${b.id === 'clinic' ? '' : ' ghost'}" type="button" data-ec="${b.id}">${esc(b.label)} ↗</button>`).join('')}
        ${cross ? '<button class="btn sm" type="button" data-link="export">⬇ 학생 파일 내보내기</button>' : ''}
      </div>`;
    const fileOnly = off ? `<div class="row" style="margin-top:10px;gap:8px;flex-wrap:wrap">
        <button class="btn sm" type="button" data-link="export">⬇ 학생 파일 내보내기</button></div>` : '';
    const why = off
      ? '진단실이 연결되어 있지 않습니다. 파일로 내보낸 뒤 진단실에서 <b>[진로설계 파일 불러오기]</b>로 올리면 그대로 이어집니다.'
      : cross
        ? `주소가 달라 학생 목록은 함께 읽지 못합니다. <b>[학생 파일 내보내기]</b>로 넘겨 주세요. 자료(편제·학과)는 그대로 읽힙니다.`
        : (k
          ? `<b>${esc(k)}</b> 학생으로 저장한 뒤 해당 보드를 엽니다. 넘어가는 것은 <b>이름·학교·편제·선택 과목·희망 학과·교과 성적</b>이고, 역량 판단은 넘기지 않습니다(상담자가 쓰는 자리).`
          : '① 시작에서 학생을 선택하면 활성화됩니다.');
    return buttons + fileOnly + `<p class="note" style="margin-top:6px">${why}</p>` + linkRow();
  }

  function bindHandoff(root) {
    if (!root) return;
    Array.prototype.forEach.call(root.querySelectorAll('[data-ec]'), b => { b.onclick = () => handoff(b.dataset.ec); });
    const panel = root.querySelector('[data-link="panel"]');
    Array.prototype.forEach.call(root.querySelectorAll('[data-link]'), b => {
      const act = b.dataset.link;
      if (act === 'panel') return;
      b.onclick = () => {
        if (act === 'settings') {
          if (!panel) return;
          panel.hidden = !panel.hidden;
          if (!panel.hidden) { panel.innerHTML = linkPanelHTML(); bindHandoff(panel); }
          return;
        }
        if (act === 'export') {
          const h = host();
          if (!h || !h.S.profile) { banner('warn', '먼저 ① 시작에서 학생을 선택해 주세요.', '내보낼 학생이 없습니다.'); return; }
          const data = JinroLink.exportHandoff(h.S);
          if (data) banner('info', '학생 파일을 내려받았습니다.',
            '진단실에서 [진로설계 파일 불러오기]로 올리면 이름·학교·편제·선택 과목·성적·학생부 근거가 그대로 들어갑니다. 실명과 성적이 담긴 파일이니 공개 저장소에 올리지 마세요.', { replaceKey: 'ec-export' });
          return;
        }
        if (act === 'save' || act === 'test') {
          const root2 = b.closest('.redesign') || root;
          const mode = (root2.querySelector('#linkMode') || {}).value || 'auto';
          const url = ((root2.querySelector('#linkUrl') || {}).value || '').trim();
          if (act === 'save') JinroLink.setCfg({ mode, url: url || JinroLink.DEFAULT_PARTNER });
          JinroLink.check(true).then(() => {
            banner(JinroLink.linked() ? 'info' : 'warn', `진단실 ${JinroLink.label()}`,
              JinroLink.describe().replace(/<[^>]+>/g, ''), { replaceKey: 'ec-link' });
            refreshAll();
          });
        }
      };
    });
  }

  /* 연결 상태가 바뀌면 보이는 곳을 전부 다시 그린다 */
  function refreshAll() {
    const imp = document.getElementById('ecImport'); if (imp) imp.remove();
    const des = document.getElementById('ecDesignHandoff'); if (des) des.remove();
    mountRecordImport(); mountDesignHandoff(); mountHeaderLink(true);
  }

  /* ① STEP 3 생기부 진단 — Expert-Course 정밀분석 원문 가져오기 */
  function mountRecordImport() {
    if (off()) return;
    const box = document.getElementById('uploadBox');
    if (!box || document.getElementById('ecImport')) return;
    const wrap = document.createElement('div');
    wrap.id = 'ecImport'; wrap.className = 'ec-bridge';
    const anchor = box.querySelector('.fld'); if (anchor) anchor.parentNode.insertBefore(wrap, anchor); else box.appendChild(wrap);
    const draw = () => {
      const list = ecAnalyses();
      const share = canShare();
      wrap.innerHTML = `<b>Expert-Course 연결</b> <span class="note">${share
        ? '학생부 정밀분석 보드에 붙여넣은 원문을 그대로 가져옵니다.'
        : '진단실이 같은 주소에 없어 정밀분석 원문은 가져올 수 없습니다. 생기부는 아래에 직접 붙여넣어 주세요.'}</span>
        <div class="row" style="margin-top:8px;align-items:flex-end"><div class="fld"><label for="ecAnaSel">정밀분석 기록</label>
        <select id="ecAnaSel"><option value="">${list.length ? '선택하세요' : '이 브라우저에 저장된 정밀분석이 없습니다'}</option>${list.map(r => `<option value="${r.number}">${pad(r.number)}번 · ${esc(r.record.student && r.record.student.name || '학생')} · 원문 ${r.record.sections.length}개 영역</option>`).join('')}</select></div>
        <button class="btn sm ghost" id="ecAnaBtn" type="button" ${list.length ? '' : 'disabled'}>원문 가져오기</button>
        <a class="btn sm ghost" href="${EC()}hakjong.html" target="_blank" rel="noopener">정밀분석 보드 열기 ↗</a></div>
        ${handoffRow()}`;
      bindHandoff(wrap);
      wrap.querySelector('#ecAnaBtn').onclick = () => {
        const n = Number(wrap.querySelector('#ecAnaSel').value), row = ecAnalyses().find(r => r.number === n);
        if (!row) return;
        const ta = document.getElementById('recText');
        if (ta.value.trim() && !confirm('입력창의 내용을 정밀분석 원문으로 바꿀까요?')) return;
        ta.value = global.Record ? Record.mask(composeText(row.record)) : composeText(row.record);
        banner('info', 'Expert-Course 정밀분석 원문을 가져왔습니다.', '[진단 실행]을 누르면 키워드 기반 자동 진단이 나옵니다. 사람이 표시한 근거(정밀분석)와 비교해 보세요.');
      };
    };
    draw();
    wrap.addEventListener('focusin', e => { if (e.target.id === 'ecAnaSel' && !e.target.dataset.fresh) { e.target.dataset.fresh = '1'; draw(); } });
  }

  /* ①-2 STEP 5 과목·탐구 설계 — 설계를 마친 뒤 정밀분석으로 넘기기 */
  function mountDesignHandoff() {
    if (off()) return;
    const gen = document.getElementById('genDesign');
    if (!gen) return;
    const anchor = gen.closest('.btnrow') || gen.parentNode;
    let wrap = document.getElementById('ecDesignHandoff');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'ecDesignHandoff'; wrap.className = 'ec-bridge';
      anchor.parentNode.insertBefore(wrap, anchor.nextSibling);
    }
    wrap.innerHTML = `<b>Expert-Course 연결</b> <span class="note">여기까지의 학교 편제·계열·학과를 학생부 정밀분석으로 넘깁니다.</span>${handoffRow()}`;
    bindHandoff(wrap);
  }

  /* 화면을 옮길 때마다 학생 선택 상태를 다시 반영한다 */
  function onStep(S, step) {
    if (off()) { clearAll(); return; }
    if (step === 'record') mountRecordImport();
    if (step === 'design' || step === 'major') mountDesignHandoff();
    [document.getElementById('ecImport'), document.getElementById('ecDesignHandoff')]
      .forEach(w => { if (w) bindHandoff(w); });
    mountHeaderLink(true);
  }

  /* ② STEP 5 (3학년 진입) — Expert-Course 성적에서 2학년 이수과목 체크 */
  function onBuilder(S) {
    if (off()) return;
    const box = document.getElementById('takenBox');
    if (!box || box.hidden) return;
    let wrap = document.getElementById('ecTaken');
    const list = ecStudents().filter(r => Array.isArray(r.record.courses) && r.record.courses.length);
    if (!list.length) { if (wrap) wrap.remove(); return; }
    if (!wrap) { const pool = document.getElementById('takenPool'); wrap = document.createElement('div'); wrap.id = 'ecTaken'; wrap.className = 'ec-bridge'; pool.parentNode.insertBefore(wrap, pool); }
    wrap.innerHTML = `<b>Expert-Course 성적에서 가져오기</b> <span class="note">상담 진단실 학생의 2학년 이수 과목을 편제와 대조해 체크합니다. 과목명이 편제와 같아야 체크됩니다.</span>
      <div class="row" style="margin-top:8px;align-items:flex-end"><div class="fld"><label for="ecStuSel">Expert-Course 학생</label>
      <select id="ecStuSel"><option value="">선택하세요</option>${list.map(r => `<option value="${r.number}">${pad(r.number)}번 · ${esc(r.record.values.studentName || '이름 미입력')} · ${r.record.courses.length}과목</option>`).join('')}</select></div>
      <button class="btn sm ghost" id="ecTakenBtn" type="button">2학년 이수과목 체크</button></div>`;
    wrap.querySelector('#ecTakenBtn').onclick = () => {
      const h = host(); if (!h) return;
      const row = ecStudents().find(r => r.number === Number(wrap.querySelector('#ecStuSel').value)); if (!row) return;
      const mine = new Set(row.record.courses.filter(c => Number(c.year) === 2).map(c => norm(c.name)));
      const opts = []; (h.S.track ? h.S.track.phases : []).filter(p => p.grade === 2).forEach(p => (p.options || []).forEach(o => opts.push(o.subject)));
      const hit = opts.filter(s => mine.has(norm(s)));
      hit.forEach(s => h.S.taken.add(s));
      h.renderBuilder();
      banner(hit.length ? 'info' : 'warn', hit.length ? `2학년 이수과목 ${hit.length}개를 체크했습니다.` : '편제와 이름이 같은 과목을 찾지 못했습니다.',
        hit.length ? hit.join(', ') + ' — 확인 후 [이수과목 확정]을 눌러 주세요.' : '2015 개정 과목명(예: 화학Ⅰ)은 2022 개정 편제(예: 화학)와 이름이 달라 자동으로 맞춰지지 않습니다. 직접 체크해 주세요.');
    };
  }

  /* ③ 리포트 — 이 설계에 연결된 Expert-Course 정밀분석 요약 */
  function onReport(S) {
    if (off()) return;
    const r = document.getElementById('report'); if (!r || !S.profile) return;
    const key = S.profile.studentKey, linked = ecAnalyses().filter(x => x.record.jinro && x.record.jinro.key === key);
    const sec = document.createElement('div'); sec.className = 'ec-report';
    const open = n => `${EC()}hakjong.html?open=${n}`;
    if (!linked.length) {
      sec.innerHTML = `<h2>Expert-Course 학생부 정밀분석</h2><p class="note noprint">이 설계와 연결된 정밀분석이 없습니다. <a href="${EC()}hakjong.html?jinro=${encodeURIComponent(key)}" target="_blank" rel="noopener">이 설계를 들고 정밀분석 시작하기 ↗</a><br>학교 편제와 ${esc(S.program ? S.program.name : (S.major ? S.major.name : '계열'))} 핵심·권장 과목이 정밀분석 M4(교육과정)에 자동으로 채워집니다.</p>`;
      sec.classList.add('noprint');
    } else {
      sec.innerHTML = `<h2>Expert-Course 학생부 정밀분석</h2>` + linked.map(x => {
        const f = x.record.final || {}, li = a => (a || []).filter(i => i && i.text).map(i => `<li>${esc(i.text)}</li>`).join('') || '<li>—</li>';
        return `<div class="ec-card"><p><b>${esc(x.record.student && x.record.student.name || '학생')}</b> · 근거 ${x.record.evidence.length}개 · 탐구 줄기 ${x.record.threads.length}개 <a class="noprint" href="${open(x.number)}" target="_blank" rel="noopener">정밀분석 열기 ↗</a></p>
          <p><b>핵심경쟁력</b> ${esc(f.core && f.core.text || '—')}</p><div class="ec-cols"><div><b>핵심강점</b><ul>${li(f.strengths)}</ul></div><div><b>핵심약점</b><ul>${li(f.weaknesses)}</ul></div><div><b>의심·검증</b><ul>${li(f.checks)}</ul></div></div></div>`;
      }).join('');
    }
    const disc = r.querySelector('.disclaimer'); r.insertBefore(sec, disc || null);
  }

  /* ④ 머리글 링크 */
  function mountHeaderLink(refreshOnly) {
    if (off()) return;
    const h = document.querySelector('header'); if (!h) return;
    let a = document.getElementById('ecLink');
    if (!a) {
      if (refreshOnly) return;
      a = document.createElement('a'); a.id = 'ecLink'; a.className = 'ec-link noprint';
      a.target = '_blank'; a.rel = 'noopener';
      a.textContent = 'Expert-Course ↗';
      h.appendChild(a);
    }
    /* onclick에서 href를 바꾸면 브라우저에 따라 바뀌기 전 주소로 열린다.
       화면이 바뀔 때마다 미리 넣어 둔다. */
    const k = profileKey();
    a.href = k ? handoffUrl('clinic') : EC();
    a.title = k ? `'${k}' 설계를 상담 진단실로 넘깁니다` : '입시 전문가 과정 실습 도구 (상담 진단실·학생부 정밀분석)';
  }

  function init() {
    if (off()) { clearAll(); return; }
    mountHeaderLink(); mountRecordImport(); mountDesignHandoff();
    /* 연결 확인은 화면을 막지 않는다 — 먼저 그리고, 결과가 오면 다시 그린다 */
    if (global.JinroLink) JinroLink.check().then(() => refreshAll()).catch(() => {});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  global.JinroBridge = { onBuilder, onReport, onStep, composeText, handoffUrl };
})(window);
