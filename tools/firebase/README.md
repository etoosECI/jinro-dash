# 로그인을 켠 배포 (Firebase)

저장소의 기본 상태는 **로그인 없음**입니다(`assets/js/auth-config.js` 가 `null`). 아래 순서로 만든 배포본만 로그인이 켜집니다.

- 아이디·비밀번호는 관리자가 화면의 [아이디·사용자 관리]에서 정하고 바꿉니다. 바꾸면 이미 들어와 있던 사람도 막힙니다.
  새 자료를 여는 순간 바로, 화면만 켜 둔 경우에는 5분 안팎 또는 창으로 돌아올 때 막힙니다.
- 이용자는 이름·고등학교·학년을 적고 들어오며, 관리자만 그 목록을 봅니다. 생기부·성적·설계는 서버로 보내지 않습니다.
- 학교 자료(`data/`)는 배포본에 넣지 않고 Firestore에만 올립니다. 실제 차단은 `firestore.rules` 가 합니다.
- **저장소가 공개인 동안에는 자료를 저장소에서 그대로 받을 수 있습니다.** 전환의 마지막에 비공개로 바꿔야 합니다.

## 처음 한 번
1. Firebase 콘솔에서 프로젝트를 만들고(Spark, 무료) Firestore를 서울(`asia-northeast3`)에 만듭니다.
2. Authentication에서 **익명**과 **Google** 로그인을 켭니다. 다른 방식은 켜지 않습니다.
3. 웹 앱을 추가하고 설정값을 `{ "firebase": { … } }` 모양의 JSON 파일로 저장합니다.
4. 서비스 계정 키를 내려받아 `GOOGLE_APPLICATION_CREDENTIALS` 로 지정합니다. **키는 저장소에 넣지 않습니다.**

## 배포할 때마다
```bash
node tools/firebase/upload.mjs <프로젝트ID> --admin <관리자 구글 이메일> --write   # 자료 (바뀐 것만)
node tools/firebase/build.mjs <설정.json>                                          # 배포본(dist)
cd tools/firebase && npx firebase-tools deploy --project <프로젝트ID>              # 규칙과 화면
```

## 점검 (실제 서버에는 닿지 않음)
`firebase-tools` 15 이상은 Java 25가 필요합니다. Java 21이면 14를 쓰세요.
```bash
cd tools/firebase && npx firebase-tools@14 emulators:start --only auth,firestore --project demo-jinro
node tools/firebase/test/rules.mjs      # 규칙. 에뮬레이터 자료를 지우므로 먼저 돌린다
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node tools/firebase/upload.mjs demo-jinro --admin boss@example.com --write
node tools/firebase/build.mjs <에뮬레이터 설정.json>
python3 -m http.server 8930 -d tools/firebase/dist
node tools/firebase/test/login.mjs      # 화면
```
에뮬레이터 설정: `{"firebase":{"apiKey":"demo","authDomain":"demo-jinro.firebaseapp.com","projectId":"demo-jinro","appId":"1:1:web:1"},"emulator":{"auth":"http://127.0.0.1:9099","firestore":["127.0.0.1",8080]}}`

구글 로그인 창 자체는 이 점검에 들어 있지 않습니다. 실제 프로젝트에서 한 번 직접 확인해야 합니다.
