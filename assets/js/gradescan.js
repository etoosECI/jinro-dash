/* ===========================================================
   gradescan.js — 스캔한 생기부의 성적표 숫자 읽기 (이 브라우저 안에서만)
   쪽 전체를 한꺼번에 글자 인식하면 표의 선이 글자로 섞이고 'A'가 '스', 'B'가 '8'이 된다.
   그래서 ① 기울기를 바로잡고 ② 표의 선을 찾아 칸을 나눈 뒤
         ③ 숫자 칸은 숫자·성취도 글자만 나올 수 있게 막아 칸마다 따로 읽는다.
   같은 칸을 크기를 달리해 다시 읽고, 모양이 맞는 결과가 거듭 나온 것을 쓴다.
   =========================================================== */
(function (global) {
  'use strict';
  const DPI = 300;

  function canvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }

  /* 밝기 배열과, 그 쪽에 맞춘 어두움 기준 */
  function toGray(cv) {
    const { width: W, height: H } = cv, d = cv.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
    const g = new Uint8Array(W * H), hist = new Uint32Array(256);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) { g[i] = (d[j] * 77 + d[j + 1] * 151 + d[j + 2] * 28) >> 8; hist[g[i]]++; }
    let acc = 0, paper = 255;
    for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > g.length * 0.4) { paper = v; break; } }
    return { W, H, g, dark: Math.max(60, paper - 60), faint: Math.max(80, paper - 34) };
  }

  /* 기울기(도) — 가로 방향으로 어두운 점을 모았을 때 가장 또렷하게 줄지는 각도 */
  function findSkew(im) {
    const step = Math.max(1, Math.round(im.W / 900)), xs = [], ys = [];
    for (let y = 0; y < im.H; y += step) for (let x = 0; x < im.W; x += step) if (im.g[y * im.W + x] < im.dark) { xs.push(x / step); ys.push(y / step); }
    if (xs.length < 200) return 0;
    const n = Math.ceil(im.H / step) + 200;
    const sharp = deg => {
      const t = Math.tan(deg * Math.PI / 180), bin = new Float32Array(n + 200);
      for (let i = 0; i < xs.length; i++) bin[Math.round(ys[i] - xs[i] * t) + 100]++;
      let s = 0; for (let i = 0; i < bin.length; i++) s += bin[i] * bin[i];
      return s;
    };
    let best = 0, top = -1;
    for (let a = -3; a <= 3.001; a += 0.25) { const s = sharp(a); if (s > top) { top = s; best = a; } }
    const mid = best;
    for (let a = mid - 0.25; a <= mid + 0.2501; a += 0.05) { const s = sharp(a); if (s > top) { top = s; best = a; } }
    return Math.abs(best) < 0.04 ? 0 : best;
  }
  function rotate(cv, deg) {
    const out = canvas(cv.width, cv.height), c = out.getContext('2d', { willReadFrequently: true });
    c.fillStyle = '#fff'; c.fillRect(0, 0, out.width, out.height);
    c.translate(out.width / 2, out.height / 2); c.rotate(-deg * Math.PI / 180); c.drawImage(cv, -cv.width / 2, -cv.height / 2);
    return out;
  }

  /* 긴 가로·세로 선. 글자 획보다 길어야 선으로 친다. */
  function findRules(im) {
    const { W, H, g, faint: dark } = im, hs = [], vs = [];
    const minH = Math.round(DPI * 0.24), minV = Math.round(DPI * 0.17), gapMax = 4;
    const scan = (outer, inner, isDark, min, push) => {
      for (let a = 1; a < outer - 1; a++) {
        let s = -1, last = -1, n = 0;
        for (let b = 0; b <= inner; b++) {
          if (b < inner && isDark(a, b)) { if (s < 0) { s = b; n = 0; } last = b; n++; }
          else if (s >= 0 && (b === inner || b - last > gapMax)) { if (last - s >= min && n > (last - s) * 0.9) push(a, s, last); s = -1; }
        }
      }
    };
    scan(H, W, (y, x) => { const i = y * W + x; return g[i] < dark || g[i - W] < dark || g[i + W] < dark; }, minH, (y, a, b) => hs.push({ y, x1: a, x2: b }));
    scan(W, H, (x, y) => { const i = y * W + x; return g[i] < dark || g[i - 1] < dark || g[i + 1] < dark; }, minV, (x, a, b) => vs.push({ x, y1: a, y2: b }));
    /* 굵기 때문에 이웃한 줄에서 겹쳐 나온 선을 하나로 모은다 */
    const join = (list, at, f, t) => {
      const out = [];
      list.sort((p, q) => p[at] - q[at]).forEach(s => {
        /* 길이가 비슷한 것끼리만 모은다 — 합계 줄의 빗금이 토막토막 이어지며 표의 선을 삼키지 않게 */
        const over = p => Math.min(s[t], p[t]) - Math.max(s[f], p[f]);
        const hit = out.find(p => s[at] - p.hi <= 5 && over(p) > 0.6 * Math.max(s[t] - s[f], p[t] - p[f]));
        if (hit) { hit.hi = s[at]; hit[f] = Math.min(hit[f], s[f]); hit[t] = Math.max(hit[t], s[t]); }
        else out.push(Object.assign({ lo: s[at], hi: s[at] }, s));
      });
      /* 흔들린 선은 토막이 먼저 생기고 긴 선이 나중에 나온다 → 가까이 나란한 것끼리 한 번 더 합친다 */
      out.sort((p, q) => (q[t] - q[f]) - (p[t] - p[f]));
      const kept = [];
      out.forEach(p => {
        const mid = (p.lo + p.hi) / 2;
        const host = kept.find(q => Math.abs(q.mid - mid) <= 9 && p[f] <= q[t] + 12 && p[t] >= q[f] - 12);
        if (host) { host[f] = Math.min(host[f], p[f]); host[t] = Math.max(host[t], p[t]); }
        else if (p.hi - p.lo < 24) kept.push(Object.assign(p, { mid }));
      });
      return kept.map(p => ({ [at]: p.mid, [f]: p[f], [t]: p[t] }));
    };
    /* 표의 선은 양 끝이 다른 방향의 선에 닿는다. 닿지 않는 것은 나란히 놓인 글자 획이다. */
    let H2 = join(hs, 'y', 'x1', 'x2'), V2 = join(vs, 'x', 'y1', 'y2');
    const near = 14;
    /* 흐린 스캔에서는 표의 바깥 세로선이 지워지기도 한다 — 가로선들이 나란히 끝나는 자리에 선이 있었던 것으로 본다 */
    ['x1', 'x2'].forEach(side => {
      const long = H2.filter(h => h.x2 - h.x1 > W * 0.25).sort((a, b) => a.y - b.y);
      for (let i = 0; i + 1 < long.length; i++) {
        const a = long[i], b = long[i + 1], x = (a[side] + b[side]) / 2, y = (a.y + b.y) / 2;
        const spans = v => v.y1 < y && v.y2 > y;
        if (Math.abs(a[side] - b[side]) > near || !V2.some(spans) || V2.some(v => spans(v) && Math.abs(v.x - x) < near)) continue;
        V2.push({ x, y1: a.y, y2: b.y });
      }
    });
    for (let i = 0; i < 2; i++) {
      V2 = V2.filter(v => [v.y1, v.y2].every(y => H2.some(h => Math.abs(h.y - y) < near && v.x > h.x1 - near && v.x < h.x2 + near)));
      H2 = H2.filter(h => [h.x1, h.x2].every(x => V2.some(v => Math.abs(v.x - x) < near && h.y > v.y1 - near && h.y < v.y2 + near)));
    }
    return { hs: H2, vs: V2 };
  }

  /* 선이 만드는 칸을 모두 찾는다 */
  function allCells(rules, at) {
    const uniq = list => list.sort((a, b) => a - b).filter((v, i, a) => !i || v - a[i - 1] > 6);
    const xs = uniq(rules.vs.map(v => v.x)), ys = uniq(rules.hs.map(h => h.y)), cells = new Map();
    for (let i = 0; i + 1 < ys.length; i++) for (let j = 0; j + 1 < xs.length; j++) {
      const c = at((xs[j] + xs[j + 1]) / 2, (ys[i] + ys[i + 1]) / 2);
      if (c && c.r - c.l > 20 && c.b - c.t > 20) cells.set([c.l, c.t, c.r, c.b].map(Math.round).join(), c);
    }
    return [...cells.values()];
  }

  /* 칸 안쪽의 글자 줄마다 상자 하나 — { x, y, w, h, dot } */
  function inkLines(im, c) {
    const m = 7, x1 = Math.round(c.l + m), x2 = Math.round(c.r - m), y1 = Math.round(c.t + m), y2 = Math.round(c.b - m);
    const spans = []; let s = -1, last = -1;
    for (let y = y1; y <= y2; y++) {
      let n = 0;
      if (y < y2) for (let x = x1; x < x2; x++) if (im.g[y * im.W + x] < im.dark) n++;
      if (n) { if (s < 0) s = y; last = y; } else if (s >= 0 && (y - last > 3 || y === y2)) { spans.push([s, last]); s = -1; }
    }
    return spans.map(([a, b]) => {
      let l = x2, r = x1;
      for (let y = a; y <= b; y++) for (let x = x1; x < x2; x++) if (im.g[y * im.W + x] < im.dark) { if (x < l) l = x; if (x > r) r = x; }
      return { str: '?', x: l, y: a, w: r - l + 1, h: b - a + 1, dot: b - a < 10 };
    }).filter(q => !q.dot || (q.w >= 3 && q.w < 16 && q.h >= 3));      // 점보다 작은 것은 잡티, 납작하게 긴 것은 선 조각
  }

  function crop(cv, x1, y1, x2, y2, textH, target) {
    const k = target / Math.max(12, textH), pad = 14, w = x2 - x1, h = y2 - y1;
    const out = canvas(w * k + pad * 2, h * k + pad * 2), c = out.getContext('2d');
    c.fillStyle = '#fff'; c.fillRect(0, 0, out.width, out.height);
    c.imageSmoothingQuality = 'high'; c.drawImage(cv, x1, y1, w, h, pad, pad, w * k, h * k);
    return out;
  }

  /* 숫자 칸마다 허용할 글자와, 맞는 모양 */
  const KIND = {
    semester: { chars: '12', ok: s => /^[12]$/.test(s) },
    credits: { chars: '0123456789', ok: s => /^[1-9]\d{0,2}$/.test(s) },
    score: { chars: '0123456789./()', ok: s => /^(100|\d{1,2})\/(100|\d{1,2})\.\d(\(\d{1,2}\.\d\))?$/.test(s) },
    ach: { chars: 'ABCDEP0123456789()', ok: s => /^([A-E](\(\d{1,4}\))?|P)$/.test(s) },
    dist: { chars: 'ABCDE0123456789.()', ok: s => /^([A-E]\((100|\d{1,2})\.\d\))+$/.test(s) },
    rank: { chars: '123456789P', ok: s => /^[1-9P]$/.test(s) },
    takers: { chars: '0123456789', ok: s => /^\d{1,4}$/.test(s) },
  };
  /* 과목평균·표준편차·분포비율은 늘 소수 첫째 자리까지 적힌다 → 점만 빠진 값은 자리로 되살린다 */
  function restoreDots(kind, s) {
    if (kind === 'score') {
      return s.replace(/\/(\d{2})(\d)(?=\(|$)/, '/$1.$2').replace(/\((\d{1,2})(\d)\)?$/, (m, a, b) => (/\./.test(m) ? m : `(${a}.${b})`)).replace(/(\(\d{1,2}\.\d)$/, '$1)');
    }
    if (kind === 'ach') {
      return s.replace(/^8(?=\(|$)/, 'B').replace(/^([A-E])\(?(\d{1,4})\)?$/, '$1($2)');
    }
    if (kind === 'dist') {
      return s.replace(/([A-E])\(?(\d{1,2})\.?(\d)\)?(?=[A-E]|$)/g, '$1($2.$3)');
    }
    return s;
  }

  const HEADS = [['학기'], ['교과'], ['과목'], ['학점수'], ['학점'], ['단위수'], ['원점수/과목평균'], ['원점수/과목평균(표준편차)'],
    ['성취도'], ['성취도(수강자수)'], ['성취도별분포비율'], ['석차등급'], ['수강자수'], ['비고']].map(x => x[0]);
  function dist2(a, b) {
    const d = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t; } }
    return d[b.length];
  }
  /* 교과명도 정해진 말 가운데 하나다 ('제육' → '체육') */
  function nearArea(s) {
    const t = global.GradeTable.plain(s).replace(/\s/g, ''), names = Object.keys(global.GradeTable.AREA_FIX);
    if (!t || names.includes(t)) return t;
    const near = names.map(n => [n, dist2(t, n) / Math.max(n.length, t.length)]).sort((a, b) => a[1] - b[1]);
    return near[0][1] <= 0.5 && near[0][1] < near[1][1] ? near[0][0] : t;
  }
  /* 머리글은 정해진 말 가운데 하나다 — 가장 가까운 말로 본다. 너무 다르면 머리글이 아니다. */
  function nearHead(s) {
    const t = String(s || '').replace(/[\s|_~'"“”‘’]/g, '');
    if (!t) return '';
    /* 두 줄로 접힌 머리글은 일부만 읽히기 쉬워 뜻이 분명한 말로 먼저 가린다 */
    if (/분포|비율/.test(t)) return '성취도별분포비율';
    if (/원점|평균|표준/.test(t)) return '원점수/과목평균';
    if (/석차|차등/.test(t)) return '석차등급';
    let best = '', cost = 1;
    HEADS.forEach(h => { const c = dist2(t, h) / Math.max(h.length, t.length); if (c < cost) { cost = c; best = h; } });
    return cost <= 0.5 ? best : t;
  }

  /* 과목명 끝의 Ⅰ·Ⅱ — 글자 인식이 자주 빠뜨리거나 서로 바꾼다. 화학Ⅰ과 화학Ⅱ는 다른 과목이므로
     맨 끝에 따로 떨어진 글자의 세로 기둥 수를 직접 센다. 로마자가 붙는 과목에만 쓴다. */
  const ROMAN_STEM = /^(?!공통|통합|기본).*(수학|영어|물리학|화학|생명과학|지구과학|한문|일본어|중국어|독일어|프랑스어|스페인어|러시아어|아랍어|베트남어|미적분|영어\s*회화|영어\s*독해와\s*작문)$/;
  function countStems(im, q) {
    const from = Math.max(q.x, q.x + q.w - Math.round(q.h * 1.15)), col = [];
    for (let x = from; x < q.x + q.w; x++) { let n = 0; for (let y = q.y; y < q.y + q.h; y++) if (im.g[y * im.W + x] < im.dark) n++; col.push(n / q.h); }
    let end = -1;
    for (let i = 0, z = 0; i < col.length; i++) { z = col[i] < 0.05 ? z + 1 : 0; if (z >= q.h * 0.15) end = i; }
    if (end < 0) return 0;
    const tail = col.slice(end + 1); let stems = 0, on = false;
    if (!tail.length || tail.some(v => v > 0.4 && v < 0.5)) return 0;
    tail.forEach(v => { if (v >= 0.5) { if (!on) stems++; on = true; } else on = false; });
    /* 로마자는 좁다. '영어'의 'ㅓ'처럼 글자에 딸린 기둥은 앞부분까지 있어 넓다. */
    return (stems === 1 && tail.length <= q.h * 0.45) || (stems === 2 && tail.length <= q.h * 0.75) ? stems : 0;
  }
  function subjectName(im, its, s) {
    const stem = s.replace(/\s*[^가-힣]{1,3}$/, ''), last = its.filter(q => !q.dot).pop();
    const n = last && ROMAN_STEM.test(stem) ? countStems(im, last) : 0;
    return n ? stem + 'ⅠⅡ'[n - 1] : romans(s);
  }
  /* 과목명 끝의 Ⅰ·Ⅱ 는 세로줄로 읽힌다 */
  const romans = s => s.replace(/([가-힣])\s*(?:\|\s*\||ll|II|ㅣㅣ)$/, '$1Ⅱ').replace(/([가-힣])\s*(?:[|lIㅣ!\]\[])$/, '$1Ⅰ');

  /* 한 쪽을 읽는다. kor·num 은 준비된 tesseract 작업자. 표를 못 찾으면 쪽 전체를 글로 읽는다. */
  async function readPage(src, workers, state) {
    const GT = global.GradeTable;
    let cv = src, im = toGray(cv);
    const skew = findSkew(im);
    if (skew) { cv = rotate(cv, skew); im = toGray(cv); }
    const rules = findRules(im);

    /* 읽을 때마다 값이 달랐던 칸이 있는 과목 — 줄 끝에 '확인필요'를 붙여 사람이 보게 한다 */
    const doubt = new Set();
    const koRead = async (its, single) => {
      const parts = [];
      for (const q of its) {
        if (q.dot) continue;
        const pic = crop(cv, q.x - 3, q.y - 3, q.x + q.w + 4, q.y + q.h + 4, q.h, 42);
        await workers.kor.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: '' });
        parts.push(((await workers.kor.recognize(pic)).data.text || '').trim());
      }
      return single ? parts.join('').replace(/\s/g, '') : parts.join('').trim();
    };
    const numRead = async (all, kind) => {
      const K = KIND[kind], its = all.filter(q => !q.dot);
      if (!its.length) return all.length ? '·' : '';
      const votes = {}; let n = 0;
      const wide = Math.max(...its.map(q => q.w)), one = wide < 34 || kind === 'credits' || kind === 'rank' || kind === 'semester';
      const passes = [['num', 34, '7'], ['num', 44, one ? '10' : '7'], ['kor', 40, '7'], ['num', 28, one ? '10' : '7'], ['num', 56, '7']];
      for (const [who, target, psm] of passes) {
        let s = '';
        for (const q of its) {
          const pic = crop(cv, q.x - 3, q.y - 3, q.x + q.w + 4, q.y + q.h + 4, q.h, target);
          await workers[who].setParameters({ tessedit_pageseg_mode: psm, tessedit_char_whitelist: K.chars });
          s += ((await workers[who].recognize(pic)).data.text || '').replace(/\s/g, '');
        }
        if (who === 'kor') await workers.kor.setParameters({ tessedit_char_whitelist: '' });
        s = restoreDots(kind, s);
        if (!K.ok(s)) continue;
        if (kind === 'dist') {
          /* 분포비율은 합이 100이어야 한다 — 맞으면 더 볼 것 없이 확정한다 */
          const sum = [...s.matchAll(/\((\d+\.\d)\)/g)].reduce((t, m) => t + Number(m[1]), 0);
          if (Math.abs(sum - 100) <= 0.15) return s;                       // 반올림 오차만 허용
        }
        votes[s] = (votes[s] || 0) + 1; n += 1;
        if (votes[s] >= 3 && n === votes[s]) return s;                     // 세 번 모두 같으면 확정
      }
      const best = Object.keys(votes).sort((a, b) => votes[b] - votes[a])[0];
      if (kind === 'semester' && !best) return wide < its[0].h * 0.55 ? '1' : '2';
      if (!best || votes[best] < 2 || votes[best] < n) its.forEach(q => doubt.add(q));
      return best || '';                                        // 모양이 맞지 않는 값은 쓰지 않고 비워 둔다
    };

    let got = null;
    if (rules.hs.length > 2 && rules.vs.length > 4) {
      const at = GT.makeGrid(rules.hs, rules.vs, 6);
      const cells = allCells(rules, at);
      /* 칸이 5개 넘게 늘어선 줄만 성적표 후보로 본다 (세특 표는 칸이 두셋뿐이다) */
      const wide = cells.filter(c => [0.3, 0.5, 0.7].some(f => { const y = c.t + (c.b - c.t) * f; return cells.filter(o => o.t < y && o.b > y).length >= 5; }));
      const top = wide.filter(c => !wide.some(o => o !== c && Math.abs(o.b - c.t) < 4 && o.l < c.r - 4 && o.r > c.l + 4));
      const items = [];
      for (const c of wide) {
        const its = inkLines(im, c);
        if (!its.length) continue;
        if (top.includes(c)) items.push({ str: nearHead(await koRead(its, true)), x: c.l + 8, y: c.t + 8, w: c.r - c.l - 16, h: c.b - c.t - 16 });
        else items.push(...its);
      }
      if (items.length) {
        got = await GT.readTables({ hs: rules.hs, vs: rules.vs, items, height: cv.height, tol: 6 }, {
          carry: state.carry,
          read: (its, kind) => (KIND[kind] ? numRead(its, kind) : koRead(its, kind === 'area').then(s => (kind === 'subject' ? subjectName(im, its, s) : kind === 'area' ? nearArea(s) : s))),
          doubt: its => its.some(q => doubt.has(q)),
        });
      }
    }

    /* 선을 지우고, 성적표를 뺀 위·아래 띠마다 나머지 글을 읽는다 */
    const rest = canvas(cv.width, cv.height), rc = rest.getContext('2d');
    rc.drawImage(cv, 0, 0); rc.fillStyle = '#fff';
    rules.hs.forEach(h => rc.fillRect(h.x1 - 2, h.y - 5, h.x2 - h.x1 + 4, 10));
    rules.vs.forEach(v => rc.fillRect(v.x - 5, v.y1 - 2, 10, v.y2 - v.y1 + 4));
    state.carry = got ? got.carry : null;
    /* 종이의 얼룩을 글자로 읽지 않게 바탕을 하얗게 만든다 */
    const px = rc.getImageData(0, 0, rest.width, rest.height), dd = px.data, inkRow = new Uint16Array(rest.height);
    for (let i = 0; i < dd.length; i += 4) {
      if ((dd[i] * 77 + dd[i + 1] * 151 + dd[i + 2] * 28) >> 8 > im.faint) dd[i] = dd[i + 1] = dd[i + 2] = 255;
      else inkRow[Math.floor(i / 4 / rest.width)]++;
    }
    rc.putImageData(px, 0, 0);
    const im2 = toGray(rest); im2.dark = im.faint;
    const blocks = got ? got.blocks.slice().sort((a, b) => a.y - b.y) : [];
    const out = []; let from = 0;
    const strip = async (y1, y2) => {
      y1 = Math.max(0, Math.round(y1)); y2 = Math.min(cv.height, Math.round(y2));
      while (y1 < y2 && inkRow[y1] < 3) y1++;
      while (y2 > y1 && inkRow[y2 - 1] < 3) y2--;
      if (y2 - y1 < 12) return;
      /* 표 사이의 짧은 제목([2학년], <진로 선택 과목>)은 한 줄씩 키워서 읽는다 */
      if (y2 - y1 < 260) {
        for (const q of inkLines(im2, { l: 0, r: cv.width, t: y1 - 8, b: y2 + 8 })) {
          const t = q.dot ? '' : await koRead([q]);
          if (t) out.push(t);
        }
        return;
      }
      const pic = canvas(cv.width, y2 - y1 + 40), pc = pic.getContext('2d');
      pc.fillStyle = '#fff'; pc.fillRect(0, 0, pic.width, pic.height);
      pc.drawImage(rest, 0, y1, cv.width, y2 - y1, 0, 20, cv.width, y2 - y1);
      await workers.kor.setParameters({ tessedit_pageseg_mode: '3' });
      const t = ((await workers.kor.recognize(pic)).data.text || '').trim();
      if (t) out.push(t);
    };
    for (const b of blocks) { await strip(from, b.y); out.push(b.lines.join('\n')); from = b.bottom; }
    await strip(from, cv.height);
    return out.join('\n');
  }

  global.GradeScan = { DPI, readPage };
})(window);
