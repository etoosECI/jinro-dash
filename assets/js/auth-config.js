/* 로그인 설정. null 이면 로그인 없이 예전처럼 data/ 폴더를 바로 읽는다.
   로그인을 켠 배포본에서는 tools/firebase/build.mjs 가 이 파일을 새로 써 넣는다.
   (여기 들어가는 Firebase 웹 설정값은 비밀번호가 아니다. 접근은 firestore.rules 가 막는다.) */
window.JINRO_AUTH = null;
