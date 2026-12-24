/* ===========================================================
   record.js — 생기부 파싱 + 입학사정관 관점 진단 엔진
   ★ 무결성 원칙: 기록에 실제로 있는 문장만 근거로 인용한다.
     기록에 없는 활동·수상·성적은 절대 만들어내지 않는다.
     합불 예측은 하지 않는다.
   ★ 개인정보: 모든 처리는 브라우저 안에서만 일어난다(서버 전송 없음).
   =========================================================== */
(function (global) {
  'use strict';

  /* ---------- 1) 식별정보 마스킹 ---------- */
  const MASKS = [
    [/\b\d{6}\s*[-–]\s*[\d*]{7}/g, '[주민등록번호 삭제]'],
    [/\b01[0-9]\s*[-–.\s]?\s*\d{3,4}\s*[-–.\s]?\s*\d{4}\b/g, '[전화번호 삭제]'],
    [/\b0\d{1,2}\s*[-–)]\s*\d{3,4}\s*[-–]\s*\d{4}\b/g, '[전화번호 삭제]'],
    /* 정부24·나이스 발급본은 쌍점 없이 표 칸으로 이름이 찍히고, 쪽마다 신청인·이름이 되풀이된다 */
    [/신청인\s*[:：]?\s*[가-힣A-Za-z]{2,20}/g, '신청인: [삭제]'],
    [/(번\s*호\s*\d{1,3}\s*이\s*름)\s+[가-힣A-Za-z]{2,20}/g, '$1: [삭제]'],
    [/^(.*번\s*호.*이\s*름)[^가-힣\n]{0,12}[가-힣]{2,5}[^가-힣\n]*$/gm, '$1: [삭제]'],   // 스캔본은 칸 선이 | 로 섞여 읽힌다
    [/^(\s*(?:성\s*명|담\s*당\s*자|담임\s*성명))\s+[가-힣]{2,5}\s*$/gm, '$1: [삭제]'],
    [/^(\s*주\s*소)\s*[:：]?\s*\S.*$/gm, '$1: [삭제]'],
    [/^(\s*[1-3]\s+\d{1,2}\s+\d{1,2})\s+[가-힣]{2,4}\s*$/gm, '$1 [담임 이름 삭제]'],
    [/[\w.+-]+@[\w-]+\.[\w.]+/g, '[이메일 삭제]'],
    [/(성\s*명|이\s*름)\s*[:：]\s*\S{2,5}/g, '$1: [삭제]'],
    [/(학\s*번)\s*[:：]?\s*\d{4,}/g, '$1: [삭제]'],
    [/\b\d{4}\s*년\s*\d{1,2}\s*월\s*\d{1,2}\s*일\s*생\b/g, '[생년월일 삭제]'],
    /* 문서확인번호는 생기부 출력물마다 찍히는 발급 식별자다 — 기록 내용이 아니고, 그 자체로 추적이 가능하다 */
    [/(문서\s*확인\s*번호|확인\s*번호|발급\s*번호|접수\s*번호)\s*[:：]?\s*[A-Za-z0-9가-힣]+(\s*[-–]\s*[A-Za-z0-9]+)*/g, '[문서확인번호 삭제]'],
  ];
  function mask(text) {
    let t = String(text || '');
    MASKS.forEach(([re, to]) => { t = t.replace(re, to); });
    return t;
  }

  /* ---------- 2) 영역 분리 ---------- */
  const SECTIONS = [
    { key: 'award',    label: '수상경력',            re: /수상\s*경력/ },
    { key: 'activity', label: '창의적 체험활동',      re: /창의적\s*체험\s*활동/ },
    { key: 'career',   label: '진로희망사항',        re: /진로\s*희망/ },
    { key: 'autonomy', label: '자율활동',            re: /자율\s*활동/ },
    { key: 'club',     label: '동아리활동',          re: /동아리\s*활동/ },
    { key: 'service',  label: '봉사활동',            re: /봉사\s*활동/ },
    { key: 'careerAct',label: '진로활동',            re: /진로\s*활동/ },
    { key: 'setuk',    label: '세부능력 및 특기사항', re: /세부\s*능력\s*(및|,)?\s*특기\s*사항|세특/ },
    { key: 'reading',  label: '독서활동상황',        re: /독서\s*활동/ },
    { key: 'behavior', label: '행동특성 및 종합의견', re: /행동\s*특성\s*(및|,)?\s*종합\s*의견|행특/ },
  ];

  function splitSections(text) {
    const lines = String(text || '').split(/\r?\n/);
    const out = { _etc: [] };
    SECTIONS.forEach(s => { out[s.key] = []; });
    let cur = '_etc';
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      // 짧은 줄이 영역 제목처럼 보이면 구획 전환
      if (line.length <= 40) {
        const hit = SECTIONS.find(s => s.re.test(line));
        if (hit) { cur = hit.key; continue; }
      }
      /* '자율활동: …' 처럼 활동 이름으로 시작하는 줄은 그 자체가 구획이다.
         (창의적 체험활동을 한 덩어리로 붙여넣으면 이 형태로 들어온다.
          이걸 못 잡으면 앞 구획인 수상경력에 통째로 섞여 들어간다) */
      const sub = line.match(/^(자율\s*활동|동아리\s*활동|봉사\s*활동|진로\s*활동)\s*[:：]?\s*/);
      if (sub) {
        const hit = SECTIONS.find(x => x.re.test(sub[1]));
        if (hit) { cur = hit.key; const rest = line.slice(sub[0].length).trim(); out[cur].push(rest || line); continue; }
      }
      out[cur].push(line);
    }
    return out;
  }


  /* ---------- 2-b) 생기부를 '칸'으로 읽어 들인다 ----------
     실제 학교생활기록부는 글이 아니라 '표'입니다. 한 줄이
       1  자율·자치활동  34  학급 1인 1역으로 …
     처럼 [학년][영역][시간][내용] 순서로 붙어 나옵니다.
     그래서 '자율활동:' 같은 말머리를 찾는 방식으로는 읽히지 않습니다.
     여기서는 줄 앞의 학년·영역·시간을 떼어 내고 내용만 남겨
     영역별·과목별·학년별로 나눠 담습니다.

     ★ 읽은 결과는 화면에서 사람이 고칠 수 있어야 합니다(app.js).
       파서는 '초안'을 만들 뿐이고, 분석의 근거가 되는 것은 사람이 저장한 결과입니다. */

  const ACT_ALIAS = [
    { area: '자율활동',   re: /^(자율\s*[·ㆍ‧∙]?\s*자치\s*활동|자율\s*활동|자치\s*[·ㆍ‧∙]?\s*적응\s*활동|자율\s*[·ㆍ‧∙]?\s*자치)/ },
    { area: '동아리활동', re: /^(동아리\s*활동|학술\s*[·ㆍ‧∙]?\s*문화\s*및\s*여가\s*활동)/ },
    { area: '봉사활동',   re: /^(봉사\s*활동\s*실적|봉사\s*활동)/ },
    { area: '진로활동',   re: /^(진로\s*[·ㆍ‧∙]?\s*직업\s*활동|진로\s*활동|진로\s*탐색\s*활동)/ },
  ];
  const ACT_ORDER = ['자율활동', '동아리활동', '봉사활동', '진로활동'];

  const BIG_HEAD = [
    { key: 'award',    re: /^수상\s*경력/ },
    { key: 'career',   re: /^진로\s*희망/ },
    { key: 'activity', re: /^창의적\s*체험\s*활동/ },
    { key: 'subjectHead', re: /^교과\s*학습\s*발달\s*상황/ },
    { key: 'setuk',    re: /^(세부\s*능력\s*(및|,)?\s*특기\s*사항|세특)/ },
    { key: 'reading',  re: /^독서\s*활동/ },
    { key: 'behavior', re: /^(행동\s*특성\s*(및|,)?\s*종합\s*의견|행특)/ },
  ];

  /* 생기부 출력물의 머리말·꼬리말 — 기록 내용이 아니므로 읽지 않는다.
     문서확인번호·발급번호는 그 자체가 식별정보이기도 하다. */
  const DROP_LINE = /^(문서\s*확인\s*번호|확인\s*번호|발급\s*번호|접수\s*번호|발급\s*일자|출력\s*일시|인쇄\s*일시|진위\s*확인|위\s*변조\s*방지|신청인|반\s*\d{1,2}\s*번호|◆?\s*본\s*증명서는|또한\s*문서\s*하단|\[문서확인번호)|번호\s*\d{1,3}\s*이름/;
  const PAGE_MARK = /^(-?\s*\d{1,3}\s*-?|\d{1,3}\s*\/\s*\d{1,3}|쪽|page\s*\d+)$/i;

  /* 줄 앞의 '6.' '②' '■' 같은 장식과 번호를 떼어 낸다 */
  const deco = s => String(s || '').replace(/^\s*\d{0,2}[.)](?!\d)\s*/, '').replace(/^([■□◆◇●○▶▷※*]|[-–—](?!\d))\s*/, '').trim();

  const GRADE_MARK = /^[\(\[（【<〈]?\s*([1-3])\s*학년\s*[\)\]）】>〉]?\s*$/;
  const SEM_MARK   = /^[\(\[（【<〈]?\s*([1-2])\s*학기\s*[\)\]）】>〉]?\s*$/;
  const SEM_PREFIX = /^[\(\[（【<〈]?\s*([1-2])\s*학기\s*[\)\]）】>〉]?\s*/;
  const GRADE_PREFIX = /^[\(\[（【<〈]?\s*([1-3])\s*학년\s*[\)\]）】>〉]?\s*/;
  /* 표 머리글 */
  const TABLE_HEAD = /^(학년|학기)?\s*(영역|교과|과목|시간|특기\s*사항|학점수|원점수|성취도|석차\s*등급|이수\s*시간|창의적)/;

  function cleanBody(s) {
    return String(s || '')
      .replace(/^\(?\s*\d{1,3}\s*시간\s*\)?\s*/, '')   // 앞에 남은 '(30시간)'
      .replace(/^\(?\s*\d{1,3}\s*\)?\s+/, '')          // 앞에 남은 시간 숫자
      .trim();
  }

  /* 접힌 줄을 잇는다. 숫자가 줄 끝에서 잘렸으면(1 / 5.2%) 띄우지 않아야 원래 값이 된다. */
  const joinLine = (a, b) => (a + (/\d$/.test(a) && /^[\d.%]/.test(b) ? '' : ' ') + b).trim();
  /* 문장이 아직 끝나지 않았는가 — 끝나지 않았으면 다음 줄 첫머리의 '2학년'은 새 칸이 아니라 이어지는 말이다 */
  const midSentence = t => !!t && !/([.!?]|함|음|임|됨|짐|남|봄|옴|큼|줌|김|움)$/.test(t.trim());
  /* '2 명의 친구'의 2 는 학년이 아니라 문장 속 숫자다 */
  const COUNTER = /^(명|번|회|차|시간|개|주|학기|학년|인|단계|가지|년|월|일|배|위|등|분|초|점|권|편|팀|건|쪽|장|종)/;
  const HEAD_WORDS = /^(학년|학기|영역|교과|과목|시간|특기사항|특기|사항|학점수?|단위수|이수단위|이수시간|이수|원점수.*|\(표준편차\)|성취도.*|\(수강자수\)|수강자수|분포비율|석차등급|석차|등급|창의적|체험활동상황|체험활동|비고)$/;
  const allHeadWords = s => s.split(/\s+/).every(w => HEAD_WORDS.test(w));

  /* 세특 과목명으로 쓸 만한가 — 문장이 아니라 이름처럼 보이는가 */
  function looksLikeSubject(s, known) {
    const t = String(s || '').trim();
    if (!t || t.length < 2 || t.length > 20) return false;
    if (/[.,。!?]/.test(t)) return false;
    if (/(함|음|임|됨|있음|이다|한다)$/.test(t)) return false;
    if (SEM_MARK.test(t) || GRADE_MARK.test(t)) return false;
    if (/^(세부\s*능력|특기\s*사항|영역|교과|과목|비고|구분)/.test(t)) return false;
    if ((known || []).some(k => k === t)) return true;
    if ((t.match(/\s/g) || []).length > 3) return false;
    return /^[가-힣]/.test(t);
  }

  const SUBJ_BRACKET = /^[「『<＜【]\s*([^」』>＞】]{2,20})\s*[」』>＞】]\s*[:：]?\s*(.*)$/;
  const SUBJ_COLON   = /^([^:：]{2,20})\s*[:：]\s*(.+)$/;

  let _uid = 0;
  const uid = () => 'r' + (++_uid) + '-' + Math.random().toString(36).slice(2, 6);

  function parseRecord(text, knownSubjects) {
    const known = knownSubjects || [];
    const out = { activities: [], setuk: [], behavior: [], reading: [], award: [], dropped: [] };
    const lines = String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);

    let zone = '_etc';          // award | activity | setuk | reading | behavior | subjectHead | _etc
    let grade = '', sem = '';
    let curAct = null, curSetuk = null, curBeh = null;
    let inTable = false;        // 성적표 안 — 머리글부터 세특이 시작될 때까지의 조각은 문장이 아니다

    const pushAct = (area, g, body) => {
      body = cleanBody(body);
      curAct = { id: uid(), area, grade: g || grade || '', text: body };
      out.activities.push(curAct);
      curSetuk = curBeh = null;
    };
    const pushSetuk = (subject, g, s, body) => {
      curSetuk = { id: uid(), grade: g || grade || '', semester: s || sem || '', subject, text: String(body || '').trim() };
      out.setuk.push(curSetuk);
      curAct = curBeh = null;
    };
    const pushBeh = (g, body) => {
      curBeh = { id: uid(), grade: g || grade || '', text: String(body || '').trim() };
      out.behavior.push(curBeh);
      curAct = curSetuk = null;
    };

    for (let li = 0; li < lines.length; li++) {
      const line = deco(lines[li]);
      if (!line) continue;
      /* 학년 칸이 따로 떨어져 '2' 한 글자만 있는 줄 — 쪽번호로 보고 버리면 뒤의 기록이 앞 학년에 붙는다 */
      if (/^[1-3]$/.test(line)) {
        if (zone === 'activity' && ACT_ALIAS.some(a => a.re.test(lines[li + 1] || ''))) { grade = line; continue; }
        if (zone === 'behavior' && Number(line) === (curBeh ? Number(curBeh.grade) || 0 : 0) + 1) { grade = line; curBeh = null; continue; }
      }
      /* ⓪ 문서확인번호·발급정보·쪽번호·마스킹 자국은 조용히 버린다 (화면에도 남기지 않는다) */
      if (DROP_LINE.test(line) || PAGE_MARK.test(line) || /^\[[^\]]{2,14}삭제\]$/.test(line)) continue;

      /* '세 부 능 력 및 특 기 사 항' 처럼 한 글자씩 띄운 머리글은 붙여서 본다 */
      const packed = line.length <= 40 && /(^|\s)[가-힣]\s[가-힣]\s[가-힣]/.test(line) ? line.replace(/\s/g, '') : '';
      /* 쪽이 바뀔 때마다 되풀이되는 표 머리글 — 앞 쪽의 문장이 이어지므로 읽던 칸을 닫지 않는다 */
      if (/^과목세부능력및특기사항$/.test(packed)) { zone = 'setuk'; inTable = false; continue; }
      if (packed && zone === 'activity' && /^창의적체험활동상황$/.test(packed)) continue;
      if (packed && zone === 'behavior' && /^(학년)?행동특성및종합의견$/.test(packed)) continue;
      if (/^(봉사활동실적|학교생활기록부)$/.test(packed)) { zone = '_etc'; curAct = curSetuk = curBeh = null; continue; }
      if (/^해당\s*사항\s*없음$/.test(line)) continue;
      /* ① 큰 영역 머리글 */
      const head = line.length <= 40 && BIG_HEAD.find(h => h.re.test(line) || (packed && h.re.test(packed.replace(/^(학년|과목)/, ''))));
      if (head) {
        inTable = false;
        zone = head.key;
        if (head.key === 'subjectHead' || head.key === 'setuk') sem = sem || '';
        curAct = curSetuk = curBeh = null;
        continue;
      }
      /* ② 학년·학기 표시 줄 */
      let m;
      if ((m = line.match(GRADE_MARK))) { grade = m[1]; curAct = curSetuk = curBeh = null; continue; }
      if ((m = line.match(SEM_MARK)))   { sem = m[1]; curSetuk = null; continue; }
      /* ③ 표 머리글은 버린다 */
      const reading = curAct || curSetuk || curBeh;      // 읽던 문장이 있으면 표 낱말만으로 된 줄만 머리글로 본다
      if (line.length <= 60 && TABLE_HEAD.test(line) && !/[.]/.test(line) && (allHeadWords(line) || (!reading && line.length <= 40))) {
        if (/학점|단위수|원점수/.test(line)) { inTable = true; curSetuk = null; }
        out.dropped.push(line); continue;
      }

      /* ④ 창의적 체험활동 표 행 — [학년] 영역 [시간] 내용 */
      let rest = line, g2 = '';
      const gm = rest.match(/^([1-3])\s+(?=[가-힣])/);
      if (gm) { g2 = gm[1]; rest = rest.slice(gm[0].length); }
      const act = ACT_ALIAS.find(a => a.re.test(rest));
      if (act) {
        if (g2) grade = g2;
        zone = 'activity';
        pushAct(act.area, grade, rest.replace(act.re, ''));
        continue;
      }

      /* ⑤ 세특 */
      if (zone === 'setuk' || zone === 'subjectHead') {
        if (/^[<〈《＜]\s*(진로\s*선택|체육|융합\s*선택|일반\s*선택|공통)[^>〉》＞]{0,14}[>〉》＞]$/.test(line)) { curSetuk = null; out.dropped.push(line); continue; }
        if (inTable && !SUBJ_BRACKET.test(line) && !SUBJ_COLON.test(line)) { out.dropped.push(line); continue; }
        inTable = false;
        if (isGradeLine(line)) { out.dropped.push(line); continue; }   // 성적표 행
        let body = line, g3 = '', s3 = '';
        const gp = body.match(GRADE_PREFIX); if (gp) { g3 = gp[1]; body = body.slice(gp[0].length); }
        const sp = body.match(SEM_PREFIX);   if (sp) { s3 = sp[1]; body = body.slice(sp[0].length); }
        /* '2학년 후배들에게 …' 처럼 이어지는 문장의 첫머리면 학년 표시가 아니다 */
        if (curSetuk && (g3 || s3) && !/^[\(\[（【<〈]/.test(line) && !SUBJ_BRACKET.test(body) && !SUBJ_COLON.test(body)) { body = line; g3 = s3 = ''; }
        if (g3) grade = g3;
        if (s3) sem = s3;
        if (!body) continue;

        let mb = body.match(SUBJ_BRACKET);
        if (mb && looksLikeSubject(mb[1], known)) { pushSetuk(mb[1].trim(), grade, sem, mb[2]); continue; }
        let mc = body.match(SUBJ_COLON);
        if (mc && /\d[:：]\d/.test(body.slice(0, mc[1].length + 2)) && !known.includes(mc[1].trim())) mc = null;   // '1:2 비율' 의 쌍점
        if (mc && looksLikeSubject(mc[1], known)) { pushSetuk(mc[1].trim(), grade, sem, mc[2]); continue; }
        if (curSetuk) { curSetuk.text = joinLine(curSetuk.text, body); continue; }
        /* 과목을 못 가린 줄 — 버리지 않고 '과목 미상'으로 남겨 사람이 고치게 한다 */
        pushSetuk('', grade, sem, body);
        continue;
      }

      /* ⑥ 행동특성 및 종합의견 */
      if (zone === 'behavior') {
        let body = line, g4 = '';
        const bm = body.match(/^([1-3])\s+(?=[가-힣])/);
        if (bm && !(curBeh && COUNTER.test(body.slice(bm[0].length)))) { g4 = bm[1]; body = body.slice(bm[0].length); }
        const gp = body.match(GRADE_PREFIX); if (gp && !(curBeh && midSentence(curBeh.text) && !/^[:：]/.test(body.slice(gp[0].length)))) { g4 = gp[1]; body = body.slice(gp[0].length); }
        if (g4) grade = g4;
        if (curBeh && !g4) { curBeh.text = joinLine(curBeh.text, body); continue; }
        pushBeh(grade, body);
        continue;
      }

      /* ⑦ 독서활동상황 · 수상경력 — 분석에서는 쓰지 않지만 읽은 것은 보여 준다 */
      if (zone === 'reading') {
        let body = line; const gp = body.match(GRADE_PREFIX); if (gp) { grade = gp[1]; body = body.slice(gp[0].length); }
        out.reading.push({ id: uid(), grade, text: body }); continue;
      }
      if (zone === 'award') { out.award.push({ id: uid(), grade, text: line }); continue; }

      /* ⑧ 창의적 체험활동 구획 안에서 영역 없이 이어지는 줄 */
      if (zone === 'activity' && curAct) { curAct.text = curAct.text ? joinLine(curAct.text, line) : cleanBody(line); continue; }

      out.dropped.push(line);
    }

    /* 빈 칸 정리 */
    out.activities = out.activities.filter(x => x.text);
    out.setuk = out.setuk.filter(x => x.text);
    out.behavior = out.behavior.filter(x => x.text);
    return out;
  }

  /* 저장된 '칸'을 진단 엔진이 읽는 구획 모양으로 되돌린다.
     세특은 「과목명」을 앞에 붙여, 과목 귀속이 사람이 확인한 그대로가 되게 한다. */
  function sectionsToParsed(sec) {
    const p = { _etc: [] };
    SECTIONS.forEach(s => { p[s.key] = []; });
    const AREA_KEY = { 자율활동: 'autonomy', 동아리활동: 'club', 봉사활동: 'service', 진로활동: 'careerAct' };
    (sec.activities || []).forEach(a => {
      const k = AREA_KEY[a.area] || 'activity';
      p[k].push(a.text);
    });
    (sec.setuk || []).forEach(x => {
      p.setuk.push((x.subject ? `「${x.subject}」 ` : '') + x.text);
    });
    (sec.behavior || []).forEach(x => p.behavior.push(x.text));
    (sec.reading || []).forEach(x => p.reading.push(x.text));
    (sec.award || []).forEach(x => p.award.push(x.text));
    return p;
  }

  /* 저장된 칸에서 과목 이름만 모은다 — 세특 귀속에 그대로 쓴다 */
  const sectionSubjects = sec => [...new Set((sec.setuk || []).map(x => x.subject).filter(Boolean))];

  /* 사람이 읽을 수 있는 한 덩어리 글로 되돌린다 (리포트·전달용) */
  function sectionsToText(sec) {
    const L = [];
    const byArea = {};
    (sec.activities || []).forEach(a => { (byArea[a.area] = byArea[a.area] || []).push(a); });
    if (Object.keys(byArea).length) {
      L.push('창의적 체험활동상황');
      ACT_ORDER.forEach(area => (byArea[area] || []).forEach(a =>
        L.push(`${area}${a.grade ? `(${a.grade}학년)` : ''}: ${a.text}`)));
    }
    if ((sec.setuk || []).length) {
      L.push('', '세부능력 및 특기사항');
      sec.setuk.forEach(x => L.push(
        `${x.grade ? `(${x.grade}학년` : '('}${x.semester ? ` ${x.semester}학기` : ''}) 「${x.subject || '과목 미상'}」 ${x.text}`));
    }
    if ((sec.behavior || []).length) {
      L.push('', '행동특성 및 종합의견');
      sec.behavior.forEach(x => L.push(`${x.grade ? `${x.grade}학년: ` : ''}${x.text}`));
    }
    if ((sec.reading || []).length) {
      L.push('', '독서활동상황');
      sec.reading.forEach(x => L.push(`${x.grade ? `(${x.grade}학년) ` : ''}${x.text}`));
    }
    return L.join('\n');
  }

  /* 기록에 적힌 그대로의 과목명만 뽑는다 (「과목」·<과목> 형태).
     어느 편제의 과목인지 판단할 때는 이 '날것'을 써야 한다 —
     학교 편제에 맞춰 보정한 이름을 쓰면 판단이 그 편제 쪽으로 기운다. */
  const BRACKET_SUB = /[「『<＜【\[]\s*([가-힣][가-힣A-Za-zⅠⅡⅢ0-9·ㆍ\s]{1,19})\s*[」』>＞】\]]/g;
  function rawSubjects(text) {
    const out = new Set();
    String(text || '').split(/\r?\n/).forEach(raw => {
      const line = raw.trim();
      let m;
      BRACKET_SUB.lastIndex = 0;
      while ((m = BRACKET_SUB.exec(line))) {
        const s = m[1].replace(/\s+/g, ' ').trim();
        if (s.length >= 2 && !/^\d+$/.test(s)) out.add(s);
      }
    });
    return [...out];
  }

  /* ---------- 3) 과목별 세특 추출 ---------- */
  /* 「과목」, <과목>, (과목), '과목:' 형태를 모두 시도 */
  function extractSubjectNotes(sectionLines, knownSubjects) {
    const notes = {};   // 과목 → 문장들
    const subj = (knownSubjects || []).slice().sort((a, b) => b.length - a.length);
    let current = null;
    for (const line of sectionLines) {
      let matched = null;
      const bracket = line.match(/^[「<\[(＜【]\s*([^」>\])＞】]{2,20})\s*[」>\])＞】]/);
      if (bracket) matched = bracket[1].trim();
      if (!matched) {
        const colon = line.match(/^([가-힣A-Za-zⅠⅡ0-9·\s]{2,20})\s*[:：]\s*\S/);
        if (colon && subj.some(s => colon[1].trim() === s)) matched = colon[1].trim();
      }
      if (!matched) {
        const found = subj.find(s => line.slice(0, Math.max(12, s.length + 4)).includes(s));
        if (found) matched = found;
      }
      if (matched) {
        // 정확히 일치하는 과목명을 최우선으로 잡는다.
        // (그렇지 않으면 「물리학」이 "고급 물리학"으로 잘못 흡수된다)
        /* ★ 기록에 없는 과목명을 만들어 내지 않는다.
           「독서」를 '독서 토론과 글쓰기'로 넓혀 잡으면 2015 과정 학생부가
           2022 과목을 이수한 것처럼 보인다 — 적힌 이름을 그대로 쓴다. */
        const norm = subj.find(s => s === matched)
          || subj.find(s => matched.includes(s))
          || matched;
        current = norm;
        notes[current] = notes[current] || [];
        const rest = line.replace(/^[「<\[(＜【]?[^」>\])＞】:：]{0,22}[」>\])＞】:：]?\s*/, '');
        if (rest.length > 4) notes[current].push(rest);
      } else if (current) {
        notes[current].push(line);
      }
    }
    return notes;
  }

  /* ---------- 4) 신호 사전 ---------- */
  const INQUIRY_VERBS = ['탐구', '분석', '실험', '설계', '검증', '측정', '조사', '고찰', '도출', '비교', '모델링', '시뮬레이션', '가설', '보고서', '데이터', '통계', '변인', '재현'];
  const DEPTH_VERBS = ['후속', '심화', '연계', '확장', '추가 탐구', '한계', '개선', '재설계', '문제점'];
  const COMMUNITY = ['협업', '협력', '모둠', '조장', '부장', '멘토', '멘토링', '발표', '토론', '나눔', '배려', '봉사', '리더', '학급', '학생회', '도움', '가르쳐'];
  const READING_HINT = ['읽고', '독서', '책', '저자', '도서'];
  /* 정량 근거(데이터·통계) 신호 — 있으면 '정량적 데이터 근거' 보완점이 뜨지 않는다 */
  const QUANT = ['통계', '데이터', '그래프', '상관', '회귀', '표본', '설문', '수치', '정량', '측정값', '오차', '분포', '평균', '유의', '변인 통제'];
  /* 주도·발표 신호 */
  const LEAD = ['주도', '이끌', '기획', '조장', '부장', '발표', '진행', '제안', '운영', '대표'];
  /* 심화·진로선택 과목 신호 */
  const ADVANCED = /고급|심화|Ⅱ|II|전문|실험|과제 연구|과제 탐구|융합과학|세포와 물질대사|화학 반응의 세계|전자기와 양자|생물의 유전/;

  function count(text, dict) {
    let n = 0; const hits = [];
    for (const w of dict) {
      const c = (text.match(new RegExp(w, 'g')) || []).length;
      if (c) { n += c; hits.push(w); }
    }
    return { n, hits };
  }

  function snippet(lines, keyword, max) {
    for (const l of lines) {
      const i = l.indexOf(keyword);
      if (i >= 0) {
        const start = Math.max(0, i - 30);
        const s = l.slice(start, start + (max || 110)).trim();
        return (start > 0 ? '…' : '') + s + (start + (max || 110) < l.length ? '…' : '');
      }
    }
    return null;
  }

  /* ---------- 5) 진단 ---------- */
  /* ctx = { school, track, major, taken:[], chosen:[], entryGrade } */

  /* ---------- 근거 모음 (상담 진단실이 그대로 쓴다) ----------
     ★ 독서는 '독서활동상황' 칸을 쓰지 않는다. 그 칸은 대입에 반영되지 않으므로,
       창의적 체험활동과 세특 서술 '안에' 녹아 있는 책만 센다. 수상경력도 제외한다.
     ★ 문장은 기록에 있는 그대로 옮긴다 — 요약·각색하지 않는다. */
  const BOOK_RE = /[「『“"']([^」』”"']{2,40})[」』”"']\s*(?:\(([^)]{1,30})\))?/g;
  const READ_HINT = /읽|독서|도서|저자|책|원서|서평|발췌|탐독|완독|저서|번역서/;
  const ACT_KEYS = [['activity', '창의적 체험활동'], ['autonomy', '자율활동'], ['club', '동아리활동'],
    ['service', '봉사활동'], ['careerAct', '진로활동']];

  /* 세특 줄 맨 앞의 「과목명」은 책이 아니다 — 떼고 본다 */
  const stripSubject = line => line.replace(/^[「<\[(＜【][^」>\])＞】]{1,22}[」>\])＞】]\s*/, '');

  function findBooks(line, where, subject) {
    const body = stripSubject(line);
    const out = [];
    BOOK_RE.lastIndex = 0;
    let m;
    while ((m = BOOK_RE.exec(body))) {
      const title = m[1].trim(), author = (m[2] || '').trim();
      if (!title || /^\d+$/.test(title)) continue;
      /* 과목명·활동명이 따옴표에 들어간 경우를 거르기 위해, 저자 표기가 있거나
         같은 문장에 '읽/독서/저자' 같은 말이 있어야 책으로 본다 */
      const near = body.slice(Math.max(0, m.index - 40), m.index + title.length + 40);
      if (!author && !READ_HINT.test(near)) continue;
      out.push({ title, author: author || null, where, subject: subject || null, quote: body.slice(0, 160).trim() });
    }
    return out;
  }

  function buildEvidence(o) {
    const { parsed, setuk, behavior, subjectNotes, ctx } = o;
    const actGroups = ACT_KEYS.map(([k, label]) => ({ label, lines: parsed[k] || [] })).filter(g => g.lines.length);

    /* ① 활동 속 독서 — 창체 + 세특만 */
    const books = [];
    actGroups.forEach(g => g.lines.forEach(l => books.push(...findBooks(l, g.label))));
    Object.entries(subjectNotes).forEach(([sub, lines]) =>
      (lines || []).forEach(l => books.push(...findBooks(l, '세부능력 및 특기사항', sub))));
    const seen = new Set();
    const uniqueBooks = books.filter(b => { const k = b.title; if (seen.has(k)) return false; seen.add(k); return true; });

    /* ② 계열 적합성 — 창체·세특 서술에서 희망 계열·학과 키워드가 걸린 문장 */
    const target = ctx.program || ctx.major || {};
    const kws = [...new Set([].concat(
      target.diagnosisKeywords || [],
      (ctx.major && ctx.major.diagnosisKeywords) || [],
      (target.coreSubjects || []).map(x => String(x).replace(/[ⅠⅡⅢ]|\s/g, '')),
      target.name ? [String(target.name).replace(/(학과|과|계열)$/, '')] : [],
    ))].filter(x => x && x.length >= 2);
    const fitLines = [];
    const pushFit = (line, where, subject) => {
      const hits = kws.filter(k => line.includes(k));
      if (!hits.length) return;
      fitLines.push({ text: line.slice(0, 220).trim(), where, subject: subject || null, hits: [...new Set(hits)].slice(0, 5) });
    };
    actGroups.forEach(g => g.lines.forEach(l => pushFit(l, g.label)));
    Object.entries(subjectNotes).forEach(([sub, lines]) =>
      (lines || []).forEach(l => pushFit(l, '세부능력 및 특기사항', sub)));
    fitLines.sort((a, b) => b.hits.length - a.hits.length || b.text.length - a.text.length);

    /* ③ 공동체 역량 — 대표 서술 셋. 구체적인(길고 신호가 많은) 문장을 고른다 */
    const commSrc = [];
    actGroups.forEach(g => g.lines.forEach(l => commSrc.push({ text: l, where: g.label })));
    (behavior || []).forEach(l => commSrc.push({ text: l, where: '행동특성 및 종합의견' }));
    Object.entries(subjectNotes).forEach(([sub, lines]) =>
      (lines || []).forEach(l => commSrc.push({ text: l, where: '세부능력 및 특기사항', subject: sub })));
    const community = commSrc.map(x => {
      const c = count(x.text, COMMUNITY);
      return { ...x, hits: c.hits.slice(0, 5), n: c.n };
    }).filter(x => x.n)
      .sort((a, b) => b.n - a.n || b.text.length - a.text.length)
      .filter((x, i, arr) => arr.findIndex(y => y.text.slice(0, 24) === x.text.slice(0, 24)) === i)
      .slice(0, 3)
      .map(x => ({ text: x.text.slice(0, 220).trim(), where: x.where, subject: x.subject || null, hits: x.hits }));

    return {
      books: uniqueBooks.slice(0, 12),
      fit: fitLines.slice(0, 8),
      fitKeywords: kws.slice(0, 12),
      community,
      excluded: {
        reading: (parsed.reading || []).length,
        award: (parsed.award || []).length,
        note: '독서활동상황 칸과 수상경력은 대입에 반영되지 않아 근거에서 제외했습니다.',
      },
      sources: actGroups.map(g => `${g.label} ${g.lines.length}줄`).concat(
        setuk.length ? [`세특 ${setuk.length}줄`] : [], (behavior || []).length ? ['행동특성 ' + behavior.length + '줄'] : []),
    };
  }

  function diagnose(parsed, ctx) {
    const major = ctx.major || {};
    const rec = major.recommendedSubjects || [];
    const kw = major.diagnosisKeywords || [];
    const all = Object.values(parsed).flat().join('\n');
    const setuk = parsed.setuk || [];
    const acts = (parsed.activity || []).concat(parsed.autonomy || [], parsed.club || [], parsed.careerAct || [], parsed.service || []);
    const reading = parsed.reading || [];
    const behavior = parsed.behavior || [];

    const subjectNotes = ctx.knownSubjects ? extractSubjectNotes(setuk, ctx.knownSubjects) : {};
    const subjectsInRecord = Object.keys(subjectNotes);

    const axes = [];

    /* --- 학업역량 --- */
    {
      const inq = count(setuk.join('\n'), INQUIRY_VERBS);
      const dep = count(setuk.join('\n'), DEPTH_VERBS);
      const advanced = (ctx.chosen || []).concat(ctx.taken || [])
        .filter(s => /고급|심화|Ⅱ|미적분|전자기|반응의 세계|유전|과제 탐구|융합과학/.test(s));
      const ev = [], gap = [];
      if (inq.n) ev.push({ text: `세특에 탐구형 서술이 ${inq.n}회 나타납니다 (${inq.hits.slice(0, 6).join('·')}).`, quote: snippet(setuk, inq.hits[0]) });
      else gap.push({ text: '세특에서 탐구·분석·실험 같은 탐구 서술을 찾지 못했습니다. 수행평가를 탐구 보고서 형태로 남기면 학업태도·탐구력이 드러납니다.' });
      if (dep.n) ev.push({ text: `후속·심화 탐구의 흔적이 확인됩니다 (${dep.hits.slice(0, 4).join('·')}). 하나의 주제를 끝까지 밀고 간 서사는 평가에서 가장 높게 읽힙니다.`, quote: snippet(setuk, dep.hits[0]) });
      else gap.push({ text: '단발성 탐구는 있으나 "후속 탐구·심화"로 이어진 기록이 보이지 않습니다. 한 주제를 2·3학년에 걸쳐 발전시키는 설계를 권합니다.' });
      if (advanced.length) ev.push({ text: `위계가 높은 과목을 이수(예정)합니다: ${advanced.slice(0, 6).join(', ')}. 도전 수준이 드러납니다.` });
      else gap.push({ text: '진로선택·심화 과목의 이수가 확인되지 않습니다. STEP 4에서 위계 상위 과목을 넣을 수 있는지 확인해 보세요.' });
      axes.push({ key: '학업역량', sub: '학업성취도 · 학업태도 · 탐구력', ev, gap,
        level: score([inq.n >= 6, dep.n >= 1, advanced.length >= 2]) });
    }

    /* --- 진로역량 --- */
    {
      const ev = [], gap = [];
      const takenAll = new Set([].concat(ctx.taken || [], ctx.chosen || [], subjectsInRecord));
      const matchedRec = rec.filter(r => [...takenAll].some(t => t && (r.includes(t) || t.includes(r.replace(/\(.*\)/, '').trim()))));
      const missingRec = rec.filter(r => !matchedRec.includes(r));
      const kwHit = count(all, kw);

      if (matchedRec.length) ev.push({ text: `${major.name || '희망 계열'} 권장 과목 중 ${matchedRec.length}/${rec.length}개가 이수·선택에 포함되어 있습니다: ${matchedRec.slice(0, 8).join(', ')}` });
      else gap.push({ text: `${major.name || '희망 계열'} 권장 과목과 겹치는 과목이 확인되지 않습니다. 계열 적합성을 드러낼 과목을 우선 확보해야 합니다.` });
      if (missingRec.length) gap.push({ text: `아직 확보되지 않은 권장 과목: ${missingRec.slice(0, 8).join(', ')}${missingRec.length > 8 ? ' 외' : ''}. 학교 편제에 개설되어 있다면 우선 검토하고, 미개설이면 개인 심화탐구·동아리로 보완하세요.` });
      if (kwHit.n) ev.push({ text: `기록 전반에서 계열 관련 키워드가 ${kwHit.n}회 확인됩니다 (${kwHit.hits.slice(0, 8).join('·')}).`, quote: snippet(setuk.concat(acts), kwHit.hits[0]) });
      else gap.push({ text: '진로와 직접 연결되는 키워드가 기록에서 확인되지 않습니다. 탐구 주제 자체를 진로 쪽으로 좁히는 편이 좋습니다.' });
      if (reading.length) ev.push({ text: `독서활동 기록 ${reading.length}건이 확인됩니다. 세특의 탐구와 독서가 한 줄기로 이어지면 진로역량이 강하게 읽힙니다.`, quote: reading[0] ? reading[0].slice(0, 110) : null });
      else gap.push({ text: '독서 기록이 확인되지 않습니다. 탐구 주제와 연결된 도서를 STEP 4의 과목별 카드에서 확인해 채워 보세요.' });
      axes.push({ key: '진로역량', sub: '전공 관련 교과 이수 · 진로 탐색 활동', ev, gap,
        level: score([matchedRec.length >= Math.max(3, rec.length * 0.4), kwHit.n >= 3, reading.length >= 1]) });
    }

    /* --- 공동체역량 --- */
    {
      const ev = [], gap = [];
      const src = acts.concat(behavior, setuk).join('\n');
      const c = count(src, COMMUNITY);
      if (c.n) ev.push({ text: `협업·나눔·리더십 관련 서술이 ${c.n}회 확인됩니다 (${c.hits.slice(0, 6).join('·')}).`, quote: snippet(acts.concat(behavior), c.hits[0]) });
      else gap.push({ text: '협업·발표·나눔에 해당하는 서술을 찾지 못했습니다. 모둠 탐구·발표·또래 멘토링을 설계에 넣으면 자연스럽게 남습니다.' });
      if (behavior.length) ev.push({ text: '행동특성 및 종합의견이 기록되어 있습니다. 교과 탐구와 인성 서술이 같은 방향을 가리키는지 점검하세요.' });
      axes.push({ key: '공동체역량', sub: '협업·소통 · 나눔·배려 · 성실성 · 리더십', ev, gap, level: score([c.n >= 4, behavior.length > 0]) });
    }

    /* --- 학교 편제 대조 --- */
    const context = schoolContext(ctx, subjectsInRecord);

    /* --- 심화 탐구 제안 (기록에 있는 것에서 출발) --- */
    const deepen = buildDeepenings(subjectNotes, ctx);

    /* --- 보완점(GAP): 이후 계열·과목 설계로 흘려보낸다 --- */
    const gaps = buildGaps({ all, setuk, acts, behavior, reading, ctx, subjectsInRecord });

    return {
      at: Core.nowKST(),
      gaps,
      counts: {
        chars: all.length,
        sections: Object.entries(parsed).filter(([k, v]) => k !== '_etc' && v.length).map(([k]) => (SECTIONS.find(s => s.key === k) || {}).label).filter(Boolean),
        subjects: subjectsInRecord,
      },
      axes, context, deepen,
      subjectNotes,
      evidence: buildEvidence({ parsed, setuk, behavior, subjectNotes, ctx }),
    };
  }

  /* 기록에서 '약한 축'을 찾아 보완점으로 만든다.
     kind는 이후 설계 화면에서 어떤 과목·주제를 우선 추천할지 결정하는 열쇠다.
       data → 정량·통계 성격의 과목/탐구,  cat → 진로선택·심화 과목,
       lead → 발표·주도형 산출물,          read → 독서-탐구 연결            */
  function buildGaps(o) {
    const gaps = [];
    const body = o.setuk.concat(o.acts, o.behavior).join('\n');
    const quant = count(body, QUANT);
    if (quant.n < 2) gaps.push({
      kind: 'data', label: '정량적 데이터 근거 보완',
      hint: '통계·실측을 결합한 탐구로 주장을 수치로 뒷받침',
      why: quant.n ? `정량 표현이 ${quant.n}회에 그칩니다.` : '기록에서 데이터·통계·측정 관련 서술을 찾지 못했습니다.',
    });

    const chosen = [].concat(o.ctx.taken || [], o.ctx.chosen || [], o.subjectsInRecord || []);
    const adv = chosen.filter(s => ADVANCED.test(s));
    if (adv.length < 2) gaps.push({
      kind: 'cat', label: '전공 심화 교과 이수·탐구 보완',
      hint: '진로선택·심화 과목을 이수하고 그 안에서 탐구를 남기기',
      why: adv.length ? `심화 성격 과목이 ${adv.length}개뿐입니다 (${adv.join(', ')}).` : '진로선택·심화 과목의 이수가 확인되지 않습니다.',
    });

    const lead = count(body, LEAD);
    if (lead.n < 2) gaps.push({
      kind: 'lead', label: '발표·주도 경험 보완',
      hint: '탐구 발표를 직접 이끌어 소통·리더십을 드러내기',
      why: lead.n ? `주도·발표 표현이 ${lead.n}회에 그칩니다.` : '탐구를 주도하거나 발표로 이끈 기록이 보이지 않습니다.',
    });

    if (!o.reading.length) gaps.push({
      kind: 'read', label: '독서–탐구 연결 보완',
      hint: '탐구 주제와 이어지는 도서를 읽고 독서활동에 남기기',
      why: '독서활동 기록이 확인되지 않습니다.',
    });
    return gaps;
  }

  function score(flags) {
    const n = flags.filter(Boolean).length;
    return n >= flags.length ? 'hi' : n >= Math.ceil(flags.length / 2) ? 'mid' : 'lo';
  }

  /* 학교 편제에 비춘 해석: "이 학교에서 가능한 최선의 선택을 했는가" */
  function schoolContext(ctx, subjectsInRecord) {
    const out = [];
    const school = ctx.school, track = ctx.track;
    if (!school || !track) return out;
    const offered = new Set();
    (track.phases || []).forEach(p => (p.options || []).forEach(o => offered.add(o.subject)));
    const rec = (ctx.major && ctx.major.recommendedSubjects) || [];

    const recOffered = rec.filter(r => [...offered].some(o => r.includes(o) || o.includes(r.replace(/\(.*\)/, '').trim())));
    const recNotOffered = rec.filter(r => !recOffered.includes(r));

    if (recOffered.length) out.push({ kind: 'ok', text: `${school.name} 편제에는 희망 계열 권장 과목 중 ${recOffered.length}개가 개설되어 있습니다: ${recOffered.slice(0, 8).join(', ')}` });
    if (recNotOffered.length) out.push({ kind: 'gap', text: `이 학교 편제에 없는 권장 과목: ${recNotOffered.slice(0, 8).join(', ')}. 미개설은 학생 책임이 아니므로, 개인 탐구·동아리·외부 프로그램으로 대체 근거를 만드는 편이 유리합니다.` });

    const chosen = new Set([].concat(ctx.taken || [], ctx.chosen || []));
    const missedButOffered = [...offered].filter(o => rec.some(r => r.includes(o) || o.includes(r)) && !chosen.has(o));
    if (missedButOffered.length) out.push({ kind: 'gap', text: `개설되어 있는데 아직 선택하지 않은 계열 관련 과목: ${missedButOffered.slice(0, 8).join(', ')}. 학교에 있는데 고르지 않은 과목은 "이수 노력" 항목에서 아쉬운 신호가 될 수 있습니다.` });

    const inRecordNotOffered = (subjectsInRecord || []).filter(s => s && !offered.has(s));
    if (inRecordNotOffered.length) out.push({ kind: 'info', text: `기록에는 있으나 현재 선택한 과정의 편제표에서 확인되지 않는 과목: ${inRecordNotOffered.slice(0, 8).join(', ')} — 1학년 공통과목이거나 과정(트랙)이 다를 수 있습니다.` });

    const ach = school.achievement;
    if (ach && ach.byGrade) out.push({ kind: 'info', text: '학교알리미 공시 학업성취(교과군 원점수평균·성취도 분포)를 STEP 2에서 함께 확인할 수 있습니다. 개인 성적이 아닌 학교 평균이므로 상대 위치 참고용입니다.' });
    else out.push({ kind: 'none', text: '이 학교의 학업성취 공시 데이터가 입력되어 있지 않습니다 (데이터 미입력).' });

    return out;
  }

  /* 기록에서 드러난 활동을 한 단계 심화 — 없는 활동은 만들지 않는다 */
  function buildDeepenings(subjectNotes, ctx) {
    const res = (ctx.research && ctx.research.subjects) || {};
    const out = [];
    for (const [subject, lines] of Object.entries(subjectNotes)) {
      const body = lines.join(' ');
      const seed = INQUIRY_VERBS.find(v => body.includes(v));
      const entry = res[subject];
      out.push({
        subject,
        evidence: body.slice(0, 160) + (body.length > 160 ? '…' : ''),
        hasSeed: !!seed,
        topics: entry ? (entry.topics || []) : [],
        design: entry ? entry.design : null,
        books: entry ? (entry.books || []) : [],
        papers: entry ? (entry.papers || []) : [],
        note: entry
          ? '기록에 남은 이 과목의 활동을 아래 주제로 한 단계 확장하면 "후속 탐구" 서사가 만들어집니다.'
          : '이 과목에 대한 사전 검증 탐구자료가 아직 없습니다. 기록에 있는 내용을 바탕으로 상담 시 직접 설계하세요.',
      });
    }
    return out.sort((a, b) => (b.topics.length - a.topics.length) || (b.hasSeed - a.hasSeed)).slice(0, 8);
  }

  /* ---------- 6) PDF 텍스트 추출 (pdf.js 지연 로드) ---------- */
  /* 저장소에 포함한 사본을 먼저 쓰고, 없을 때만 CDN으로 넘어간다.
     학교·학원 망에서 cdnjs가 막혀 PDF 업로드가 통째로 안 되던 문제가 있었다. */
  const PDF_SOURCES = [
    { lib: 'assets/vendor/pdfjs/pdf.min.js', worker: 'assets/vendor/pdfjs/pdf.worker.min.js', label: '저장소 사본' },
    { lib: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
      worker: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js', label: 'CDN' },
  ];
  const BASE = (function () {
    const p = location.pathname;
    return p.endsWith('/') ? p : p.slice(0, p.lastIndexOf('/') + 1);
  })();
  const abs = u => /^https?:/.test(u) ? u : BASE + u;

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error(src + ' 를 불러오지 못했습니다'));
      document.head.appendChild(s);
    });
  }

  /* pdf.js의 텍스트 조각을 '줄'로 되돌린다.
     예전에는 한 페이지를 통째로 한 줄로 이어 붙였다. 그러면 생기부의
     교과학습발달상황 표(줄 단위로 읽는다)가 한 줄도 잡히지 않는다. */
  function pageLines(items) {
    const lines = [];
    let buf = '', lastY = null, lastEnd = null;
    const flush = () => { const t = buf.replace(/\s+/g, ' ').trim(); if (t) lines.push(t); buf = ''; lastEnd = null; };
    (items || []).forEach(it => {
      const str = it.str == null ? '' : String(it.str);
      const tr = it.transform || [];
      const y = tr.length > 5 ? Math.round(tr[5]) : null;
      const x = tr.length > 4 ? tr[4] : null;
      if (lastY != null && y != null && Math.abs(y - lastY) > 2) flush();      // 줄이 바뀜
      if (buf && x != null && lastEnd != null && (x - lastEnd > 1 || x < lastEnd - 4)) buf += ' ';  // 칸이 떨어져 있으면 띄어쓰기
      buf += str;
      if (x != null) lastEnd = x + (Number(it.width) || 0);
      if (y != null) lastY = y;
      if (it.hasEOL) flush();
    });
    flush();
    return lines;
  }

  let pdfjsPromise = null;
  function loadPdfJs() {
    if (pdfjsPromise) return pdfjsPromise;
    pdfjsPromise = (async () => {
      const tried = [];
      for (const src of PDF_SOURCES) {
        try {
          await loadScript(abs(src.lib));
          if (!global.pdfjsLib) throw new Error('pdfjsLib 전역이 만들어지지 않았습니다');
          global.pdfjsLib.GlobalWorkerOptions.workerSrc = abs(src.worker);
          return global.pdfjsLib;
        } catch (e) { tried.push(`${src.label}: ${e.message}`); }
      }
      throw new Error('PDF 판독기를 불러오지 못했습니다 (' + tried.join(' / ') +
        '). assets/vendor/pdfjs 폴더가 함께 업로드됐는지 확인해 주세요. 그동안은 생기부 내용을 복사해 아래에 붙여넣으시면 똑같이 진단됩니다.');
    })();
    pdfjsPromise.catch(() => { pdfjsPromise = null; });   // 실패는 캐시하지 않는다
    return pdfjsPromise;
  }

  async function readFile(file) {
    if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
      const pdfjsLib = await loadPdfJs();
      const buf = await file.arrayBuffer();
      let doc;
      try {
        doc = await pdfjsLib.getDocument({ data: buf }).promise;
      } catch (e) {
        if (/password/i.test(e.message || '')) {
          throw new Error('암호가 걸린 PDF입니다. 암호를 풀어 저장한 뒤 다시 올려 주세요.');
        }
        throw new Error('PDF를 여는 데 실패했습니다: ' + (e.message || '알 수 없는 오류'));
      }
      let text = '', carry = null;
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const r = await global.GradeTable.readPage(page, pdfjsLib, carry, pageLines);
        carry = r.carry;
        text += r.lines.join('\n') + '\n';
      }
      if (text.replace(/\s/g, '').length < 30) {
        /* 글자가 없는 PDF = 스캔·사진본. 던지되, 호출하는 쪽이 OCR을 권할 수 있게 표시한다. */
        const e = new Error(`${doc.numPages}쪽을 모두 읽었지만 글자가 거의 없습니다. 스캔하거나 사진으로 만든 PDF라서 안에 든 것이 글자가 아니라 이미지입니다.`);
        e.needsOcr = true;
        e.numPages = doc.numPages;
        throw e;
      }
      return text;
    }
    if (/\.hwpx?$/i.test(file.name)) {
      throw new Error('한글(.hwp/.hwpx) 파일은 브라우저에서 직접 열 수 없습니다. 한글에서 내용을 복사해 붙여넣기 해 주세요.');
    }
    return await file.text();
  }

  /* ---------- 7) 스캔 PDF에서 글자 읽기 (OCR · 브라우저 안에서만) ----------
     생기부는 미성년자의 민감 개인정보라, 외부 OCR 서비스로 보내지 않는다.
     엔진(tesseract.js)과 한국어 학습 데이터를 저장소에 함께 두고 이 브라우저에서 처리한다. */
  const TESS_DIR = 'assets/vendor/tesseract/';
  let tessPromise = null;
  function loadTesseract() {
    if (tessPromise) return tessPromise;
    tessPromise = (async () => {
      await loadScript(abs(TESS_DIR + 'tesseract.min.js'));
      if (!global.Tesseract) throw new Error('OCR 엔진을 불러오지 못했습니다. assets/vendor/tesseract 폴더가 함께 업로드됐는지 확인해 주세요.');
      return global.Tesseract;
    })();
    tessPromise.catch(() => { tessPromise = null; });
    return tessPromise;
  }

  /* OCR이 흔히 틀리는 모양만 바로잡는다 — 내용을 고치지는 않는다.
     특히 세특의 「과목명」은 진단이 과목을 찾는 단서라서, 닫는 낫표가 깨지면 과목이 통째로 안 잡힌다. */
  function tidyOcr(s) {
    return String(s || '')
      .replace(/「([^」\n]{1,24}?)\s*[|ｌlI丨ㅣ·]\s*(?=\s|$)/gm, '「$1」')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  async function ocrFile(file, opts) {
    const o = opts || {};
    const [Tess, pdfjsLib] = await Promise.all([loadTesseract(), loadPdfJs()]);
    const buf = await file.arrayBuffer();
    const doc = await pdfjsLib.getDocument({ data: buf }).promise;
    const total = doc.numPages;
    if (o.onStage) o.onStage('엔진 준비 중…', 0, total);

    /* 한글은 한국어 자료로, 성적표의 숫자·성취도 칸은 영문 자료로 읽는다.
       한국어 자료로 읽으면 'A'가 '스', 'B'가 '8'로 바뀌는 일이 잦다. */
    const make = lang => Tess.createWorker(lang, 1, {
      workerPath: abs(TESS_DIR + 'worker.min.js'),
      corePath: abs(TESS_DIR),
      langPath: abs(TESS_DIR + 'lang'),
      gzip: true,
    });
    const made = await Promise.allSettled([make('kor'), make('eng')]);
    const stop = () => Promise.all(made.map(m => (m.value ? m.value.terminate().catch(() => {}) : null)));
    const failed = made.find(m => m.status === 'rejected');
    if (failed) { await stop(); throw new Error('OCR 학습 자료를 불러오지 못했습니다: ' + ((failed.reason && failed.reason.message) || failed.reason)); }
    const workers = { kor: made[0].value, num: made[1].value };
    let text = '';
    try {
      const state = { carry: null };
      for (let i = 1; i <= total; i++) {
        if (o.isCancelled && o.isCancelled()) throw new Error('사용자가 중단했습니다.');
        if (o.onStage) o.onStage(`${i}쪽 읽는 중…`, i - 1, total);
        const page = await doc.getPage(i);
        const vp = page.getViewport({ scale: global.GradeScan.DPI / 72 });   // 작은 숫자의 소수점까지 보이는 크기
        const cv = document.createElement('canvas');
        cv.width = vp.width; cv.height = vp.height;
        await page.render({ canvasContext: cv.getContext('2d', { willReadFrequently: true }), viewport: vp }).promise;
        text += (await global.GradeScan.readPage(cv, workers, state)) + '\n';
        cv.width = cv.height = 0;                            // 메모리 반환
      }
    } finally {
      await stop();
    }
    if (o.onStage) o.onStage('마무리 중…', total, total);
    return tidyOcr(text);
  }

  /* ---------- 8) 교과학습발달상황 표에서 과목 성적 읽기 ----------
     실제로 읽는 일은 gradetable.js 가 한다. 읽은 결과는 반드시 사람이 검수한다. */
  const { AREA_FIX, parseGrades, checkRow, isGradeLine } = global.GradeTable;

  /* 국·수·영·사·과 5교과를 학기별로 집계 — 평균 등급·평균 원점수·이수단위 합 */
  const CORE5 = ['국어', '수학', '영어', '사회', '과학'];
  function summarizeGrades(rows) {
    const list = (rows || []).filter(r => r && r.subject);
    const key = r => `${r.grade}-${r.semester}`;
    const terms = [...new Set(list.map(key))].sort();
    const area = r => (r.area === '한국사' ? '사회' : r.area);
    const w = (arr, f) => {                                   // 이수단위 가중평균
      let s = 0, c = 0;
      arr.forEach(r => { const v = f(r); if (v == null) return; const u = Number(r.credits) || 1; s += v * u; c += u; });
      return c ? Math.round((s / c) * 100) / 100 : null;
    };
    const byArea = {};
    CORE5.forEach(a => {
      const mine = list.filter(r => area(r) === a);
      byArea[a] = {
        subjects: mine.length,
        credits: mine.reduce((n, r) => n + (Number(r.credits) || 0), 0),
        rank: w(mine, r => r.rank), raw: w(mine, r => r.rawScore),
        terms: terms.map(t => {
          const m2 = mine.filter(r => key(r) === t);
          return { term: t, rank: w(m2, r => r.rank), raw: w(m2, r => r.rawScore), credits: m2.reduce((n, r) => n + (Number(r.credits) || 0), 0) };
        }).filter(x => x.rank != null || x.raw != null),
      };
    });
    const ranked = CORE5.filter(a => byArea[a].rank != null);
    const all = w(list, r => r.rank);
    const best = ranked.slice().sort((a, b) => byArea[a].rank - byArea[b].rank);
    return {
      terms, byArea,
      overallRank: all,
      overallRaw: w(list, r => r.rawScore),
      totalCredits: list.reduce((n, r) => n + (Number(r.credits) || 0), 0),
      spread: ranked.length > 1 ? Math.round((byArea[best[best.length - 1]].rank - byArea[best[0]].rank) * 100) / 100 : null,
      strong: best.slice(0, 2), weak: best.slice(-2).reverse(),
      subjectCount: list.length,
    };
  }

  /* ---------- 9) 교과 성적 엑셀 양식 (내려받기 · 올리기) ----------
     생기부 표를 못 읽는 경우가 있어, 직접 채워 넣는 길을 함께 둔다.
     엔진(SheetJS)은 저장소에 포함한다 — 망에서 CDN이 막혀도 동작해야 한다. */
  const XLSX_SRC = 'assets/vendor/xlsx/xlsx.mini.min.js';
  let xlsxPromise = null;
  function loadXlsx() {
    if (xlsxPromise) return xlsxPromise;
    xlsxPromise = (async () => {
      await loadScript(abs(XLSX_SRC));
      if (!global.XLSX) throw new Error('엑셀 모듈을 불러오지 못했습니다. assets/vendor/xlsx 폴더가 함께 업로드됐는지 확인해 주세요.');
      return global.XLSX;
    })();
    xlsxPromise.catch(() => { xlsxPromise = null; });
    return xlsxPromise;
  }

  const DIST_COLS = ['A비율(%)', 'B비율(%)', 'C비율(%)', 'D비율(%)', 'E비율(%)'];
  const GRADE_COLS = ['학년', '학기', '교과', '과목', '이수단위', '원점수', '과목평균', '표준편차', '성취도', ...DIST_COLS, '수강자수', '석차등급'];
  const COL_KEY = { 학년: 'grade', 학기: 'semester', 교과: 'area', 과목: 'subject', 이수단위: 'credits',
    원점수: 'rawScore', 과목평균: 'mean', 표준편차: 'stdev', 성취도: 'achievement', 수강자수: 'takers', 석차등급: 'rank' };

  /* 빈 양식에 넣는 보기 — 교육과정마다 학생부에 적히는 칸이 다르다 */
  const SAMPLE_ROWS = {
    2022: [
      { grade: 1, semester: 1, area: '국어', subject: '공통국어1', credits: 4, rawScore: 92, mean: 71.2, achievement: 'A', dist: { A: 21.4, B: 24.6, C: 22.1, D: 18.3, E: 13.6 }, takers: 312, rank: 2 },
      { grade: 1, semester: 1, area: '수학', subject: '공통수학1', credits: 4, rawScore: 84, mean: 65.4, achievement: 'B', dist: { A: 15.2, B: 20.8, C: 21.5, D: 19.4, E: 23.1 }, takers: 312, rank: 2 },
    ],
    2015: [
      { grade: 2, semester: 1, area: '수학', subject: '수학Ⅰ', credits: 4, rawScore: 88, mean: 65.4, stdev: 14.1, achievement: 'B', takers: 312, rank: 3 },
      { grade: 3, semester: 1, area: '수학', subject: '기하', credits: 3, rawScore: 91, mean: 74.6, achievement: 'A', dist: { A: 48.3, B: 30.2, C: 21.5 }, takers: 118 },
    ],
  };

  /* 내려받을 양식 — 이미 읽은 성적이 있으면 그 값을 채워서 준다.
     2022 개정은 표준편차가 적히지 않으므로 그 칸을 빼고 준다(값이 이미 있으면 남긴다). */
  async function gradeWorkbook(rows, curr) {
    const XLSX = await loadXlsx();
    const cur = curr === '2015' ? '2015' : '2022';
    const src = rows && rows.length ? rows : SAMPLE_ROWS[cur];
    const cols = GRADE_COLS.filter(c => c !== '표준편차' || cur === '2015' || src.some(r => r.stdev != null && r.stdev !== ''));
    const body = src.map(r => cols.map(c => {
      const v = DIST_COLS.includes(c) ? (r.dist || {})[c[0]] : r[COL_KEY[c]];
      return v == null ? '' : v;
    }));
    const ws = XLSX.utils.aoa_to_sheet([cols, ...body]);
    ws['!cols'] = cols.map(c => ({ wch: c === '과목' ? 18 : 10 }));
    const guide = XLSX.utils.aoa_to_sheet([
      ['성취도별 분포비율 적는 법'],
      ['학생부의 「성취도별 분포비율」 칸에 A(21.4) B(24.6) … 처럼 적힌 숫자를 A비율~E비율 칸에 하나씩 옮겨 적습니다. 합은 100이 되어야 합니다.'],
      [Dist.RULES[2022]], [Dist.RULES[2015]],
      ['학생부에 없는 값은 비워 두세요. 어림해서 채우면 해석이 틀어집니다.'],
      [], ['각 비율이 뜻하는 것'],
      ...Dist.MEANING.map(([k, t]) => [`${k}: ${t}`]),
    ]);
    guide['!cols'] = [{ wch: 130 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '교과성적');
    XLSX.utils.book_append_sheet(wb, guide, '작성 안내');
    return { XLSX, wb };
  }

  async function downloadGradeTemplate(rows, filename, curr) {
    const { XLSX, wb } = await gradeWorkbook(rows, curr);
    /* XLSX.writeFile에 맡기면 브라우저에 따라 파일 이름이 'download'로 떨어진다.
       직접 Blob을 만들어 이름을 지정한다. */
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename || '교과성적_양식.xlsx';
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
  }

  /* 올린 엑셀·CSV → 성적 행 */
  async function readGradeFile(file) {
    const XLSX = await loadXlsx();
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const sheet = wb.Sheets['교과성적'] || wb.Sheets[wb.SheetNames[0]];
    if (!sheet) throw new Error('시트를 찾지 못했습니다.');
    const aoa = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false });
    if (!aoa.length) throw new Error('내용이 비어 있습니다.');
    /* 머리글 줄을 찾는다 — 사람이 위에 메모를 적어 두는 일이 흔하다 */
    let h = aoa.findIndex(r => (r || []).some(c => String(c).replace(/\s/g, '') === '과목'));
    if (h < 0) h = 0;
    const head = (aoa[h] || []).map(c => String(c).replace(/\s/g, ''));
    const idx = {};
    GRADE_COLS.forEach(c => { const i = head.indexOf(c.replace(/\s/g, '')); if (i >= 0) idx[COL_KEY[c]] = i; });
    /* 분포비율 — A~E 다섯 칸, 또는 "A(21.4) B(24.6) …"를 통째로 적은 한 칸 */
    const distIdx = {};
    head.forEach((c, i) => {
      const m = /비율|분포/.test(c) && c.match(/[A-Ea-e]/g);
      if (m && m.length === 1) distIdx[m[0].toUpperCase()] = i;
    });
    const distText = head.findIndex(c => /분포비율/.test(c) && !/[A-E]/i.test(c));
    const pct = v => num(String(v == null ? '' : v).replace('%', ''));
    const readDist = r => {
      const d = Dist.clean(Object.fromEntries(Object.entries(distIdx).map(([k, i]) => [k, pct(r[i])])));
      if (!d) return distText >= 0 ? Dist.parse(r[distText]) : null;
      /* 엑셀 '백분율' 서식 칸은 21.4%가 0.214로 저장된다 */
      if (Object.keys(d).length > 1 && Dist.LV.reduce((n, k) => n + (d[k] || 0), 0) <= 1.05) Object.keys(d).forEach(k => { d[k] = Math.round(d[k] * 1000) / 10; });
      return d;
    };
    if (idx.subject == null) throw new Error('"과목" 열을 찾지 못했습니다. 내려받은 양식의 머리글을 그대로 두고 값만 채워 주세요.');
    const num = v => { const t = String(v == null ? '' : v).trim(); return t === '' ? null : (isNaN(Number(t)) ? null : Number(t)); };
    const rows = [];
    for (let i = h + 1; i < aoa.length; i++) {
      const r = aoa[i] || [];
      const subject = String(r[idx.subject] == null ? '' : r[idx.subject]).trim();
      if (!subject) continue;
      const ach = String(r[idx.achievement] == null ? '' : r[idx.achievement]).trim().toUpperCase();
      rows.push({
        grade: num(r[idx.grade]) || 1,
        semester: num(r[idx.semester]) === 2 ? 2 : 1,
        area: AREA_FIX[String(r[idx.area] == null ? '' : r[idx.area]).replace(/\s/g, '')] || String(r[idx.area] == null ? '' : r[idx.area]).trim() || '기타',
        subject,
        credits: num(r[idx.credits]), rawScore: num(r[idx.rawScore]), mean: num(r[idx.mean]), stdev: num(r[idx.stdev]),
        achievement: /^[A-E]$/.test(ach) ? ach : null, dist: readDist(r),
        takers: num(r[idx.takers]), rank: num(r[idx.rank]),
      });
    }
    if (!rows.length) throw new Error('과목이 하나도 없습니다. "과목" 열에 과목명을 적어 주세요.');
    return rows;
  }

  global.Record = { mask, splitSections, parseRecord, sectionsToParsed, sectionsToText, sectionSubjects, ACT_ORDER, extractSubjectNotes, rawSubjects, diagnose, readFile, ocrFile, tidyOcr, parseGrades, checkRow, summarizeGrades, downloadGradeTemplate, readGradeFile, GRADE_COLS, SECTIONS };
})(window);
