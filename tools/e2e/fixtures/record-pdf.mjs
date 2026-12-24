/* 가상 학생부 PDF 만들기 — 실제 학생의 기록이 아니다. 숫자·이름 모두 지어낸 값이다.
   학생부 출력물에서 숫자를 잘못 읽게 만드는 모양(합쳐진 학기 칸, 칸 안 줄바꿈, 분포비율 여러 줄,
   과목 사이에 선이 없는 표(noRowRules), 등급 없는 과목)을 일부러 담는다. truth 는 읽어 내야 하는 정답이다. */
const D = (...v) => Object.fromEntries(v.map((x, i) => ['ABCDE'[i], x]));
const row = (grade, semester, area, subject, credits, rawScore, mean, stdev, achievement, takers, rank, dist) =>
  ({ grade, semester, area, subject, credits, rawScore, mean, stdev, achievement, takers, rank, dist: dist || null });

const N = null;
export const truth2022 = [
  row(1, 1, '국어', '공통국어1', 4, 88, 71.2, N, 'B', 312, 3, D(24.4, 27.6, 20.2, 14.7, 13.1)),
  row(1, 1, '수학', '공통수학1', 4, 61, 58.9, N, 'D', 312, 4, D(11.9, 16.0, 17.6, 15.4, 39.1)),
  row(1, 1, '영어', '공통영어1', 4, 100, 74.8, N, 'A', 311, 1, D(31.8, 20.3, 16.1, 12.5, 19.3)),
  row(1, 1, '한국사', '한국사1', 3, 93, 77.1, N, 'A', 312, 2, D(36.2, 22.8, 17.3, 11.5, 12.2)),
  row(1, 1, '사회', '통합사회1', 3, 79, 70.0, N, 'C', 312, 3, D(22.1, 25.3, 21.8, 13.8, 17.0)),
  row(1, 1, '과학', '통합과학1', 3, 85, 68.4, N, 'B', 312, 2, D(20.8, 21.2, 19.9, 16.0, 22.1)),
  row(1, 1, '과학', '과학탐구실험1', 1, N, N, N, 'A', N, N),
  row(1, 1, '기술·가정', '기술·가정', 3, 90, 80.3, N, 'A', 158, 2, D(41.8, 30.4, 15.8, 7.0, 5.0)),
  row(1, 2, '국어', '공통국어2', 4, 91, 72.6, N, 'A', 309, 2, D(27.5, 26.2, 19.7, 13.3, 13.3)),
  row(1, 2, '수학', '공통수학2', 4, 7, 55.2, N, 'E', 309, 5, D(10.0, 13.6, 16.5, 17.8, 42.1)),
  row(1, 2, '사회', '여행지리', 2, 95, 84.6, N, 'A', 28, N, D(53.6, 28.6, 10.7, 7.1, 0)),
  row(1, 2, '교양', '진로와 직업', 1, N, N, N, 'P', N, N),
  row(1, 1, '체육', '체육1', 2, N, N, N, 'A', N, N),
  row(1, 2, '예술', '음악', 2, N, N, N, 'B', N, N),
];
export const truth2015 = [
  row(2, 1, '국어', '문학', 4, 91, 75.2, 13.4, 'A', 259, 2),
  row(2, 1, '수학', '수학Ⅰ', 4, 74, 61.5, 21.8, 'C', 259, 4),
  row(2, 1, '사회', '생활과 윤리', 3, 88, 70.9, 18.6, 'B', 117, 3),
  row(2, 1, '과학', '생명과학Ⅰ', 3, 96, 66.3, 20.1, 'A', 131, 1),
  row(2, 1, '제2외국어', '일본어Ⅰ', 3, 83, 65.7, 22.4, 'B', 94, 4),
  row(2, 2, '국어', '언어와 매체', 4, 86, 69.8, 17.7, 'B', 201, 3),
  row(2, 2, '수학', '확률과 통계', 4, 79, 57.4, 23.0, 'C', 255, 3),
  row(2, 2, '과학', '화학Ⅰ', 3, 92, 63.1, 21.9, 'A', 108, 2),
  row(2, 1, '수학', '기하', 3, 87, 71.4, N, 'A', 62, N, D(45.2, 32.3, 22.5)),
  row(2, 2, '영어', '영미 문학 읽기', 2, 78, 73.6, N, 'B', 143, N, D(38.5, 40.1, 21.4)),
  row(2, 2, '체육', '운동과 건강', 2, N, N, N, 'A', N, N),
];

const dots = s => s.replace(/·/g, '・');
const AREA_NAME = { 사회: '사회(역사/도덕포함)', 한국사: '한국사', 예술: '예술(음악/미술)',
  '기술·가정': '기술・가정/제2외국어/한문/교양', 제2외국어: '제2외국어', 교양: '기술・가정/제2외국어/한문/교양' };
const distText = d => Object.entries(d).map(([k, v]) => `${k}(${v.toFixed(1)})`).join(' ');

