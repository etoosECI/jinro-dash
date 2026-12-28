/* ===========================================================
   pdfsave.js — 리포트를 'PDF 파일'로 내려받는다.

   왜 따로 만들었나.
     인쇄 창의 [대상 → PDF로 저장]은 브라우저·프린터 설정에 따라
     그냥 프린터로 가 버린다. 사용자가 손댈 것 없이 파일 하나가
     바로 받아지는 길이 따로 있어야 한다.

   어떻게 만드나.
     ① 리포트를 화면 밖에 A4 본문 폭(184mm)으로 다시 그린다
     ② 맨 위부터 블록(제목·문단·표…)을 하나씩 담다가 한 쪽이 차면 끊는다
        — 글자 가운데가 잘리지 않는다
        — 표가 한 쪽보다 길면 줄(tr) 단위로 쪼개고 머리칸을 다시 얹는다
     ③ 쪽마다 그림으로 떠서 A4 페이지에 얹는다
     ④ 파일로 내려준다
     표지(.front)는 여백 없이 A4 한 장을 통째로 쓰고, 그 뒷면은 비워 둔다

   ★ 전부 브라우저 안에서 끝난다. 리포트 내용이 바깥으로 나가지 않는다.
   ★ 무거운 라이브러리(약 560KB)는 단추를 누른 순간에만 불러온다.
   =========================================================== */
