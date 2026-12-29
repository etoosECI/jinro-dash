/* firestore.rules 점검. 에뮬레이터(127.0.0.1:8080)만 쓰고 실제 서버에는 닿지 않는다.
   사용: cd tools/firebase && npx firebase-tools emulators:exec --only firestore --project demo-jinro "node test/rules.mjs" */
const HOST = 'http://127.0.0.1:8080/v1/projects/demo-jinro/databases/(default)/documents';
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = (uid, provider, email, verified = true) => {
  const now = Math.floor(Date.now() / 1000);
  return b64({ alg: 'none', typ: 'JWT' }) + '.' + b64({ iss: 'https://securetoken.google.com/demo-jinro', aud: 'demo-jinro', sub: uid, user_id: uid, iat: now, exp: now + 3600, auth_time: now,
    ...(email ? { email, email_verified: verified } : {}), firebase: { sign_in_provider: provider, identities: {} } }) + '.';
};
const val = v => typeof v === 'boolean' ? { booleanValue: v } : v instanceof Date ? { timestampValue: v.toISOString() } : { stringValue: v };
const enc = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, val(v)]));
const req = async (who, method, path, body) => (await fetch(HOST + path, { method, headers: who ? { Authorization: 'Bearer ' + who } : {}, body: body && JSON.stringify(body) })).status;
const get = (who, p) => req(who, 'GET', '/' + p);
const del = (who, p) => req(who, 'DELETE', '/' + p);
/* now 에 적은 칸은 서버 시각으로 채운다 (앱의 serverTimestamp 와 같다) */
const set = (who, p, o, now = []) => req(who, 'POST', ':commit', { writes: [{ update: { name: HOST.split('/v1/')[1] + '/' + p, fields: enc(o) },
  updateTransforms: now.map(f => ({ fieldPath: f, setToServerValue: 'REQUEST_TIME' })) }] });

const OWNER = 'owner', K1 = 'a'.repeat(64), K2 = 'b'.repeat(64), T = ['consentAt', 'lastLoginAt'];
const A = token('u1', 'anonymous'), B = token('u2', 'anonymous');
const ADMIN = token('ad', 'google.com', 'Boss@Example.com');
const person = (o = {}) => ({ account: 'all', key: K1, name: '홍길동', grade: '고1', school: '경기고등학교', ...o });

let bad = 0, n = 0;
const no = (l, s) => { n++; if (s !== 403) { bad++; console.log('❌ 막혀야 하는데 ' + s + ': ' + l); } };
const yes = (l, s) => { n++; if (s !== 200 && s !== 404) { bad++; console.log('❌ 되어야 하는데 ' + s + ': ' + l); } };

await fetch(HOST.replace('/v1/', '/emulator/v1/'), { method: 'DELETE' });
await set(OWNER, 'admins/boss@example.com', {}); await set(OWNER, 'data/regions.json', { json: '{}' });
await set(OWNER, 'accounts/all', { key: K1, memo: '', active: true, changedAt: new Date() });

no('로그인 없이 자료', await get(null, 'data/regions.json'));
no('비밀번호 없이 자료', await get(A, 'data/regions.json'));
no('틀린 비밀번호로 등록', await set(A, 'people/u1', person({ key: K2 }), T));
no('없는 아이디로 등록', await set(A, 'people/u1', person({ account: 'nope' }), T));
no('이름 없이 등록', await set(A, 'people/u1', person({ name: '' }), T));
no('없는 학년으로 등록', await set(A, 'people/u1', person({ grade: '대1' }), T));
no('정하지 않은 칸 추가', await set(A, 'people/u1', person({ phone: '010' }), T));
no('동의 시각 없이 등록', await set(A, 'people/u1', person(), ['lastLoginAt']));
no('남의 이름으로 등록', await set(A, 'people/u2', person(), T));
yes('맞는 비밀번호로 등록', await set(A, 'people/u1', person(), T));
yes('등록 뒤 자료', await get(A, 'data/regions.json'));
yes('등록 뒤 확인 문서', await get(A, 'check/me'));
yes('내 정보', await get(A, 'people/u1'));
no('다른 사람은 아직 막힘', await get(B, 'data/regions.json'));
no('남의 정보', await get(B, 'people/u1'));
no('이용자가 사용자 목록', await get(A, 'people'));
no('이용자가 자료 전체 목록', await get(A, 'data'));
no('이용자가 비밀번호 변환값', await get(A, 'accounts/all'));
no('이용자가 비밀번호 변경', await set(A, 'accounts/all', { key: K2, memo: '', active: true, changedAt: new Date() }));
no('이용자가 자료 수정', await set(A, 'data/regions.json', { json: 'x' }));
no('이용자가 관리자 등록', await set(A, 'admins/u1', {}));
no('등록 안 된 구글 계정', await get(token('x', 'google.com', 'other@example.com'), 'accounts'));
no('이메일만 같은 비구글 로그인', await get(token('x', 'password', 'boss@example.com'), 'accounts'));
no('확인 안 된 이메일', await get(token('x', 'google.com', 'boss@example.com', false), 'accounts'));
yes('관리자 자료', await get(ADMIN, 'data/regions.json'));
yes('관리자 사용자 목록', await get(ADMIN, 'people'));
no('관리자도 관리자 명단은 못 고침', await set(ADMIN, 'admins/x@example.com', {}));
yes('관리자가 비밀번호 변경', await set(ADMIN, 'accounts/all', { key: K2, memo: '', active: true, changedAt: new Date() }));
no('바뀐 뒤 옛 비밀번호로 들어와 있던 사람', await get(A, 'data/regions.json'));
no('바뀐 뒤 옛 비밀번호로 재등록', await set(A, 'people/u1', person(), T));
yes('새 비밀번호로 재등록', await set(A, 'people/u1', person({ key: K2 }), T));
yes('새 비밀번호로 자료', await get(A, 'data/regions.json'));
yes('관리자가 사용 중지', await set(ADMIN, 'accounts/all', { key: K2, memo: '', active: false, changedAt: new Date() }));
no('중지된 아이디', await get(A, 'data/regions.json'));
yes('다시 사용', await set(ADMIN, 'accounts/all', { key: K2, memo: '', active: true, changedAt: new Date() }));
no('이용자가 남의 정보 삭제', await del(B, 'people/u1'));
yes('관리자가 사용자 삭제', await del(ADMIN, 'people/u1'));
no('삭제된 사람', await get(A, 'data/regions.json'));
yes('관리자가 아이디 삭제', await del(ADMIN, 'accounts/all'));
no('지운 아이디로 등록', await set(A, 'people/u1', person({ key: K2 }), T));

console.log(bad ? `규칙 점검 ${n}건 중 ${bad}건 실패` : `✅ 규칙 점검 ${n}건 모두 통과`);
process.exit(bad ? 1 : 0);