/* 학기 칸은 같은 학기끼리 합쳐 한 번만 적는다 (출력물 모양) */
function table(rows, cols, opt) {
  const sems = {};
  rows.forEach(r => { sems[r.semester] = (sems[r.semester] || 0) + 1; });
  const seen = new Set();
  return `<table><thead><tr>${cols.map(c => `<th style="width:${c.w}%">${c.h}</th>`).join('')}</tr></thead><tbody>`
    + rows.map((r, i) => `<tr class="${!i || rows[i - 1].semester !== r.semester ? 'first' : ''} ${!rows[i + 1] || rows[i + 1].semester !== r.semester ? 'last' : ''}">` + cols.map(c => {
      if (c.k === 'semester' && !(opt && opt.repeat)) {
        if (seen.has(r.semester)) return '';
        seen.add(r.semester);
        return `<td rowspan="${sems[r.semester]}">${r.semester}</td>`;
      }
      return `<td>${c.f(r)}</td>`;
    }).join('') + '</tr>').join('') + '</tbody></table>';
}
const C = {
  sem: { k: 'semester', h: '학기', w: 5, f: r => r.semester },
  area: { h: '교과', w: 13, f: r => dots(AREA_NAME[r.area] || r.area) },
  sub: { h: '과목', w: 13, f: r => dots(r.subject) },
  cr: { h: '학점수', w: 6, f: r => r.credits },
  unit: { h: '단위수', w: 6, f: r => r.credits },
  score: { h: '원점수/과목평균', w: 14, f: r => (r.rawScore == null ? '' : `${r.rawScore}/${r.mean.toFixed(1)}`) },
  scoreSd: { h: '원점수/과목평균<br>(표준편차)', w: 17, f: r => `${r.rawScore}/${r.mean.toFixed(1)}(${r.stdev.toFixed(1)})` },
  ach: { h: '성취도', w: 7, f: r => r.achievement },
  achN: { h: '성취도<br>(수강자수)', w: 11, f: r => `${r.achievement}(${r.takers})` },
  dist: { h: '성취도별 분포비율', w: 20, f: r => (r.dist ? distText(r.dist) : '') },
  rank: { h: '석차등급', w: 6, f: r => (r.rank == null ? (r.dist ? 'ㆍ' : '') : r.rank) },
  takers: { h: '수강자수', w: 7, f: r => r.takers ?? '' },
  note: { h: '비고', w: 6, f: () => '' },
};

export function recordHtml(fontUrl, opt) {
  const art = r => ['체육', '예술'].includes(r.area);
  const t22 = truth2022.filter(r => !art(r)), t22a = truth2022.filter(art);
  const t15 = truth2015.filter(r => r.stdev != null), t15s = truth2015.filter(r => r.dist), t15a = truth2015.filter(art);
  return `<!doctype html><meta charset="utf-8"><style>
    @font-face{font-family:K;src:url(${fontUrl})}
    @page{size:A4;margin:14mm 12mm}
    body{font:9pt K,"WenQuanYi Zen Hei";margin:0}
    table{border-collapse:collapse;width:100%;table-layout:fixed;margin:4px 0 10px}
    td,th{border:.5pt solid #000;padding:2px 3px;text-align:center;font-weight:400;word-break:break-all;line-height:1.25}
    td.l{text-align:left}
    ${opt && opt.noRowRules ? 'tr:not(.first) td:not([rowspan]){border-top:0} tr:not(.last) td:not([rowspan]){border-bottom:0}' : ''}</style>
  <p>8. 교과학습발달상황</p><p>[1학년]</p>
  ${table(t22, [C.sem, C.area, C.sub, C.cr, C.score, C.ach, C.dist, C.rank, C.takers, C.note], opt)}
  <p>&lt;체육·예술&gt;</p>
  ${table(t22a, [C.sem, C.area, C.sub, C.cr, C.ach, C.note], opt)}
  <p>세부능력 및 특기사항</p>
  <table><tr><td class="l">공통국어1: 설문 응답 312명 가운데 3/4이 같은 근거를 들었음을 표로 정리하고, 전체의 1.5배까지 늘어난 구간을 찾아 발표함.</td></tr></table>
  <p>[2학년]</p>
  ${table(t15, [C.sem, C.area, C.sub, C.unit, C.scoreSd, C.achN, C.rank, C.note], opt)}
  <p>&lt;진로 선택 과목&gt;</p>
  ${table(t15s, [C.sem, C.area, C.sub, C.unit, C.score, C.achN, C.dist, C.note], opt)}
  <p>&lt;체육·예술&gt;</p>
  ${table(t15a, [C.sem, C.area, C.sub, C.unit, C.ach, C.note], opt)}`;
}
export const truth = [...truth2022, ...truth2015];

/* 읽은 행과 정답을 칸 단위로 맞춰 본다 */
export function compare(got, want) {
  const nm = s => String(s || '').replace(/[\s·ㆍ・]/g, '');
  const keys = ['area', 'credits', 'rawScore', 'mean', 'stdev', 'achievement', 'takers', 'rank'];
  const bad = []; let cells = 0, wrong = 0, missing = 0;
  const left = got.slice();
  want.forEach(w => {
    const i = left.findIndex(g => g.grade === w.grade && g.semester === w.semester && nm(g.subject) === nm(w.subject));
    cells += keys.length + 1;
    if (i < 0) { missing += 1; wrong += keys.length + 1; bad.push(`없음: ${w.grade}-${w.semester} ${w.subject}`); return; }
    const g = left.splice(i, 1)[0];
    keys.forEach(k => { if (nm(g[k] ?? '') !== nm(w[k] ?? '')) { wrong += 1; bad.push(`${w.subject} ${k}: ${g[k]} (정답 ${w[k]})`); } });
    if (JSON.stringify(g.dist || null) !== JSON.stringify(w.dist)) { wrong += 1; bad.push(`${w.subject} dist: ${JSON.stringify(g.dist)} (정답 ${JSON.stringify(w.dist)})`); }
  });
  left.forEach(g => bad.push(`정답에 없는 행: ${g.grade}-${g.semester} ${g.subject}`));
  return { cells, wrong, missing, extra: left.length, bad };
}
