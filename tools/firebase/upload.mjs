/* data/ 의 JSON 을 Firestore 로 올린다. 지난번과 달라진 파일만 올리고, 없어진 파일은 지운다.
   사용: node tools/firebase/upload.mjs <프로젝트ID> [--admin 이메일] [--write]     (--write 가 없으면 미리보기)
   --admin : 첫 관리자를 명단에 넣는다 (이미 있으면 관리자로 바꾼다)
   준비: npm install firebase-admin, 그리고 GOOGLE_APPLICATION_CREDENTIALS 에 서비스 계정 키 경로.
   ⚠️ 서비스 계정 키는 저장소에 넣지 않는다. */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA = join(dirname(fileURLToPath(import.meta.url)), '../../data');
const args = process.argv.slice(2), projectId = args[0], write = args.includes('--write');
const admin = args.includes('--admin') ? String(args[args.indexOf('--admin') + 1] || '').trim().toLowerCase() : null;
if (!projectId || projectId.startsWith('--') || (admin !== null && !admin.includes('@'))) {
  console.error('사용: node tools/firebase/upload.mjs <프로젝트ID> [--admin 이메일] [--write]'); process.exit(1);
}
const require = createRequire(join(process.cwd(), 'x.js'));
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
initializeApp({ projectId });
const db = getFirestore(), col = db.collection('data');

const local = new Map();
for (const f of readdirSync(DATA, { recursive: true, withFileTypes: true })) {
  if (!f.isFile() || !f.name.endsWith('.json')) continue;
  const path = join(f.parentPath, f.name);
  const json = JSON.stringify(JSON.parse(readFileSync(path, 'utf8')));
  if (Buffer.byteLength(json) > 1_000_000) throw new Error(path + ': 1MB가 넘어 올릴 수 없습니다. 파일을 나눠 주세요.');
  local.set(relative(DATA, path).replace(/[\\/]/g, '~'), { json, hash: createHash('sha256').update(json).digest('hex') });
}
const remote = new Map((await col.select('hash').get()).docs.map(d => [d.id, d.get('hash')]));
const put = [...local].filter(([id, v]) => remote.get(id) !== v.hash);
const del = [...remote.keys()].filter(id => !local.has(id));
console.log(`자료 ${local.size}개 중 올릴 것 ${put.length}개, 지울 것 ${del.length}개`);

if (write) {
  const w = db.bulkWriter();
  const jobs = [...put.map(([id, v]) => w.set(col.doc(id), v)), ...del.map(id => w.delete(col.doc(id)))];
  await Promise.all([...jobs, w.close()]);
  if (admin) {
    const ref = db.doc('members/' + admin), old = await ref.get();
    if (old.exists) await ref.update({ role: 'admin', active: true });
    else await ref.set({ name: '', role: 'admin', active: true, addedBy: 'upload.mjs', addedAt: FieldValue.serverTimestamp() });
  }
  console.log('올렸습니다.' + (admin ? ' 관리자: ' + admin : ''));
} else console.log('미리보기입니다. 실제로 올리려면 --write 를 붙이세요.');
