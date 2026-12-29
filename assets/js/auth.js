/* ===========================================================
   auth.js — 아이디·비밀번호 로그인 · 사용자 기본 정보 · 관리자 화면
   설정(auth-config.js)이 없으면 아무 일도 하지 않는다.

   화면을 가리는 것은 안내일 뿐이고, 실제 차단은 서버 규칙(tools/firebase/firestore.rules)이 한다.
   학교·학과 자료는 배포 파일에 없고 Firestore에만 있다.

   - 아이디·비밀번호는 관리자가 정한다(accounts). 하나만 두면 공용, 여러 개 두면 지점별·개인별이 된다.
   - 비밀번호는 서버에도 원문으로 두지 않고, 변환한 값(key)만 둔다.
   - 로그인한 브라우저는 자기 기록(people)에 그 key 를 적어 둔다. 자료를 읽을 때마다 규칙이
     두 key 를 견주므로, 관리자가 비밀번호를 바꾸면 이미 들어와 있던 사람도 바로 막힌다.
   - 서버로 가는 개인정보는 이름·고등학교·학년뿐이다. 상담 내용(생기부·성적·설계)은 이 브라우저에만 남는다.
   =========================================================== */
(function (global) {
  'use strict';
  const { $, el } = Core;
  const cfg = global.JINRO_AUTH;
  if (!cfg) { global.JinroAuth = { enabled: false, ready: Promise.resolve() }; return; }

  document.documentElement.classList.add('locked');
  const SDK = 'assets/vendor/firebase/';
  const GRADES = ['중3', '고1', '고2', '고3', '졸업생', '학생 아님'];
  const NOT_STUDENT = '학생 아님';
  const RECHECK_MS = 5 * 60 * 1000;
  let A, F, auth, db, unlock, openedAs = null, lastCheck = 0;
  const ready = new Promise(r => { unlock = r; });

  const clean = s => String(s || '').trim().replace(/\s+/g, ' ');
  const normId = s => String(s || '').trim().toLowerCase();
  const ID_OK = /^[a-z0-9가-힣._-]{2,30}$/;
  const ref = (...path) => F.doc(db, ...path);
  const isDenied = e => !!e && /permission-denied/.test(e.code || '');
  const isAdminUser = u => !!u && !u.isAnonymous;

  async function derive(id, password) {
    const enc = new TextEncoder();
    const base = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', iterations: 310000, salt: enc.encode('jinro|' + cfg.firebase.projectId + '|' + id) }, base, 256);
    return Array.from(new Uint8Array(bits)).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  /* ---------- 자료 읽기 (Core.loadJSON 이 부른다) ---------- */
  async function fetchData(relPath) {
    for (;;) {
      try {
        const snap = await F.getDoc(ref('data', relPath.replace(/\//g, '~')));
        if (!snap.exists()) throw new Error('자료가 아직 올라가지 않았습니다');
        return JSON.parse(snap.data().json);
      } catch (e) {
        if (!isDenied(e)) throw e;
        await relogin();                          // 다시 로그인하면 읽던 자료를 이어서 읽는다
      }
    }
  }

  /* ---------- 로그인 화면 ---------- */
  const QUIET = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request'];
  const MSG = {
    'permission-denied': '아이디 또는 비밀번호가 맞지 않습니다. 비밀번호가 바뀌었을 수 있으니 담당자에게 확인해 주세요.',
    'auth/network-request-failed': '인터넷 연결을 확인해 주세요.',
    'unavailable': '인터넷 연결을 확인해 주세요.',
    'auth/popup-blocked': '브라우저가 구글 로그인 창을 막았습니다. 팝업을 허용해 주세요.',
    'auth/too-many-requests': '시도가 너무 많아 잠시 막혔습니다. 몇 분 뒤 다시 해 주세요.',
  };
  const explain = e => MSG[e.code] || '처리하지 못했습니다. 잠시 뒤 다시 해 주세요. (' + (e.code || e.message) + ')';
  const button = (text, cls, onclick) => el('button', { class: 'btn ' + cls, type: 'button', text, onclick });
  const say = (text, kind) => { const n = $('#authMsg'); if (n) { n.textContent = text || ''; n.className = 'auth-msg ' + (kind || ''); } };

  function screen(children) {
    let host = $('#authGate');
    if (!host) { host = el('main', { id: 'authGate', class: 'auth-gate' }); document.body.prepend(host); }
    host.replaceChildren(el('div', { class: 'card auth-card' }, [
      el('h1', { text: '🎓 고교 진로·선택과목 설계 대시보드' })].concat(children)));
  }
  /* 처리하는 동안 단추를 잠가 두 번 눌리지 않게 한다 */
  async function run(fn) {
    const all = Array.from(document.querySelectorAll('#authGate button'));
    all.forEach(b => { b.disabled = true; });
    say('확인하고 있습니다…');
    try { await fn(); }
    catch (e) { say(QUIET.includes(e.code) ? '' : explain(e), 'bad'); }
    finally { all.forEach(b => { b.disabled = false; }); }
  }
  const field = (label, input) => el('div', { class: 'fld' }, [el('label', { for: input.id, text: label }), input]);

  function loginScreen(notice, prev) {
    const p = prev || {};
    const grade = el('select', { id: 'authGrade', required: true }, [el('option', { value: '', text: '— 선택 —' })]
      .concat(GRADES.map(g => el('option', { value: g, text: g === NOT_STUDENT ? '학생 아님 (선생님·학부모)' : g, selected: p.grade === g }))));
    const school = el('input', { id: 'authSchool', type: 'text', maxlength: 40, autocomplete: 'off', placeholder: '예: 경기고등학교', value: p.school || null });
    const sync = () => { const s = grade.value !== NOT_STUDENT; school.required = s; school.disabled = !s; if (!s) school.value = ''; };
    grade.onchange = sync; sync();
    const keep = el('input', { type: 'checkbox', id: 'authKeep' });
    const form = el('form', { onsubmit: e => { e.preventDefault(); run(() => login(keep.checked)); } }, [
      field('아이디', el('input', { id: 'authId', type: 'text', required: true, maxlength: 30, autocomplete: 'username', autocapitalize: 'none', value: p.account || null })),
      field('비밀번호', el('input', { id: 'authPw', type: 'password', required: true, autocomplete: 'current-password' })),
      field('이름', el('input', { id: 'authName', type: 'text', required: true, maxlength: 30, autocomplete: 'off', value: p.name || null })),
      field('학년', grade), field('고등학교', school),
      el('div', { class: 'auth-consent' }, [
        el('p', { text: '개인정보 수집 안내' }),
        el('ul', {}, ['수집 항목: 이름, 고등학교, 학년, 로그인 시각', '쓰는 곳: 대시보드 이용자 확인과 상담',
          '보관: 이용이 끝나거나 삭제를 요청하실 때까지 (구글 클라우드에 저장, 관리자만 열람)',
          '동의하지 않으실 수 있으며, 그 경우 대시보드를 이용할 수 없습니다.',
          '생기부, 성적, 설계 내용은 보내지 않고 이 브라우저에만 저장합니다.'].map(t => el('li', { text: t }))),
        el('label', { class: 'chk' }, [el('input', { type: 'checkbox', id: 'authAgree', required: true }),
          el('span', { text: '위 내용에 동의합니다. (만 14세 미만은 보호자의 동의를 받았습니다)' })])]),
      el('label', { class: 'chk' }, [keep, el('span', { text: '로그인 유지 (공용 PC에서는 켜지 마세요)' })]),
      el('button', { class: 'btn', type: 'submit', text: '들어가기' }),
    ]);
    screen([
      notice ? el('p', { class: 'auth-notice', role: 'alert', text: notice }) : '',
      form, el('p', { id: 'authMsg', class: 'auth-msg', role: 'status' }),
      el('div', { class: 'auth-links' }, [button('관리자 로그인 (구글 계정)', 'sm ghost', () => run(async () => {
        await A.setPersistence(auth, A.browserSessionPersistence);
        await A.signInWithPopup(auth, new A.GoogleAuthProvider());
        await enter();
      }))]),
    ]);
  }

  async function login(keep) {
    const id = normId($('#authId').value);
    const info = { account: id, name: clean($('#authName').value), grade: $('#authGrade').value, school: clean($('#authSchool').value) };
    if (!ID_OK.test(id)) throw { code: 'permission-denied' };
    const key = await derive(id, $('#authPw').value);
    await A.setPersistence(auth, keep ? A.browserLocalPersistence : A.browserSessionPersistence);
    if (!auth.currentUser || isAdminUser(auth.currentUser)) await A.signInAnonymously(auth);
    await F.setDoc(ref('people', auth.currentUser.uid), Object.assign(info, { key, consentAt: F.serverTimestamp(), lastLoginAt: F.serverTimestamp() }));
    await enter();
  }

  async function signOut() { await A.signOut(auth); location.reload(); }

  /* ---------- 들어갈 수 있는지 확인 ---------- */
  /* 규칙이 허용하는지만 보는 빈 문서. 거절되면 예외가 난다 */
  const probe = () => F.getDoc(ref('check', 'me')).then(() => { lastCheck = Date.now(); });

  async function enter() {
    const u = auth.currentUser;
    if (!u) { loginScreen(); return; }
    let mine = null;
    if (!isAdminUser(u)) {
      const s = await F.getDoc(ref('people', u.uid));
      if (!s.exists()) { loginScreen(); return; }
      mine = s.data();
    }
    try { await probe(); }
    catch (e) {
      if (!isDenied(e)) throw e;
      if (isAdminUser(u)) { const mail = u.email; await A.signOut(auth); loginScreen(mail + ' 은(는) 관리자로 등록되지 않은 계정입니다.'); }
      else loginScreen('비밀번호가 바뀌었거나 사용이 중지되었습니다. 새 비밀번호로 다시 들어와 주세요.', mine);
      return;
    }
    open(u, mine);
  }

  let waiting = null;                               // 다시 로그인하기를 기다리는 약속 (여러 요청이 함께 기다린다)
  function relogin() {
    if (!waiting) {
      let done;
      const p = new Promise(r => { done = r; });
      waiting = { p, done };
      document.documentElement.classList.add('locked');
      const m = $('#authAdmin'); if (m) m.remove();
      if (!$('#authGate')) screen([el('p', { class: 'note', text: '확인하고 있습니다…' })]);
      enter().catch(e => failed(e));
    }
    return waiting.p;
  }

  function open(u, mine) {
    /* 같은 PC에서 다른 사람이 들어오면 앞사람의 학생 명단이 열리지 않게 사람별로 저장 칸을 나눈다 */
    const who = isAdminUser(u) ? u.email : [mine.account, mine.name, mine.school].join('|');
    if (openedAs !== null && openedAs !== who) { location.reload(); return; }
    $('#authGate').remove();
    document.documentElement.classList.remove('locked');
    if (openedAs === null) {
      openedAs = who;
      Store.useAccount(who);
      $('.wrap').prepend(el('div', { class: 'auth-bar noprint' }, [
        el('span', { text: isAdminUser(u) ? '관리자 ' + u.email : [mine.name, mine.school, mine.grade].filter(Boolean).join(' · ') }),
        isAdminUser(u) ? button('아이디·사용자 관리', 'sm ghost', adminPanel) : '',
        button('로그아웃', 'sm ghost', signOut)]));
      watch();
      unlock();
    }
    if (waiting) { const w = waiting; waiting = null; w.done(); }
  }

  /* 화면을 켜 둔 채로도 비밀번호가 바뀌면 막히도록 가끔, 그리고 창으로 돌아올 때 다시 확인한다 */
  function watch() {
    const again = min => {
      if (waiting || document.hidden || Date.now() - lastCheck < min) return;
      lastCheck = Date.now();
      probe().catch(e => { if (isDenied(e)) relogin(); });   // 인터넷이 잠시 끊긴 것으로는 쫓아내지 않는다
    };
    setInterval(() => again(RECHECK_MS), 30 * 1000);
    document.addEventListener('visibilitychange', () => again(30 * 1000));
  }

  /* ---------- 관리자 화면 ---------- */
  function adminPanel() {
    if ($('#authAdmin')) return;
    const note = el('p', { class: 'auth-msg', role: 'status' });
    const tell = (t, k) => { note.textContent = t; note.className = 'auth-msg ' + (k || ''); };
    const accBody = el('tbody'), pplBody = el('tbody'), count = el('span');
    const newId = el('input', { id: 'accId', type: 'text', maxlength: 30, autocomplete: 'off' });
    const newPw = el('input', { id: 'accPw', type: 'text', maxlength: 60, autocomplete: 'off' });
    const newMemo = el('input', { id: 'accMemo', type: 'text', maxlength: 60, autocomplete: 'off', placeholder: '예: 강남점, 공용' });
    const close = () => box.remove();
    const pwOk = pw => { if (pw.length >= 8) return true; tell('비밀번호는 8자 이상으로 정해 주세요.', 'bad'); return false; };
    const time = t => (t ? t.toDate().toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' }) : '');
    const table = (heads, body) => el('div', { class: 'auth-table' }, [el('table', { class: 'ach-table' }, [
      el('thead', {}, [el('tr', {}, heads.map(t => el('th', { text: t })))]), body])]);
    /* 지우는 단추는 두 번 눌러야 지워진다 */
    const eraser = fn => { const b = button('삭제', 'sm ghost', () => { if (b.dataset.sure) fn(); else { b.dataset.sure = '1'; b.textContent = '정말 삭제'; } }); return b; };

    async function act(fn, done) {
      tell('처리하고 있습니다…');
      try { await fn(); await refresh(); tell(done || '', 'ok'); }
      catch (e) { tell(isDenied(e) ? '이 작업을 할 권한이 없습니다. 다시 로그인해 주세요.' : explain(e), 'bad'); }
    }

    async function refresh() {
      const [accs, ppl] = await Promise.all(['accounts', 'people'].map(async c => (await F.getDocs(F.collection(db, c))).docs.map(d => Object.assign(d.data(), { _id: d.id }))));
      accs.sort((a, b) => a._id.localeCompare(b._id, 'ko'));
      accBody.replaceChildren(...accs.map(a => {
        const pw = el('input', { type: 'text', maxlength: 60, autocomplete: 'off', placeholder: '새 비밀번호', 'aria-label': a._id + ' 새 비밀번호' });
        return el('tr', { dataset: { account: a._id } }, [
          el('td', {}, [el('b', { text: a._id })]), el('td', { text: a.memo }), el('td', { text: a.active ? '사용 중' : '중지' }), el('td', { text: time(a.changedAt) }),
          el('td', {}, [pw, button('비밀번호 바꾸기', 'sm ghost', () => {
            if (pwOk(pw.value)) act(async () => F.updateDoc(ref('accounts', a._id), { key: await derive(a._id, pw.value), changedAt: F.serverTimestamp() }),
              a._id + ' 의 비밀번호를 바꿨습니다. 이 아이디를 쓰던 사람은 새 비밀번호를 넣어야 합니다.');
          }), button(a.active ? '중지' : '다시 사용', 'sm ghost', () => act(() => F.updateDoc(ref('accounts', a._id), { active: !a.active }), a.active ? '사용을 중지했습니다.' : '다시 쓸 수 있습니다.')),
          eraser(() => act(() => F.deleteDoc(ref('accounts', a._id)), '아이디를 지웠습니다.'))]),
        ]);
      }));
      if (!accs.length) accBody.append(el('tr', {}, [el('td', { colspan: 5, text: '아직 아이디가 없습니다. 위에서 만들어 주세요.' })]));

      /* 로그인할 때마다 기록이 생기므로 같은 사람(아이디·이름·학교)은 한 줄로 묶고 가장 최근 것을 보여 준다 */
      const people = new Map();
      ppl.sort((a, b) => b.lastLoginAt.toMillis() - a.lastLoginAt.toMillis()).forEach(p => {
        const k = [p.account, p.name, p.school].join('|');
        if (people.has(k)) people.get(k).ids.push(p._id); else people.set(k, { p, ids: [p._id] });
      });
      count.textContent = people.size + '명';
      pplBody.replaceChildren(...[...people.values()].map(({ p, ids }) => el('tr', { dataset: { person: p.name } }, [
        el('td', { text: p.name }), el('td', { text: p.school || '-' }), el('td', { text: p.grade }), el('td', { text: p.account }), el('td', { text: time(p.lastLoginAt) }),
        el('td', {}, [eraser(() => act(() => Promise.all(ids.map(i => F.deleteDoc(ref('people', i)))), p.name + ' 님의 정보를 지웠습니다.'))])])));
      if (!people.size) pplBody.append(el('tr', {}, [el('td', { colspan: 6, text: '아직 들어온 사람이 없습니다.' })]));
    }

    function add() {
      const id = normId(newId.value);
      if (!ID_OK.test(id)) { tell('아이디는 한글, 영문, 숫자로 2~30자까지 쓸 수 있습니다.', 'bad'); return; }
      if (!pwOk(newPw.value)) return;
      act(async () => {
        if ((await F.getDoc(ref('accounts', id))).exists()) throw new Error('이미 있는 아이디입니다');
        await F.setDoc(ref('accounts', id), { key: await derive(id, newPw.value), memo: clean(newMemo.value), active: true, changedAt: F.serverTimestamp() });
        newId.value = newPw.value = newMemo.value = '';
      }, id + ' 아이디를 만들었습니다.');
    }

    const box = el('div', { id: 'authAdmin', class: 'modal-bg on', onclick: e => { if (e.target === box) close(); } }, [
      el('div', { class: 'modal auth-admin', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'authAdminTitle' }, [
        el('button', { class: 'mclose', type: 'button', 'aria-label': '닫기', text: '✕', onclick: close }),
        el('h2', { id: 'authAdminTitle', text: '아이디·사용자 관리' }), note,
        el('h3', { text: '아이디와 비밀번호' }),
        el('p', { class: 'note', text: '비밀번호를 바꾸거나 중지하면 이미 들어와 있던 사람도 막힙니다. 정한 비밀번호는 다시 볼 수 없으니 따로 적어 두세요.' }),
        el('div', { class: 'row auth-add' }, [field('새 아이디', newId), field('비밀번호 (8자 이상)', newPw), field('메모', newMemo), button('아이디 만들기', 'sm', add)]),
        table(['아이디', '메모', '상태', '비밀번호 정한 때', ''], accBody),
        el('h3', {}, ['사용한 사람 ', count]),
        el('p', { class: 'note', text: '이름, 고등학교, 학년은 본인이 적은 것입니다. 필요 없어진 정보는 지워 주세요.' }),
        table(['이름', '고등학교', '학년', '아이디', '최근 로그인', ''], pplBody),
      ])]);
    document.body.appendChild(box);
    act(async () => {});
  }

  /* ---------- 시작 ---------- */
  function failed(e) {
    console.error(e);
    screen([el('h2', { text: '로그인을 준비하지 못했습니다' }), el('p', { class: 'note', text: '인터넷 연결을 확인하고 새로고침해 주세요. (' + (e.code || e.message) + ')' }),
      button('새로고침', 'sm', () => location.reload())]);
  }
  async function start() {
    screen([el('p', { class: 'note', text: '확인하고 있습니다…' })]);
    try {
      const base = new URL(SDK, document.baseURI).href;
      [A, F] = await Promise.all(['auth', 'firestore-lite'].map(n => import(base + 'firebase-' + n + '.js')));
      const app = (await import(base + 'firebase-app.js')).initializeApp(cfg.firebase);
      auth = A.getAuth(app); auth.languageCode = 'ko';
      db = F.getFirestore(app);
      if (cfg.emulator) {
        A.connectAuthEmulator(auth, cfg.emulator.auth, { disableWarnings: true });
        F.connectFirestoreEmulator(db, cfg.emulator.firestore[0], cfg.emulator.firestore[1]);
      }
      await auth.authStateReady();
      await enter();
    } catch (e) { failed(e); }
  }

  global.JinroAuth = { enabled: true, ready, fetchData };
  start();
})(window);
