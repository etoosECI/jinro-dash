/* 로그인을 켠 배포본을 tools/firebase/dist 에 만든다. 학교 자료(data/)는 넣지 않는다.
   사용: node tools/firebase/build.mjs <설정.json>
   설정.json = { "firebase": { apiKey, authDomain, projectId, appId } }  (Firebase 콘솔의 웹 앱 설정값) */
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '../..'), OUT = join(HERE, 'dist');
const file = process.argv[2];
if (!file) { console.error('설정 파일을 적어 주세요: node tools/firebase/build.mjs <설정.json>'); process.exit(1); }
const cfg = JSON.parse(readFileSync(file, 'utf8'));
if (!cfg.firebase?.projectId || !cfg.firebase?.apiKey) { console.error('설정에 firebase.projectId 와 apiKey 가 필요합니다.'); process.exit(1); }

rmSync(OUT, { recursive: true, force: true });
for (const f of ['index.html', 'assets']) cpSync(join(ROOT, f), join(OUT, f), { recursive: true });
writeFileSync(join(OUT, 'assets/js/auth-config.js'), 'window.JINRO_AUTH = ' + JSON.stringify(cfg) + ';\n');
if (existsSync(join(OUT, 'data'))) throw new Error('배포본에 자료가 들어갔습니다');
console.log('배포본을 만들었습니다: ' + OUT);
