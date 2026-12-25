/* ===========================================================
   auth.js — 로그인 · 허용 명단 확인 · 사용자 관리 화면
   설정(auth-config.js)이 없으면 아무 일도 하지 않는다.

   화면을 가리는 것은 안내일 뿐이고, 실제 차단은 서버 규칙(tools/firebase/firestore.rules)이 한다.
   학교·학과 자료는 배포 파일에 없고 Firestore에만 있어서, 허용 명단에 없으면 자료를 받을 수 없다.
   학생 정보는 예전처럼 이 브라우저에만 저장되며 서버로 보내지 않는다.
   =========================================================== */
(function (global) {
  'use strict';
  const { $, el } = Core;
  const cfg = global.JINRO_AUTH;
  if (!cfg) { global.JinroAuth = { enabled: false, ready: Promise.resolve() }; return; }

  document.documentElement.classList.add('locked');
  const SDK = 'assets/vendor/firebase/';
  let A, F, auth, db, me = null, opened = false, unlock;
  const ready = new Promise(r => { unlock = r; });

  const norm = s => String(s || '').trim().toLowerCase();
  const memberRef = email => F.doc(db, 'members', norm(email));
  const isDenied = e => !!e && /permission-denied/.test(e.code || '');

  /* ---------- 자료 읽기 (Core.loadJSON 이 부른다) ---------- */
  async function fetchData(relPath) {
    let snap;
    try { snap = await F.getDoc(F.doc(db, 'data', relPath.replace(/\//g, '~'))); }
    catch (e) {
      if (isDenied(e)) { lock(); await check(); throw new Error('이 자료를 볼 권한이 없습니다'); }
      throw e;
    }
    if (!snap.exists()) throw new Error('자료가 아직 올라가지 않았습니다');
    return JSON.parse(snap.data().json);
  }

  /* ---------- 로그인 화면 ---------- */
  const MSG = {
    'auth/invalid-credential': '이메일 또는 비밀번호가 맞지 않습니다.',
    'auth/wrong-password': '이메일 또는 비밀번호가 맞지 않습니다.',
    'auth/user-not-found': '이메일 또는 비밀번호가 맞지 않습니다.',
    'auth/invalid-email': '이메일 주소를 다시 확인해 주세요.',
    'auth/email-already-in-use': '이미 가입된 이메일입니다. 로그인하시거나, 비밀번호를 잊으셨다면 [비밀번호 재설정]을 눌러 주세요.',
    'auth/weak-password': '비밀번호가 너무 짧거나 단순합니다.',
    'auth/password-does-not-meet-requirements': '비밀번호가 너무 짧거나 단순합니다.',
    'auth/too-many-requests': '시도가 너무 많아 잠시 막혔습니다. 몇 분 뒤 다시 해 주세요.',
    'auth/network-request-failed': '인터넷 연결을 확인해 주세요.',
    'auth/popup-blocked': '브라우저가 구글 로그인 창을 막았습니다. 팝업을 허용해 주세요.',
    'auth/user-disabled': '사용이 중지된 계정입니다.',
  };
  const QUIET = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request'];
  const explain = e => MSG[e.code] || '처리하지 못했습니다. 잠시 뒤 다시 해 주세요. (' + (e.code || e.message) + ')';

  function screen(children) {
    let host = $('#authGate');
    if (!host) { host = el('main', { id: 'authGate', class: 'auth-gate' }); document.body.prepend(host); }
    host.replaceChildren(el('div', { class: 'card auth-card' }, [
      el('h1', { text: '🎓 고교 진로·선택과목 설계 대시보드' })].concat(children)));
  }
  const say = (text, kind) => { const n = $('#authMsg'); if (n) { n.textContent = text || ''; n.className = 'auth-msg ' + (kind || ''); } };
  const button = (text, cls, onclick) => el('button', { class: 'btn ' + cls, type: 'button', text, onclick });
  const message = () => el('p', { id: 'authMsg', class: 'auth-msg', role: 'status' });

  /* 누르는 동안 단추를 잠가 두 번 눌리지 않게 한다 */
  async function run(fn) {
    const all = Array.from(document.querySelectorAll('#authGate button'));
    all.forEach(b => { b.disabled = true; });
    say('확인하고 있습니다…');
    try { await fn(); }
    catch (e) { say(QUIET.includes(e.code) ? '' : explain(e), 'bad'); }
    finally { all.forEach(b => { b.disabled = false; }); }
  }

  function loginScreen(mode) {
    const join = mode === 'join';
    const field = (id, label, type, ac) => el('div', { class: 'fld' }, [
      el('label', { for: id, text: label }),
      el('input', { id, type, autocomplete: ac, required: true, minlength: type === 'password' && join ? 8 : null })]);
    const persist = async () => A.setPersistence(auth, !join && $('#authKeep').checked ? A.browserLocalPersistence : A.browserSessionPersistence);
    const form = el('form', {
      onsubmit: e => {
        e.preventDefault();
        const email = norm($('#authEmail').value), pw = $('#authPw').value;
        if (join && pw !== $('#authPw2').value) { say('비밀번호 두 칸이 서로 다릅니다.', 'bad'); return; }
        run(async () => {
          await persist();
          if (join) {
            const r = await A.createUserWithEmailAndPassword(auth, email, pw);
            await A.sendEmailVerification(r.user);
          } else await A.signInWithEmailAndPassword(auth, email, pw);
          await check();
        });
      },
    }, [
      field('authEmail', '이메일', 'email', 'username'),
      field('authPw', join ? '비밀번호 (8자 이상)' : '비밀번호', 'password', join ? 'new-password' : 'current-password'),
      join ? field('authPw2', '비밀번호 한 번 더', 'password', 'new-password')
        : el('label', { class: 'chk' }, [el('input', { type: 'checkbox', id: 'authKeep' }), el('span', { text: '로그인 유지 (공용 PC에서는 켜지 마세요)' })]),
      el('button', { class: 'btn', type: 'submit', text: join ? '가입하기' : '로그인' }),
    ]);
    screen([
      el('p', { class: 'note', text: join ? '관리자가 허용한 이메일로 가입해 주세요. 가입하면 확인 메일이 갑니다.' : '허용된 사용자만 이용할 수 있습니다.' }),
      form, message(),
      button('구글 계정으로 계속하기', 'ghost', () => run(async () => {
        await persist(); await A.signInWithPopup(auth, new A.GoogleAuthProvider()); await check();
      })),
      el('div', { class: 'auth-links' }, join ? [button('이미 가입했습니다', 'sm ghost', () => loginScreen())] : [
        button('처음입니다 (가입)', 'sm ghost', () => loginScreen('join')),
        button('비밀번호 재설정', 'sm ghost', () => {
          const email = norm($('#authEmail').value);
          if (!email) { say('위 칸에 이메일을 먼저 적어 주세요.', 'bad'); return; }
          run(async () => { await A.sendPasswordResetEmail(auth, email); say('가입된 이메일이라면 재설정 메일이 갑니다. 메일함을 확인해 주세요.', 'ok'); });
        })]),
      el('p', { class: 'note', text: '로그인에는 이메일만 쓰입니다. 학생 이름과 상담 내용은 서버로 보내지 않고 사용하시는 브라우저에만 저장됩니다.' }),
    ]);
  }

  function waitScreen(title, detail, extra) {
    screen([
      el('h2', { text: title }), el('p', { class: 'note', text: detail }), message(),
      el('div', { class: 'auth-links' }, (extra || []).concat([
        button('다시 확인', 'sm', () => run(check)),
        button('다른 계정으로 로그인', 'sm ghost', signOut)])),
    ]);
  }

  async function signOut() { await A.signOut(auth); location.reload(); }
  function lock() { document.documentElement.classList.add('locked'); const m = $('#authAdmin'); if (m) m.remove(); }

  /* ---------- 들어갈 수 있는 사람인지 확인 ---------- */
  async function check() {
    const u = auth.currentUser;
    if (!u) { loginScreen(); return; }
    if (!u.emailVerified) await A.reload(u);
    if (!u.emailVerified) {
      waitScreen('이메일 확인이 필요합니다', u.email + ' 로 보낸 메일의 링크를 누른 뒤 [다시 확인]을 눌러 주세요. 메일이 안 보이면 스팸함도 확인해 주세요.',
        [button('확인 메일 다시 보내기', 'sm ghost', () => run(async () => { await A.sendEmailVerification(u); say('다시 보냈습니다.', 'ok'); }))]);
      return;
    }
    await u.getIdToken(true);                       // 방금 확인한 이메일 상태를 규칙이 알 수 있게 한다
    const snap = await F.getDoc(memberRef(u.email));
    const m = snap.exists() ? snap.data() : null;
    if (!m || !m.active) {
      waitScreen(m ? '사용이 중지된 계정입니다' : '아직 허용되지 않은 계정입니다', u.email + ' 계정으로는 이용할 수 없습니다. 관리자에게 이 이메일을 허용해 달라고 요청해 주세요.');
      return;
    }
    me = Object.assign({ email: norm(u.email) }, m);
    F.updateDoc(memberRef(u.email), { lastLoginAt: F.serverTimestamp() }).catch(e => console.warn('접속 시각을 남기지 못했습니다', e));
    open(u);
  }

  function open(u) {
    if (opened) { location.reload(); return; }      // 도중에 막혔다가 다시 허용된 경우 처음부터 읽는다
    opened = true;
    Store.useAccount(u.uid);
    $('#authGate').remove();
    $('.wrap').prepend(el('div', { class: 'auth-bar noprint' }, [
      el('span', { text: me.name ? me.name + ' (' + me.email + ')' : me.email }),
      me.role === 'admin' ? button('사용자 관리', 'sm ghost', adminPanel) : '',
      button('로그아웃', 'sm ghost', signOut)]));
    document.documentElement.classList.remove('locked');
    unlock();
  }

  /* ---------- 사용자 관리 (관리자만) ---------- */
  /* 한 줄에 한 사람: "이메일 이름" 또는 "이름 이메일". 엑셀에서 붙여넣어도 된다. */
  function parseMembers(text) {
    const ok = [], bad = [];
    text.split(/\r?\n/).map(s => s.trim()).filter(Boolean).forEach(line => {
      const m = line.match(/[^\s,;<>()/]+@[^\s,;<>()/]+\.[^\s,;<>()/]+/);
      if (!m) { bad.push(line); return; }
      ok.push({ email: norm(m[0]), name: line.replace(m[0], ' ').replace(/[\s,;<>()]+/g, ' ').trim() });
    });
    return { ok, bad };
  }

  function adminPanel() {
    if ($('#authAdmin')) return;
    const note = el('p', { class: 'auth-msg', role: 'status' });
    const tell = (t, k) => { note.textContent = t; note.className = 'auth-msg ' + (k || ''); };
    const body = el('tbody');
    const input = el('textarea', { id: 'authAdd', rows: '4', placeholder: 'kim@example.com 김선생 (강남점)\npark@example.com 박선생 (분당점)' });
    const close = () => box.remove();

    async function act(fn, done) {
      try { await fn(); await list(); if (done) tell(done, 'ok'); }
      catch (e) { tell(isDenied(e) ? '이 작업을 할 권한이 없습니다.' : explain(e), 'bad'); }
    }
    async function list() {
      const all = (await F.getDocs(F.collection(db, 'members'))).docs.map(d => Object.assign({ email: d.id }, d.data()));
      all.sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email, 'ko'));
      body.replaceChildren(...all.map(m => {
        const self = m.email === me.email;
        const set = (patch, done) => act(() => F.updateDoc(memberRef(m.email), patch), done);
        const del = button('삭제', 'sm ghost', () => {
          if (del.dataset.sure) { act(() => F.deleteDoc(memberRef(m.email)), m.email + ' 을(를) 명단에서 지웠습니다.'); return; }
          del.dataset.sure = '1'; del.textContent = '정말 삭제';
        });
        return el('tr', { dataset: { email: m.email } }, [
          el('td', { text: m.name || '' }), el('td', { text: m.email }),
          el('td', { text: (m.role === 'admin' ? '관리자' : '사용자') + (m.active ? '' : ' · 중지') }),
          el('td', { text: m.lastLoginAt ? m.lastLoginAt.toDate().toLocaleDateString('ko-KR') : '아직 없음' }),
          el('td', {}, self ? ['본인'] : [
            button(m.active ? '중지' : '다시 허용', 'sm ghost', () => set({ active: !m.active }, m.active ? '사용을 중지했습니다.' : '다시 허용했습니다.')),
            button(m.role === 'admin' ? '관리자 해제' : '관리자로', 'sm ghost', () => set({ role: m.role === 'admin' ? 'user' : 'admin' }, '권한을 바꿨습니다.')),
            del]),
        ]);
      }));
    }
    async function add() {
      const { ok, bad } = parseMembers(input.value);
      if (!ok.length) { tell('이메일을 찾지 못했습니다. 한 줄에 한 사람씩 적어 주세요.', 'bad'); return; }
      await act(async () => {
        let n = 0;
        for (const p of ok) {
          if ((await F.getDoc(memberRef(p.email))).exists()) continue;      // 이미 있는 사람의 권한은 건드리지 않는다
          await F.setDoc(memberRef(p.email), { name: p.name, role: 'user', active: true, addedBy: me.email, addedAt: F.serverTimestamp() });
          n++;
        }
        input.value = bad.join('\n');
        tell(n + '명을 허용했습니다.' + (ok.length > n ? ' 이미 있던 ' + (ok.length - n) + '명은 그대로 두었습니다.' : '')
          + (bad.length ? ' 이메일이 없는 줄은 입력칸에 남겼습니다.' : '') + ' 이제 그 이메일로 가입하시라고 알려 주세요.', bad.length ? 'bad' : 'ok');
      });
    }

    const box = el('div', { id: 'authAdmin', class: 'modal-bg on', onclick: e => { if (e.target === box) close(); } }, [
      el('div', { class: 'modal auth-admin', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'authAdminTitle' }, [
        el('button', { class: 'mclose', type: 'button', 'aria-label': '닫기', text: '✕', onclick: close }),
        el('h2', { id: 'authAdminTitle', text: '사용자 관리' }),
        el('p', { class: 'note', text: '명단에 있는 이메일만 대시보드를 쓸 수 있습니다. 중지하거나 삭제하면 그 사람은 바로 새 자료를 볼 수 없습니다.' }),
        el('div', { class: 'fld', style: 'margin-top:14px' }, [el('label', { for: 'authAdd', text: '허용할 사람 추가 (한 줄에 한 사람, 이메일과 이름)' }), input]),
        el('div', { class: 'btnrow' }, [button('명단에 추가', 'sm', add)]),
        note,
        el('div', { class: 'auth-table' }, [el('table', { class: 'ach-table' }, [
          el('thead', {}, [el('tr', {}, ['이름', '이메일', '권한', '최근 로그인', ''].map(t => el('th', { text: t })))]), body])]),
      ])]);
    document.body.appendChild(box);
    act(async () => {});
  }

  /* ---------- 시작 ---------- */
  async function start() {
    screen([el('p', { class: 'note', text: '확인하고 있습니다…' })]);
    try {
      const base = new URL(SDK, document.baseURI).href;
      const [App, AuthM, Fire] = await Promise.all(['app', 'auth', 'firestore-lite'].map(n => import(base + 'firebase-' + n + '.js')));
      A = AuthM; F = Fire;
      const app = App.initializeApp(cfg.firebase);
      auth = A.getAuth(app); auth.languageCode = 'ko';
      db = F.getFirestore(app);
      if (cfg.emulator) {
        A.connectAuthEmulator(auth, cfg.emulator.auth, { disableWarnings: true });
        F.connectFirestoreEmulator(db, cfg.emulator.firestore[0], cfg.emulator.firestore[1]);
      }
      await auth.authStateReady();
      await check();
    } catch (e) {
      console.error(e);
      screen([el('h2', { text: '로그인을 준비하지 못했습니다' }), el('p', { class: 'note', text: '인터넷 연결을 확인하고 새로고침해 주세요. (' + (e.code || e.message) + ')' }),
        button('새로고침', 'sm', () => location.reload())]);
    }
  }

  global.JinroAuth = { enabled: true, ready, fetchData, parseMembers };
  start();
})(window);
