/* ===========================================================
   gradetable.js — 생기부 '교과학습발달상황' 성적표 읽기
   성적표는 글이 아니라 표다. 합쳐진 학기 칸, 칸 안에서 접힌 분포비율 때문에
   글자를 순서대로 이어 붙이면 한 과목이 여러 줄로 쪼개져 숫자가 옆 과목으로 섞인다.
   그래서 ① 표의 선으로 칸을 나눠 한 과목을 한 줄로 되돌리고(readTables)
         ② 그 줄에서 값을 읽는다(parseRow · parseGrades).
   한 줄의 모양
     2015 개정  1 국어 문학 4 91/75.2(13.4) A(259) 2
     진로 선택  1 수학 기하 3 87/71.4 A(62) A(45.2) B(32.3) C(22.5)
     2022 개정  1 국어 공통국어1 4 88/71.2 B A(24.4) B(27.6) C(20.2) D(14.7) E(13.1) 3 312
     등급 없음  1 체육 체육1 2 A   /   1 교양 진로와 직업 1 P
   ★ 확실하지 않은 숫자는 추측해서 채우지 않는다. 비워 두고 checkRow 로 알린다.
   =========================================================== */
(function (global) {
  'use strict';

  const AREA_FIX = {
    국어: '국어', 수학: '수학', 영어: '영어', 과학: '과학', 한국사: '한국사',
    사회: '사회', '사회(역사/도덕포함)': '사회', 역사: '사회', 도덕: '사회',
    체육: '체육', 예술: '예술', '예술(음악/미술)': '예술',
    '기술·가정': '기술·가정', 기술가정: '기술·가정', '기술·가정/정보': '기술·가정',
    '제2외국어/한문': '제2외국어', '기술·가정/제2외국어/한문/교양': '기술·가정',
    정보: '정보', 제2외국어: '제2외국어', 한문: '한문', 교양: '교양',
  };
  /* 묶음 교과(기술·가정/제2외국어/한문/교양)는 과목명으로 실제 교과를 가린다. 못 가리면 묶음의 첫 교과로 둔다. */
  const GROUP_AREA = /제2외국어|한문|교양/;
  const SUBJECT_AREA = [
    [/^(독일어|프랑스어|스페인어|중국어|일본어|러시아어|아랍어|베트남어)|(독일|프랑스|스페인어권|중국|일본|러시아|아랍|베트남)\s*문화/, '제2외국어'],
    [/한문|한자/, '한문'],
    [/^정보|인공지능|데이터\s*과학|소프트웨어|프로그래밍/, '정보'],
    [/^(철학|논리|논술|심리학|교육학|교육의\s*이해|종교|삶과\s*종교|진로와\s*직업|보건|환경|실용\s*경제|생태와\s*환경|인간과\s*(철학|심리)|논리와\s*사고|인간과\s*경제활동)/, '교양'],
  ];

  /* 전각 숫자·기호와 여러 가운뎃점을 한 가지로 맞춘다. 과목명의 Ⅰ·Ⅱ는 건드리지 않는다. */
  const plain = s => String(s == null ? '' : s)
    .replace(/[\uFF01-\uFF5E]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/[ㆍ・･‧∙•⋅]/g, '·').replace(/[∕⁄]/g, '/')
    .replace(/[\u00A0\u2000-\u200B\u3000\uFEFF]/g, ' ').replace(/\s+/g, ' ').trim();
  const compact = s => plain(s).replace(/\s/g, '');
  const num = v => (v == null || v === '' ? null : Number(v));

  /* 교과명은 칸이 좁아 '교 / 양' 처럼 글자 중간에서도 접힌다 → 글자 사이 공백을 허용한다 */
  const AREA_RE = new RegExp('^(' + Object.keys(AREA_FIX).sort((a, b) => b.length - a.length)
    .map(a => [...a].map(c => c.replace(/[()/]/g, '\\$&')).join('\\s*')).join('|') + ')(?=\\s|$)');

  const NUM = '\\d{1,3}(?:\\.\\d{1,2})?';
  const SCORE_RE = new RegExp(`^(${NUM})\\s*/\\s*(${NUM})(?![\\d.])\\s*(?:\\(\\s*(${NUM})\\s*\\))?\\s*`);
  const LETTER_RE = /^([A-E])(?![A-Za-z가-힣])\s*(?:\(\s*(\d{1,4}(?:\.\d+)?)\s*%?\s*\))?[\s,]*/;
  const DIST_ONLY = /^(?:[A-E]\s*\(\s*\d{1,3}(?:\.\d+)?\s*%?\s*\)[\s,]*)+$/;

  /* 이수단위 뒤쪽(원점수부터 끝까지)을 읽는다. 한 글자라도 모르는 것이 남으면 null. */
  function parseTail(tail) {
    let s = tail.trim(), m;
    const r = { rawScore: null, mean: null, stdev: null, achievement: null, takers: null, rank: null, dist: null };
    if ((m = s.match(SCORE_RE))) { r.rawScore = num(m[1]); r.mean = num(m[2]); r.stdev = num(m[3]); s = s.slice(m[0].length); }
    if ((m = s.match(/^P(?![A-Za-z가-힣])\s*/))) { r.achievement = 'P'; s = s.slice(m[0].length).replace(/^P(\s|$)/, ''); }
    const letters = [];
    while ((m = s.match(LETTER_RE))) { letters.push([m[1], num(m[2])]); s = s.slice(m[0].length); }
    if (r.rawScore == null && !letters.length && r.achievement == null) return null;

    if (letters.length) {
      /* 'A(259) A(25.5) B(20.5) …' 의 첫 글자는 성취도, 'A(25.5) B(20.5) …' 로 시작하면 성취도 칸이 빈 것 */
      const onlyDist = letters.length > 1 && letters[0][0] === 'A' && letters[1][0] === 'B' && letters[0][1] != null;
      const dist = onlyDist ? letters : letters.slice(1);
      if (!onlyDist) { r.achievement = letters[0][0]; r.takers = letters[0][1]; }
      if (dist.length) {
        if (dist.some((x, i) => x[0] !== 'ABCDE'[i] || x[1] == null)) return null;
        r.dist = {};
        dist.forEach(x => { r.dist[x[0]] = x[1]; });
      }
    }
    /* 남은 것은 석차등급과 수강자수. '·'은 '산출하지 않음' 표시라 자리만 차지한다. */
    const rest = [];
    while ((m = s.match(/^(?:(\d{1,4}(?:\.\d)?)\s*(등급|명)?|[·\-–])(?=\s|$)\s*/))) { rest.push([num(m[1]), m[2]]); s = s.slice(m[0].length); }
    if (/확인필요/.test(s)) { r.unsure = true; s = s.replace(/\s*확인필요\s*/, ''); }
    if (s && !/^[가-힣(][^/\d]{0,20}$/.test(s)) return null;           // 비고(글자)만 남을 수 있다
    if (rest.length > 2) return null;
    const isRank = v => v == null || (v >= 1 && v <= 9);
    if (rest.length === 2) {
      if (r.takers != null && rest[1][0] != null) return null;
      if (!isRank(rest[0][0])) return null;
      r.rank = rest[0][0]; if (rest[1][0] != null) r.takers = rest[1][0];
    } else if (rest.length === 1) {
      const [v, unit] = rest[0];
      if (unit !== '명' && isRank(v)) r.rank = v;
      else if (r.takers == null) r.takers = v;
      else return null;
    }
    return r;
  }

  /* 한 과목 줄 → 성적 행. 못 읽으면 null.
     ctx = { grade, semester, area } — 합쳐진 칸 때문에 줄에 없는 값은 앞줄 것을 잇는다. */
  function parseRow(line, ctx) {
    const c = ctx || {};
    let s = plain(line), m;
    let semester = null;
    if ((m = s.match(/^([12])\s*(?:학기)?\s+(?=[가-힣])/)) || (m = s.match(/^([12])\s*학기\s*(?=[가-힣])/))) { semester = Number(m[1]); s = s.slice(m[0].length); }

    /* 이수단위: '숫자 + 읽을 수 있는 뒷부분'이 처음 성립하는 자리 */
    const re = /(^|\s)(\d{1,2})\s*(?:단위|학점)?\s+(?=[\dA-EP])/g;
    let head = null, credits = null, tail = null;
    while ((m = re.exec(s))) {
      const t = parseTail(s.slice(m.index + m[0].length));
      if (t && /[가-힣]/.test(s.slice(0, m.index))) { head = s.slice(0, m.index).trim(); credits = Number(m[2]); tail = t; break; }
      re.lastIndex = m.index + 1;
    }
    if (!tail || head.length > 48 || /합계|[.,。:]/.test(head)) return null;

    let area = '', subject = head;
    if ((m = head.match(AREA_RE))) {
      area = compact(m[1]); subject = head.slice(m[0].length).trim();
      if (!subject) { subject = area; if (c.area && semester == null) area = c.area; }
    } else {
      const w = head.split(' ');
      if (w.length > 1 && (semester != null || !c.area || /(계열|교과[ⅠⅡ]?)$/.test(w[0]))) { area = w[0]; subject = w.slice(1).join(' '); }
      else area = c.area || '';
    }
    if (!/[가-힣]/.test(subject) || subject.length > 26) return null;
    let fixed = AREA_FIX[area] || area;
    if (GROUP_AREA.test(area)) { const hit = SUBJECT_AREA.find(x => x[0].test(subject)); if (hit) fixed = hit[1]; }
    return Object.assign({ grade: c.grade || 1, semester: semester || c.semester || 1, area: fixed, subject, credits }, tail);
  }

  /* 성적표 조각만으로 된 줄인가 (분포비율만, '3 312'만) */
  function isTailPiece(line) {
    const s = plain(line);
    return DIST_ONLY.test(s) || /^\(\s*\d{1,3}(\.\d+)?\s*\)$/.test(s)
      || /^(?:\d{1,3}(?:\.\d+)?\/\d{1,3}(?:\.\d+)?(?:\(\d{1,3}(?:\.\d+)?\))?\s*)?(?:[A-EP](?:\(\d{1,4}\))?\s*)?(?:[1-9·]\s*)?(?:\d{1,4})?$/.test(s);
  }
  /* 세특 문장이 아니라 성적표에 속한 줄인가 — '312명 중 3/4이 …' 같은 문장은 성적표가 아니다 */
  function isGradeLine(line) {
    const s = plain(line);
    if (!s) return false;
    return !!parseRow(s) || DIST_ONLY.test(s) || SUM_RE.test(s)
      || (s.length <= 60 && /(^|\s)\d{1,3}\/\d{1,3}(\.\d+)?\s*(\(\s*\d{1,3}(\.\d+)?\s*\)|[A-E](\s|\(|$))/.test(s));
  }

  const SUM_RE = /^이수\s*(?:학점|단위)?\s*(?:수\s*)?합계(?:\s+(\d{1,3}))?$/;
  const GRADE_HEAD = /^[\[(<【〈]?\s*([1-3])\s*학년\s*[\])>】〉]?$/;
  const HEAD_WORD = /^(학기|교과|과목|학점수?|단위수?|이수단위|이수학점|원점수.*|\(?표준편차\)?|성취도.*|\(?수강자수?\)?|분포비율|석차.*|등급?|급|수|비고)$/;
  const isHeadLine = s => s.split(' ').every(w => HEAD_WORD.test(w));

  /* 글 전체 → 성적 행. 한 과목이 여러 줄로 쪼개진 글(PDF에서 복사해 붙여넣은 것)도 잇는다.
     rows.unread 에 '성적줄 같은데 읽지 못한 줄'을,
     rows.gaps 에 표에 적힌 '이수학점 합계'와 읽은 학점의 합이 다른 표를 남긴다(빠진 과목이 있다는 뜻). */
  function parseGrades(text, knownSubjects) {
    const rows = []; rows.unread = []; rows.gaps = [];
    const names = {};
    (knownSubjects || []).forEach(n => { names[compact(n)] = n; });
    let grade = null, semester = null, area = '';
    let sumFrom = 0;                     // 마지막 '이수학점 합계' 다음 행부터 다시 더한다
    let head = [];                       // 아직 숫자를 못 만난 앞부분 조각
    let open = null;                     // { src, row } 숫자가 더 이어질 수 있는 마지막 행

    const ctx = () => ({ grade, semester, area });
    const accept = (src, row) => {
      open = { src, row, at: rows.length, ctx: ctx() };
      rows.push(row); semester = row.semester; area = row.area; head = [];
    };
    const extend = line => {
      if (!open) return false;
      const src = open.src + ' ' + line, row = parseRow(src, open.ctx);
      if (!row) return false;
      /* 이어 붙여서 이미 읽은 값이 달라지면 이어진 줄이 아니다 */
      const o = open.row;
      if (row.subject !== o.subject || row.credits !== o.credits || Object.keys(o).some(k => k !== 'dist' && o[k] != null && row[k] !== o[k])) return false;
      open.src = src; open.row = row; rows[open.at] = row;
      return true;
    };
    /* 학기 칸이 따로 떨어진 '1'·'2' — 아직 등급·수강자수가 비어 있는 행 뒤라면 그쪽 숫자로 본다 */
    const needsNumbers = o => !!o && o.row.rawScore != null
      && ((o.row.stdev != null && o.row.rank == null) || (!!o.row.dist && o.row.takers == null));
    /* 끝내 한 과목이 되지 못한 조각 — 성적줄 같으면 '못 읽은 줄'로 남긴다 */
    const orphan = () => { const j = head.join(' '); if (/\d{1,3}\s*\/\s*\d{1,3}/.test(j) && isGradeLine(j)) rows.unread.push(j); head = []; };

    String(text || '').split(/\r?\n/).forEach(raw => {
      const line = plain(raw);
      if (!line) return;
      let m;
      if ((m = line.match(GRADE_HEAD)) || (line.length < 24 && (m = line.match(/^\[\s*([1-3])\s*학년\s*\]/)))) {
        orphan(); grade = Number(m[1]); semester = null; area = ''; open = null; return;
      }
      /* 스캔에서 '[2학년]'의 숫자만 놓친 제목 — 학년 표는 차례대로 나온다 */
      if (/^[^\d가-힣]{0,2}\s*학년\s*\]$/.test(line)) { orphan(); grade = Math.min(3, (grade || 0) + 1); semester = null; area = ''; open = null; return; }
      if ((m = line.match(/^[\[(<【]?\s*([12])\s*학기\s*[\])>】]?$/))) { orphan(); semester = Number(m[1]); open = null; return; }
      if ((m = line.match(SUM_RE))) {
        orphan(); open = null;
        const got = rows.slice(sumFrom).reduce((n, x) => n + (x.credits || 0), 0);
        if (m[1] && Number(m[1]) !== got) rows.gaps.push({ grade: grade || 1, want: Number(m[1]), got });
        sumFrom = rows.length; return;
      }
      if (isHeadLine(line) || /^[\[(<【〈《][^()]{2,24}[\])>】〉》]$/.test(line)) { orphan(); open = null; area = ''; return; }

      const own = parseRow(line, ctx());
      if (own && (!head.length || /^[12]\s/.test(line))) { orphan(); accept(line, own); return; }
      if (open && !head.length && isTailPiece(line)) {
        if (!(/^[12]$/.test(line) && !needsNumbers(open)) && extend(line)) return;
      }
      if (/^[12]$/.test(line)) { orphan(); semester = Number(line); area = ''; open = null; return; }

      /* 앞 조각과 합쳐서 한 행이 되는가 — 가까운 조각부터 최대 6줄 */
      if (head.length) {
        const src = head.concat(line).join(' '), row = parseRow(src, ctx());
        if (row) { accept(src, row); return; }
        if (own) { orphan(); accept(line, own); return; }
      }
      const looksPiece = line.length <= 40 && !/[.。]$|[:：]|(함|음|됨|임)$/.test(line);
      if (!looksPiece) { orphan(); open = null; return; }
      head.push(line);
      if (head.length > 6) head.shift();
      open = open && isTailPiece(line) ? open : null;
    });
    orphan();

    if (!rows.length) scanFlat(text, rows);
    rows.forEach(r => { r.subject = names[compact(r.subject)] || r.subject; });
    return rows;
  }

  /* 줄이 전혀 나뉘지 않은 한 덩어리 글 — 원점수/과목평균 자리를 중심으로 앞뒤를 잘라 읽는다 */
  function scanFlat(text, rows) {
    const src = plain(text);
    const marks = [...src.matchAll(/([1-3])\s*학년/g)].map(m => ({ at: m.index, g: Number(m[1]) }));
    const starts = [...src.matchAll(/(?:^|\s)([12])\s+(?=[가-힣][가-힣·/() ]{0,30}?\s\S{0,24}.{0,24}?\d{1,2}\s+(?:\d{1,3}(?:\.\d+)?\s*\/|[A-EP](?:\s|$)))/g)].map(m => m.index);
    starts.forEach((at, i) => {
      const end = i + 1 < starts.length ? starts[i + 1] : Math.min(src.length, at + 160);
      let g = null; marks.forEach(k => { if (k.at <= at) g = k.g; });
      const words = src.slice(at, end).trim().split(' ');
      for (let n = words.length; n > 4; n--) {
        const row = parseRow(words.slice(0, n).join(' '), { grade: g });
        if (row) { rows.push(row); break; }
      }
    });
  }

  /* 읽은 값이 표의 규칙에 맞는지 — 맞지 않으면 사람이 볼 이유를 돌려준다 (값은 고치지 않는다) */
  function checkRow(r) {
    const w = r.unsure ? ['스캔이 흐려 읽을 때마다 값이 달랐음'] : [], n = v => (v == null || v === '' ? null : Number(v));
    const raw = n(r.rawScore), mean = n(r.mean), sd = n(r.stdev), rank = n(r.rank), cr = n(r.credits);
    if (raw != null && raw > 100) w.push(`원점수 ${raw}`);
    if (raw != null && raw % 1) w.push(`원점수 ${raw} (정수여야 함)`);
    if (mean != null && (mean > 100 || mean < 5)) w.push(`과목평균 ${mean}`);
    if (sd != null && (sd > 50 || sd === 0)) w.push(`표준편차 ${sd}`);
    if (cr != null && (cr < 1 || cr > 10)) w.push(`이수단위 ${cr}`);
    if (rank != null && (rank < 1 || rank > 9 || rank % 1)) w.push(`석차등급 ${rank}`);
    if (raw != null && mean == null) w.push('과목평균 없음');
    if (raw != null && !r.achievement) w.push('성취도 없음');
    if (r.dist) {
      const sum = Object.values(r.dist).reduce((a, b) => a + Number(b || 0), 0);
      if (Math.abs(sum - 100) > 0.6) w.push(`분포비율 합 ${Math.round(sum * 10) / 10}%`);
      if (r.achievement && !(r.dist[r.achievement] > 0)) w.push(`성취도 ${r.achievement}의 분포비율 없음`);
    }
    return w;
  }

  /* ---------- 표의 선으로 칸 나누기 ----------
     hs = [{ y, x1, x2 }], vs = [{ x, y1, y2 }] — 위에서 아래로 커지는 좌표
     items = [{ str, x, y, w, h }] — x·y 는 글자 상자의 왼쪽 위 */
  function makeGrid(hs, vs, tol) {
    const T = tol || 1.5;
    return (x, y) => {
      let t = -Infinity, b = Infinity, l = -Infinity, r = Infinity;
      hs.forEach(s => { if (x < s.x1 - T || x > s.x2 + T) return; if (s.y <= y) { if (s.y > t) t = s.y; } else if (s.y < b) b = s.y; });
      vs.forEach(s => { if (y < s.y1 - T || y > s.y2 + T) return; if (s.x <= x) { if (s.x > l) l = s.x; } else if (s.x < r) r = s.x; });
      return (isFinite(t) && isFinite(b) && isFinite(l) && isFinite(r)) ? { l, t, r, b } : null;
    };
  }
  const cellKey = c => [c.l, c.t, c.r, c.b].map(v => Math.round(v)).join(',');

  function itemLines(items) {
    const lines = [];
    items.slice().sort((a, b) => (a.y + a.h / 2) - (b.y + b.h / 2)).forEach(it => {
      const cy = it.y + it.h / 2, last = lines[lines.length - 1];
      if (last && Math.abs(cy - last.cy) < Math.max(2, it.h * 0.5)) last.items.push(it);
      else lines.push({ cy, items: [it] });
    });
    return lines;
  }

  /* 칸 안의 글자 조각을 위→아래, 왼→오른쪽으로 잇는다. 접힌 줄은 sep 으로 잇는다. */
  function cellText(items, sep) {
    return itemLines(items).map(L => {
      let s = '', end = null;
      L.items.sort((a, b) => a.x - b.x).forEach(it => {
        if (end != null && it.x - end > Math.max(1, it.h * 0.18)) s += ' ';
        s += it.str; end = it.x + it.w;
      });
      return s.trim();
    }).filter(Boolean).join(sep == null ? '' : sep);
  }

  const COLS = [
    ['semester', /^학기$/], ['area', /^교과(\(군\))?$/], ['subject', /^과목$/],
    ['credits', /^(학점수?|단위수?|이수단위|이수학점)$/], ['score', /^원점수/],
    ['dist', /분포비율/], ['ach', /^성취도/], ['rank', /^석차/], ['takers', /^수강자수?$/], ['note', /^비고$/],
  ];
  const colOf = t => { const h = COLS.find(c => c[1].test(compact(t))); return h ? h[0] : null; };

  /* 표를 찾아 과목별 한 줄로 되돌린다.
     carry = 앞쪽에서 이어지는 표의 열 정보(쪽 넘김). read(items, kind) 를 주면 그 자리의 글자를 새로 읽는다(OCR). */
  async function readTables(g, opt) {
    const o = opt || {};
    const at = makeGrid(g.hs, g.vs, g.tol);
    const cells = new Map();
    g.items.forEach(it => {
      if (!String(it.str || '').trim()) return;
      const c = at(it.x + it.w / 2, it.y + it.h / 2);
      if (!c) return;
      const k = cellKey(c);
      if (!cells.has(k)) cells.set(k, { l: c.l, t: c.t, r: c.r, b: c.b, items: [] });
      cells.get(k).items.push(it);
    });
    const list = [...cells.values()];
    list.forEach(c => { c.text = cellText(c.items); c.kind = colOf(c.text); });
    const midY = c => (c.t + c.b) / 2, midX = c => (c.l + c.r) / 2;

    /* 머리글: '과목' 칸과 같은 높이에 학점수(단위수) 칸이 있는 줄 */
    const heads = [];
    list.filter(c => c.kind === 'subject').sort((a, b) => a.t - b.t).forEach(sub => {
      const mates = list.filter(c => c.kind && c.b > sub.t + 1 && c.t < sub.b - 1);
      const credits = mates.filter(c => c.kind === 'credits').sort((a, b) => a.l - b.l);
      if (!credits.length || heads.some(h => Math.abs(h.top - sub.t) < 3)) return;
      const bottom = Math.max(...credits.map(c => c.b), sub.b);
      /* 1학기·2학기가 옆으로 나란한 옛 양식은 학점수 칸이 둘이다 */
      const sets = credits.map((cr, i) => {
        const next = credits[i + 1] ? credits[i + 1].l : Infinity;
        const cols = { subject: midX(sub) };
        mates.forEach(c => {
          const shared = c.kind === 'semester' || c.kind === 'area';
          if (c.kind === 'subject') return;
          if (shared || (midX(c) > cr.l && midX(c) < next)) cols[c.kind] = midX(c);
        });
        return { cols, semester: credits.length > 1 ? i + 1 : null };
      });
      heads.push({ top: sub.t, bottom, sets, headCells: mates });
    });

    const tables = heads.map((h, i) => ({ top: h.top, start: h.bottom, end: heads[i + 1] ? heads[i + 1].top : Infinity, sets: h.sets, headCells: h.headCells }));
    /* 앞쪽 표가 머리글 없이 이어지는 경우 */
    if (o.carry && list.length) {
      const first = Math.min(...list.map(c => c.t));
      tables.unshift({ top: first, start: first, end: heads[0] ? heads[0].top : Infinity, sets: o.carry.sets, headCells: [], cont: true });
    }

    const out = { blocks: [], used: new Set(), carry: null };
    for (const tb of tables) {
      const sx = tb.sets[0].cols.subject;
      const step = (g.tol || 1.5) * 2 + 1;                          // 선의 끝 오차보다 더 내려가야 다음 칸이다
      const rowsC = []; let y = tb.start + step;
      for (let guard = 0; guard < 200 && y < tb.end; guard++) {
        const c = at(sx, y); if (!c || c.t < tb.start - 3 || c.b <= y) break;
        rowsC.push(c); y = c.b + step;
      }
      const lines = [], used = new Set(tb.headCells);
      let bad = 0, semSeen = tb.cont && o.carry ? o.carry.semester : null, areaSeen = '', stop = false;
      /* 스캔본: 학기 칸이 두 개로 나뉜 표는 위가 1학기, 아래가 2학기다 — 작은 숫자 하나를 읽는 것보다 확실하다 */
      const semCells = [];
      if (o.read && tb.sets[0].cols.semester != null) rowsC.forEach(rc => {
        const c = at(tb.sets[0].cols.semester, midY(rc)), k = c && cells.has(cellKey(c)) && c.r < rc.l + 3 ? cellKey(c) : null;
        if (k && !semCells.includes(k)) semCells.push(k);
      });
      for (const band of rowsC) {
        if (stop) break;
        for (const set of tb.sets) {
          const cols = {}, mine = [], cy = midY(band);
          for (const k of Object.keys(set.cols)) {
            const c = at(set.cols[k], cy);
            cols[k] = (c && cells.get(cellKey(c))) || { items: [], l: 0, r: 0, t: 0, b: 0, none: true };
            if (!cols[k].none) mine.push(cols[k]);
          }
          /* 과목 칸이 학점수 칸까지 합쳐졌으면(세특 문장 등) 성적표가 끝난 것이다 */
          if (set.cols.credits < band.r && set.cols.credits > band.l) { stop = true; break; }
          /* 과목 사이에 선이 없고 학기끼리만 선이 있는 출력물이 많다(정부24 발급본).
             학점수는 과목마다 꼭 한 줄이므로, 그 줄을 기준으로 다른 칸의 글자를 가까운 과목에 나눠 준다. */
          const anchors = itemLines(cols.credits.items).map(L => L.cy);
          if (!anchors.length) { if (cols.score && cols.score.items.length) bad += 1; continue; }
          const pick = (k, i) => {
            const its = (cols[k] && cols[k].items) || [];
            if (anchors.length === 1 || k === 'semester') return its;
            return its.filter(it => {
              const c = it.y + it.h / 2; let n = 0;
              anchors.forEach((v, j) => { if (Math.abs(v - c) < Math.abs(anchors[n] - c)) n = j; });
              return n === i;
            });
          };
          for (let i = 0; i < anchors.length; i++) {
            const v = {}, seen = {};
            for (const k of Object.keys(cols)) {
              if (k === 'note') continue;                          // 비고('공동' 등)는 성적이 아니므로 읽은 것으로만 친다
              if (k === 'semester' && i) { v[k] = v.semester = ''; continue; }
              const its = pick(k, i);
              const nth = k === 'semester' && semCells.length === 2 ? semCells.indexOf(cellKey(cols[k])) : -1;
              if (nth >= 0) { v[k] = String(nth + 1); seen[k] = its; continue; }
              v[k] = o.read ? (its.length ? await o.read(its, k) : '') : cellText(its);
              seen[k] = its;
            }
            const L = k => compact(v[k] || '');
            if (/합계/.test(L('subject') + L('area')) || /^이수.{0,3}계$/.test(L('subject'))) {
              if (/^\d{1,3}$/.test(L('credits'))) lines.push({ line: `이수학점 합계 ${L('credits')}`, ok: null });
              continue;
            }
            if (!/^\d{1,2}$/.test(L('credits'))) {
              bad += 1;                                           // 학점수를 못 읽은 과목 — 버리지 않고 '못 읽은 줄'로 보이게 한다
              if (L('subject') && L('score')) lines.push({ line: `${plain(v.subject)} ? ${L('score')} ${L('ach')}`, ok: false });
              continue;
            }
            const sem = set.semester || (/^[12](학기)?$/.test(L('semester')) ? Number(L('semester')[0]) : null) || semSeen || '';
            if (sem) semSeen = sem;
            if (L('area')) areaSeen = L('area');
            const dash = k => (set.cols[k] == null ? '' : (/^(\d{1,4}|P)$/.test(L(k)) ? L(k) : '·'));
            /* 원점수가 없는 과목의 성취도는 A·B·C 아니면 P 뿐이다 — 스캔에서 P 가 D 로 읽힌 것 */
            const ach = o.read && L('ach') === 'D' && !L('score') && !L('dist') ? 'P' : L('ach');
            const line = [sem, areaSeen, plain(v.subject), L('credits'), L('score'), ach,
              L('dist').replace(/\)(?=[A-E])/g, ') '), dash('rank'), dash('takers')]
              .filter(x => x !== '').join(' ').replace(/( ·)+$/, '')
              + (o.doubt && o.doubt(Object.values(seen).flat()) ? ' 확인필요' : '');
            const good = !!parseRow(line);
            if (!good) bad += 1;
            lines.push({ line, ok: good });
          }
          mine.forEach(c => used.add(c));
        }
      }
      const ok = lines.filter(x => x.ok).length;
      if (!ok || bad > ok) continue;                               // 자신 없으면 원래 글자를 그대로 둔다
      const lastB = Math.max(...rowsC.map(c => c.b));
      out.blocks.push({ y: tb.top, bottom: lastB, lines: lines.map(x => x.line) });
      used.forEach(c => c.items.forEach(it => out.used.add(it)));
      out.carry = { sets: tb.sets, semester: semSeen };
      /* 표 아래에 다른 내용이 이어졌으면 다음 쪽으로 넘어가지 않는다 */
      if (g.items.some(it => it.y > lastB + 2 && !out.used.has(it) && /[가-힣]{2}/.test(it.str) && it.y < g.height * 0.93)) out.carry = null;
    }
    return out;
  }

  /* ---------- pdf.js 쪽에서 선 뽑기 ---------- */
  const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  const pt = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

  async function pageRules(page, lib, vp) {
    const { fnArray, argsArray } = await page.getOperatorList();
    const O = lib.OPS, hs = [], vs = [];
    let ctm = vp.transform.slice(), path = [];
    const stack = [];
    const seg = (a, b) => {
      const dx = Math.abs(a[0] - b[0]), dy = Math.abs(a[1] - b[1]);
      if (dy < 1 && dx > 3) hs.push({ y: (a[1] + b[1]) / 2, x1: Math.min(a[0], b[0]), x2: Math.max(a[0], b[0]) });
      else if (dx < 1 && dy > 3) vs.push({ x: (a[0] + b[0]) / 2, y1: Math.min(a[1], b[1]), y2: Math.max(a[1], b[1]) });
    };
    const PAINT = new Set([O.stroke, O.closeStroke, O.fill, O.eoFill, O.fillStroke, O.eoFillStroke, O.closeFillStroke, O.closeEOFillStroke]);
    fnArray.forEach((fn, i) => {
      const a = argsArray[i];
      if (fn === O.save) stack.push(ctm);
      else if (fn === O.restore) ctm = stack.pop() || ctm;
      else if (fn === O.transform) ctm = mul(ctm, a);
      else if (fn === O.paintFormXObjectBegin) { stack.push(ctm); if (a && a[0]) ctm = mul(ctm, a[0]); }
      else if (fn === O.paintFormXObjectEnd) ctm = stack.pop() || ctm;
      else if (fn === O.constructPath) {
        const ops = a[0], co = a[1]; let k = 0, cur = null, first = null;
        ops.forEach(op => {
          if (op === O.rectangle) {
            const [x, y, w, h] = co.slice(k, k + 4); k += 4;
            const p = [pt(ctm, x, y), pt(ctm, x + w, y), pt(ctm, x + w, y + h), pt(ctm, x, y + h)];
            path.push([p[0], p[1]], [p[1], p[2]], [p[2], p[3]], [p[3], p[0]]);
            cur = first = p[0];
          } else if (op === O.moveTo) { cur = first = pt(ctm, co[k], co[k + 1]); k += 2; }
          else if (op === O.lineTo) { const n = pt(ctm, co[k], co[k + 1]); k += 2; if (cur) path.push([cur, n]); cur = n; }
          else if (op === O.curveTo) { cur = pt(ctm, co[k + 4], co[k + 5]); k += 6; }
          else if (op === O.curveTo2 || op === O.curveTo3) { cur = pt(ctm, co[k + 2], co[k + 3]); k += 4; }
          else if (op === O.closePath) { if (cur && first) path.push([cur, first]); cur = first; }
        });
      } else if (PAINT.has(fn)) { path.forEach(s => seg(s[0], s[1])); path = []; }
      else if (fn === O.endPath) path = [];                        // 잘라내기용 경로는 선이 아니다
    });
    return { hs: joinRules(hs, 'y', 'x1', 'x2'), vs: joinRules(vs, 'x', 'y1', 'y2') };
  }

  /* 같은 줄에 놓인 토막 선을 하나로 잇고, 굵은 선의 양쪽 가장자리를 한 선으로 모은다 */
  function joinRules(list, at, from, to) {
    const out = [];
    list.sort((a, b) => a[at] - b[at] || a[from] - b[from]).forEach(s => {
      const hit = out.find(p => Math.abs(p[at] - s[at]) < 1.6 && s[from] <= p[to] + 2 && s[to] >= p[from] - 2);
      if (hit) { hit[from] = Math.min(hit[from], s[from]); hit[to] = Math.max(hit[to], s[to]); }
      else out.push(Object.assign({}, s));
    });
    return out;
  }

  /* 한 쪽을 읽는다 → { lines, carry }. toLines 는 표가 아닌 글자를 줄로 만드는 함수(record.js) */
  async function readPage(page, lib, carry, toLines) {
    const content = await page.getTextContent();
    const vp = page.getViewport({ scale: 1 });
    const all = content.items.filter(it => it.str != null);
    const items = [];
    all.forEach(src => {
      if (!src.str.trim()) return;
      const p = pt(vp.transform, src.transform[4], src.transform[5]);
      const h = Math.hypot(src.transform[2], src.transform[3]) || src.height || 8;
      items.push({ str: src.str, x: p[0], y: p[1] - h * 0.85, w: src.width || 0, h, src });
    });
    let got = null;
    try {
      const rules = await pageRules(page, lib, vp);
      if (rules.hs.length > 2 && rules.vs.length > 1) {
        got = await readTables({ hs: rules.hs, vs: rules.vs, items, height: vp.height }, { carry });
      }
    } catch (e) { got = null; }                                    // 선을 못 읽으면 글자 순서대로 읽는다
    if (!got || !got.blocks.length) return { lines: toLines(all), carry: null };

    const used = new Set([...got.used].map(it => it.src));
    const topOf = new Map(items.map(it => [it.src, it.y]));
    const lines = []; let buf = [];
    const blocks = got.blocks.slice().sort((a, b) => a.y - b.y);
    const flush = () => { if (buf.length) { lines.push(...toLines(buf)); buf = []; } };
    all.forEach(src => {
      if (used.has(src)) return;
      const y = topOf.get(src);
      while (blocks.length && y != null && y > blocks[0].y) { flush(); lines.push(...blocks.shift().lines); }
      buf.push(src);
    });
    flush();
    blocks.forEach(b => lines.push(...b.lines));
    return { lines, carry: got.carry };
  }

  global.GradeTable = { AREA_FIX, plain, parseRow, parseGrades, checkRow, isGradeLine, makeGrid, readTables, readPage };
})(window);