(function (global) {
  'use strict';

  const VENDOR = 'assets/vendor/pdf/';
  const LIBS = [
    { src: 'html2canvas.min.js', has: () => !!global.html2canvas },
    { src: 'jspdf.umd.min.js', has: () => !!(global.jspdf && global.jspdf.jsPDF) },
  ];

  /* A4 — 210 × 297mm. 인쇄 CSS와 같은 여백을 쓴다. */
  const PAGE = { w: 210, h: 297, top: 14, right: 13, bottom: 16, left: 13 };
  const BODY_W = PAGE.w - PAGE.left - PAGE.right;   // 184mm
  const BODY_H = PAGE.h - PAGE.top - PAGE.bottom;   // 267mm
  const PX_PER_MM = 96 / 25.4;                      // CSS 기준 환산
  const BODY_W_PX = Math.round(BODY_W * PX_PER_MM); // ≈ 696px
  const BODY_H_PX = Math.round(BODY_H * PX_PER_MM); // ≈ 1009px
  const PAGE_W_PX = Math.round(PAGE.w * PX_PER_MM);
  const PAGE_H_PX = Math.round(PAGE.h * PX_PER_MM);
  const SCALE = 2;                                  // 글자가 뭉개지지 않을 만큼

  let loading = null;
  function loadLibs() {
    if (loading) return loading;
    loading = LIBS.reduce((chain, lib) => chain.then(() => lib.has() ? null : new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = VENDOR + lib.src + (global.Core && Core.VERSION ? '?v=' + Core.VERSION : '');
      s.onload = () => ok();
      s.onerror = () => no(new Error(lib.src + ' 을 불러오지 못했습니다'));
      document.head.appendChild(s);
    })), Promise.resolve());
    loading.catch(() => { loading = null; });   // 실패하면 다음에 다시 시도할 수 있게
    return loading;
  }

  /* ---------- 화면 밖 작업대 ----------
     리포트를 A4 폭으로 다시 그린다. 화면에서는 보이지 않지만
     html2canvas가 읽을 수 있도록 화면 '안'에 둔다(display:none이면 크기가 0이 된다). */
  function makeStage() {
    const stage = document.createElement('div');
    stage.setAttribute('aria-hidden', 'true');
    stage.style.cssText = 'position:fixed;left:-10000px;top:0;z-index:-1;'
      + 'width:' + BODY_W_PX + 'px;background:#fff';
    document.body.appendChild(stage);
    return stage;
  }
  function makePage(stage) {
    const pg = document.createElement('div');
    pg.className = 'report pdfpage';
    /* overflow 를 숨기지 않는다 — 혹시 더 넓은 것이 있으면 잘라내는 대신
       그 쪽만 조금 줄여서 넣는다(글자가 사라지는 것보다 낫다). */
    pg.style.cssText = 'width:' + BODY_W_PX + 'px;background:#fff;'
      + 'padding:0;border:0;border-radius:0';
    stage.appendChild(pg);
    return pg;
  }

  /* ---------- 표 쪼개기 ----------
     한 쪽에 안 들어가는 표는 줄 단위로 나누고, 조각마다 머리칸을 다시 붙인다. */
  function splitTable(table, firstRoom, fullRoom, probe) {
    const thead = table.querySelector('thead');
    const rows = Array.from(table.querySelectorAll('tbody > tr'));
    if (!rows.length) return [table];
    const parts = [];
    let part = null, room = firstRoom, headH = 0;

    const startPart = () => {
      part = table.cloneNode(false);
      if (thead) part.appendChild(thead.cloneNode(true));
      const tb = document.createElement('tbody');
      part.appendChild(tb);
      probe.innerHTML = '';
      probe.appendChild(part);
      headH = probe.offsetHeight;      /* 바깥 여백까지 — 쪽에 얹었을 때와 같은 잣대 */
      return tb;
    };

    let tb = startPart();
    let used = headH;
    rows.forEach(tr => {
      const clone = tr.cloneNode(true);
      tb.appendChild(clone);
      const h = probe.offsetHeight;    /* 같은 잣대로 잰다 */
      if (h > room && tb.children.length > 1) {
        tb.removeChild(clone);
        parts.push(part);
        room = fullRoom;
        tb = startPart();
        used = headH;
        tb.appendChild(clone);
      }
      used = h;
    });
    if (tb.children.length) parts.push(part);
    probe.innerHTML = '';
    return parts.map(p => { p.style.marginTop = '0'; return p; });
  }

  /* 제목만 쪽 끝에 남는 일(고아 제목)을 막기 위해 '제목처럼 생긴 것'을 가려낸다 */
  function isHeading(el) {
    if (!el || el.nodeType !== 1) return false;
    if (/^H[1-4]$/.test(el.tagName)) return true;
    const c = el.className || '';
    return typeof c === 'string' && /\b(axlabel|sec-title|subhead)\b/.test(c);
  }

  /* 리포트가 '여기서부터 새 쪽' 이라고 표시해 둔 덩어리 (인쇄 CSS의 .page-break 와 같다) */
  const wantsBreak = el => !!(el && el.classList && el.classList.contains('page-break'));

  /* ---------- 쪽 나누기 ---------- */
  function paginate(report, stage) {
    const probe = makePage(stage);          // 높이를 재 보는 자리
    const pages = [];
    let page = makePage(stage);
    pages.push(page);

    const room = () => BODY_H_PX - page.offsetHeight;
    /* 새 쪽을 열 때, 앞 쪽 맨 끝에 제목만 덩그러니 남았으면 함께 데려간다 */
    const newPage = () => {
      const prev = page;
      const moving = [];
      while (prev.lastElementChild && isHeading(prev.lastElementChild)
        && prev.children.length > moving.length + 1 && moving.length < 3) {
        moving.unshift(prev.removeChild(prev.lastElementChild));
      }
      page = makePage(stage); pages.push(page);
      moving.forEach(h => page.appendChild(h));
      return page;
    };
    /* 쪽에 바로 얹는다 — 들어가지 않으면 새 쪽부터 */
    const put = node => {
      probe.innerHTML = ''; probe.appendChild(node);
      const h = probe.offsetHeight; probe.innerHTML = '';
      if (h > room() && page.children.length) newPage();
      page.appendChild(node);
      return h;
    };

    /* 한 덩어리를 쪽에 담는다. 너무 크면 안으로 파고들어 나눈다. */
    function place(node, depth) {
      if (node.classList && node.classList.contains('noprint')) return;

      if (wantsBreak(node) && page.children.length) {
        /* 표시가 붙은 덩어리는 늘 새 쪽에서 시작한다.
           제목에 붙은 경우라면 끌어오기(고아 제목 처리)가 일어나지 않도록 그대로 연다. */
        page = makePage(stage); pages.push(page);
      }

      probe.innerHTML = ''; probe.appendChild(node);
      const h = probe.offsetHeight; probe.innerHTML = '';

      if (h <= room()) { page.appendChild(node); return; }

      /* 표 — 줄 단위로 쪼개고 머리칸을 다시 얹는다.
         다만 쪽 끝에 조금 남았을 뿐이라면 통째로 다음 쪽에 넘긴다 (두 줄만 남기지 않기).
         반대로 쪽이 많이 비어 있는데 표를 통째로 넘기면 큰 여백이 생기므로, 그때는 쪼갠다. */
      if (node.tagName === 'TABLE') {
        const rows = node.querySelectorAll('tbody > tr').length;
        const worthSplitting = rows >= 4 && (h > BODY_H_PX || room() >= BODY_H_PX * 0.35);
        if (worthSplitting) {
          if (room() < BODY_H_PX * 0.3 && page.children.length) newPage();
          splitTable(node, room(), BODY_H_PX, probe).forEach((part, i) => {
            if (i > 0 && page.children.length) newPage();
            put(part);
          });
          return;
        }
        if (page.children.length) newPage();
        page.appendChild(node);
        return;
      }

      if (h <= BODY_H_PX) { if (page.children.length) newPage(); page.appendChild(node); return; }

      /* 표가 아닌 아주 긴 덩어리 — 껍데기는 벗기고 자식을 같은 규칙으로 다시 담는다.
         (서울대 절처럼 제목·타일·표가 한 div 안에 통째로 들어 있는 경우) */
      const kids = Array.from(node.children);
      if (!kids.length || depth > 4) { if (page.children.length) newPage(); page.appendChild(node); return; }
      kids.forEach(k => place(k, depth + 1));
    }

    /* 표지는 본문 쪽 나누기에 섞지 않고 맨 앞에 따로 둔다 */
    const fronts = [];
    Array.from(report.children).forEach(n => {
      if (n.classList.contains('front-blank')) return;   // 빈 쪽은 PDF에 바로 넣는다
      if (!n.classList.contains('front')) { place(n.cloneNode(true), 0); return; }
      const pg = makePage(stage);
      pg.classList.add('pdffront');
      pg.style.width = PAGE_W_PX + 'px'; pg.style.height = PAGE_H_PX + 'px';
      pg.appendChild(n.cloneNode(true));
      fronts.push(pg);
    });

    probe.remove();
    return fronts.concat(pages.filter(p => p.children.length));
  }

  /* ---------- 본작업 ---------- */
  async function save(opts) {
    const o = opts || {};
    const report = document.getElementById(o.sourceId || 'report');
    if (!report || !report.children.length) throw new Error('리포트가 아직 만들어지지 않았습니다.');

    await loadLibs();
    const { jsPDF } = global.jspdf;

    const stage = makeStage();
    let pdf;
    try {
      const pages = paginate(report, stage);
      if (!pages.length) throw new Error('리포트가 비어 있습니다.');

      pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
      for (let i = 0; i < pages.length; i++) {
        if (typeof o.onProgress === 'function') o.onProgress(i + 1, pages.length);
        const isFront = pages[i].classList.contains('pdffront');
        const wPx = isFront ? PAGE_W_PX : Math.max(BODY_W_PX, pages[i].scrollWidth);
        const canvas = await global.html2canvas(pages[i], {
          scale: SCALE, backgroundColor: '#ffffff', useCORS: true, logging: false,
          windowWidth: wPx, width: wPx,
        });
        const img = canvas.toDataURL('image/jpeg', 0.92);
        if (i > 0) pdf.addPage();
        if (isFront) {
          pdf.addImage(img, 'JPEG', 0, 0, PAGE.w, PAGE.h, undefined, 'FAST');
          pdf.addPage();                          // 표지 뒷면 — 본문은 새 장에서 시작한다
          continue;
        }
        /* ★ 가로·세로를 따로 자르면 글씨가 눌린다. 비율은 그대로 두고,
           한 쪽에 안 들어가면 통째로 조금 줄여서 넣는다. */
        let w = BODY_W, h = (canvas.height / canvas.width) * BODY_W;
        if (h > BODY_H) { const k = BODY_H / h; w *= k; h = BODY_H; }
        pdf.addImage(img, 'JPEG', PAGE.left + (BODY_W - w) / 2, PAGE.top, w, h, undefined, 'FAST');
      }
    } finally {
      stage.remove();
    }

    const fname = (o.filename || 'report').replace(/[\\/:*?"<>|]/g, '') + '.pdf';
    pdf.save(fname);
    return fname;
  }

  global.PdfSave = { save, loadLibs, BODY_W, BODY_H };
})(window);
