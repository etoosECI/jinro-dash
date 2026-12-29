/* ===========================================================
   app.js — 화면 흐름 오케스트레이션
   ⚠️ 여기는 엔진입니다. 학교·과목·계열을 바꾸려면 data/ 폴더의 JSON만 고치세요.
   =========================================================== */
(function () {
  'use strict';
  const { $, $$, el, esc, banner, loadJSON, nowKST, todayKST, matches, debounce } = Core;

  /* ---------------- 상태 ---------------- */
  const S = {
    profile: null,
    grades: null,       // 교과 성적 { source, at, rows[] }
    gradeFail: null,    // 성적을 못 읽었을 때, 성적줄처럼 보였던 줄들
    curriculum: '',     // 적용 교육과정 '2022' | '2015'
    fromRecord: [],     // 학생부에서 확인된 이수 과목 (학교 편제에 없던 것) — 직접 추가와 구분한다
    sections: null,     // 읽어 들인 생기부 칸 { activities[], setuk[], behavior[], reading[], award[], dropped[] }
    regions: null,
    school: null,       // 현재 학교 상세 JSON
    track: null,        // 현재 과정
    majorIndex: null,
    major: null,        // 현재 계열 상세 JSON
    programIndex: null,
    program: null,      // 현재 학과 상세 JSON (선택 사항)
    refGroups: null,    // 참조 바스켓 (자사고/일반고)
    research: null,     // 과목별 탐구 자료
    selected: new Set(),
    taken: new Set(),
    manual: [],         // 공동교육과정·전문교과 등 직접 추가한 과목
    topicIdx: {},       // 과목별 탐구 주제 로테이션 위치
    diagnosis: null,
    step: 'start',
  };

  // 진단(record)을 계열보다 앞에 둔다 — 보완점이 이후 설계에 반영되도록
  const STEP_ORDER = ['start', 'school', 'record', 'major', 'design', 'report', 'snu'];

  /* ---------------- 테마 ---------------- */

  /* ---------------- 스텝 이동 ---------------- */
  function reachable(step) {
    const p = S.profile;
    switch (step) {
      case 'start': return true;
      case 'school': return !!(p && p.entryGrade);
      case 'record': return !!S.school;
      case 'major': return !!S.school;
      case 'design': return !!S.major;
      case 'report': return !!S.school;
      case 'snu': return true;   // 분석 화면은 학교를 고르지 않아도 열린다
      default: return false;
    }
  }
  /* 상단 스텝 버튼의 잠금 상태를 현재 진행도에 맞게 다시 계산한다.
     (학교나 계열을 고른 직후에도 즉시 풀리도록 별도 함수로 뺐다) */
  function refreshSteps() {
    $$('#steps button').forEach(b => {
      b.classList.toggle('on', b.dataset.step === S.step);
      b.disabled = !reachable(b.dataset.step);
      b.classList.toggle('done', reachable(b.dataset.step) && b.dataset.step !== S.step);
    });
  }
  function go(step) {
    if (!reachable(step)) { banner('info', '이전 단계를 먼저 완료해 주세요.', ''); return; }
    S.step = step;
    STEP_ORDER.forEach(s => { const n = $('#p-' + s); if (n) n.hidden = s !== step; });
    refreshSteps();
    /* 진단을 건너뛰고 설계로 바로 와도, 저장된 학생부의 이수 과목은 반영되어야 한다 */
    if (step === 'design' && S.sections && !S.sections.applied) applyRecordSubjects();
    if (step === 'record') renderUniv();          // 뒤에서 고른 학과가 대학별 대조에 반영되도록
    if (step === 'report') renderReport();
    if (step === 'snu' && window.SnuAnalysis) window.SnuAnalysis.render(S);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ---------------- 저장 ---------------- */
  /* 저장 목록(①의 '이어하기' 드롭다운)을 다시 그리는 함수 — initStart에서 채워 넣는다.
     예전에는 페이지를 새로 고치기 전까지 방금 만든 ID가 목록에 안 보여서
     "저장이 안 된다"처럼 보였다. */
  let refreshProfileList = null;

  function persist(step, detail) {
    if (!S.profile) return;
    S.profile.chosenSubjects = [...S.selected];
    S.profile.takenSubjects = [...S.taken];
    S.profile.manualSubjects = [...S.manual];
    S.profile.recordSubjects = [...S.fromRecord];
    S.profile.programId = S.program ? S.program.programId : null;
    S.profile.topicIdx = S.topicIdx;
    if (S.curriculum) S.profile.curriculum = S.curriculum;
    if (S.grades) S.profile.grades = S.grades;
    if (step) Store.log(S.profile, step, detail);
    const ok = Store.save(S.profile);
    if (ok && refreshProfileList) refreshProfileList(S.profile.studentKey);
    renderHistory();
  }

  /* ===========================================================
     STEP 1 · 시작
     =========================================================== */
  function initStart() {
    const nameIn = $('#nameInput'), nameOk = $('#nameConsent'), addBtn = $('#addStudentBtn'), sel = $('#profileSel');

    /* 저장된 학생 명단 — 이름(없으면 예전 가명 ID)으로 보여 준다 */
    function refreshList(selectId) {
      const keep = selectId || sel.value;
      const ids = Store.list();
      sel.innerHTML = `<option value="">${ids.length ? '— 선택하세요 —' : '— 저장된 학생 없음 —'}</option>`;
      ids.forEach(id => {
        const p = Store.get(id) || {};
        const label = [p.studentName || id, p.schoolName || '학교 미선택'].filter(Boolean).join(' · ');
        sel.appendChild(el('option', { value: id, text: label }));
      });
      if (keep && Store.exists(keep)) sel.value = keep;
      $('#rosterNote').textContent = ids.length
        ? `명단에 ${ids.length}명이 있습니다. 이 브라우저에만 저장되어 있습니다.`
        : '아직 저장된 학생이 없습니다. 동의 체크 후 이름을 넣고 [명단에 추가]를 누르세요.';
    }
    refreshList();
    refreshProfileList = refreshList;

    /* 동의해야 이름을 쓸 수 있다 */
    function syncConsent() {
      const ok = nameOk.checked;
      nameIn.disabled = !ok; addBtn.disabled = !ok;
      if (!ok) nameIn.value = '';
    }
    nameOk.onchange = () => { syncConsent(); if (nameOk.checked) nameIn.focus(); };

    /* 마지막에 쓰던 학생을 되살린다 */
    const last = Store.lastUsed();
    if (last && Store.exists(last)) {
      const p = Store.get(last);
      if (p && p.nameConsent) { nameOk.checked = true; syncConsent(); nameIn.value = p.studentName || ''; }
      sel.value = last;
    } else syncConsent();

    function currentName() { return (nameIn.value || '').trim(); }

    /* 이름을 키로 쓴다 — 가명 ID를 따로 만들지 않는다 */
    function useStudent(name, opts) {
      if (!S.profile || S.profile.studentKey !== name) {
        S.profile = Store.get(name) || Store.blank(name);
        S.selected = new Set(S.profile.chosenSubjects || []);
        S.taken = new Set(S.profile.takenSubjects || []);
        S.manual = (S.profile.manualSubjects || []).slice();
        S.fromRecord = (S.profile.recordSubjects || []).slice();
        S.grades = S.profile.grades || null;
        S.sections = (S.profile.record && S.profile.record.sections) || null;
        S.curriculum = S.profile.curriculum || '';
      }
      S.profile.studentName = name;
      S.profile.nameConsent = true;
      if (!(opts && opts.quiet)) renderGrades();
      return S.profile;
    }

    addBtn.onclick = () => {
      const name = currentName();
      if (!name) { banner('warn', '학생 이름을 입력해 주세요.', ''); nameIn.focus(); return; }
      if (Store.exists(name) && !confirm(`'${name}' 학생이 이미 명단에 있습니다. 그 학생을 이어서 작업할까요?`)) return;
      useStudent(name);
      persist('명단 추가', name);
      refreshList(name);
      banner('info', `'${name}' 학생을 명단에 저장했습니다.`,
        '아래에서 진입 학년을 고르고 [학교 선택으로]를 누르세요.', { replaceKey: 'roster' });
    };

    $('#loadBtn').onclick = async () => {
      const id = sel.value;
      if (!id) { banner('info', '명단에서 학생을 선택해 주세요.', ''); return; }
      const p = Store.get(id);
      if (!p) return;
      S.profile = p;
      nameOk.checked = true; syncConsent();
      nameIn.value = p.studentName || id;
      applyEntry(p.entryGrade);
      S.selected = new Set(p.chosenSubjects || []);
      S.taken = new Set(p.takenSubjects || []);
      S.manual = (p.manualSubjects || []).slice();
      S.fromRecord = (p.recordSubjects || []).slice();
      S.topicIdx = p.topicIdx || {};
      S.diagnosis = (p.record && p.record.diagnosis) || null;
      S.grades = p.grades || null;
      S.sections = (p.record && p.record.sections) || null;
      S.curriculum = p.curriculum || '';
      renderGrades();
      renderRecordEditor();
      banner('info', `'${p.studentName || id}' 학생을 불러왔습니다.`, p.schoolName ? `학교: ${p.schoolName}` : '');
      if (p.schoolPath) await selectSchoolByPath(p.schoolPath, p.trackId);
      if (p.majorId) await selectMajor(p.majorId, { restoring: true });
      if (p.programId) await selectProgram(p.programId, { restoring: true });
      renderGapBanners();
      if (p.record && p.record.consent) { $('#consentBox').hidden = true; $('#uploadBox').hidden = false; }
      if (S.diagnosis) renderDiagnosis();
      renderHistory();
      go(p.schoolId ? (p.majorId ? 'design' : 'school') : 'start');
    };

    $('#delBtn').onclick = () => {
      const id = sel.value;
      if (!id) return;
      const p = Store.get(id) || {};
      if (!confirm(`'${p.studentName || id}' 학생의 모든 자료(설계·진단·성적)를 삭제할까요? 되돌릴 수 없습니다.`)) return;
      Store.remove(id);
      if (S.profile && S.profile.studentKey === id) { S.profile = null; S.grades = null; renderGrades(); }
      refreshList();
      banner('info', '명단에서 삭제했습니다.', '');
    };

    $$('#entrySeg button').forEach(b => b.onclick = () => applyEntry(Number(b.dataset.entry)));

    $('#toSchool').onclick = () => {
      if (!nameOk.checked) { banner('warn', '먼저 동의 체크를 해 주세요.', '보호자·학생 동의 후에만 이름을 저장합니다.'); return; }
      const name = currentName();
      if (!name) { banner('warn', '학생 이름을 입력해 주세요.', '이름이 학생을 구분하는 기준이 됩니다.'); nameIn.focus(); return; }
      if (!S.entryGrade) { banner('warn', '진입 학년을 선택해 주세요.', '2학년 진입과 3학년 진입은 설계 방식이 다릅니다.'); return; }
      useStudent(name, { quiet: true });
      S.profile.entryGrade = S.entryGrade;
      persist('시작', `${name} · ${S.profile.entryGrade}학년 진입`);
      refreshList(name);
      go('school');
    };
  }

  function applyEntry(g) {
    if (!g) return;
    S.entryGrade = g;
    if (S.profile) S.profile.entryGrade = g;
    $$('#entrySeg button').forEach(b => b.classList.toggle('on', Number(b.dataset.entry) === g));
    $('#entryDesc').textContent = g === 2
      ? '2·3학년 전체를 백지에서 설계합니다. 권장 이수경로를 처음부터 제안합니다.'
      : '2학년에 이수한 과목을 먼저 입력해 고정하고, 남은 3학년 선택지 안에서만 설계합니다.';
  }

  /* ===========================================================
     STEP 2 · 지역 → 학교
     =========================================================== */
  const SCHOOL_SCHEMA = { schoolId: '문자열', name: '문자열', tracks: '배열', region: '객체?' };

  /* 자동완성으로 학교를 고르면 시도·시군구 드롭다운도 그 학교에 맞춰 둔다.
     (지역이 여러 개가 되면서, 경기도 학교를 골랐는데 드롭다운은 "서울 강남구"로 남아 혼란을 준다) */
  let syncRegionSelects = null;

  /* 학교 검색 — 이름 → 줄임말 → 지역 순으로 찾는다.
     '경기여고'·'중대부고'처럼 줄여 부르는 이름은 정식 명칭에 그대로 들어 있지 않으므로
     글자가 차례대로 나오는지로 한 번 더 찾는다. '광주 고려고'처럼 지역을 함께 적어도 된다. */
  function searchSchools(flat, q) {
    const nz = x => String(x).replace(/\s/g, '').toLowerCase();
    const inOrder = (hay, need) => { let i = 0; for (const c of hay) if (c === need[i] && ++i === need.length) return true; return false; };
    const score = (s, w) => {
      const n = nz(s.name), k = nz(w);
      if (n === k || n === k + '등학교') return 0;
      if (n.startsWith(k)) return 1;
      if (n.includes(k)) return 2;
      if (k.length >= 3 && inOrder(n, k)) return n[0] === k[0] ? 3 : 4;
      return nz(s.region).includes(k) ? 5 : -1;
    };
    const words = q.split(/\s+/).filter(Boolean);
    const out = [];
    flat.forEach(s => {
      let v = score(s, q);
      if (v < 0 && words.length > 1) {
        const each = words.map(w => score(s, w));
        if (each.every(x => x >= 0)) v = Math.min(...each);
      }
      if (v >= 0) out.push([v, s]);
    });
    const best = Math.min(...out.map(x => x[0]));
    /* 이름에 그대로 들어맞는 학교가 있으면 줄임말·지역으로만 걸린 학교는 뺀다 */
    return out.filter(([v]) => best > 2 || v <= 2 ).sort((a, b) => a[0] - b[0] || a[1].name.length - b[1].name.length).map(x => x[1]);
  }

  async function initSchool() {
    S.regions = await loadJSON('regions.json', { schema: { sido: '배열' } });
    if (!S.regions) { $('#schoolNote').textContent = '지역 목록을 불러오지 못했습니다.'; return; }

    const sidoSel = $('#sidoSel'), sgSel = $('#sigunguSel'), schoolSel = $('#schoolSel');
    sidoSel.innerHTML = '';
    S.regions.sido.forEach((s, i) => sidoSel.appendChild(el('option', { value: String(i), text: s.name })));
    sidoSel.onchange = () => { fillSigungu(); fillSchools(); };
    sgSel.onchange = fillSchools;
    fillSigungu(); fillSchools();

    function fillSigungu() {
      const sido = S.regions.sido[Number(sidoSel.value) || 0];
      sgSel.innerHTML = '';
      (sido.sigungu || []).forEach((g, i) => sgSel.appendChild(el('option', { value: String(i), text: `${g.name} (${(g.schools || []).length}교)` })));
    }
    function fillSchools() {
      const sido = S.regions.sido[Number(sidoSel.value) || 0];
      const sg = (sido.sigungu || [])[Number(sgSel.value) || 0];
      schoolSel.innerHTML = '<option value="">— 선택 —</option>';
      ((sg && sg.schools) || []).forEach(s => schoolSel.appendChild(el('option', { value: s.path, text: `${s.name} · ${s.type}` })));
    }
    schoolSel.onchange = () => { if (schoolSel.value) selectSchoolByPath(schoolSel.value); };

    syncRegionSelects = path => {
      S.regions.sido.forEach((sd, i) => (sd.sigungu || []).forEach((sg, j) => {
        if (!(sg.schools || []).some(sc => sc.path === path)) return;
        sidoSel.value = String(i); fillSigungu();
        sgSel.value = String(j); fillSchools();
      }));
    };

    /* 학교명 자동완성 — 가벼운 인덱스만으로 동작 */
    const flat = [];
    S.regions.sido.forEach(sd => (sd.sigungu || []).forEach(sg => (sg.schools || []).forEach(sc =>
      flat.push({ ...sc, region: `${sd.name} ${sg.name}` }))));

    const input = $('#schoolSearch'), list = $('#acList');
    const draw = () => {
      const q = input.value.trim();
      list.innerHTML = '';
      if (!q) { list.classList.remove('on'); input.setAttribute('aria-expanded', 'false'); return; }
      const found = searchSchools(flat, q), hits = found.slice(0, 20);
      if (!hits.length) {
        list.appendChild(el('button', { type: 'button', disabled: true, text: '일치하는 학교가 없습니다' }));
      }
      hits.forEach(s => {
        const b = el('button', { type: 'button', role: 'option' });
        b.appendChild(el('span', { text: s.name }));
        b.appendChild(el('span', { class: 'rg', text: s.region + ' · ' + s.type }));
        b.onclick = () => { input.value = s.name; list.classList.remove('on'); selectSchoolByPath(s.path); };
        list.appendChild(b);
      });
      if (found.length > hits.length) list.appendChild(el('button', { type: 'button', disabled: true, text: `외 ${found.length - hits.length}곳 — 지역이나 이름을 더 입력하면 좁혀집니다 (예: 광주 동구)` }));
      list.classList.add('on'); input.setAttribute('aria-expanded', 'true');
    };
    input.addEventListener('input', debounce(draw, 120));
    input.addEventListener('blur', () => setTimeout(() => list.classList.remove('on'), 180));

    $('#toMajor').onclick = () => go('major');
  }

  async function selectSchoolByPath(path, wantTrack) {
    /* 합쳐진 학교 — 예전에 저장한 설계가 없어진 파일을 가리켜도 열리게 한다 */
    path = ((S.regions && S.regions.redirects) || {})[path] || path;
    const data = await loadJSON(path, { schema: SCHOOL_SCHEMA });
    if (!data) { $('#schoolNote').textContent = '이 학교 데이터를 불러오지 못했습니다. 다른 학교를 선택하거나 관리자에게 알려 주세요.'; return; }
    S.school = data;
    areaCache.clear();        // 과목 → 교과군은 학교마다 다르다. 앞 학교 값이 남으면 과목이 엉뚱한 곳에 묶인다
    if (S.profile) {
      S.profile.schoolId = data.schoolId; S.profile.schoolName = data.name; S.profile.schoolPath = path;
    }
    $('#hSchool').textContent = `🏫 ${data.name}` + (data.region ? ` · ${data.region.sido} ${data.region.sigungu}` : '');
    $('#schoolNote').innerHTML = `출처: ${esc(data.source || '미기재')} · 유형: <b>${esc(data.schoolType || '미기재')}</b>`;
    $('#schoolBody').hidden = false;
    if (syncRegionSelects) syncRegionSelects(path);
    $('#schoolSel').value = path;

    renderTracks(wantTrack);
    refreshSteps();
    persist('학교 선택', data.name);
    if (S.major) renderBuilder();
  }

  /* ---------- 적용 교육과정 (2022 / 2015) ----------
     학교 편제 데이터는 2022 개정 기준이지만, 현 3학년·졸업생은 2015 개정을 이수했다.
     어느 과정인지에 따라 '1학년에 무슨 과목이 있었는가'가 달라지고,
     그래야 학교생활기록부를 제대로 읽는다.
       2015 — 1학년에 국어·수학·영어·통합사회·통합과학·한국사 (공통◯◯1·2가 없다)
       2022 — 1학년에 공통국어1·2, 공통수학1·2, 공통영어1·2, 통합사회1·2 … (국어·수학·영어가 없다)
     표준편차도 2015 성적표에만 있다(2025학년도 고1부터 삭제). */
  const COMMON_2015 = ['국어', '수학', '영어', '통합사회', '통합과학', '한국사', '과학탐구실험'];
  const COMMON_2022 = ['공통국어1', '공통국어2', '공통수학1', '공통수학2', '공통영어1', '공통영어2',
    '통합사회1', '통합사회2', '통합과학1', '통합과학2', '한국사1', '한국사2', '과학탐구실험1', '과학탐구실험2'];

  const curriculum = () => (S.curriculum || (S.track && S.track.curriculum) || (S.profile && S.profile.curriculum) || '2022');
  const is2015 = () => curriculum() === '2015';

  function setCurriculum(v, opts) {
    S.curriculum = v;
    if (S.profile) S.profile.curriculum = v;
    /* 학교에 그 교육과정 과정(track)이 따로 있으면 그쪽으로 옮긴다 */
    const t = S.track && S.track.curriculum === v ? S.track   // 학과별 과정이 여럿이면 지금 고른 학과를 유지한다
      : ((S.school && S.school.tracks) || []).find(x => x.curriculum === v);
    if (t && S.track !== t) {
      S.track = t; if (S.profile) S.profile.trackId = t.trackId;
      renderTracks(t.trackId);
    } else {
      renderCreditPlan();
    }
    renderCurrSeg();
    renderGrades();
    if (!(opts && opts.quiet)) persist('교육과정 선택', v + ' 개정');
    if (S.track) renderBuilder();
  }

  function renderCurrSeg() {
    const seg = $('#currSeg'); if (!seg) return;
    const cur = curriculum();
    $$('#currSeg button').forEach(b => {
      b.classList.toggle('on', b.dataset.curr === cur);
      b.onclick = () => setCurriculum(b.dataset.curr);
    });
    const note = $('#currNote');
    if (!note) return;
    const hasTrack = ((S.school && S.school.tracks) || []).some(x => x.curriculum === cur);
    note.innerHTML = cur === '2015'
      ? '<b>2015 개정</b> 기준으로 읽습니다 — 1학년 과목은 <b>국어·수학·영어·통합사회·통합과학·한국사</b>이고, 성적표에 <b>표준편차</b>가 있습니다. '
        + '진로선택과목에는 표준편차와 등급 대신 <b>성취도별 분포비율(A~C)</b>이 적힙니다. '
        + (hasTrack ? '이 학교에는 2015 개정 편제가 따로 들어 있어 편제표도 그 과정으로 바뀝니다.'
                    : '이 학교의 편제표는 2022 개정 기준이라 그대로 두고, <b>학교생활기록부 해석만</b> 2015 기준으로 합니다.')
      : '<b>2022 개정</b> 기준으로 읽습니다 — 1학년 과목은 <b>공통국어1·2, 공통수학1·2, 공통영어1·2, 통합사회1·2…</b> 이고, '
        + '2025학년도 고1부터 성적표에서 <b>표준편차가 삭제</b>되고, 전 과목에 <b>성취도별 분포비율(A~E)</b>이 적힙니다(체육·예술, 과학탐구실험, 교양 제외).';
  }

  function renderTracks(wantTrack) {
    const seg = $('#trackSeg'); seg.innerHTML = '';
    const tracks = S.school.tracks || [];
    if (!tracks.length) { seg.appendChild(el('span', { class: 'note', text: '개설 과정 정보가 없습니다.' })); S.track = null; renderCurriculum(); return; }
    S.track = tracks.find(t => t.trackId === (wantTrack || (S.profile && S.profile.trackId))) || tracks[0];
    tracks.forEach(t => {
      const b = el('button', { type: 'button', text: t.label, class: t === S.track ? 'on' : '' });
      b.onclick = () => {
        S.track = t; if (S.profile) S.profile.trackId = t.trackId;
        S.selected.clear(); S.taken.clear();
        $$('#trackSeg button').forEach(x => x.classList.toggle('on', x === b));
        renderCurriculum(); renderBuilder(); persist('과정 변경', t.label);
      };
      seg.appendChild(b);
    });
    if (S.profile) S.profile.trackId = S.track.trackId;
    /* 과정에 교육과정이 적혀 있으면 그것을 따른다 */
    if (S.track.curriculum) S.curriculum = S.track.curriculum;
    if (!S.curriculum) S.curriculum = '2022';
    renderCurrSeg();
    renderCurriculum();
  }

  /* 편제 자료의 빈틈 — 화면을 보는 사람이 '이 학교엔 이 과목이 없다'고 오해하지 않게 알린다 */
  const lacksGrade = (t, g) => !(t.phases || []).some(p => (p.grade === g || p.grade == null) && (p.options || []).length);
  const noG3 = () => !!S.track && S.track.curriculum === '2022' && lacksGrade(S.track, 3);
  function trackNotes(t) {
    const out = [];
    if (!t) return out;
    if (t.note) out.push('※ ' + esc(t.note));
    if (noG3()) out.push('※ 이 학교의 <b>3학년(2022 개정) 과목은 아직 확보하지 못했습니다.</b> 개설되지 않는다는 뜻이 아니니 학교 편제표에서 확인해 주세요.');
    return out;
  }
  /* 편제표에서 학점을 읽지 못한 과목은 성적 공시의 과목명 옆 괄호 숫자(학점)로 채운다 */
  const achCredits = new WeakMap();      // 학교마다 한 번만 만든다
  function achCredit(subject) {
    if (!S.school) return null;
    let m = achCredits.get(S.school);
    if (!m) {
      m = new Map();
      ((S.school.subjectAchievement || {}).rows || []).forEach(r => { const k = normSub(r.subject); if (r.credits && !m.has(k)) m.set(k, r.credits); });
      achCredits.set(S.school, m);
    }
    return m.get(normSub(subject)) || null;
  }
  /* 전문교과·심화과목 — 따로 정리된 목록이 없으면 지금 과정의 편제와 성적 공시 과목명에서 찾는다 */
  const RX_PRO = /^(고급|전문)\s|^심화 ?수학|실험$|과제 ?연구|이산 ?수학/;
  function proList(school, track) {
    const given = (school && school.professionalSubjects) || [];
    if (given.length) return given;
    const seen = new Set();
    const fresh = n => RX_PRO.test(n) && !/탐구실험/.test(n) && !seen.has(normSub(n)) && seen.add(normSub(n));
    const plan = ((track && track.phases) || []).flatMap(p => (p.options || []).filter(o => fresh(o.subject))
      .map(o => ({ name: o.subject, track: '편제표 과목명', grade: p.grade })));
    const run = ((school && school.subjectAchievement) || { rows: [] }).rows.filter(r => fresh(r.subject))
      .map(r => ({ name: r.subject, track: '성적 공시에 나온 운영 과목', grade: Number(r.grade) }));
    return plan.concat(run);
  }

  /* 고급 / 실험·연구 / 심화로 나눠 보여 준다. 편제표와 성적 공시(실제 운영)를 함께 본다 */
  function advancedInSchool() {
    const seen = new Map();
    const add = (name, grade, credits, from) => {
      const tier = Advanced.tierOf(name); if (!tier) return;
      const k = Advanced.norm(name);
      if (!seen.has(k)) seen.set(k, { name, tier, grade, credits, from });
      else if (from === 'ran') seen.get(k).ran = true;
    };
    ((S.track && S.track.phases) || []).forEach(p => (p.options || []).forEach(o => add(o.subject, p.grade, o.credits || achCredit(o.subject), 'plan')));
    ((S.school && S.school.professionalSubjects) || []).forEach(x => add(x.name, x.grade, achCredit(x.name), 'plan'));
    (((S.school && S.school.subjectAchievement) || {}).rows || []).forEach(r => add(r.subject, Number(r.grade), r.credits, 'ran'));
    return [...seen.values()];
  }
  /* 2015 개정 이름이면 이어지는 2022 개정 과목을 함께 적는다 (고급 수학Ⅰ → 고급 대수) */
  const oldTo = name => { const s = Advanced.find(name); return s && Advanced.norm(s.name) !== Advanced.norm(name) ? ` · 2022 개정은 ${esc(s.name)}` : ''; };
  function renderAdvancedList() {
    const pro = $('#proSubj'); pro.innerHTML = '';
    const list = advancedInSchool();
    const desc = (Advanced.data && Advanced.data.tiers) || {};
    ['고급', '실험·연구', '심화'].forEach(t => {
      const l = list.filter(x => x.tier === t);
      const row = el('div', { class: 'advrow' });
      row.appendChild(el('div', { class: 'advhead', html: `<span class="advtag t-${t === '고급' ? 'adv' : t === '심화' ? 'deep' : 'lab'}">${esc(t)}</span> <span class="note">${esc(desc[t] || '')}</span>` }));
      const pool = el('div', { class: 'chiprow' });
      l.forEach(x => pool.appendChild(el('span', { class: 'subchip', html: `${esc(x.name)}${x.credits ? ` (${esc(x.credits)})` : ''}` +
        ` <span class="note" style="font-size:10.5px">${x.grade ? x.grade + '학년' : ''}${x.from === 'ran' ? ' · 성적 공시' : ''}${oldTo(x.name)}</span>` })));
      if (!l.length) pool.appendChild(el('span', { class: 'note', text: noG3() ? '수록된 자료에서 확인되지 않음 (3학년 편제 미확보)' : '확인되지 않음' }));
      row.appendChild(pool); pro.appendChild(row);
    });
    const none = !list.some(x => x.tier === '고급' && x.from === 'plan');
    const note = el('p', { class: 'note', html: '괄호 안 숫자는 학점입니다. ‘성적 공시’는 편제표에는 없지만 실제로 운영한 과목이며, 이전 교육과정 과목일 수 있습니다.' +
      (none ? '<br><b>학교 편제에 고급 과목이 없어도 공동교육과정·온라인학교로 들을 수 있습니다.</b> STEP 5에서 진로에 맞는 과목을 추천합니다. ' + jointLinks() : '') });
    pro.appendChild(note);
  }
  const jointLinks = () => Advanced.links(S.school && S.school.region && S.school.region.sido)
    .map(x => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.label)}</a>`).join(' · ');

  /* ---------- 선택 묶음(택N) — 편제표에서 '이 과목들 중 N과목'으로 묶인 칸 ----------
     phase.groups = [{ sem: 1|2|null(1년), pick: 고를 과목 수, subjects: [과목명] }]
     1·2학기에 같은 과목이 열리면 한 과목이 두 묶음에 들어 있다. */
  const semName = g => g.sem ? g.sem + '학기' : '1년';
  /* 과목 목록이 같은 묶음은 한 줄로 모은다 */
  function groupRows(p) {
    const m = new Map();
    (p.groups || []).forEach(g => {
      const k = [...g.subjects].sort().join('|');
      if (!m.has(k)) m.set(k, { subjects: g.subjects, groups: [] });
      m.get(k).groups.push(g);
    });
    return [...m.values()].map(r => ({ ...r, pick: r.groups.reduce((a, g) => a + g.pick, 0),
      rule: r.groups.map(g => `${semName(g)} ${g.pick}과목`).join(' · ') + ' 선택' }));
  }
  /* 고른 과목을 묶음에 하나씩 채워 보고, 들어갈 자리가 없는 과목을 돌려준다 (두 묶음에 있는 과목은 빈자리로 옮긴다) */
  function overPicked(p, names) {
    const gs = p.groups || [], held = gs.map(() => []);
    const place = (n, seen) => gs.some((g, i) => {
      if (seen.has(i) || !g.subjects.includes(n)) return false;
      seen.add(i);
      if (held[i].length < g.pick) { held[i].push(n); return true; }
      return held[i].some((x, j) => place(x, seen) && (held[i][j] = n, true));
    });
    return names.filter(n => gs.some(g => g.subjects.includes(n)) && !place(n, new Set()));
  }
  const pickRule = p => p.requiredPickCount ? p.requiredPickCount + '과목'
    : !(p.groups || []).length && p.choiceCredits ? `1학기 ${p.choiceCredits[0]}학점 · 2학기 ${p.choiceCredits[1]}학점`
    : groupRows(p).map(r => r.rule.replace(/ 선택$/, '')).join(' / ');

  /* 학기마다 몇 과목을 고르는지, 과학·사회를 최대 몇 과목까지 고를 수 있는지 — 묶음에서 계산한다 */
  /* 읽은 묶음의 학점이 '학생이 고를 학점'보다 뚜렷이 적으면(그 값이 없으면 한 학기 9학점 미만이면) 못 읽은 묶음이 있을 수 있다 */
  function pickGap(p) {
    const cr = new Map((p.options || []).map(o => [o.subject, Number(o.credits) || 3]));
    return [1, 2].some(s => {
      const sum = p.groups.filter(g => g.sem === s || g.sem === null)
        .reduce((a, g) => a + g.pick * g.subjects.reduce((x, n) => x + (cr.get(n) || 3), 0) / g.subjects.length / (g.sem ? 1 : 2), 0);
      return sum < (p.choiceCredits ? p.choiceCredits[s - 1] - 3 : 9);
    });
  }
  function pickSummary(p) {
    const by = [[1, '1학기'], [2, '2학기'], [null, '1년 과목']]
      .map(([s, n]) => [n, p.groups.filter(g => g.sem === s).reduce((a, g) => a + g.pick, 0)]).filter(x => x[1]);
    const max = area => {
      const l = (p.options || []).filter(o => o.area === area && p.groups.some(g => g.subjects.includes(o.subject))).map(o => o.subject);
      return [l.length, l.length - overPicked(p, l).length];
    };
    return { by, science: max('과학'), social: max('사회') };
  }
  /* 희망 학과(계열)의 핵심·권장 과목을 묶음 안에서 모두 고를 수 있는가. 핵심 과목부터 자리를 채운다 */
  function careerFit() {
    if (!ctx() || !S.track) return null;
    const wanted = [], out = [];
    (S.track.phases || []).filter(p => (p.groups || []).length).forEach(p => {
      const l = (p.options || []).map(o => o.subject).filter(n => recLevel(n) && p.groups.some(g => g.subjects.includes(n)))
        .sort((a, b) => (recLevel(b) === 'core') - (recLevel(a) === 'core'));
      wanted.push(...l);
      overPicked(p, l).forEach(n => {
        const g = p.groups.filter(x => x.subjects.includes(n));
        const same = new Set(g.flatMap(x => x.subjects));
        out.push({ name: n, grade: p.grade, rule: g.map(x => `${semName(x)} ${x.pick}과목`).join(' · '), rivals: l.filter(x => x !== n && same.has(x)) });
      });
    });
    return wanted.length ? { wanted: [...new Set(wanted)], out } : null;
  }
  function careerFitHtml() {
    const f = careerFit(); if (!f) return '';
    if (!f.out.length) return `<b>${esc(ctxName())}</b> 핵심·권장 과목 중 이 학교 선택 묶음에 있는 ${f.wanted.length}과목은 <b class="ok">모두 함께 고를 수 있습니다.</b> <span class="note">(${esc(f.wanted.join(', '))})</span>`;
    return `<b>${esc(ctxName())}</b> 핵심·권장 과목 ${f.wanted.length}과목을 <b class="warnc">전부 고를 수는 없습니다.</b> 자리가 모자라 우선순위를 정해야 하는 과목입니다.<ul>` +
      f.out.map(o => `<li>${o.grade ? o.grade + '학년 ' : ''}<b>${esc(o.name)}</b> <span class="note">— ${esc(o.rule)}만 고르는 묶음에 ${esc(o.rivals.slice(0, 8).join(', '))}도 함께 있습니다.</span></li>`).join('') + '</ul>';
  }
  const creditText = p => p.choiceCredits.map((c, i) => `${i + 1}학기 <b>${c}학점</b>`).join(' · ');
  /* 고를 학점을 과목 수로 어림한다 — 그 학년 과목에 가장 흔한 학점(3·4학점)으로 나눈다 */
  function creditHint(p) {
    const lo = Math.min(...p.choiceCredits), hi = Math.max(...p.choiceCredits), a = Math.max(1, Math.floor(lo / 4)), b = Math.ceil(hi / 3);
    return `한 과목이 3~4학점이면 한 학기에 ${a === b ? a : a + '~' + b}과목쯤입니다. `;
  }
  function renderPickGuide() {
    const host = $('#pickGuide'); if (!host) return; host.innerHTML = '';
    if (!S.track) return;
    const ph = (S.track.phases || []).filter(p => p.grade && (p.groups || []).length), rows = [];
    ph.forEach(p => {
      const s = pickSummary(p), top = [['과학', s.science], ['사회', s.social]].filter(x => x[1][0] > 1)
        .map(([n, [all, k]]) => all === k ? `${n} ${all}과목 모두` : `${n} ${all}과목 중 최대 ${k}과목`);
      const gap = pickGap(p), list = s.by.map(([n, k]) => `${n} <b>${k}과목</b>`).join(' · ');
      if (gap) {
        rows.push(`<b>${p.grade}학년</b> ` + (p.choiceCredits ? `${creditText(p)}을 학생이 고른 과목으로 채웁니다. 그중 확인한 묶음은 ${list}입니다.` : `확인한 묶음은 ${list}입니다.`) +
          ' <span class="note">편제표에서 읽지 못한 묶음이 더 있을 수 있으니 학교 안내로 확인해 주세요.</span>');
        return;
      }
      rows.push(`<b>${p.grade}학년</b> ${list}을 고릅니다.` + (top.length ? ` <span class="note">한 교과로만 채우면 ${top.join(', ')}까지 담을 수 있습니다.</span>` : ''));
    });
    (S.track.phases || []).filter(p => p.choiceCredits && !(p.groups || []).length).forEach(p => {
      rows.push(`<b>${p.grade}학년</b> ${creditText(p)}을 학생이 고른 과목으로 채웁니다. <span class="note">${creditHint(p)}편제표에는 과목 수 대신 학점만 적혀 있습니다.</span>`);
    });
    const hand = (S.track.phases || []).filter(p => p.requiredPickCount);
    if (hand.length) rows.push(hand.map(p => `${esc(p.label)} <b>${p.requiredPickCount}과목</b>`).join(' · '));
    if (!rows.length) rows.push('<span class="note">받은 편제표에서 몇 과목을 고르는지 확인하지 못했습니다. 학교의 과목 선택 안내서를 함께 봐 주세요.</span>');
    const fit = ph.length && careerFitHtml(); if (fit) rows.push(fit);
    const own = S.track.pickRules || [];
    if (own.length) rows.push(`<b>편제표에 적힌 이 학교의 선택 규칙</b><ul>${own.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`);
    rows.push('<details><summary>어느 학교에서나 확인할 점</summary><ul>' +
      '<li>한 묶음 안에서는 적힌 수만큼만 고릅니다. 1·2학기에 같은 과목이 열려도 한 번만 들을 수 있습니다.</li>' +
      '<li>국어·수학·영어는 3년 동안 합쳐 81학점을 넘기지 않는 것이 원칙이라, 이 교과를 많이 고르면 제한될 수 있습니다.</li>' +
      '<li>이어지는 과목은 순서대로 듣는 것이 기본입니다. 예: 대수 → 미적분Ⅰ → 미적분Ⅱ, 물리학 → 역학과 에너지·전자기와 양자.</li>' +
      '<li>신청 인원이 적으면 열리지 않을 수 있습니다. 최종 개설 과목은 학교 안내로 확인해 주세요.</li></ul></details>');
    rows.forEach(h => host.appendChild(el('div', { html: h })));
  }

  function renderCurriculum() {
    renderPickGuide();
    const grid = $('#currGrid'); grid.innerHTML = '';
    if (!S.track) { grid.appendChild(el('p', { class: 'note', text: '편제 정보가 없습니다.' })); return; }
    (S.track.phases || []).forEach(p => {
      const col = el('div', { class: 'curr-col' });
      col.appendChild(el('h4', { text: p.label }));
      const bits = [];
      if (p.requiredPickCount) bits.push(`이 구간에서 ${p.requiredPickCount}과목 선택`);
      if (p.totalCredits) bits.push(`총 ${p.totalCredits}학점`);
      const rows = groupRows(p), grouped = new Set(rows.flatMap(r => r.subjects));
      col.appendChild(el('span', { class: 'rule', text: bits.join(' · ') || (rows.length ? `편제표의 선택 묶음 ${rows.length}개` : p.choiceCredits ? `학생이 고를 학점: 1학기 ${p.choiceCredits[0]} · 2학기 ${p.choiceCredits[1]}` : '선택 규칙 미기재') }));
      const pill = o => {
        const cr = o.credits || achCredit(o.subject);
        const chip = el('span', { class: 'pill cat-' + Core.normCat(o.category), title: `${o.area} · ${o.category} · ${cr ? cr + '학점' + (o.credits ? '' : ' (성적 공시 기준)') : '학점 미확인'}`, 'data-cr': cr || null });
        chip.style.borderLeft = '4px solid';
        chip.textContent = o.subject;
        return chip;
      };
      const byName = new Map((p.options || []).map(o => [o.subject, o]));
      rows.forEach(r => {
        col.appendChild(el('div', { class: 'pickgroup', html: `<b>${esc(r.rule)}</b> <span class="note">${r.subjects.length}과목 중</span>` }));
        const pl = el('div', { class: 'pool' });
        r.subjects.forEach(n => byName.has(n) && pl.appendChild(pill(byName.get(n))));
        col.appendChild(pl);
      });
      const pool = el('div', { class: 'pool' }), rest = (p.options || []).filter(o => !grouped.has(o.subject));
      if (rows.length && rest.length) col.appendChild(el('div', { class: 'pickgroup', html: '<b>그 밖의 과목</b> <span class="note">모두 듣는 학교 지정 과목이거나, 묶음을 확인하지 못한 과목</span>' }));
      rest.forEach(o => pool.appendChild(pill(o)));
      if (!(p.options || []).length) pool.appendChild(el('span', { class: 'note', text: '개설 과목 데이터 미입력' }));
      col.appendChild(pool);
      grid.appendChild(col);
    });
    const cn = trackNotes(S.track);
    if (cn.length) grid.appendChild(el('p', { class: 'note', style: 'grid-column:1/-1', html: cn.join('<br>') }));

    /* 전문교과 */
    renderAdvancedList();
    renderCreditPlan();
    renderAchievement();
    renderCompareBoard();
  }

  /* ---------- 학점배당표 편제 (공통과목 포함 전체 · 프로토타입에서 가져온 장점) ---------- */
  function renderCreditPlan() {
    const host = $('#creditPlan'); host.innerHTML = '';
    let cp = S.school && S.school.creditPlan;
    /* 교육과정이 두 벌인 학교(2022·2015)는 지금 고른 과정에 맞는 배당표를 보여 준다 */
    if (cp && cp.alt && S.track && S.track.curriculum && S.track.curriculum !== '2022') {
      cp = { ...cp, source: cp.alt.source || cp.source, byGrade: cp.alt.byGrade, note: cp.alt.label };
    } else if (cp && cp.byTrack && S.track && cp.byTrack[S.track.trackId]) {
      cp = { ...cp, ...cp.byTrack[S.track.trackId] };   // 학과마다 배당표가 다른 학교
    }
    if (!cp || !cp.byGrade) {
      host.appendChild(el('p', { class: 'note', html: '이 학교의 <b>학점배당표</b> 데이터가 <span class="badge none">미입력</span>입니다. 위의 학년·학기별 선택과목 편제만 표시합니다.' }));
      return;
    }
    const box = el('div', { class: 'planbox' });
    const per = Object.entries(cp.perSemesterCount || {});
    box.appendChild(el('p', { class: 'note', html:
      `출처: ${esc(cp.source)} <span class="badge ok">공개자료</span>` +
      (per.length ? ` · 학기당 이수 과목 수 ${esc(per.map(([k, v]) => k + ':' + v).join(' / '))}` : '') }));
    ['1', '2', '3'].forEach(g => {
      const arr = (cp.byGrade || {})[g] || [];
      if (!arr.length) return;
      box.appendChild(el('div', { class: 'kyoh', style: 'margin-top:12px;font-size:13px;color:var(--accent)', text: g + '학년' }));
      const byArea = {};
      arr.forEach(x => { (byArea[x.area || '기타'] = byArea[x.area || '기타'] || []).push(x); });
      Object.entries(byArea).forEach(([area, list]) => {
        box.appendChild(el('div', { class: 'kyoh', text: area }));
        const row = el('div', { class: 'chiprow' });
        list.forEach(x => row.appendChild(el('span', { class: 'subchip', html:
          `${esc(x.subject)} <span class="cat ${esc(Core.normCat(x.category) === x.category ? x.category : x.category)}">${esc(x.category)}</span> <span class="note" style="font-size:10.5px">${esc(x.credits)}학점</span>` })));
        box.appendChild(row);
      });
    });
    if ((cp.pickNotes || []).length) {
      box.appendChild(el('div', { class: 'picknotes', html: '<b>선택(택N) 안내</b><br>' + cp.pickNotes.map(esc).join(' · ') }));
    }
    host.appendChild(box);
  }

  /* ---------- 참조 바스켓 비교 보드 ---------- */
  function cmpBadge(mine, ref) {
    if (mine == null || ref == null) return '<span class="badge none">미입력</span>';
    if (Math.abs(mine - ref) <= 1) return '<span class="badge b-eq">비슷</span>';
    return mine > ref ? '<span class="badge b-good">유리</span>' : '<span class="badge b-bad">불리</span>';
  }
  const bar100 = v => `<div class="bar"><i style="width:${Math.max(3, Math.min(100, Number(v) || 0))}%"></i></div>`;

  /* 학교명 표기가 달라도(영동고 ↔ 영동고등학교) 같은 학교인지 판정 */
  function sameSchool(a, b) {
    const norm = x => {
      let v = String(x || '').replace(/\(.*?\)/g, '').replace(/\s/g, '');
      let prev;
      do { prev = v; v = v.replace(/(등학교|학교|고)$/, ''); } while (v !== prev);   // 영동고등학교 → 영동고 → 영동
      return v;
    };
    const na = norm(a), nb = norm(b);
    return !!na && !!nb && na === nb;
  }

  /* 내 학교 성적 자료가 언제 것인지 — 참조군과 학년도·학기가 다를 수 있어 함께 보여 준다 */
  function yearBasis(school) {
    const src = ((school && school.subjectAchievement) || {}).source || '', m = src.match(/(\d{4})학년도\s*([\d·]+학기)?/);
    if (m) return `${m[1]}학년도${m[2] ? ' ' + m[2] : '(1·2학기)'}`;
    return '학교알리미 공시(1·2학기)';
  }

  function renderCompareBoard() {
    const host = $('#compareBoard'); host.innerHTML = '';
    const note = $('#basketNote');
    const rg = S.refGroups, m = S.school && S.school.metrics;
    if (!rg || !rg.groups || !rg.groups.length) {
      note.textContent = '';
      host.appendChild(el('p', { class: 'note', text: '참조 바스켓 데이터를 불러오지 못했습니다.' }));
      return;
    }
    const ilban = rg.groups.find(g => g.schoolType === '일반고') || rg.groups[0];
    const jasa = rg.groups.find(g => g.schoolType === '자사고') || rg.groups[rg.groups.length - 1];
    note.innerHTML = `— 자사고 ${jasa.members.length} + 일반고 ${ilban.members.length} <span class="badge b-real">실측</span>`;

    if (!m) {
      host.appendChild(el('p', { class: 'note', html: '내 학교의 교과 지표가 <span class="badge none">미입력</span>이라 비교할 수 없습니다. 없는 값은 만들어 넣지 않습니다.' }));
      return;
    }
    const t = el('table', { class: 'cmp' });
    t.innerHTML = '<thead><tr><th>비교축</th><th style="text-align:center">내 학교</th><th style="text-align:center">일반고 평균</th>' +
      '<th style="text-align:center">자사고 평균</th><th style="text-align:center">일반고 대비</th></tr></thead>';
    const tb = el('tbody');
    const areas = rg.coreAreas || ['국어', '수학', '영어', '과학', '사회'];

    areas.forEach(k => {
      const my = (m.byArea || {})[k] || {}, i = (ilban.byArea || {})[k] || {}, j = (jasa.byArea || {})[k] || {};
      const tr = el('tr');
      tr.appendChild(el('td', { html:
        `<b>${esc(k)}</b> <span class="badge b-real">실측</span>${bar100(my.avg)}` +
        `<div class="aoc">A비율 — 내 ${my.A ?? '—'}% · 일반고 ${i.A ?? '—'}% · 자사고 ${j.A ?? '—'}%</div>` }));
      tr.appendChild(el('td', { class: 'num', html: `<b>${my.avg ?? '—'}</b>` }));
      tr.appendChild(el('td', { class: 'num', text: i.avg ?? '—' }));
      tr.appendChild(el('td', { class: 'num', text: j.avg ?? '—' }));
      tr.appendChild(el('td', { class: 'num', html: cmpBadge(my.avg, i.avg) }));
      tb.appendChild(tr);
    });

    /* 5개 교과 종합 */
    const tr2 = el('tr');
    tr2.appendChild(el('td', { html: '<b>핵심 5교과 종합</b><div class="aoc">국·수·영·과·사 원점수 평균 / A비율</div>' }));
    [[m.coreAvg, m.coreArate], [ilban.coreAvg, ilban.coreArate], [jasa.coreAvg, jasa.coreArate]].forEach(([a, r], idx) => {
      tr2.appendChild(el('td', { class: 'num', html: idx === 0 ? `<b>${a ?? '—'}</b><div class="aoc">A ${r ?? '—'}%</div>` : `${a ?? '—'}<div class="aoc">A ${r ?? '—'}%</div>` }));
    });
    tr2.appendChild(el('td', { class: 'num', html: cmpBadge(m.coreAvg, ilban.coreAvg) }));
    tb.appendChild(tr2);

    /* 2~3학년 선택과목 편성 규모 — 1학기만 공시된 학교는 1년 치 참조군과 유·불리를 따지지 않는다 */
    const half = m.elective23Basis === '1학기';
    const tr3 = el('tr');
    tr3.appendChild(el('td', { html: '<b>2·3학년 선택과목 편성</b><div class="aoc">2·3학년에 실제 운영한 과목 수. 클수록 진로 맞춤 설계의 폭이 넓다' +
      (half ? '<br>내 학교는 1학기 과목만 센 값이라 1년 치인 참조군보다 적게 나옵니다' : '') + '</div>' }));
    [m.elective23, ilban.elective23, jasa.elective23].forEach((v, idx) =>
      tr3.appendChild(el('td', { class: 'num', html: idx === 0 ? `<b>${v ?? '—'}</b>` : String(v ?? '—') })));
    tr3.appendChild(el('td', { class: 'num', html: half ? '<span class="badge none">1학기만</span>' : cmpBadge(m.elective23, ilban.elective23) }));
    tb.appendChild(tr3);

    /* 전문교과 */
    const pro = proList(S.school, S.track);
    const tr4 = el('tr');
    tr4.appendChild(el('td', { html: '<b>전문교과·심화과목</b><div class="aoc">고급·실험·과제연구 등. 자사고·특목고와 격차가 가장 잘 드러나는 축</div>' }));
    tr4.appendChild(el('td', { class: 'num', html: pro.length ? `<b>${pro.length}개</b><div class="aoc">${esc(pro.slice(0, 3).map(p => p.name).join(', '))}${pro.length > 3 ? ' 등' : ''}</div>` : '<span class="badge none">확인 안 됨</span>' }));
    tr4.appendChild(el('td', { class: 'num', html: '<span class="badge none">미입력</span>' }));
    tr4.appendChild(el('td', { class: 'num', html: '<span class="badge none">미입력</span>' }));
    tr4.appendChild(el('td', { class: 'num', html: '<span class="badge none">비교 안 함</span>' }));
    tb.appendChild(tr4);

    t.appendChild(tb);
    host.appendChild(t);

    host.appendChild(el('div', { class: 'members', html:
      `<b>자료 시점</b> 내 학교 ${esc(yearBasis(S.school))} · 참조군 2025학년도(1·2학기). 학년도가 다르면 1~2점 차이는 의미를 두지 마세요.<br>` +
      `<b>일반고 참조군</b> ${esc(ilban.members.join(', '))}<br><b>자사고 참조군</b> ${esc(jasa.members.join(', '))}` }));

    /* 내 학교가 참조군에 포함된 경우 — 자기 자신과 비교하는 셈이므로 반드시 알린다 */
    const selfIn = [ilban, jasa].filter(g => (g.members || []).some(mm => sameSchool(mm, S.school.name)));
    if (selfIn.length) {
      host.appendChild(el('div', { class: 'banner warn', style: 'margin-top:10px', html:
        `<div><b>내 학교가 ${esc(selfIn.map(g => g.label).join('·'))}에 포함되어 있습니다.</b><br>` +
        `${esc(S.school.name)}은(는) 서울대 수시 다수 배출 참조군의 구성 학교입니다. ` +
        `따라서 위 "${esc(selfIn[0].label)}" 평균에는 내 학교 값이 이미 섞여 있어, 그 열과의 비교는 자기 자신과의 비교에 가깝습니다. ` +
        `상대 위치를 볼 때는 <b>다른 유형 참조군</b>(${esc(selfIn.some(g => g.schoolType === '자사고') ? '일반고' : '자사고')} 평균) 열을 기준으로 보세요.</div>` }));
    }

    host.appendChild(el('div', { class: 'cmp-note', html: cmpComment(m, ilban, jasa, pro).join('<br><br>') }));
  }

  /* 입학사정관 관점 한 줄 해석 — 불리해도 보완 전략을 함께 제시한다 */
  function cmpComment(m, ilban, jasa, pro) {
    const out = [];
    const weak = (S.refGroups.coreAreas || []).filter(k => {
      const my = (m.byArea || {})[k], i = (ilban.byArea || {})[k];
      return my && i && my.avg != null && i.avg != null && my.avg < i.avg - 1;
    });
    const strong = (S.refGroups.coreAreas || []).filter(k => {
      const my = (m.byArea || {})[k], i = (ilban.byArea || {})[k];
      return my && i && my.avg != null && i.avg != null && my.avg > i.avg + 1;
    });
    if (strong.length) out.push(`<b>강점 축</b> — ${esc(strong.join('·'))} 교과의 학교 평균이 일반고 참조군보다 높습니다. 이 교과에서 세특의 깊이를 만들면 학업역량이 가장 잘 드러납니다.`);
    if (weak.length) out.push(`<b>보완 축</b> — ${esc(weak.join('·'))} 교과 평균이 참조군보다 낮습니다. 이는 <u>학생 개인의 성취가 아니라 학교 평균</u>이며, 같은 등급이라도 학교 맥락에서 읽힌다는 뜻입니다. 해당 교과에서 도전적인 과목을 이수하고 탐구로 보완하세요.`);
    if (m.elective23Basis !== '1학기' && m.elective23 != null && jasa.elective23 != null && m.elective23 < jasa.elective23 * 0.6)
      out.push(`<b>선택과목 폭</b> — 자사고 참조군 대비 개설 선택과목 규모가 작습니다. 학교에 없는 과목은 공동교육과정·온라인학교로 이수하고, STEP 5에서 직접 추가해 설계에 반영하세요.`);
    if (!pro.length)
      out.push(`<b>전문교과</b> — 고급·실험·과제연구 과목 개설이 확인되지 않습니다. 미개설은 감점 요인이 아니지만, 이공·의약 계열이라면 개인 심화탐구나 R&E로 대체 근거를 만드는 편이 유리합니다.`);
    out.push(`※ 위 수치는 <b>학교 평균</b>입니다. 개인 성적이 아니며, 특정 대학의 합격 가능성을 뜻하지 않습니다.`);
    return out;
  }
  /* 축 해설을 한 덩어리로 묶는다 — <br><br> 로 띄우면 쪽을 넘길 때 통째로 밀린다 */
  function cmpCommentBox(m, ilban, jasa, pro) {
    const box = el('div', { class: 'axisnote' });
    cmpComment(m, ilban, jasa, pro).forEach((h, i, a) =>
      box.appendChild(el('p', { class: i === a.length - 1 ? 'tail' : '', html: h })));
    return box;
  }

  /* ---------- 과목 단위 학업성취 (학교알리미 공시 · 프로토타입에서 가져온 장점) ----------
     교과군 평균만 보여 주던 것을 과목별 카드로 바꿔, 어떤 과목이 어려운지 바로 보이게 한다. */
  let achGrade = null;
  const KYO_ORDER = ['국어', '수학', '영어', '사회', '과학', '국사'];
  const KYO_EXTRA = ['예체능', '제2외국어', '기타', '교양'];
  const kyoClass = k => [...KYO_ORDER, ...KYO_EXTRA].includes(k) ? k : '기타';

  function renderAchievement() {
    const tabs = $('#achGradeTabs'), body = $('#achBody');
    tabs.innerHTML = ''; body.innerHTML = '';
    const sa = S.school && S.school.subjectAchievement;
    const rows = (sa && sa.rows) || [];
    if (!rows.length) { renderAchievementLegacy(); return; }

    const grades = [...new Set(rows.map(r => r.grade))].sort();
    if (!grades.includes(achGrade)) achGrade = grades[grades.length - 1];
    grades.forEach(g => {
      const b = el('button', { type: 'button', text: g + '학년', class: g === achGrade ? 'on' : '' });
      b.onclick = () => { achGrade = g; renderAchievement(); };
      tabs.appendChild(b);
    });
    body.appendChild(el('p', { class: 'note', html:
      `출처: ${esc(sa.source || '미기재')} <span class="badge ok">공개데이터</span> · 숫자는 <b>과목별 원점수 평균</b>과 A·B 성취 비율이며 개인 성적이 아닙니다. 막대는 <b>성취도별 분포(A→E)</b>로, 마우스를 올리면 비율이 모두 보입니다. A가 짧고 뒤쪽이 길수록 높은 성취도를 받기 어려운 과목입니다.` }));

    const gsubs = rows.filter(r => r.grade === achGrade);
    const split = el('div', { class: 'semSplit' });
    [['sem1', '1학기'], ['sem2', '2학기']].forEach(([key, label]) => {
      const side = el('div', { class: 'semSide' });
      side.appendChild(el('span', { class: 'semh', text: `${achGrade}학년 ${label}` }));
      const grid = el('div', { class: 'kyoGrid' });
      const groups = {};
      gsubs.forEach(r => { if (r[key]) (groups[kyoClass(r.areaGroup)] = groups[kyoClass(r.areaGroup)] || []).push(r); });
      const order = [...KYO_ORDER, ...KYO_EXTRA.filter(k => groups[k])];
      order.forEach(k => {
        const cell = el('div', { class: 'kyoCell' });
        cell.appendChild(el('div', { class: 'kyoh', text: k }));
        if (groups[k]) groups[k].forEach(r => {
          const v = r[key];
          const ach = [v.A != null ? 'A ' + v.A : '', v.B != null ? 'B ' + v.B : ''].filter(Boolean).join(' · ');
          const d = Dist.clean(v.dist);
          cell.appendChild(el('div', { class: 'scard k-' + k, html:
            `<div class="cn">${esc(r.subject)}</div>` +
            `<div class="srow"><span class="cavg">${v.avg ?? '—'}</span>` +
            `<span class="cach">${esc(ach)}</span>` +
            `<span class="ccr">${r.credits ?? '—'}학점</span></div>` + (d ? distBar(d) : '') }));
        });
        else cell.appendChild(el('div', { class: 'emptyk', text: '—' }));
        grid.appendChild(cell);
      });
      side.appendChild(grid);
      split.appendChild(side);
    });
    body.appendChild(split);

    /* 교과군 성취도 분포(A~E)는 별도로 접어서 제공 */
    const legacy = S.school.achievement;
    if (legacy && legacy.byGrade && legacy.byGrade[achGrade + '학년']) {
      const det = el('details', { style: 'margin-top:6px' });
      det.appendChild(el('summary', { class: 'note', style: 'cursor:pointer', text: '교과군 성취도 분포(A→E) 자세히 보기' }));
      const wrap = el('div');
      const sems = legacy.byGrade[achGrade + '학년'];
      Object.keys(sems).sort().forEach(sem => {
        const t = el('table', { class: 'ach-table' });
        t.innerHTML = `<thead><tr><th>${esc(achGrade)}학년 ${esc(sem)} 교과군</th><th>이수단위</th><th>원점수평균</th><th>성취도 분포 (A→E)</th></tr></thead>`;
        const tb = el('tbody');
        Object.entries(sems[sem]).forEach(([area, v]) => {
          const tr = el('tr');
          tr.appendChild(el('td', { text: area }));
          tr.appendChild(el('td', { text: v.credits != null ? String(v.credits) : '-' }));
          tr.appendChild(el('td', { text: v.avgScore != null ? v.avgScore.toFixed(1) : '-' }));
          const td = el('td'), bar = el('div', { class: 'ach-bar' });
          ['A', 'B', 'C', 'D', 'E'].forEach((k, i) => {
            const pct = Number((v.dist || {})[k]) || 0;
            if (pct <= 0) return;
            const seg = el('span', { class: 'seg s' + i, text: pct >= 8 ? k + ' ' + pct.toFixed(0) + '%' : '' });
            seg.style.width = pct + '%';
            bar.appendChild(seg);
          });
          td.appendChild(bar); tr.appendChild(td); tb.appendChild(tr);
        });
        t.appendChild(tb); wrap.appendChild(t);
      });
      det.appendChild(wrap);
      body.appendChild(det);
    }
  }

  /* 과목 단위 데이터가 없는 학교용 대체 화면 */
  function renderAchievementLegacy() {
    const tabs = $('#achGradeTabs'), body = $('#achBody');
    const ach = S.school && S.school.achievement;
    if (!ach || !ach.byGrade) {
      body.appendChild(el('p', { class: 'note', html: '이 학교의 학업성취 데이터가 <span class="badge none">미입력</span> 상태입니다. 공개 데이터가 아닌 값은 임의로 채우지 않습니다.' }));
      return;
    }
    const grades = Object.keys(ach.byGrade);
    if (!grades.includes(achGrade)) achGrade = grades[grades.length - 1];
    grades.forEach(g => {
      const b = el('button', { type: 'button', text: g, class: g === achGrade ? 'on' : '' });
      b.onclick = () => { achGrade = g; renderAchievement(); };
      tabs.appendChild(b);
    });
    body.appendChild(el('p', { class: 'note', html: `출처: ${esc(ach.source || '미기재')} <span class="badge ok">공개데이터</span> · 교과군 평균입니다.` }));
    const sems = ach.byGrade[achGrade] || {};
    Object.keys(sems).sort().forEach(sem => {
      const t = el('table', { class: 'ach-table' });
      t.innerHTML = `<thead><tr><th>${esc(sem)} 교과군</th><th>이수단위</th><th>원점수평균</th><th>성취도 분포 (A→E)</th></tr></thead>`;
      const tb = el('tbody');
      Object.entries(sems[sem]).forEach(([area, v]) => {
        const tr = el('tr');
        tr.appendChild(el('td', { text: area }));
        tr.appendChild(el('td', { text: v.credits != null ? String(v.credits) : '-' }));
        tr.appendChild(el('td', { text: v.avgScore != null ? v.avgScore.toFixed(1) : '-' }));
        const td = el('td'), bar = el('div', { class: 'ach-bar' });
        ['A', 'B', 'C', 'D', 'E'].forEach((k, i) => {
          const pct = Number((v.dist || {})[k]) || 0;
          if (pct <= 0) return;
          const seg = el('span', { class: 'seg s' + i, text: pct >= 8 ? k + ' ' + pct.toFixed(0) + '%' : '' });
          seg.style.width = pct + '%';
          bar.appendChild(seg);
        });
        td.appendChild(bar); tr.appendChild(td); tb.appendChild(tr);
      });
      t.appendChild(tb); body.appendChild(t);
    });
  }

  /* ===========================================================
     STEP 4 · 계열 · 학과
     =========================================================== */
  async function initMajor() {
    S.majorIndex = await loadJSON('majors/index.json', { schema: { majors: '배열' } });
    S.programIndex = await loadJSON('programs/index.json', { schema: { programs: '배열' } });
    const host = $('#fields'); host.innerHTML = '';
    if (!S.majorIndex) { host.appendChild(el('p', { class: 'note', text: '계열 목록을 불러오지 못했습니다.' })); return; }
    S.majorIndex.majors.forEach(m => {
      const d = el('div', { class: 'field', tabindex: '0', role: 'button', dataset: { id: m.majorId } });
      d.appendChild(el('div', { class: 'bar' }));
      d.appendChild(el('h3', { text: m.name }));
      d.appendChild(el('p', { text: m.desc || '' }));
      d.onclick = () => selectMajor(m.majorId);
      d.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectMajor(m.majorId); } };
      host.appendChild(d);
    });
    $('#toDesign').onclick = () => {
      if (!S.major) { banner('warn', '희망 계열을 먼저 선택해 주세요.', ''); return; }
      go('design');
    };
  }

  async function selectMajor(id, opts) {
    const restoring = !!(opts && opts.restoring);
    const changed = !S.major || S.major.majorId !== id;
    const entry = (S.majorIndex && S.majorIndex.majors || []).find(m => m.majorId === id);
    if (!entry) { banner('info', '준비 중인 계열입니다.', '해당 계열 JSON이 data/majors/ 에 아직 없습니다.'); return; }
    const data = await loadJSON(entry.path, { schema: { majorId: '문자열', name: '문자열', recommendedSubjects: '배열' } });
    if (!data) return;
    S.major = data;
    if (S.profile) S.profile.majorId = id;
    $$('#fields .field').forEach(f => {
      f.classList.add('f-' + f.dataset.id);          // 계열별 색상 띠
      f.classList.toggle('on', f.dataset.id === id);
    });
    // 계열이 바뀌면 그 계열에 속하지 않는 학과 선택은 해제한다
    if (S.program && S.program.majorId !== id) S.program = null;
    renderPrograms(); renderRoad(); renderGuidance(); renderGapBanners(); renderBuilder();
    refreshSteps();
    if (changed && !restoring && S.track) rebuildSelectionForCareer(data.name);
    persist('계열 선택', data.name);
    // 계열 없이 먼저 진단했다면, 계열 정보를 반영해 다시 진단할 수 있게 안내
    if (S.diagnosis && !S.diagnosis.majorApplied) {
      banner('info', '희망 계열이 정해졌습니다.', 'STEP 3에서 [진단 실행]을 한 번 더 누르면 전공 적합성까지 반영해 다시 진단합니다.');
      S.diagnosis.majorApplied = true;
    }
  }

  /* ---------- 세부 학과 (프로토타입에서 가져온 장점) ---------- */
  function renderPrograms() {
    const host = $('#progGrid'); host.innerHTML = '';
    const list = ((S.programIndex && S.programIndex.programs) || []).filter(p => !S.major || p.majorId === S.major.majorId);
    if (!S.major) { host.appendChild(el('p', { class: 'note', text: '계열을 먼저 선택하세요.' })); return; }
    if (!list.length) {
      host.appendChild(el('p', { class: 'note', html:
        `<b>${esc(S.major.name)}</b> 계열의 학과별 탐구 주제 풀은 아직 준비되지 않았습니다. 계열 단위 설계로 진행되며, 과목별 탐구 자료는 그대로 사용할 수 있습니다.` }));
    }
    list.forEach(p => {
      const c = el('div', { class: 'progcard' + (S.program && S.program.programId === p.programId ? ' on' : ''), tabindex: '0', role: 'button' });
      c.appendChild(el('div', { class: 'f', text: p.field || '' }));
      c.appendChild(el('div', { class: 'm', text: p.name }));
      c.appendChild(el('div', { class: 'c', text: p.ownTopicCount
        ? `탐구 주제 ${p.topicCount}개 (학과 고유 ${p.ownTopicCount})`
        : `탐구 주제 ${p.topicCount}개 (계열 공통)` }));
      const pick = () => selectProgram(p.programId);
      c.onclick = pick;
      c.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } };
      host.appendChild(c);
    });
    /* 학과 데이터가 아직 없는 나머지는 '준비 중'으로 정직하게 표시.
       이름 표기가 달라도(경영학 ↔ 경영학과) 같은 학과면 중복 카드를 만들지 않는다. */
    const norm = x => String(x || '').replace(/\s/g, '').replace(/(학과|과|학부|전공)$/, '');
    (S.major.departments || []).filter(d => !list.some(p => norm(p.name) === norm(d))).slice(0, 8).forEach(d => {
      const c = el('div', { class: 'progcard soon' });
      c.appendChild(el('div', { class: 'f', text: S.major.field || '' }));
      c.appendChild(el('div', { class: 'm', text: d }));
      c.appendChild(el('div', { class: 'c', text: '전용 주제 풀 준비 중' }));
      host.appendChild(c);
    });
  }

  async function selectProgram(id, opts) {
    const restoring = !!(opts && opts.restoring);
    if (S.program && S.program.programId === id) {   // 다시 누르면 선택 해제
      S.program = null; renderPrograms(); renderRoad(); renderBuilder();
      if (!restoring && S.track) rebuildSelectionForCareer(S.major ? S.major.name + ' 계열' : '계열');
      persist('학과 선택 해제'); return;
    }
    const entry = ((S.programIndex && S.programIndex.programs) || []).find(p => p.programId === id);
    if (!entry) return;
    const data = await loadJSON(entry.path, { schema: { programId: '문자열', name: '문자열', topicPools: '객체' } });
    if (!data) return;
    S.program = data;
    renderPrograms(); renderRoad(); renderBuilder();
    if (!restoring && S.track) rebuildSelectionForCareer(data.name);
    persist('학과 선택', data.name);
  }

  /* 학기별 권장 이수 로드맵
     학과를 골랐으면 **내 학교 편제에 실제로 개설된** 핵심·권장 과목을 학년별로 배치한다.
     (학과별 로드맵을 따로 적어 두면 학교마다 개설이 달라 금세 어긋난다) */
  function renderRoad() {
    const host = $('#road'); host.innerHTML = '';
    const rn = $('#roadNote');
    if (rn) rn.innerHTML = S.program
      ? '위 배치는 <b>내 학교 편제표에 실제 개설된 학년</b> 기준입니다. 학기(1·2학기) 세부 배치는 학교 운영에 따라 달라질 수 있습니다.'
      : '학기 배치는 학교 운영에 따라 달라질 수 있는 <b>권장안</b>입니다. 실제 개설은 STEP 2의 편제표를 따릅니다.';

    if (S.program && S.track) {
      const core = keySet(S.program.coreSubjects || []);
      const rec = keySet(S.program.recommendedSubjects || []);
      const phases = (S.track.phases || []).filter(p => (p.options || []).length);
      if (!phases.length) { host.appendChild(el('p', { class: 'note', text: '이 학교의 편제 데이터가 없습니다.' })); return; }
      let any = false;
      phases.forEach(p => {
        const t = el('div', { class: 'term' });
        t.appendChild(el('h4', { text: (p.grade ? p.grade + '학년' : p.label) + (p.requiredPickCount ? ` · 택${p.requiredPickCount}` : '') }));
        const cs = (p.options || []).filter(o => hasSub(core, o.subject));
        const rs = (p.options || []).filter(o => !hasSub(core, o.subject) && hasSub(rec, o.subject));
        cs.forEach(o => { any = true; t.appendChild(el('span', { class: 'pill rec', style: 'border-color:var(--warn);color:var(--warn);font-weight:700', text: '★ ' + o.subject })); });
        rs.forEach(o => { any = true; t.appendChild(el('span', { class: 'pill rec', text: o.subject })); });
        if (!cs.length && !rs.length) t.appendChild(el('span', { class: 'note', text: '이 구간에 개설된 권장 과목 없음' }));
        host.appendChild(t);
      });
      const offered0 = offeredSet();
      const missing = (S.program.coreSubjects || []).filter(x => !hasSub(offered0, x));
      const note = el('p', { class: 'note', style: 'grid-column:1/-1;margin-top:4px' });
      note.innerHTML = `<b>★ 표시가 ${esc(S.program.name)} 핵심 과목</b>입니다. ` +
        (any ? '' : '내 학교 편제에 이 학과의 권장 과목이 개설되어 있지 않습니다. ') +
        (missing.length && noG3()
          ? `핵심 과목 중 <b>${esc(missing.join(', '))}</b> 은(는) 수록된 자료에서 확인되지 않습니다. 3학년 편제를 아직 확보하지 못한 학교라 실제로는 개설될 수 있으니 학교 편제표에서 확인해 주세요.`
          : missing.length
          ? `핵심 과목 중 <b>${esc(missing.join(', '))}</b> 은(는) 내 학교에 미개설입니다 — 공동교육과정·온라인학교로 이수하거나 개인 심화탐구로 보완하세요.`
          : '핵심 과목이 모두 내 학교에 개설되어 있습니다.');
      host.appendChild(note);
      return;
    }

    const road = (S.major && S.major.roadmap) || {};
    const keys = Object.keys(road);
    if (!keys.length) { host.appendChild(el('p', { class: 'note', text: '계열을 선택하면 학기별 로드맵이 표시됩니다.' })); return; }
    keys.forEach(k => {
      const t = el('div', { class: 'term' });
      t.appendChild(el('h4', { text: k.replace('-', '학년 ') + '학기' }));
      (road[k] || []).forEach(s => t.appendChild(el('span', { class: 'pill rec', text: s })));
      host.appendChild(t);
    });
    host.appendChild(el('p', { class: 'note', style: 'grid-column:1/-1;margin-top:4px',
      text: '세부 학과를 고르면 내 학교 편제에 실제 개설된 과목으로 로드맵이 다시 그려집니다.' }));
  }
  function renderGuidance() {
    const g = (S.major && S.major.guidance) || {};
    $('#uniLead').textContent = g.lead || '';
    const ul = $('#uniList'); ul.innerHTML = '';
    (g.notes || []).forEach(n => ul.appendChild(el('li', { html: n })));
  }

  /* ===========================================================
     STEP 4 · 과목 설계
     =========================================================== */
  function phasesInScope() {
    if (!S.track) return { design: [], taken: [] };
    const g = (S.profile && S.profile.entryGrade) || 2;
    const ph = S.track.phases || [];
    // grade가 null인 구간(학년 공통·학교지정 등)은 어느 진입 학년에서도 설계 대상에 포함한다
    if (g === 3) return { design: ph.filter(p => p.grade !== 2), taken: ph.filter(p => p.grade === 2) };
    return { design: ph, taken: [] };
  }

  /* 권장 과목 문자열은 "미적분II 또는 기하", "미적분Ⅰ(공통선택)" 같은 형태 → 정규화 비교 */
  /* opts.selectableOnly=true 이면 "(공통선택)"처럼 전교생 공통 이수 과목은 제외한다.
     이 과목들은 학기별 선택 대상이 아니라서 '미개설/미선택'으로 잡히면 오해를 부른다. */
  function recTokens(major, opts) {
    const out = [];
    (major && major.recommendedSubjects || []).forEach(r => {
      if (opts && opts.selectableOnly && /공통/.test(r)) return;
      r.replace(/\([^)]*\)/g, '').split(/\s*또는\s*|\s*\/\s*/).forEach(x => {
        const t = x.trim(); if (t) out.push(t);
      });
    });
    return [...new Set(out)];
  }
  /* 이 진로가 권장하는 과목 목록 (학과가 있으면 학과 기준) */
  function wantedSubjects() {
    if (S.program) return [...(S.program.coreSubjects || []), ...(S.program.recommendedSubjects || [])];
    return recTokens(S.major, { selectableOnly: true });
  }
  /* 아직 확보되지 않은 권장 과목 */
  function missingRec() {
    const have = keySet([...S.selected, ...S.taken]);
    return wantedSubjects().filter(t => !hasSub(have, t));
  }
  /* 학교에 개설되어 있는 권장 과목만 (미개설은 학생 책임이 아니다) */
  function offeredSet() {
    const set = new Set();
    ((S.track && S.track.phases) || []).forEach(p => (p.options || []).forEach(o => subKeys(o.subject).forEach(k => set.add(k))));
    return set;
  }
  /* ---------- 설계 컨텍스트 ----------
     학과를 골랐으면 학과, 아니면 계열이 기준이 된다.
     ★ 학과 선택은 '선택 사항'이므로 계열만 골라도 교과군 필터와 주제 배정이 작동해야 한다.
       (계열 JSON에도 focusAreas·areaMap·topicPools가 들어 있다) */
  function ctx() { return S.program || S.major || null; }
  function ctxName() { const c = ctx(); return c ? c.name : ''; }
  function ctxIsProgram() { return !!S.program; }

  /* ---------- 과목 → 교과군 조회 (편제 데이터가 진실의 원천) ---------- */
  const areaCache = new Map();
  function subjectArea(subject) {
    if (areaCache.has(subject)) return areaCache.get(subject);
    let a = null;
    ((S.school && S.school.tracks) || []).forEach(t => (t.phases || []).forEach(p =>
      (p.options || []).forEach(o => { if (o.subject === subject && !a) a = o.area; })));
    if (!a) ((S.school && S.school.creditPlan && Object.values(S.school.creditPlan.byGrade || {})) || [])
      .flat().forEach(x => { if (x.subject === subject && !a) a = x.area; });
    areaCache.set(subject, a);
    return a;
  }

  /* 학과가 중심으로 보는 교과군(focusAreas) 안의 과목인가.
     ★ 이 게이트가 없으면 '세계'·'문화' 같은 짧은 키워드가
       "화학 반응의 세계"·"과학의 역사와 문화" 같은 이과 과목에 걸린다. */
  function inFocus(subject) {
    const c = ctx();
    const focus = (c && c.focusAreas) || null;
    if (!focus || !focus.length) return true;      // 계열·학과 모두 미선택이면 게이트 없음
    const a = subjectArea(subject);
    if (!a) return true;                           // 교과군을 모르면 막지 않는다(직접 추가 과목 등)
    return focus.includes(a);
  }

  /* 과목명 표기 흔들림 흡수 (역사로 탐구하는 현대 세계 ↔ 현대세계, Ⅱ ↔ II) */
  const normSub = x => String(x || '').replace(/\s/g, '')
    .replace(/[ⅠⅡⅢ]/g, m => ({ 'Ⅰ': 'I', 'Ⅱ': 'II', 'Ⅲ': 'III' }[m]))
    .replace(/[·ㆍ]/g, '');

  /* ---------- 2015 ↔ 2022 과목 대응 ----------
     학과의 핵심·권장 과목은 전부 2022 개정 과목명으로 적혀 있다.
     2015 개정 편제(현 3학년)를 고르면 '미적분Ⅱ'도 '화학 반응의 세계'도 그 학교엔 없고,
     같은 성격의 '미적분'·'화학Ⅱ'가 개설돼 있는데도 권장 과목이 0개로 잡혔다.
     data/subject-map-2015.json 의 대응표로 두 이름을 같은 과목으로 취급한다.
     ★ 어느 교육과정인지 가리는 '편제 대조'(checkCurriculum)에는 쓰지 않는다 —
       거기서는 이름이 서로 달라야 구분이 된다. */
  let SUBJ_ALIAS = new Map();      // 정규화 과목명 → Set(대응 그룹 id)
  function buildSubjectAlias(pairs) {
    const m = new Map();
    (pairs || []).forEach((p, i) => {
      const gid = '@' + i;
      [p.y2022, ...(p.y2015 || [])].filter(Boolean).map(normSub).forEach(n => {
        if (!m.has(n)) m.set(n, new Set());
        m.get(n).add(gid);
      });
    });
    SUBJ_ALIAS = m;
  }
  /* 한 과목이 가지는 열쇠들 — 자기 이름 + 속한 대응 그룹 */
  function subKeys(x) {
    const n = normSub(x);
    const out = [n];
    (SUBJ_ALIAS.get(n) || []).forEach(g => out.push(g));
    return out;
  }
  function keySet(list) {
    const s = new Set();
    (list || []).forEach(x => subKeys(x).forEach(k => s.add(k)));
    return s;
  }
  const hasSub = (set, x) => subKeys(x).some(k => set.has(k));

  /* 권장 등급 — 'core' 핵심 | 'rec' 권장 | null 해당 없음
     ★ 학과를 골랐으면 학과의 과목 목록만 본다.
       계열 목록을 그대로 통과시키면 기계공학과에 생명과학이, 의예과에 전자기와 양자가 권장된다. */
  function recLevel(subject) {
    if (S.program) {
      if (hasSub(keySet(S.program.coreSubjects || []), subject)) return 'core';
      if (hasSub(keySet(S.program.recommendedSubjects || []), subject)) return 'rec';
      /* 여기서 키워드 부분 문자열로 한 번 더 건지지 않는다.
         '국어'가 "중국어"에, '수학'이 "경제 수학"에 걸려 학과와 무관한 과목이 권장된다.
         목록에 없는 좋은 과목은 학생이 직접 고르면 되고, 재설계 안내가 따라붙는다. */
      return null;
    }
    // 학과 미선택이면 계열 권장 목록을 쓴다
    if (!S.major) return null;
    return recTokens(S.major).some(t => subject === t || subject.includes(t) || t.includes(subject)) ? 'rec' : null;
  }
  function isRecommended(subject) { return !!recLevel(subject); }

  /* '권장 목록 밖 선택'이라고 부를 과목만 고른다.
     ★ 학과 목록에 없다고 모두 '목록 밖 선택'은 아니다.
       - 학생부로 확인된 이수 과목: 이미 들은 과목이다. '대수'처럼 전교생이 듣는 지정 과목은
         편제 자료(선택과목)에 빠져 있는 학교가 있어, 그런 학교에서만 '선택'으로 잡혔다.
       - 국어·수학·영어 수능 과목: 모든 진로의 기초라 학과 목록에 따로 적지 않았다.
       - 진로에 맞춰 추천한 고급·심화 과목 */
  function offList(list) {
    const adv = new Set(Advanced.recommend(S.program && S.program.programId, S.major && S.major.majorId).map(x => x.name));
    const base = keySet(CSAT_BASE);
    return list.filter(s => !isRecommended(s) && !S.fromRecord.includes(s) && !hasSub(base, s)
      && !adv.has((Advanced.find(s) || {}).name));
  }

  /* ---------- 진단 보완점(GAP) → 설계 반영 (프로토타입에서 가져온 장점) ---------- */
  function activeGaps() { return (S.diagnosis && S.diagnosis.gaps) || []; }

  function renderGapBanners() {
    const gaps = activeGaps();
    const chips = gaps.map(g => `<span class="gapchip" title="${esc(g.why || '')}">${esc(g.label)}</span>`).join('');
    const hintMajor = $('#gapHintMajor'), banner2 = $('#gapBanner');
    if (hintMajor) hintMajor.innerHTML = gaps.length
      ? `<div class="gapbanner"><b>학생부 진단 보완점</b> — 아래 계열·학과 설계에 이 보완점이 반영됩니다.<div>${chips}</div></div>`
      : `<div class="note">③ 생기부 진단을 먼저 하면, 진단에서 나온 보완점이 이 설계에 반영됩니다. (진단 없이도 설계는 가능합니다.)</div>`;
    if (banner2) banner2.innerHTML = gaps.length
      ? `<div class="gapbanner"><b>보완점 반영 중</b> — <span class="tag-gap">보완</span> 표시가 붙은 과목은 진단에서 부족했던 부분을 메워 줍니다. 탐구 주제도 해당 유형을 우선 보여 줍니다.<div>${chips}</div></div>`
      : '';
  }

  /* 이 과목이 어떤 보완점에 기여하는지 */
  function gapTagsFor(subject) {
    const gaps = activeGaps();
    if (!gaps.length) return [];
    const out = [];
    for (const g of gaps) {
      if (g.kind === 'data' && /통계|확률|미적분|수학|데이터|정보|인공지능|탐구|실험|과제/.test(subject)) out.push('정량');
      if (g.kind === 'cat' && /고급|심화|Ⅱ|전문|실험|과제 연구|과제 탐구|융합|세포|물질대사|반응의 세계|전자기|양자|유전|경제|정치|법|사회문제/.test(subject)) out.push('심화');
      if (g.kind === 'lead' && /탐구|토론|발표|프로젝트|과제 연구|사회문제|융합/.test(subject)) out.push('발표');
      if (g.kind === 'read' && /독서|문학|작문|언어|주제 탐구/.test(subject)) out.push('독서');
    }
    return [...new Set(out)].slice(0, 2);   // 칩이 지저분해지지 않게 최대 2개만
  }

  /* 현재 진로 기준으로 권장 과목을 담는다. 반환값 = 택N 상한 때문에 못 담은 과목 수 */
  function autoSelectRecommended() {
    const { design } = phasesInScope();
    let over = 0;
    design.forEach(p => {
      const opts = (p.options || []).filter(o => isRecommended(o.subject));
      /* 우선순위: ① 학과 핵심 과목 ② 권장 과목 ③ 나머지 */
      const rank = o => {
        const l = recLevel(o.subject);
        return (l === 'core' ? 0 : l === 'rec' ? 1 : 2) - (inFocus(o.subject) ? 0.5 : 0);
      };
      opts.sort((a, b) => rank(a) - rank(b));
      /* ★ 학기별 택N 상한을 넘겨 고르지 않는다 — 실제로 선택할 수 없는 조합을 만들지 않기 위함 */
      if (!p.requiredPickCount && (p.groups || []).length) {
        const inPhase = new Set((p.options || []).map(o => o.subject));
        opts.forEach(o => {
          if (S.selected.has(o.subject)) return;
          if (overPicked(p, [...[...S.selected].filter(n => inPhase.has(n)), o.subject]).includes(o.subject)) over++;
          else S.selected.add(o.subject);
        });
        return;
      }
      const cap = p.requiredPickCount || opts.length;
      const already = (p.options || []).filter(o => S.selected.has(o.subject)).length;
      const room = Math.max(0, cap - already);
      if (opts.length > room) over += opts.length - room;
      opts.slice(0, room).forEach(o => S.selected.add(o.subject));
    });
    return over;
  }

  /* ★ 진로(계열·학과)가 바뀌면 과목 선택을 새 진로 기준으로 다시 잡는다.
     이걸 하지 않으면 계열을 사회로 바꿔도 이전에 고른 물리학·화학이 그대로 남아
     "학과를 골랐는데 설계가 안 바뀐다"가 된다. 직접 추가한 과목과 2학년 이수 이력은 유지. */
  function rebuildSelectionForCareer(label) {
    const before = [...S.selected].filter(x => !S.manual.includes(x));
    S.selected = new Set([...S.manual, ...S.fromRecord]);   // 직접 추가·학생부 확인 과목은 남긴다
    S.topicIdx = {};
    const out = $('#designOut'); if (out) out.innerHTML = '';
    autoSelectRecommended();
    renderBuilder();
    if (before.length) {
      const dropped = before.filter(x => !S.selected.has(x));
      banner('info', `${label} 기준으로 과목 선택을 다시 잡았습니다.`,
        dropped.length
          ? `이전 진로 기준으로 골랐던 ${dropped.length}과목(${dropped.slice(0, 5).join(', ')}${dropped.length > 5 ? ' 외' : ''})은 해제했습니다. 계속 이수할 과목이면 목록에서 다시 고르면 됩니다.`
          : '이전 선택은 새 진로에서도 권장 과목이라 그대로 유지했습니다.',
        { replaceKey: 'career-rebuild' });
    }
  }

  function renderBuilder() {
    const box = $('#takenBox'), pool = $('#takenPool'), builder = $('#builder');
    builder.innerHTML = ''; pool.innerHTML = '';
    if (!S.track) { builder.appendChild(el('p', { class: 'note', text: '학교와 과정을 먼저 선택해 주세요.' })); return; }
    const { design, taken } = phasesInScope();
    renderPickGuide();      // 학과가 바뀌면 '함께 고를 수 있는지'도 다시 본다
    const fit = careerFitHtml();
    if (fit) builder.appendChild(el('div', { class: 'pickguide', style: 'margin-bottom:12px', html: `<div>${fit}</div>` }));

    /* 3학년 진입 — 2학년 이수과목 고정 */
    box.hidden = taken.length === 0 || (S.profile && S.profile.takenLocked);
    if (taken.length && !(S.profile && S.profile.takenLocked)) {
      taken.forEach(p => {
        const g = el('div', { class: 'pool-group' });
        g.appendChild(el('div', { class: 'gh', html: `<span>${esc(p.label)}</span><span class="rule">${esc(pickRule(p))}</span>` }));
        const pl = el('div', { class: 'pool' });
        (p.options || []).forEach(o => {
          const b = el('span', { class: 'opt' + (S.taken.has(o.subject) ? ' sel' : ''), text: o.subject });
          b.onclick = () => { S.taken.has(o.subject) ? S.taken.delete(o.subject) : S.taken.add(o.subject); renderBuilder(); };
          pl.appendChild(b);
        });
        g.appendChild(pl); pool.appendChild(g);
      });
      $('#lockTaken').onclick = () => {
        if (!S.taken.size) { banner('warn', '이수한 과목을 하나 이상 체크해 주세요.', '2학년 이수 이력이 있어야 3학년 설계를 정확히 할 수 있습니다.'); return; }
        S.profile.takenLocked = true;
        persist('2학년 이수과목 확정', [...S.taken].join(', '));
        renderBuilder();
        banner('info', '2학년 이수과목을 고정했습니다.', '이 이력을 전제로 3학년 설계를 진행합니다.');
      };
    }

    /* 고정된 이수과목 표시 */
    if (S.profile && S.profile.takenLocked && S.taken.size) {
      const g = el('div', { class: 'pool-group' });
      g.appendChild(el('div', { class: 'gh', html: '<span>2학년 이수 완료 (고정)</span><span class="rule">변경하려면 아래 [이수과목 다시 입력]</span>' }));
      const pl = el('div', { class: 'pool' });
      [...S.taken].forEach(s => pl.appendChild(el('span', { class: 'opt locked', text: s })));
      g.appendChild(pl);
      const btn = el('button', { class: 'btn ghost sm', type: 'button', text: '이수과목 다시 입력', style: 'margin-top:8px' });
      btn.onclick = () => { S.profile.takenLocked = false; renderBuilder(); };
      g.appendChild(btn);
      builder.appendChild(g);
    }

    /* 설계 대상 학기 풀 — 진로 관련 교과군 과목을 먼저, 그 외는 접어서 보여 준다.
       ★ 사회계열 학생 화면에 물리학·고급 물리학이 잔뜩 깔려 있으면 설계가 이과로 보인다. */
    design.forEach(p => {
      const g = el('div', { class: 'pool-group' });
      const picked = (p.options || []).filter(o => S.selected.has(o.subject)).length;
      const rule = p.requiredPickCount ? `${picked} / ${p.requiredPickCount}과목 선택` : `${picked}과목 선택`;
      g.appendChild(el('div', { class: 'gh', html: `<span>${esc(p.label)}</span><span class="rule">${esc(rule)}</span>` }));

      const rows = p.requiredPickCount ? [] : groupRows(p);
      if (rows.length) {
        const names = (p.options || []).map(o => o.subject).filter(n => S.selected.has(n)), over = overPicked(p, names);
        const list = el('details', { class: 'picklist' });
        if (S.showPick) list.open = true;
        list.addEventListener('toggle', () => { S.showPick = list.open; });
        list.appendChild(el('summary', { html: `편제표의 선택 묶음 ${rows.length}개 보기` +
          (over.length ? ` <b class="warnc">· 묶음에서 고를 수 있는 수를 넘은 과목: ${esc(over.join(', '))}</b>` : '') }));
        rows.forEach(r => {
          const n = r.subjects.filter(x => S.selected.has(x)).length;
          list.appendChild(el('div', { html: `<b>${esc(r.rule)}</b> <span class="${n > r.pick ? 'warnc' : 'note'}">(${n}과목 고름)</span><br><span class="note">${esc(r.subjects.join(', '))}</span>` }));
        });
        g.appendChild(list);
      }

      const opts = p.options || [];
      const hasFocus = !!(ctx() && (ctx().focusAreas || []).length);
      const near = hasFocus ? opts.filter(o => inFocus(o.subject)) : opts;
      const far = hasFocus ? opts.filter(o => !inFocus(o.subject)) : [];
      const chip = o => {
        const lvl = recLevel(o.subject); const rec = !!lvl;
        const gt = gapTagsFor(o.subject);
        const b = el('span', {
          class: 'opt' + (S.selected.has(o.subject) ? ' sel' : '') + (rec ? ' rec' : '') + (lvl === 'core' ? ' core' : '') + (gt.length ? ' gapfill' : ''),
          title: `${o.area} · ${o.category} · ${creditOf(o.subject)}학점` + (gt.length ? ` · 보완: ${gt.join('·')}` : ''),
        });
        b.appendChild(document.createTextNode(o.subject));
        b.appendChild(el('span', { class: 'tag', 'data-cr': o.credits || achCredit(o.subject) || null, text: o.category.replace('선택', '').replace('과목', '') }));
        gt.forEach(t => b.appendChild(el('span', { class: 'tag-gap', text: '보완:' + t })));
        if (hasTopics(o.subject)) {
          const r = el('span', { class: 'rbtn', title: '탐구 주제·설계 보기', text: '🔎' });
          r.onclick = e => { e.stopPropagation(); openResearch(o.subject); };
          b.appendChild(r);
        }
        b.onclick = () => {
          S.selected.has(o.subject) ? S.selected.delete(o.subject) : S.selected.add(o.subject);
          renderBuilder(); persist(null);
        };
        return b;
      };

      if (!opts.length) {
        g.appendChild(el('div', { class: 'pool' }, [el('span', { class: 'note', text: '개설 과목 데이터 미입력' })]));
      } else {
        const pl = el('div', { class: 'pool' });
        near.forEach(o => pl.appendChild(chip(o)));
        if (!near.length) pl.appendChild(el('span', { class: 'note', text: '이 구간에는 진로 관련 교과군 과목이 개설되어 있지 않습니다.' }));
        g.appendChild(pl);

        /* 진로와 거리가 있는 과목 — 접어 두되 선택은 언제든 가능 */
        if (far.length) {
          const pickedFar = far.filter(o => S.selected.has(o.subject)).length;
          const det = el('details', { style: 'margin-top:10px' });
          if (pickedFar || S.showFar) det.open = true;
          det.appendChild(el('summary', { class: 'note', style: 'cursor:pointer',
            html: `그 외 개설 과목 ${far.length}개 보기 <span class="note" style="font-size:11px">— ` +
              `${esc(((ctx() && ctx().focusAreas) || []).join('·'))} 밖 교과군` +
              (pickedFar ? ` · <b style="color:var(--accent)">${pickedFar}개 선택 중</b>` : '') + `</span>` }));
          const pl2 = el('div', { class: 'pool', style: 'margin-top:8px' });
          far.forEach(o => pl2.appendChild(chip(o)));
          det.appendChild(pl2);
          det.addEventListener('toggle', () => { S.showFar = det.open; });
          g.appendChild(det);
        }
      }
      builder.appendChild(g);
    });

    if (noG3()) builder.appendChild(el('div', { class: 'banner warn', html:
      '<div><b>이 학교의 3학년(2022 개정) 편제를 아직 확보하지 못했습니다.</b><br>학교 편제표에 있는 3학년 과목은 아래 [직접 추가]로 넣으면 설계와 리포트에 함께 반영됩니다.</div>' }));

    /* 편제 밖 과목 — 두 종류를 구분해 보여 준다.
       ★ 학생부에서 찾은 과목을 '공동교육과정'이라고 부르면 사실과 다르다.
         2015 개정 시절 과목이거나 편제표에 안 적힌 과목일 수 있다. */
    const extraGroup = (title, rule, list, tag, remove) => {
      if (!list.length) return;
      const g = el('div', { class: 'pool-group' });
      g.appendChild(el('div', { class: 'gh', html: `<span>${esc(title)}</span><span class="rule">${esc(rule)}</span>` }));
      const pl = el('div', { class: 'pool' });
      list.forEach((name, i) => {
        const b = el('span', { class: 'opt' + (S.selected.has(name) ? ' sel' : '') });
        b.appendChild(document.createTextNode(name));
        b.appendChild(el('span', { class: 'tag-ext', text: tag }));
        const x = el('span', { class: 'rbtn', title: '삭제', text: '✕' });
        x.onclick = e => { e.stopPropagation(); remove(i, name); };
        b.appendChild(x);
        b.onclick = () => {
          S.selected.has(name) ? S.selected.delete(name) : S.selected.add(name);
          renderBuilder(); persist(null);
        };
        pl.appendChild(b);
      });
      g.appendChild(pl);
      builder.appendChild(g);
    };
    extraGroup('학생부에서 확인된 이수 과목', '학교 편제에서 찾지 못한 과목 — 아니면 ✕로 지우세요',
      S.fromRecord, '학생부 확인',
      (i, name) => { S.fromRecord.splice(i, 1); S.selected.delete(name); renderBuilder(); persist('학생부 확인 과목 삭제', name); });
    extraGroup('직접 추가한 과목', '공동교육과정·전문교과·온라인학교',
      S.manual, '외부·전문',
      (i, name) => { S.manual.splice(i, 1); S.selected.delete(name); renderBuilder(); persist('직접 추가 과목 삭제', name); });

    renderAdvancedRec();

    $('#designCtx').textContent = '· ' + [
      ctxName() + (ctxIsProgram() ? '' : ' (계열 단위 설계)'),
      S.school ? S.school.name : '',
      ((S.profile && S.profile.entryGrade) || 2) + '학년 진입',
      (S.taken.size ? '2학년 이수 ' + S.taken.size + '과목 고정' : ''),
    ].filter(Boolean).join(' · ');

    /* 학과 미선택 안내 — 계열 단위로도 설계는 되지만 학과를 고르면 더 정밀해진다 */
    if (!ctxIsProgram() && S.major) {
      const n = ((S.programIndex && S.programIndex.programs) || []).filter(p => p.majorId === S.major.majorId).length;
      if (n) {
        const b = el('div', { class: 'banner info', style: 'margin-top:14px' });
        b.appendChild(el('div', { html:
          `지금은 <b>${esc(S.major.name)} 계열 단위</b>로 설계 중입니다. ` +
          `④ 단계에서 세부 학과(${n}개)를 고르면 <b>학과 전용 탐구 주제</b>가 더해져 과목별 배정이 정밀해집니다.` }));
        const go2 = el('button', { class: 'btn ghost sm', type: 'button', text: '학과 고르러 가기', style: 'margin-left:auto' });
        go2.onclick = () => go('major');
        b.appendChild(go2);
        builder.appendChild(b);
      }
    }

    renderGapBanners();
    renderSummary();
  }

  /* ---------- 고급·심화 과목 추천 — 학교에 있으면 학교에서, 없으면 공동교육과정으로 ---------- */
  function advancedPlan() {
    const sub = Advanced.recommend(S.program && S.program.programId, S.major && S.major.majorId);
    const have = new Set([...S.selected, ...S.taken].map(Advanced.norm));
    return sub.map(s => {
      const st = Advanced.statusOf(s.name, S.school, S.track, noG3());
      return { s, st, done: have.has(Advanced.norm(s.name)), taken: [...S.taken].some(x => Advanced.norm(x) === Advanced.norm(s.name)), has: x => have.has(Advanced.norm(x)) };
    });
  }
  const inSchool = st => st.state === 'offered' || st.state === 'joint';
  function advRoute(st) {
    const cr = st.credits || (st.subject && achCredit(st.subject));
    const g = (st.grade ? st.grade + '학년' : '') + (cr ? ` · ${cr}학점` : '');
    return {
      offered: ['ok', '우리 학교 편제', g], joint: ['ok', '학교가 공동교육과정으로 편성', g],
      ran: ['mid', '운영 기록 있음', `성적 공시에 ${st.old ? '이전 교육과정의 ' + st.subject + '(으)로 ' : ''}${g}로 나옵니다. 내 학년 편제에 있는지 확인하고, 없으면 공동교육과정으로 신청합니다.`],
      unknown: ['mid', '학교 개설 확인 필요', '3학년 편제를 확보하지 못한 학교입니다. 학교에 없으면 공동교육과정으로 신청합니다.'],
      none: ['ext', '공동교육과정 추천', ''],
    }[st.state];
  }
  function renderAdvancedRec() {
    const host = $('#advRec'); if (!host) return;
    host.innerHTML = '';
    if (!Advanced.data) return;
    host.appendChild(el('div', { class: 'sec-title', style: 'margin-top:24px', text: '고급·심화 과목으로 이어 가기' }));
    if (!ctx()) { host.appendChild(el('p', { class: 'note', text: 'STEP 4에서 계열이나 학과를 고르면 진로에 맞는 고급·심화 과목을 추천합니다.' })); return; }
    if (is2015()) { host.appendChild(el('p', { class: 'note', text: '이 추천은 2022 개정 교육과정 과목 기준입니다. 2015 개정 과정에는 적용하지 않습니다.' })); return; }
    const plan = advancedPlan();
    const out = plan.filter(x => !inSchool(x.st)).length;
    host.appendChild(el('p', { class: 'note', html: `<b>${esc(ctxName())}</b> 진로에 맞는 과목 ${plan.length}개입니다. ` +
      (out ? `이 중 ${out}개는 우리 학교 편제에서 확인되지 않아 공동교육과정·온라인학교를 함께 안내합니다.` : '모두 우리 학교 편제에 있으니 학교에서 들으면 됩니다.') }));
    const { design } = phasesInScope();
    const pickable = new Set(design.flatMap(p => (p.options || []).map(o => o.subject)));
    plan.forEach(({ s, st, done, taken, has }) => {
      const [cls, label, desc] = advRoute(st);
      const card = el('div', { class: 'advcard' + (done ? ' on' : '') });
      card.appendChild(el('div', { class: 'advtop', html:
        `<span class="advtag t-${s.tier === '고급' ? 'adv' : s.tier === '심화' ? 'deep' : 'lab'}">${esc(s.tier)}</span> <b>${esc(s.name)}</b> <span class="advst ${cls}">${esc(label)}</span>` }));
      const step = x => `<span class="${has(x) ? 'have' : ''}">${esc(x)}${has(x) ? ' ✓' : ''}</span>`;
      const pre = [...s.must, ...s.should];
      card.appendChild(el('div', { class: 'advpath', html: [
        pre.length ? pre.map(step).join(', ') : '', `<b>${esc(s.name)}</b>`, s.next.length ? s.next.map(step).join(', ') : ''].filter(Boolean).join(' <i>→</i> ') }));
      const bits = [];
      if (s.what && !s.units) bits.push('배우는 내용: ' + esc(s.what));
      const lack = s.must.filter(x => !has(x));
      if (lack.length) bits.push(`<b>먼저 들을 과목:</b> ${esc(lack.join(', '))}`);
      if (desc) bits.push(esc(desc));
      if (s.units) card.appendChild(el('div', { class: 'note', html: unitList(s) }));
      const tp = Advanced.topicsFor(s.name, S.program && S.program.programId, S.major && S.major.majorId)[0];
      if (tp) bits.push(`<b>이 진로의 탐구 예:</b> ${esc(tp.title)}`);
      card.appendChild(el('p', { class: 'note', html: bits.join('<br>') }));
      const name = inSchool(st) ? st.subject : s.name;
      if (taken) card.appendChild(el('span', { class: 'note', text: '2학년에 이수한 과목입니다.' }));
      else if (inSchool(st) && !pickable.has(name)) card.appendChild(el('span', { class: 'note', text: '2학년 과목입니다. 이수했다면 위의 이수과목에서 체크하세요.' }));
      else {
        const b = el('button', { class: 'btn ghost sm', type: 'button', text: done ? '설계에서 빼기' : inSchool(st) ? '학교 과목으로 담기' : '공동교육과정으로 담기' });
        b.onclick = () => {
          const key = Advanced.norm(s.name);
          if (done) {
            [...S.selected].filter(x => Advanced.norm(x) === key).forEach(x => S.selected.delete(x));
            S.manual = S.manual.filter(x => Advanced.norm(x) !== key);
          } else {
            const old = S.manual.find(x => Advanced.norm(x) === key);
            if (!inSchool(st) && !old) S.manual.push(name);
            S.selected.add(!inSchool(st) && old ? old : name);
          }
          renderBuilder(); persist(done ? '고급·심화 과목 빼기' : '고급·심화 과목 담기', name);
        };
        card.appendChild(b);
      }
      host.appendChild(card);
    });
    const lk = jointLinks(), D = Advanced.data;
    host.appendChild(el('div', { class: 'advguide', html:
      (lk ? `<p><b>신청하는 곳</b> ${lk}</p>` : '') +
      `<details><summary>공동교육과정 신청 전에 확인할 것</summary><ul>${D.rules.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` +
      `<p class="note">서울대는 공동교육과정·온라인수업으로 이수한 과목도 교과이수기준에 넣고, 이수한 과목의 특성과 이수자 수 등을 정성적으로 평가한다고 안내합니다(2027 수시모집 안내). 다른 대학은 모집요강을 확인하세요.</p>` +
      `<p class="note">${esc(D.note)}<br>확인일 ${esc(D.checkedAt)} · ${D.sources.map(x => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.label)}</a>`).join(' · ')}</p></details>` }));
  }

  function creditOf(subject) {
    let c = null;
    (S.track.phases || []).forEach(p => (p.options || []).forEach(o => { if (o.subject === subject && o.credits) c = o.credits; }));
    return c || achCredit(subject) || 3;
  }

  function renderSummary() {
    const { design } = phasesInScope();
    const target = design.reduce((s, p) => s + (p.totalCredits || 0), 0);
    const credits = [...S.selected].reduce((s, x) => s + creditOf(x), 0);
    $('#credits').textContent = credits;
    $('#credBar').style.width = target ? Math.min(100, credits / target * 100) + '%' : '0%';
    $('#credTarget').textContent = target ? `권장 ${target}학점 기준` : '학점 기준 데이터 미입력';

    /* 교과군 분포 */
    const byArea = {};
    (S.track.phases || []).forEach(p => (p.options || []).forEach(o => {
      if (S.selected.has(o.subject)) byArea[o.area] = (byArea[o.area] || 0) + 1;
    }));
    const m = $('#match'); m.innerHTML = '';
    Object.entries(byArea).sort((a, b) => b[1] - a[1]).forEach(([k, v]) =>
      m.appendChild(el('div', { class: 'mrow', html: `<span>${esc(k)}</span><b>${v}과목</b>` })));
    if (!Object.keys(byArea).length) m.appendChild(el('p', { class: 'note', text: '아직 선택한 과목이 없습니다.' }));

    /* 권장 일치도 — 내 학교에 개설된 권장 과목만 분모로 삼는다 */
    const offered = offeredSet();
    const have = keySet([...S.selected, ...S.taken]);
    const wanted = wantedSubjects().filter(t => hasSub(offered, t));
    const hit = wanted.filter(t => hasSub(have, t));
    const coreList = (S.program && S.program.coreSubjects || []).filter(t => hasSub(offered, t));
    const coreHit = coreList.filter(t => hasSub(have, t));
    $('#recMatch').innerHTML = ctx()
      ? (S.program
          ? `★ 핵심 과목 <b class="${coreHit.length >= coreList.length ? 'ok' : 'warnc'}">${coreHit.length} / ${coreList.length}</b>` +
            ` · 권장 포함 <b>${hit.length} / ${wanted.length}</b> <span class="note" style="font-size:11px">(내 학교 개설 기준)</span>`
          : `★ 권장 과목 일치 <b class="${hit.length >= wanted.length * 0.5 ? 'ok' : 'warnc'}">${hit.length} / ${wanted.length}</b> <span class="note" style="font-size:11px">(내 학교 개설 기준)</span>`)
      : '계열을 선택하면 권장 과목과의 일치도가 표시됩니다.';

    const sl = $('#selList'); sl.innerHTML = '';
    [...S.taken].forEach(s => sl.appendChild(el('span', { text: '🔒 ' + s })));
    [...S.selected].forEach(s => sl.appendChild(el('span', { text: s })));

    renderRedesign();
  }

  /* 6.6 비권장 과목 선택 시 재설계 — 선택을 부정하지 않고 최적화 */
  function renderRedesign() {
    const box = $('#redesignBox'); box.innerHTML = '';
    if (!S.major || !S.selected.size) return;
    const off = offList([...S.selected]);
    const missing = missingRec();

    if (!off.length && !missing.length) {
      box.appendChild(el('div', { class: 'redesign', style: 'border-color:var(--ok);background:rgba(52,211,153,.08)', html:
        '<h4 style="color:var(--ok)">권장 경로와 일치합니다</h4><p class="note">위계와 계열 연계가 모두 확보된 조합입니다. 이제 과목별 🔎 버튼에서 탐구 주제를 골라 세특 서사를 만드세요.</p>' }));
      return;
    }
    const d = el('div', { class: 'redesign' });
    d.appendChild(el('h4', { text: '이 조합 기준으로 다시 설계하기' }));
    const ul = el('ul');
    if (off.length) {
      ul.appendChild(el('li', { html: `<b>권장 목록 밖 선택:</b> ${esc(off.join(', '))} — 선택 자체는 문제가 아닙니다. 다만 이 과목들이 <b>${esc(S.major.name)}</b> 진로와 어떻게 연결되는지를 탐구 주제로 직접 보여 줘야 합니다.` }));
      off.forEach(s => {
        const r = S.research && S.research.subjects && S.research.subjects[s];
        if (r && r.topics && r.topics.length) {
          ul.appendChild(el('li', { html: `<b>${esc(s)}</b> 진로 연결 탐구 예시: ${esc(r.topics[0])} <span class="note">(🔎 버튼에서 설계·도서·논문 확인)</span>` }));
        } else {
          ul.appendChild(el('li', { html: `<b>${esc(s)}</b> — 사전 검증된 탐구자료가 아직 없습니다. 이 과목의 성취기준 중 ${esc((S.major.diagnosisKeywords || []).slice(0, 3).join('·'))} 와 맞닿는 지점을 잡아 주제를 좁혀 보세요.` }));
        }
      });
    }
    if (missing.length) {
      ul.appendChild(el('li', { html: `<b>아직 비어 있는 권장 과목:</b> ${esc(missing.slice(0, 10).join(', '))}${missing.length > 10 ? ' 외' : ''}` }));
      const offered = new Set();
      (S.track.phases || []).forEach(p => (p.options || []).forEach(o => offered.add(o.subject)));
      const notOffered = missing.filter(mm => ![...offered].some(o => o.includes(mm) || mm.includes(o)));
      if (notOffered.length && noG3()) ul.appendChild(el('li', { html: `이 중 <b>수록된 자료에서 확인되지 않는 과목</b>: ${esc(notOffered.slice(0, 8).join(', '))} — 3학년 편제를 아직 확보하지 못한 학교입니다. 학교 편제표에 있으면 [직접 추가]로 넣어 주세요.` }));
      else if (notOffered.length) ul.appendChild(el('li', { html: `이 중 <b>학교에 미개설</b>: ${esc(notOffered.slice(0, 8).join(', '))} — 미개설은 감점 요인이 아닙니다. 동아리·개인 심화탐구·외부 프로그램으로 대체 근거를 만드는 편이 평가에서 유리합니다.` }));
    }
    if ((S.profile && S.profile.entryGrade) === 3 && S.taken.size) {
      ul.appendChild(el('li', { html: `<b>3학년 설계 원칙:</b> 2학년에 이수한 ${esc([...S.taken].slice(0, 5).join(', '))} 와 <b>연속성</b>이 보이는 3학년 과목을 우선하세요. 선수과목 없이 상위 진로선택으로 건너뛰면 세특에서 깊이가 얕게 읽힙니다.` }));
    }
    d.appendChild(ul);
    box.appendChild(d);
  }

  /* ===========================================================
     구조화된 탐구 주제 (학과 주제 풀 + 과목 자료) — 프로토타입에서 가져온 장점
     주제마다 배경·핵심질문·방법·산출물·세특연결·확장을 갖고, 로테이션할 수 있다.
     =========================================================== */
  function hasTopics(subject) {
    if (S.research && S.research.subjects && S.research.subjects[subject]) return true;
    return poolFor(subject).length > 0;
  }

  /* 과목 → 학과 탐구 영역. 어느 영역과도 안 맞으면 null (엉뚱한 주제를 억지로 붙이지 않는다) */
  function areaOf(subject) {
    const c = ctx();
    if (!c || !c.areaMap) return null;
    if (!inFocus(subject)) return null;            // 진로가 보지 않는 교과군이면 주제를 붙이지 않는다
    const map = c.areaMap || {};
    // 가장 구체적인(긴) 키워드로 매칭된 영역을 택한다
    let best = null, bestLen = 0;
    for (const [area, keys] of Object.entries(map)) {
      (keys || []).forEach(k => {
        if (subject.includes(k) && k.length > bestLen) { best = area; bestLen = k.length; }
      });
    }
    if (best) return best;
    // 키워드로 못 찾으면 교과군 이름과 같은 영역 (사회 과목 → '사회' 영역)
    const a = subjectArea(subject);
    if (a && map[a]) return a;
    /* '과학과제 연구'처럼 이름에 영역이 없는 추천 과목은 이 진로의 첫 추천 과목과 같은 영역에서 주제를 찾는다 */
    const rec = Advanced.recommend(S.program && S.program.programId, S.major && S.major.majorId);
    if (rec.length > 1 && rec[0].name !== subject && rec.some(x => x.name === subject)) return areaOf(rec[0].name);
    return null;
  }
  function poolFor(subject) {
    const own = Advanced.topicsFor(subject, S.program && S.program.programId, S.major && S.major.majorId);
    if (own.length) return own;                            // 과목 전용 주제가 있으면 학과 공통 주제보다 먼저 쓴다
    const c = ctx();
    if (!c || !c.topicPools) return [];
    const area = areaOf(subject);
    if (!area) return [];                                  // 진로와 접점이 없는 과목
    return (c.topicPools || {})[area] || [];
  }

  /* used: 이미 다른 과목에 배정된 주제 제목 — 같은 주제가 여러 과목에 중복되지 않게 한다.
     보완점이 'data'면 정량 성격(tags:data) 주제를 우선한다. */
  function topicFor(subject, used) {
    let pool = poolFor(subject);
    if (!pool.length) return null;
    const area = areaOf(subject);
    /* 인접 영역 주제를 끌어오는 것은 사용자가 '다른 주제'를 눌렀을 때만.
       자동 배정에서 영역을 넘나들면 "세계사 — 표집 편향 탐구" 같은 어긋난 조합이 나온다.
       같은 영역에 남은 주제가 없으면 배정하지 않고 비워 둔다(renderDesignOut에서 안내). */
    if (S.topicIdx[subject] > 0) {
      const extra = Object.entries((ctx() && ctx().topicPools) || {})
        .filter(([a]) => a !== area).flatMap(([, arr]) => arr)
        .filter(t => !(used && used.has(t.title)) && !pool.includes(t));
      if (extra.length) pool = pool.concat(extra);
    }
    let order = pool.slice();
    const wantData = activeGaps().some(g => g.kind === 'data');
    if (wantData && !(S.topicIdx[subject] > 0)) {
      const di = order.findIndex(t => (t.tags || []).includes('data') && !(used && used.has(t.title)));
      if (di > 0) order = [order[di], ...order.slice(0, di), ...order.slice(di + 1)];
    }
    let i = (S.topicIdx[subject] || 0) % order.length;
    if (used) {                                            // 이미 쓰인 주제는 건너뛴다
      let found = -1;
      for (let n = 0; n < order.length; n++) {
        const cand = order[(i + n) % order.length];
        if (!used.has(cand.title)) { found = (i + n) % order.length; break; }
      }
      // 쓸 수 있는 주제가 하나도 남지 않았으면 같은 주제를 또 붙이지 않는다
      if (found < 0) return null;
      i = found;
    }
    const chosen = order[i];
    let chosenArea = area;
    if (chosen.codes) return { topic: chosen, idx: i, len: order.length, area };
    Object.entries((ctx() && ctx().topicPools) || {}).forEach(([a, arr]) => {
      if ((arr || []).some(t => t.title === chosen.title)) chosenArea = a;
    });
    return { topic: chosen, idx: i, len: order.length, area: chosenArea };
  }

  /* 이 과목에 대해 학생부에 실제로 적혀 있는 서술 — 저장본(사람이 확인한 것)을 먼저 본다 */
  function recordNoteFor(subject) {
    const n = normSub(subject);
    const fromSec = ((S.sections && S.sections.setuk) || []).filter(x => x.subject && normSub(x.subject) === n);
    if (fromSec.length) return fromSec.map(x => x.text).join(' ').trim();
    const notes = (S.diagnosis && S.diagnosis.subjectNotes) || {};
    const key = Object.keys(notes).find(x => normSub(x) === n);
    return key ? (notes[key] || []).join(' ').trim() : '';
  }
  const DEEPEN_VERBS = ['탐구', '분석', '실험', '설계', '측정', '조사', '비교', '모델링', '발표', '정리'];
  /* 기록의 활동 → 다음 단계로 넘어가는 연결 문장. 기록에 있는 동사만 쓴다(없는 활동을 지어내지 않는다) */
  function deepenLine(note) {
    const v = DEEPEN_VERBS.filter(x => note.includes(x));
    return v.length
      ? `기록에는 <b>${esc(v.slice(0, 3).join('·'))}</b>까지 남아 있습니다. 아래 주제는 그 다음 단계(원인 규명·조건 변화·적용 확장)로 이어집니다.`
      : '아래 주제는 위 활동을 한 단계 더 끌고 가는 방향입니다.';
  }

  function topicCard(subject, used) {
    const tf = topicFor(subject, used);
    if (tf && used) used.add(tf.topic.title);
    if (!tf) {
      const r = S.research && S.research.subjects && S.research.subjects[subject];
      if (!r) return null;   // 사유별 안내는 renderDesignOut에서 묶어서 처리
      const box = el('div', { class: 'inq' });
      box.appendChild(el('div', { class: 'htitle', html: `<h4>🔬 ${esc(subject)} — ${esc(r.subtitle || '탐구 자료')}</h4>` }));
      (r.topics || []).forEach(t => box.appendChild(el('div', { class: 'topic', text: t })));
      if (r.design) box.appendChild(el('div', { class: 'fld2', html: r.design }));
      const btn = el('button', { class: 'btn ghost sm', type: 'button', text: '도서·논문 보기', style: 'margin-top:10px' });
      btn.onclick = () => openResearch(subject);
      box.appendChild(btn);
      return box;
    }
    const t = tf.topic;
    const box = el('div', { class: 'inq' });
    const head = el('div', { class: 'htitle' });
    head.appendChild(el('h4', { text: `🔬 ${subject} — ${t.title}` }));
    const re = el('button', { class: 'btn ghost sm regen', type: 'button', text: `🔄 다른 주제 (${tf.idx + 1}/${tf.len})` });
    re.onclick = () => {
      S.topicIdx[subject] = (S.topicIdx[subject] || 0) + 1;
      renderDesignOut(); persist(null);
    };
    head.appendChild(re);
    box.appendChild(head);
    const flags = [];
    const note = recordNoteFor(subject);
    if (note) flags.push('<span class="tag-link">학생부 연계 심화</span>');
    if ((t.tags || []).includes('data') && activeGaps().some(g => g.kind === 'data'))
      flags.push('<span class="tag-gap">보완:정량 데이터 근거</span>');
    if (tf.area && areaOf(subject) && tf.area !== areaOf(subject))
      flags.push(`<span class="tag-ext">${esc(tf.area)} 영역에서 가져온 주제</span>`);
    if (flags.length) box.appendChild(el('div', { html: flags.join(' '), style: 'margin-top:6px' }));
    if (tf.area && areaOf(subject) && tf.area !== areaOf(subject))
      box.appendChild(el('div', { class: 'note', style: 'margin-top:6px;font-size:12px',
        text: `이 과목의 탐구 영역(${areaOf(subject)}) 주제가 이미 다른 과목에 배정되어, ${tf.area} 영역 주제를 가져왔습니다. 과목과의 연결 고리는 세특에서 직접 만들어야 합니다.` }));
    /* ★ 업로드한 학생부에 이 과목 기록이 있으면, 새 주제가 아니라 '이어지는 심화 탐구'로 제시한다 */
    if (note) box.appendChild(el('div', { class: 'linkbox', html:
      `<b>📎 학생부에 남은 이 과목의 활동</b>
       <div class="q">“${esc(note.slice(0, 220))}${note.length > 220 ? '…' : ''}”</div>
       <b>→ 이어서 할 심화 탐구</b> ${deepenLine(note)}
       <div class="note" style="margin-top:6px">세특에는 <b>“…에서 나아가 ~”</b>처럼 앞 활동과의 연결을 드러내 주세요. 같은 주제를 처음부터 다시 시작한 것처럼 쓰면 후속 탐구로 읽히지 않습니다.</div>` }));
    box.appendChild(el('div', { class: 'fld2', html: `<b>배경·동기</b> ${esc(t.background)}` }));
    box.appendChild(el('div', { class: 'fld2', html: `<b>핵심 질문</b> ${esc(t.question)}` }));
    const m = el('div', { class: 'fld2', html: '<b>탐구 방법</b>' });
    const ol = el('ol');
    (t.method || []).forEach(x => ol.appendChild(el('li', { text: x })));
    m.appendChild(ol);
    box.appendChild(m);
    box.appendChild(el('div', { class: 'fld2', html: `<b>예상 산출물</b> ${esc(t.output)}` }));
    box.appendChild(el('div', { class: 'fld2', html: `<b>세특 연결</b> ${esc(t.setuk)}${t.codes ? ` <span class="note">(성취기준 ${esc(t.codes.join(', '))})</span>` : ''}` }));
    box.appendChild(el('div', { class: 'fld2', html: `<b>심화·확장</b> ${esc(t.extend)}` }));
    return box;
  }

  function renderDesignOut() {
    const host = $('#designOut'); host.innerHTML = '';
    const picked = [...S.selected];
    if (!picked.length) { host.appendChild(el('p', { class: 'note', text: '과목을 하나 이상 선택한 뒤 [탐구 설계 생성]을 눌러 주세요.' })); return; }

    const linked = picked.filter(x => recordNoteFor(x));
    if (linked.length) host.appendChild(el('div', { class: 'gapbanner', html:
      `<b>학생부에 기록이 있는 과목 ${linked.length}개는 '이어지는 심화 탐구'로 제시합니다</b><br>` +
      `${esc(linked.slice(0, 8).join(', '))}${linked.length > 8 ? ' 외' : ''} — 새 주제를 처음부터 시작하지 않고, 기록에 남은 활동의 다음 단계로 설계했습니다.` }));

    const gaps = activeGaps();
    if (gaps.length) host.appendChild(el('div', { class: 'gapbanner', html:
      `<b>이 설계는 진단 보완점을 반영했습니다</b><br>${gaps.map(g => esc(g.label)).join(' · ')} — 탐구 방법에 데이터 분석을, 산출물에 발표를 우선 포함했습니다.` }));

    const off = ctx() ? offList(picked).filter(s => !S.manual.includes(s)) : [];
    if (off.length) host.appendChild(el('div', { class: 'redesign', html:
      `<h4>권장 외 과목 중심 재설계</h4><p class="note">${esc(off.join(', '))} 을(를) 중심축으로 탐구를 다시 구성했습니다. 선택을 되돌릴 필요는 없고, 이 과목에서 진로와 만나는 지점을 만들면 됩니다.</p>` }));

    /* 배정 순서 — 공동교육과정·전문교과로 직접 이수한 과목 → 학과 핵심 → 권장 → 나머지.
       ★ 직접 이수 과목을 맨 앞에 두는 이유: 학교 편제에 없는데도 학생이 따로 들은 과목이라
         학생부에서 가장 크게 읽힌다. 주제 풀이 동나 이 과목이 빈칸으로 남으면
         정작 가장 드러내야 할 이수 이력이 설계에서 사라진다. (예: 고급 생명과학) */
    const weight = x => {
      if (S.manual.includes(x)) return -2;
      if (S.fromRecord.includes(x)) return -1.5;
      const l = recLevel(x);
      /* 학생부에 기록이 남아 있는 과목은 '이어지는 심화 탐구'를 붙일 수 있으므로 먼저 배정한다 */
      return (l === 'core' ? 0 : l === 'rec' ? 1 : 2) + (inFocus(x) ? 0 : 2) + (recordNoteFor(x) ? -1 : 0);
    };
    const ordered = picked.slice().sort((a, b) => weight(a) - weight(b));

    const used = new Set();
    const noTopic = [];      // 학과 탐구 영역과 접점이 없는 과목
    const exhausted = [];    // 접점은 있으나 주제 풀이 동나 배정하지 못한 과목
    let made = 0;

    ordered.forEach(sub => {
      const card = topicCard(sub, used);
      if (card) { host.appendChild(card); made++; return; }
      (areaOf(sub) || (S.research && S.research.subjects && S.research.subjects[sub]) ? exhausted : noTopic).push(sub);
    });

    if (!made) host.appendChild(el('p', { class: 'note',
      text: '선택한 과목 중 탐구 자료와 이어지는 과목이 없습니다. 없는 자료는 만들어 넣지 않습니다.' }));

    /* 주제 풀이 모자란 경우 — 같은 주제를 여러 과목에 반복해 붙이지 않고 정직하게 알린다 */
    if (exhausted.length) {
      const poolSize = Object.values((ctx() && ctx().topicPools) || {}).reduce((n, a) => n + a.length, 0);
      const exManual = exhausted.filter(x => S.manual.includes(x));
      host.appendChild(el('div', { class: 'redesign', style: 'border-color:var(--accent);background:rgba(79,140,255,.08)', html:
        `<h4 style="color:var(--accent)">주제를 배정하지 않은 과목 ${exhausted.length}개</h4>` +
        `<p class="note">${esc(exhausted.join(', '))}</p>` +
        (exManual.length ? `<p class="note" style="color:var(--warn);margin-top:6px"><b>공동교육과정·전문교과로 직접 이수한 과목(${esc(exManual.join(', '))})이 여기 있습니다.</b> 이 과목은 학생부에서 크게 읽히므로, 아래 주제 중 하나를 이 과목의 성취기준으로 다시 잡아 꼭 채워 주세요.</p>` : '') +
        `<p class="note" style="margin-top:8px">` +
        (S.program
          ? `<b>${esc(S.program.name)}</b>의 검증된 탐구 주제가 현재 <b>${poolSize}개</b>뿐이라, 위에 이미 배정한 주제와 겹치지 않는 주제가 남지 않았습니다. ` +
            `같은 주제를 여러 과목에 반복해 붙이면 세특이 중복되어 오히려 불리하므로 비워 둡니다.<br>` +
            `각 과목 카드의 <b>🔄 다른 주제</b>로 조합을 바꿔 보거나, 위 주제 중 하나를 <b>이 과목의 성취기준 관점에서</b> 다시 잡아 주세요.`
          : `학과를 선택하면 학과 전용 주제 풀로 더 많은 과목에 배정할 수 있습니다.`) +
        `</p>` }));
    }

    if (noTopic.length) {
      const focus = ((ctx() && ctx().focusAreas) || []).join('·');
      host.appendChild(el('div', { class: 'note', style: 'margin-top:12px;border-left:3px solid var(--line);padding-left:10px', html:
        `<b>진로와 직접 이어지지 않는 과목 ${noTopic.length}개</b> — ${esc(noTopic.join(', '))}<br>` +
        (focus
          ? `${esc(ctxName())}이(가) 중심으로 보는 교과군은 <b>${esc(focus)}</b>입니다. 이 과목들은 그 밖에 있어 진로 탐구를 억지로 붙이지 않았습니다. ` +
            `학업역량을 보여 주는 과목으로 충실히 이수하되, 세특은 그 과목 본래의 성취기준에 맞춰 남기는 편이 자연스럽습니다.`
          : `이 과목들의 사전 검증 탐구자료가 아직 없습니다. 없는 자료를 지어내지 않기 위해 비워 둡니다.`) }));
    }

    /* 학과 검증 자료 */
    const res = (ctx() && ctx().resources) || [];
    if (res.length) {
      const box = el('div', { class: 'inq res' });
      box.appendChild(el('h4', { html: `📚 ${esc(ctxName())} 추천 도서·참고자료 <span class="note" style="font-size:11.5px">(실재 검증 완료)</span>` }));
      const ul = el('ul');
      res.forEach(r => ul.appendChild(el('li', { html:
        `<span class="v-ok">확인됨</span><b>[${esc(r.kind)}]</b> 《${esc(r.title)}》 — ${esc(r.author)} · ${esc(r.publisher)}` +
        `<div class="hint">${esc(r.why)} · 찾는 법: ${esc(r.find)}</div>` })));
      box.appendChild(ul);
      box.appendChild(el('p', { class: 'note', style: 'font-size:11.5px;margin-top:8px',
        text: '※ 검색으로 실재를 확인한 자료만 표시합니다. 논문은 KCI·RISS·DBpia에서 주제어로 추가 검색하세요.' }));
      host.appendChild(box);
    }
    persist('탐구 설계 생성', `${made}과목 배정 / 선택 ${picked.length}과목`);
  }

  /* 과목별 탐구 모달 */
  const unitList = s => `<ul class="advunits">${(s.units || []).map(u => `<li><b>${esc(u.name)}</b> ${esc(u.points)}</li>`).join('')}</ul>`;
  function openResearch(name) {
    const r = S.research && S.research.subjects && S.research.subjects[name];
    const adv = Advanced.find(name), own = r ? [] : Advanced.topicsFor(name, S.program && S.program.programId, S.major && S.major.majorId);
    $('#mTitle').textContent = name;
    if (own.length) {
      $('#mSub').textContent = '2022 개정 과학 계열 진로 선택 과목';
      $('#mTopics').innerHTML = own.map(t => `<div class="topic"><b>${esc(t.title)}</b><br>${esc(t.question)}</div>`).join('');
      $('#mDesign').innerHTML = '<b>배우는 내용</b>' + unitList(adv);
      $('#mBooks').innerHTML = '<p class="note">검증된 도서 0건</p>'; $('#mPapers').innerHTML = '<p class="note">검증된 논문 0건</p>';
    } else if (!r) {
      $('#mSub').textContent = '사전 검증된 탐구자료 미등록';
      $('#mTopics').innerHTML = '<p class="note">이 과목의 탐구 자료가 아직 준비되지 않았습니다. 없는 자료를 지어내지 않기 위해 비워 둡니다.</p>';
      $('#mDesign').innerHTML = '';
      $('#mBooks').innerHTML = ''; $('#mPapers').innerHTML = '';
    } else {
      $('#mSub').textContent = `${r.field || ''} · ${r.subtitle || ''}`;
      $('#mTopics').innerHTML = (r.topics || []).map(t => `<div class="topic">${esc(t)}</div>`).join('') || '<p class="note">등록된 주제 없음</p>';
      $('#mDesign').innerHTML = r.design || '<p class="note">등록된 설계 없음</p>';
      $('#mBooks').innerHTML = (r.books || []).map(b =>
        `<a class="src" target="_blank" rel="noopener" href="https://search.kyobobook.co.kr/search?keyword=${encodeURIComponent(b.t + ' ' + b.a)}">
           <span class="go">교보문고 검색 ↗</span>${esc(b.t)}<span class="meta"><br>${esc(b.a)} · ${esc(b.p || '')}</span></a>`).join('')
        || '<p class="note">검증된 도서 0건</p>';
      $('#mPapers').innerHTML = (r.papers || []).map(p =>
        `<a class="src" target="_blank" rel="noopener" href="${esc(p.u || '#')}">
           <span class="go">${esc(p.s || '검색')} ↗</span>${esc(p.t)}<span class="meta"><br>${esc(p.a || '')}</span></a>`).join('')
        || '<p class="note">검증된 논문 0건</p>';
    }
    $('#modal').classList.add('on');
  }
  function closeModal() { $('#modal').classList.remove('on'); }

  /* ===========================================================
     STEP 5 · 생기부 진단
     =========================================================== */
  let rawText = '';

  function initRecord() {
    const agree = $('#cAgree'), guardian = $('#cGuardian'), btn = $('#consentBtn');
    const sync = () => { btn.disabled = !(agree.checked && guardian.checked); };
    agree.onchange = guardian.onchange = sync;
    btn.onclick = () => {
      $('#consentBox').hidden = true; $('#uploadBox').hidden = false;
      S.profile.record = Object.assign({ consent: true, guardianConsent: true, rawStored: false, at: nowKST() }, S.profile.record || {});
      persist('생기부 동의', '동의 완료(보호자 동의 포함)');
    };

    const drop = $('#drop'), file = $('#fileInput');
    /* file.click()이 만든 클릭이 다시 드롭존으로 올라와 자기 자신을 또 부르면
       브라우저에 따라 파일 창이 안 열린다. 입력칸에서 올라온 클릭은 무시한다. */
    drop.onclick = e => { if (e.target !== file) file.click(); };
    drop.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } };
    ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('hot'); }));
    ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('hot'); }));
    drop.addEventListener('drop', e => { if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]); });
    file.onchange = () => { if (file.files[0]) handleFile(file.files[0]); };

    $('#clearRecBtn').onclick = () => { $('#recText').value = ''; rawText = ''; $('#diagBox').hidden = true; };
    /* 읽은 내용은 입력칸을 지워도 남는다 — 지우려면 확인·수정 패널의 [읽은 내용 전체 지우기] */
    $('#analyzeBtn').onclick = analyze;
    $('#toReport').onclick = () => go('report');
    $('#skipRecord').onclick = () => go('report');
  }

  async function handleFile(f) {
    hideOcrBox();
    try {
      banner('info', `${f.name} 읽는 중…`, '');
      const text = await Record.readFile(f);
      $('#recText').value = Record.mask(text);
      banner('info', '파일을 읽었습니다.', '식별정보로 보이는 부분은 자동 마스킹했습니다. 남아 있는 이름·학번이 있으면 직접 지워 주세요.');
    } catch (e) {
      if (e.needsOcr) { offerOcr(f, e); return; }
      banner('err', '파일을 읽지 못했습니다', e.message);
    }
  }

  /* ---------- 스캔 PDF → OCR ----------
     무겁고 오래 걸리는 작업이라 자동으로 돌리지 않고, 왜 필요한지 설명한 뒤 직접 누르게 한다. */
  let ocrCancelled = false;
  function hideOcrBox() { const b = $('#ocrBox'); if (b) { b.hidden = true; b.innerHTML = ''; } }

  function offerOcr(file, err) {
    const box = $('#ocrBox'); if (!box) { banner('err', '파일을 읽지 못했습니다', err.message); return; }
    const pages = err.numPages || 0;
    box.hidden = false;
    box.innerHTML =
      `<b>이 PDF에는 글자가 없습니다 ${pages ? `(${pages}쪽 전부)` : ''}</b>
       <p class="note" style="margin-top:6px">스캔하거나 사진으로 만든 PDF는 안에 든 것이 글자가 아니라 <b>이미지</b>입니다.
       그래서 복사·붙여넣기도 되지 않습니다. 이미지에서 글자를 읽어 내는 <b>OCR</b>로 처리할 수 있습니다.</p>
       <p class="note">처리는 <b>이 브라우저 안에서만</b> 이루어지며 파일이 밖으로 나가지 않습니다.
       ${pages ? `${pages}쪽이면 대략 ${Math.max(10, Math.round(pages * 8))}초 안팎 걸립니다. ` : ''}
       OCR은 글자를 잘못 읽는 경우가 있어, <b>결과를 반드시 눈으로 확인한 뒤</b> 진단을 실행해 주세요.</p>
       <div class="row" style="margin-top:10px;align-items:center;gap:8px">
         <button class="btn sm" id="ocrRun" type="button">이미지에서 글자 읽기 (OCR) 시작</button>
         <button class="btn sm ghost" id="ocrCancel" type="button" hidden>중단</button>
         <span class="note" id="ocrStat"></span>
       </div>`;
    $('#ocrRun').onclick = () => runOcr(file, pages);
    $('#ocrCancel').onclick = () => { ocrCancelled = true; $('#ocrStat').textContent = '중단하는 중…'; };
  }

  async function runOcr(file, pages) {
    const run = $('#ocrRun'), cancel = $('#ocrCancel'), stat = $('#ocrStat');
    ocrCancelled = false;
    run.disabled = true; cancel.hidden = false;
    const t0 = Date.now();
    try {
      const text = await Record.ocrFile(file, {
        isCancelled: () => ocrCancelled,
        onStage: (label, done, total) => {
          stat.textContent = `${label} ${total ? `(${done}/${total}쪽)` : ''}`;
        },
      });
      const masked = Record.mask(text);
      $('#recText').value = masked;
      const chars = masked.replace(/\s/g, '').length;
      hideOcrBox();
      banner('warn', `OCR로 ${chars}자를 읽었습니다. (${((Date.now() - t0) / 1000).toFixed(0)}초)`,
        'OCR은 글자를 잘못 읽을 수 있습니다. 아래 입력칸에서 내용을 훑어본 뒤 [진단 실행]을 눌러 주세요. 성적표에서 숫자가 또렷하지 않은 과목은 줄 끝에 ‘확인필요’를 붙였습니다. 진단은 입력칸에 실제로 있는 문장만 근거로 씁니다.',
        { replaceKey: 'ocr-done' });
      $('#recText').focus();
    } catch (e) {
      run.disabled = false; cancel.hidden = true;
      stat.textContent = '';
      banner(ocrCancelled ? 'info' : 'err', ocrCancelled ? 'OCR을 중단했습니다.' : 'OCR에 실패했습니다',
        ocrCancelled ? '필요하면 다시 시작할 수 있습니다.' : e.message);
    }
  }

  /* ---------- 교과 성적 (생기부 표에서 읽고, 사람이 검수) ---------- */
  /* ---------- 교과 성적 (생기부에서 읽기 · 엑셀로 직접 입력 · 화면에서 수정) ---------- */
  function readGradesFrom(text) {
    const rows = Record.parseGrades(text, knownSubjectSet());
    if (!rows.length) {
      if (!S.grades) {
        /* 왜 못 읽었는지 보이게 — 성적줄처럼 생긴 줄을 그대로 모아 둔다 */
        S.gradeFail = String(text || '').split(/\r?\n/)
          .map(x => x.replace(/\s+/g, ' ').trim())
          .filter(x => /\d\s*\/\s*\d/.test(x) && /[가-힣]/.test(x))
          .slice(0, 6);
        renderGrades();
        banner('warn', '교과 성적표는 읽지 못했습니다.',
          '세특 진단은 정상입니다. 아래 상자에서 엑셀 양식을 내려받아 채워 올리거나, 표에 직접 입력할 수 있습니다.',
          { replaceKey: 'grades' });
      }
      return;
    }
    S.gradeFail = null;
    S.grades = { source: '생기부 교과학습발달상황', at: Core.nowKST(), rows };
    persist('성적 읽기', `${rows.length}과목`);
    renderGrades();
    /* 규칙에 어긋나는 값과 끝내 못 읽은 줄은 이름을 짚어 알린다 — 조용히 넘어가면 틀린 숫자가 진단에 쓰인다 */
    const doubt = rows.map(r => ({ r, w: Record.checkRow(r) })).filter(x => x.w.length);
    const unread = rows.unread || [], gaps = rows.gaps || [];
    const some = (list, f) => list.slice(0, 5).map(f).join(' / ') + (list.length > 5 ? ` 외 ${list.length - 5}건` : '');
    banner('warn', `교과 성적 ${rows.length}과목을 읽었습니다.`
      + (doubt.length ? ` 숫자를 다시 볼 과목이 ${doubt.length}개 있습니다.` : '')
      + (unread.length ? ` 읽지 못한 줄이 ${unread.length}개 있습니다.` : '')
      + (gaps.length ? ' 빠진 과목이 있을 수 있습니다.' : ''),
      (doubt.length ? `확인할 값: ${some(doubt, x => `${x.r.grade}학년 ${x.r.semester}학기 ${x.r.subject}(${x.w.join(', ')})`)}. ` : '')
      + (unread.length ? `못 읽은 줄: ${some(unread, x => x)}. 표에서 [과목 직접 추가]로 넣어 주세요. ` : '')
      + (gaps.length ? `이수학점 합계가 맞지 않는 표: ${gaps.map(g => `${g.grade}학년(학생부 ${g.want}, 읽은 합 ${g.got})`).join(', ')}. ` : '')
      + '아래 표에서 등급·원점수·이수단위가 맞는지 확인하고 고쳐 주세요. 잘못 읽은 줄은 삭제하면 됩니다. 이 성적이 상담 진단실의 교과 경쟁력 분석에 그대로 쓰입니다.',
      { replaceKey: 'grades' });
  }

  function setGrades(rows, source) {
    S.gradeFail = null;
    S.grades = { source: source || '직접 입력', at: Core.nowKST(), rows };
    persist('성적 입력', `${rows.length}과목`);
    renderGrades();
  }

  const EMPTY_ROW = () => ({ grade: 1, semester: 1, area: '', subject: '', credits: null,
    rawScore: null, mean: null, stdev: null, achievement: null, dist: null, takers: null, rank: null });

  /* 성취도별 분포 막대 — 화면과 리포트가 함께 쓴다 */
  function distBar(d) {
    return '<div class="ach-bar dist" title="' + esc(Dist.LV.filter(k => d[k] != null).map(k => `${k} ${d[k]}%`).join(' · ')) + '">'
      + Dist.LV.map((k, i) => (d[k] > 0 ? `<span class="seg s${i}" style="width:${d[k]}%">${d[k] >= 9 ? k : ''}</span>` : '')).join('') + '</div>';
  }
  /* 수능 출제 과목 (선택과목 포함). 학과 목록에 없어도 중요한 과목을 '관련 없음'으로 보이지 않게 한다 */
  const CSAT_BASE = ['화법과 언어', '독서와 작문', '문학', '대수', '미적분Ⅰ', '확률과 통계', '영어Ⅰ', '영어Ⅱ'];   // 국어·수학·영어 (2028 수능)
  const CSAT = {
    2022: [...CSAT_BASE, '한국사1', '한국사2', '통합사회1', '통합사회2', '통합과학1', '통합과학2'],
    2015: ['독서', '문학', '화법과 작문', '언어와 매체', '수학Ⅰ', '수학Ⅱ', '미적분', '확률과 통계', '기하', '영어Ⅰ', '영어Ⅱ', '한국사',
      '생활과 윤리', '윤리와 사상', '한국지리', '세계지리', '동아시아사', '세계사', '경제', '정치와 법', '사회·문화',
      '물리학Ⅰ', '화학Ⅰ', '생명과학Ⅰ', '지구과학Ⅰ', '물리학Ⅱ', '화학Ⅱ', '생명과학Ⅱ', '지구과학Ⅱ'],
  };
  /* 이 과목이 희망 진로에서 얼마나 중요한가 — 학과별 핵심·권장 과목 목록(data/programs) 기준
     level  core 매우 중요 · rec 중요 · base 기초 · near 관련 교과 · low 직접 관련 적음 · none 진로 미선택
     fans   이 과목을 핵심·권장으로 꼽는 학과 ("기계공학과·물리학과 등 9개 학과의 핵심") */
  function careerOf(row) {
    const cur = is2015() ? '2015' : '2022', name = String(row.subject || '').replace(/\([^)]*\)/g, ''), n = normSub(name);
    /* 학과 목록은 2022 개정 이름이다. 2015 개정 학생만 대응표로 잇는다 ('정보'가 '데이터 과학'으로 읽히지 않게) */
    const has = l => (l || []).some(x => normSub(x) === n) || (cur === '2015' && hasSub(keySet(l || []), name));
    const all = (S.programIndex && S.programIndex.programs) || [], mid = S.program ? S.program.majorId : S.major && S.major.majorId;
    const near = l => l.slice().sort((a, b) => (b.majorId === mid) - (a.majorId === mid));
    const core = near(all.filter(p => has(p.core))), rec = near(all.filter(p => !has(p.core) && has(p.rec)));
    const who = (l, tag) => (l.length ? `${l.slice(0, 3).map(p => p.name).join('·')}${l.length > 3 ? ` 등 ${l.length}개 학과` : ''}의 ${tag}` : '');
    const fans = who(core, '핵심') || who(rec, '권장');
    const csat = CSAT[cur].some(x => normSub(x) === n), c = ctx(), focus = c && (c.focusAreas || []).find(a => String(row.area || '').includes(a));
    const common = Dist.isCommon(row);
    const res = (level, label, text) => ({ level, label, text: text + (csat ? (text ? ' ' : '') + '수능 출제 과목입니다.' : ''), fans,
      crowd: core.length + rec.length >= 3 || level === 'core' || level === 'rec' });   // 한두 학과만 꼽는 과목을 '진로가 같은 학생이 모였다'고 설명하지 않는다
    if (!c) return res('none', '진로 미선택', common ? '모든 학생이 배우는 공통과목입니다.' : '');
    if (S.program) {
      if (has(S.program.coreSubjects)) return res('core', '매우 중요', `${c.name}의 핵심 과목입니다.`);
      if (has(S.program.recommendedSubjects)) return res('rec', '중요', `${c.name}의 권장 과목입니다.`);
    } else {
      const tot = all.filter(p => p.majorId === mid).length, k = core.filter(p => p.majorId === mid).length, m = k + rec.filter(p => p.majorId === mid).length;
      if (k && k >= tot / 2) return res('core', '매우 중요', `${c.name} 계열 ${tot}개 학과 중 ${k}곳의 핵심 과목입니다.`);
      if (m) return res('rec', '중요', `${c.name} 계열 ${tot}개 학과 중 ${m}곳의 핵심·권장 과목입니다.`);
    }
    if (common) return res('base', '기초', `모든 학생이 배우는 공통과목입니다.${focus ? ` ${c.name}${S.program ? '' : ' 계열'}에서 중점으로 보는 ${focus} 교과의 바탕입니다.` : ''}`);
    if (csat) return res('base', '기초', focus ? `${c.name}${S.program ? '' : ' 계열'}에서 중점으로 보는 ${focus} 교과입니다.` : '');
    if (focus) return res('near', '관련 있음', `핵심·권장 과목은 아니지만 ${c.name}${S.program ? '' : ' 계열'}에서 중점으로 보는 ${focus} 교과입니다.`);
    return res('low', '직접 관련 적음', `${c.name}${S.program ? '' : ' 계열'}의 핵심·권장 과목에는 없습니다.`);
  }

  /* 과목별 해석 표 */
  function distTable(an, cls) {
    const line = (k, t) => (t ? `<span class="rd"><b>${k}</b> ${esc(t)}</span>` : '');
    const tone = { core: 'good', rec: 'good', base: 'same', near: 'same', low: 'same', none: 'same' };
    return `<table class="${cls}"><thead><tr><th>과목</th><th>성취도</th><th>분포비율 (A→E)</th><th>진로 중요도</th><th>읽는 법</th></tr></thead><tbody>`
      + an.items.map(({ row, read: x, peer, career: c }) => `<tr><th>${esc(row.subject)}</th><td class="num">${esc(row.achievement || '–')}${row.rank == null || row.rank === '' ? '' : ' · ' + esc(row.rank) + '등급'}`
        + `${x.pos && !x.pos.conflict ? `<span class="distN">위에서<br>${x.pos.lo}~${x.pos.hi}%</span>` : ''}</td>`
        + `<td>${distBar(x.dist)}<span class="distN">${Dist.LV.filter(k => x.dist[k] != null).map(k => `${k} ${x.dist[k]}`).join(' · ')}</span></td>`
        + `<td><span class="vb ${tone[c.level]}">${esc(c.label)}</span><span class="rd">${esc(c.text)}</span>${c.fans && c.level !== 'core' ? `<span class="distN wrap">${esc(c.fans)} 과목</span>` : ''}</td>`
        + `<td><span class="vb ${x.tone}">${{ good: '강점', more: 'A만으로는 부족', bad: '보완 먼저', same: '참고' }[x.tone]}</span> <b>${esc(x.shape || '비교 자료 없음')}</b>`
        + line('비율', x.ratio) + line('이유', x.why) + line('내 성적', x.text)
        + `${x.gap == null ? '' : `<span class="distN wrap">원점수가 과목평균보다 ${Math.abs(x.gap)}점 ${x.gap >= 0 ? '높음' : '낮음'}${peer ? ` · 같은 ${esc(peer.area)} 교과의 등급 과목 평균 ${peer.rank}등급` : ''}</span>`}</td></tr>`).join('') + '</tbody></table>';
  }
  const careerNote = () => '중요도는 이 대시보드의 학과별 핵심·권장 과목 목록에 맞춰 본 것입니다. 학생부에는 함께 들은 학생들의 희망 진로가 적히지 않으므로, ‘그 진로를 준비하는 학생이 모였을 수 있다’는 설명은 추정입니다.'
    + (ctx() ? '' : ' STEP 4에서 계열이나 학과를 고르면 내 진로에서의 중요도가 표시됩니다.');
  const distBasis = () => (Dist.data ? `전국 기준은 ${Dist.data.term} 학교알리미 공시를 이 대시보드 수록 학교에서 모은 값입니다. A비율이 낮은 쪽 25% 학교에 들면 ‘A가 적은 과목’, 높은 쪽 25%에 들거나 40% 이상이면 ‘A가 많은 과목’으로 봅니다. 학년도와 학교 유형이 다르면 참고용입니다.` : '');

  /* 대학이 성취도와 분포비율을 쓰는 방식 — 공식 자료에서 확인한 것과 추정을 나눠 보여 준다 */
  function univTable(cur) {
    const u = Dist.univ(cur); if (!u || !u.items.length) return '';
    const part = t => u.items.filter(x => x.type === t).map(x => `<tr><th>${esc(x.univ)}<br><span class="note">${x.year} ${esc(x.name)}</span></th>`
      + `<td class="num">${x.type === '정성' ? '정성평가' : '점수 계산'}</td><td class="num">${x.usesDist ? '씀' : '언급 없음'}</td>`
      + `<td>${esc(x.text)}<span class="distN wrap"><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.source)}</a>${x.page ? ' ' + esc(x.page) : ''}</span></td></tr>`).join('');
    return `<table class="ach-table distT univT"><thead><tr><th>대학</th><th>방식</th><th>분포비율</th><th>공식 자료에 적힌 내용</th></tr></thead><tbody>${part('정성')}${part('정량')}</tbody></table>`;
  }
  const univNote = cur => { const u = Dist.univ(cur); return u ? `${u.unknown} 대학 자료는 ${u.checkedAt}에 확인했습니다.${cur === '2022' ? ' 학생부종합 설명은 2027학년도까지의 안내서 기준이며, 2028학년도 안내서가 나오면 달라질 수 있습니다.' : ''}` : ''; };

  function distPanel(rows) {
    const cur = is2015() ? '2015' : '2022', an = Dist.analyze(rows, cur, careerOf);
    let h = `<div class="sec-title" style="margin-top:20px">성취도별 분포비율 읽기</div><p class="note">${esc(Dist.RULES[cur])}</p>`;
    if (an.stdevIn2022) h += '<p class="note">2022 개정으로 읽고 있는데 <b>표준편차가 적힌 과목</b>이 있습니다. 2015 개정 학생이면 위의 교육과정 선택을 바꿔 주세요.</p>';
    if (an.issues.length) h += `<div class="banner warn" style="margin:10px 0"><div><b>확인이 필요한 과목 ${an.issues.length}개</b><br>`
      + an.issues.map(x => `${esc(x.row.subject)}: ${esc(x.issues.join(', '))}`).join('<br>') + '</div></div>';
    if (an.items.length) h += `<div style="overflow:auto">${distTable(an, 'ach-table distT')}</div>`
      + `<p class="note" style="margin-top:8px">‘위에서 몇 %’는 분포비율을 A부터 더한 구간이고, 석차등급이 있으면 두 구간이 겹치는 곳으로 좁힌 값입니다. ${esc(careerNote())} ${esc(distBasis())}</p>`;
    else h += '<p class="note">아직 분포비율이 입력된 과목이 없습니다. 위 표의 A%~E% 칸이나 엑셀 양식에 학생부에 적힌 값을 넣으면 해석이 나옵니다.</p>';
    const ut = univTable(cur);
    if (ut) h += `<details style="margin-top:8px"><summary class="note" style="cursor:pointer"><b>대학은 성취도와 분포비율을 이렇게 봅니다</b></summary><p class="note">${esc(Dist.univ(cur).summary)}</p><div style="overflow:auto">${ut}</div></details><p class="note">${esc(univNote(cur))}</p>`;
    return h + '<details style="margin-top:8px"><summary class="note" style="cursor:pointer">각 성취도의 비율이 뜻하는 것</summary><ul class="note">'
      + Dist.MEANING.map(([k, t]) => `<li><b>${k}</b> ${esc(t)}</li>`).join('') + '</ul></details>';
  }

  function renderGrades() {
    renderUniv();
    const box = $('#gradeBox'); if (!box) return;
    const rows = (S.grades && S.grades.rows) || [];
    const fail = S.gradeFail;
    if (!rows.length && !fail) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;

    const tools = `<div class="btnrow" style="margin-top:10px;flex-wrap:wrap">
        <button class="btn sm ghost" id="gradeTpl" type="button">⬇ 엑셀 양식 내려받기</button>
        <button class="btn sm ghost" id="gradeUp" type="button">⬆ 엑셀·CSV 올리기</button>
        <button class="btn sm ghost" id="gradeAdd" type="button">＋ 과목 직접 추가</button>
        ${rows.length ? '<button class="btn sm" id="gradeSave" type="button">수정 내용 저장</button>' : ''}
        ${rows.length ? '<button class="btn sm ghost" id="gradeClear" type="button">성적 전체 지우기</button>' : ''}
        <input type="file" id="gradeFile" accept=".xlsx,.xls,.csv" hidden>
      </div>`;

    let html = '';
    if (fail) {
      html += `<div class="sec-title">교과 성적을 읽지 못했습니다</div>
        <p class="note">세특 진단은 정상입니다. 성적만 못 읽었습니다.
          생기부에서 바로 읽으려면 한 줄이 <b>「학기 교과 과목 이수단위 원점수/과목평균(표준편차) 성취도(수강자수) 석차등급」</b> 모양이어야 합니다.<br>
          예) <code>1 국어 공통국어1 4 92/71.2(12.3) A(312) 2</code></p>`
        + (fail.length
          ? `<p class="note" style="margin-top:8px">붙여넣은 내용에서 <b>성적줄처럼 보이는 줄</b>입니다. 모양이 다르면 그대로 알려 주세요.</p>
             <pre style="white-space:pre-wrap;font-size:13px;line-height:1.7;padding:10px;border-radius:8px;background:rgba(127,127,127,.12);overflow:auto">${fail.map(esc).join('\n')}</pre>`
          : `<p class="note" style="margin-top:8px"><b>성적줄처럼 보이는 줄을 찾지 못했습니다.</b> 교과학습발달상황 표가 빠졌거나 스캔본일 수 있습니다.</p>`)
        + `<p class="note" style="margin-top:10px"><b>엑셀로 직접 넣으셔도 됩니다.</b>
             [엑셀 양식 내려받기] → 엑셀에서 성적을 채워 저장 → [엑셀·CSV 올리기].
             한두 과목이면 [과목 직접 추가]로 표에 바로 적는 게 빠릅니다.</p>`;
    }

    if (rows.length) {
      const sum = Record.summarizeGrades(rows);
      const n = v => (v == null ? '–' : v);
      const showSd = is2015() || rows.some(r => r.stdev != null && r.stdev !== '');   // 2022 개정에는 표준편차가 없다
      const cell = (r, k) => (k.startsWith('dist.') ? (r.dist || {})[k[5]] : r[k]);
      html += `<div class="sec-title"${fail ? ' style="margin-top:18px"' : ''}>교과 성적 <span class="note" style="text-transform:none">— 확인하고 고쳐 주세요</span></div>
        <p class="note">출처: ${esc(S.grades.source)} · ${esc(S.grades.at)} · ${rows.length}과목 ·
          전 과목 평균 등급 <b>${n(sum.overallRank)}</b> · 이수단위 합 <b>${sum.totalCredits}</b></p>
        <div style="overflow:auto;margin-top:10px">
        <table class="ach-table"><thead><tr>
          <th>학년</th><th>학기</th><th>교과</th><th>과목</th><th>단위</th><th>원점수</th><th>과목평균</th>${showSd ? '<th>표준편차</th>' : ''}<th>성취도</th>${Dist.LV.map(k => `<th>${k}%</th>`).join('')}<th>수강자수</th><th>등급</th><th></th>
        </tr></thead><tbody>`
        + rows.map((r, i) => `<tr data-gi="${i}">`
          + [['grade', 3], ['semester', 3], ['area', 6], ['subject', 11], ['credits', 3.5],
             ['rawScore', 4.5], ['mean', 4.5], ...(showSd ? [['stdev', 4.5]] : []), ['achievement', 3.5],
             ...Dist.LV.map(k => ['dist.' + k, 3.6]), ['takers', 4.5], ['rank', 3.5]]
            .map(([k, w]) => `<td><input class="gin" style="width:${w}em" data-gk="${k}" value="${esc(cell(r, k) == null ? '' : cell(r, k))}"></td>`).join('')
          + `<td><button class="btn ghost sm" type="button" data-gdel="${i}">삭제</button></td></tr>`).join('')
        + `</tbody></table></div>`
        + `<p class="note" style="margin-top:8px">교과별 요약: `
        + ['국어', '수학', '영어', '사회', '과학'].map(a => {
            const b = sum.byArea[a];
            return `${a} ${b.rank == null ? '–' : b.rank}등급/${b.credits}단위`;
          }).join(' · ')
        + (sum.spread != null ? ` · 교과 간 격차 <b>${sum.spread}등급</b>` : '') + '</p>'
        + `<div id="distPanel">${distPanel(rows)}</div>`;
    } else {
      html += `<p class="note" style="margin-top:10px">아직 입력된 성적이 없습니다.</p>`;
    }

    box.innerHTML = html + tools;

    /* --- 표 수정 --- */
    const toNum = v => { const t = String(v).trim(); return t === '' ? null : (isNaN(Number(t)) ? t : Number(t)); };
    $$('#gradeBox .gin').forEach(inp => {
      inp.onchange = () => {
        const i = Number(inp.closest('tr').dataset.gi), k = inp.dataset.gk;
        if (k.startsWith('dist.')) {
          const row = S.grades.rows[i];
          row.dist = Dist.clean(Object.assign({}, row.dist, { [k[5]]: toNum(inp.value.replace('%', '')) }));
          $('#distPanel').innerHTML = distPanel(S.grades.rows);
          return;
        }
        S.grades.rows[i][k] = ['area', 'subject', 'achievement'].includes(k) ? inp.value.trim() : toNum(inp.value);
        $('#distPanel').innerHTML = distPanel(S.grades.rows);
      };
    });
    $$('#gradeBox [data-gdel]').forEach(b => {
      b.onclick = () => { S.grades.rows.splice(Number(b.dataset.gdel), 1); persist('성적 수정', '행 삭제'); renderGrades(); };
    });

    /* --- 양식 내려받기 / 올리기 / 직접 추가 --- */
    $('#gradeTpl').onclick = async () => {
      try {
        await Record.downloadGradeTemplate(rows, rows.length ? '교과성적_확인용.xlsx' : '교과성적_양식.xlsx', curriculum());
        banner('info', '엑셀 양식을 내려받았습니다.',
          '머리글은 그대로 두고 값만 채운 뒤 [엑셀·CSV 올리기]로 올려 주세요. 한 줄이 한 과목입니다. 성취도별 분포비율은 A비율~E비율 칸에 적고, 자세한 방법은 [작성 안내] 시트에 있습니다.', { replaceKey: 'grades' });
      } catch (e) { banner('err', '엑셀 양식을 만들지 못했습니다', e.message); }
    };
    const fileIn = $('#gradeFile');
    $('#gradeUp').onclick = () => fileIn.click();
    fileIn.onchange = async () => {
      const f = fileIn.files[0]; if (!f) return;
      try {
        const got = await Record.readGradeFile(f);
        setGrades(got, `직접 입력 (${f.name})`);
        banner('info', `${got.length}과목을 읽었습니다.`, '아래 표에서 값을 확인하고 필요하면 바로 고치세요.', { replaceKey: 'grades' });
      } catch (e) { banner('err', '엑셀 파일을 읽지 못했습니다', e.message); }
      fileIn.value = '';
    };
    $('#gradeAdd').onclick = () => {
      const list = rows.slice();
      const last = list[list.length - 1];
      const r = EMPTY_ROW();
      if (last) { r.grade = last.grade; r.semester = last.semester; }
      list.push(r);
      setGrades(list, S.grades ? S.grades.source : '직접 입력');
      const inputs = $$('#gradeBox tbody tr:last-child .gin');
      if (inputs[3]) inputs[3].focus();
    };
    if ($('#gradeSave')) $('#gradeSave').onclick = () => {
      S.grades.at = Core.nowKST(); persist('성적 수정', `${S.grades.rows.length}과목`); renderGrades();
      banner('info', '교과 성적을 저장했습니다.', '상담 진단실에서 이 값을 그대로 가져갑니다.', { replaceKey: 'grades' });
    };
    if ($('#gradeClear')) $('#gradeClear').onclick = () => {
      if (!confirm('입력한 교과 성적을 모두 지울까요?')) return;
      S.grades = null; S.gradeFail = null;
      if (S.profile) S.profile.grades = null;
      persist('성적 삭제', ''); renderGrades();
    };
  }

  /* ---------- 교육과정 세대 비교 (2022 vs 2015) ----------
     한 학교에 편제가 두 벌인 경우가 있다(2022 개정 신입생 / 2015 개정 현 3학년).
     업로드한 학생부의 과목이 어느 쪽 편제와 맞는지 세어 보고, 다르면 알려 준다. */
  function trackSubjectSet(track) {
    const set = new Set();
    (track.phases || []).forEach(p => (p.options || []).forEach(o => set.add(normSub(o.subject))));
    const cp = S.school && S.school.creditPlan;
    const plan = (track.curriculum && track.curriculum !== '2022' && cp && cp.alt) ? cp.alt.byGrade
      : (cp && (((cp.byTrack || {})[track.trackId] || {}).byGrade || cp.byGrade));
    Object.values(plan || {}).forEach(arr => (arr || []).forEach(x => set.add(normSub(x.subject))));
    return set;
  }

  /* 학생부에 '적힌 그대로'의 과목명 — 세특 「과목」 + 교과 성적표의 과목명.
     진단이 학교 편제에 맞춰 보정한 이름을 쓰면 대조가 그 편제 쪽으로 기운다. */
  function recordSubjectNames() {
    const out = [];
    if (S.sections) out.push(...Record.sectionSubjects(S.sections));
    if (Record.rawSubjects) out.push(...Record.rawSubjects(rawText || ''));
    ((S.grades && S.grades.rows) || []).forEach(r => { if (r && r.subject) out.push(String(r.subject)); });
    return out;
  }

  function checkCurriculum() {
    const old = $('#currMatch'); if (old) old.remove();
    const tracks = (S.school && S.school.tracks) || [];
    if (tracks.length < 2 || !tracks.some(t => t.curriculum)) return;

    const raw = [...new Set(recordSubjectNames())].filter(Boolean);
    const sets = tracks.map(t => ({ track: t, set: trackSubjectSet(t) }));
    /* 어느 편제에도 없는 이름(동아리명 등)은 판단 근거에서 뺀다 */
    const subs = raw.filter(x => sets.some(s => s.set.has(normSub(x))));
    if (subs.length < 3) return;

    const scored = sets.map(s => {
      const names = subs.filter(x => s.set.has(normSub(x)));
      /* 양쪽 모두에 있는 과목(공통국어 등)은 구분에 도움이 안 되므로 따로 센다 */
      const only = names.filter(x => sets.every(o => o === s || !o.set.has(normSub(x))));
      return { track: s.track, hit: names.length, only: only.length, names, onlyNames: only };
    }).sort((a, b) => (b.only - a.only) || (b.hit - a.hit));

    const best = scored[0], cur = scored.find(x => x.track.trackId === (S.track && S.track.trackId));
    const host = $('#diagBox');
    if (!host) return;
    const box = el('div', { class: 'redesign', style: 'margin-top:16px' });
    const line = scored.map(x =>
      `<b>${esc(x.track.curriculum ? x.track.curriculum + ' 개정' : x.track.label)}</b> ${x.hit}과목(그 과정에만 있는 과목 ${x.only}개)`).join(' · ');
    const tie = scored.length > 1 && best.only === scored[1].only;
    const same = !cur || cur.track.trackId === best.track.trackId;
    box.innerHTML =
      `<h4>교육과정 편제 대조</h4>
       <p class="note">학생부에 적힌 과목 ${subs.length}개를 이 학교의 두 편제와 맞춰 봤습니다 — ${line}.</p>` +
      (tie
        ? `<p class="note">두 편제에 모두 있는 과목만 확인돼 어느 과정인지 가릴 수 없습니다.
             지금은 <b>${esc((cur || best).track.label)}</b> 기준으로 봅니다 — 아래 '개설 과정'에서 직접 고르셔도 됩니다.</p>`
        : same
          ? `<p class="note">지금 고른 <b>${esc((cur || best).track.label)}</b> 편제와 맞습니다.</p>`
          : `<p class="note" style="color:var(--accent)"><b>지금 고른 과정과 다릅니다.</b>
               현재 <b>${esc(cur.track.label)}</b>(그 과정에만 있는 과목 ${cur.only}개)보다
               <b>${esc(best.track.label)}</b>(${best.only}개)에 더 맞습니다.
               이 학생은 그쪽 교육과정일 가능성이 큽니다.</p>`) +
      (best.onlyNames.length
        ? `<p class="note">${esc(best.track.curriculum || '')} 과정에만 있는 과목: ${esc(best.onlyNames.slice(0, 12).join(', '))}${best.onlyNames.length > 12 ? ' 외' : ''}</p>`
        : '') +
      (best.names.length ? `<p class="note">편제에서 찾은 과목: ${esc(best.names.slice(0, 14).join(', '))}${best.names.length > 14 ? ' 외' : ''}</p>` : '');

    if (!same && !tie) {
      const btn = el('button', { class: 'btn sm', type: 'button', text: `${best.track.label}로 바꾸기`, style: 'margin-top:8px' });
      btn.onclick = () => {
        const t = (S.school.tracks || []).find(x => x.trackId === best.track.trackId);
        if (!t) return;
        S.track = t; if (S.profile) S.profile.trackId = t.trackId;
        renderTracks(t.trackId); renderCurriculum(); renderCreditPlan();
        if (S.major) rebuildSelectionForCareer(t.label);
        persist('과정 변경', t.label);
        banner('info', `${t.label} 편제로 바꿨습니다.`, '② 내 학교 화면의 편제표와 ⑤ 과목 설계가 이 과정 기준으로 다시 그려집니다.', { replaceKey: 'curr' });
        checkCurriculum();
      };
      box.appendChild(btn);
    }
    box.id = 'currMatch';
    host.appendChild(box);
  }

  /* ---------- 읽어 들인 기록 확인·수정 ----------
     순서: ① 붙여넣기·업로드 → ② 자동으로 칸 나누기 → ③ 화면에서 확인·수정
          → ④ 저장 → ⑤ 저장본으로 진단 → ⑥ 설계·리포트·진단실로 전달
     ★ 분석의 근거는 '사람이 저장한 내용'입니다. 자동 분리는 초안일 뿐입니다. */

  function knownSubjectSet() {
    const set = new Set();
    (S.track ? S.track.phases : []).forEach(p => (p.options || []).forEach(o => set.add(o.subject)));
    Object.keys((S.research && S.research.subjects) || {}).forEach(s => set.add(s));
    /* ★ 1학년 공통과목은 교육과정에 따라 이름이 다르다 — 고른 과정의 것만 넣는다 */
    (is2015() ? COMMON_2015 : COMMON_2022).forEach(x => set.add(x));
    ['확률과 통계', '미적분', '문학', '독서와 작문', '대수'].forEach(x => set.add(x));
    (S.school && S.school.creditPlan ? Object.values(S.school.creditPlan.byGrade || {}) : [])
      .forEach(arr => (arr || []).forEach(x => set.add(x.subject)));
    return [...set];
  }

  const blankRow = extra => Object.assign({ id: 'n' + Date.now() + Math.random().toString(36).slice(2, 5), text: '' }, extra);

  /* 원문 → 칸 (초안). 이미 저장된 칸이 있으면 덮어쓸지 묻는다 */
  function readRecordDraft(text, opts) {
    const sec = Record.parseRecord(text, knownSubjectSet());
    sec.at = nowKST();
    sec.source = (opts && opts.source) || '붙여넣기·파일';
    sec.saved = false;
    S.sections = sec;
    renderRecordEditor();
    return sec;
  }

  function sectionCounts(sec) {
    return `창체 ${(sec.activities || []).length}칸 · 세특 ${(sec.setuk || []).length}과목 · 행동특성 ${(sec.behavior || []).length}칸`
      + ((sec.reading || []).length ? ` · 독서 ${sec.reading.length}칸` : '')
      + ((sec.dropped || []).length ? ` · 제외한 줄 ${sec.dropped.length}` : '');
  }

  function renderRecordEditor() {
    const host = $('#recEdit');
    if (!host) return;
    const sec = S.sections;
    if (!sec) { host.hidden = true; host.innerHTML = ''; return; }
    host.hidden = false;
    host.innerHTML = '';

    host.appendChild(el('div', { class: 'sec-title', text: '읽어 들인 기록 확인·수정' }));
    host.appendChild(el('p', { class: 'note', html:
      `자동으로 나눈 <b>초안</b>입니다 — ${esc(sectionCounts(sec))}.
       잘못 들어간 칸은 여기서 고치세요. <b>[수정 내용 저장]</b>을 누르면 그때부터
       진단·설계·리포트·전문가 과정이 모두 <b>저장된 내용</b>을 근거로 합니다.
       <b id="recSaveState" style="color:${sec.saved ? 'var(--ok)' : 'var(--warn)'}">${sec.saved ? `저장됨 (${esc(sec.savedAt || '')})` : '아직 저장하지 않았습니다'}</b>` }));

    /* ① 창의적 체험활동 */
    const actBox = el('div', { class: 'redesign', style: 'margin-top:14px' });
    actBox.appendChild(el('h4', { text: '창의적 체험활동 (자율 · 동아리 · 봉사 · 진로)' }));
    const actWrap = el('div', { class: 'recrows' });
    (sec.activities || []).forEach(row => actWrap.appendChild(actRowEl(row)));
    actBox.appendChild(actWrap);
    const addAct = el('button', { class: 'btn sm ghost', type: 'button', text: '＋ 활동 칸 추가', style: 'margin-top:8px' });
    addAct.onclick = () => { sec.activities.push(blankRow({ area: '자율활동', grade: '' })); renderRecordEditor(); };
    actBox.appendChild(addAct);
    host.appendChild(actBox);

    /* ② 과목별 세부능력 및 특기사항 */
    const subBox = el('div', { class: 'redesign', style: 'margin-top:14px' });
    subBox.appendChild(el('h4', { text: '과목별 세부능력 및 특기사항' }));
    const blanks = (sec.setuk || []).filter(x => !x.subject).length;
    if (blanks) subBox.appendChild(el('p', { class: 'note', style: 'color:var(--warn)',
      text: `과목 이름을 가리지 못한 칸이 ${blanks}개 있습니다. 과목명을 채워 주세요 — 비워 두면 그 칸은 과목에 묶이지 않습니다.` }));
    const subWrap = el('div', { class: 'recrows' });
    (sec.setuk || []).forEach(row => subWrap.appendChild(setukRowEl(row)));
    subBox.appendChild(subWrap);
    const addSub = el('button', { class: 'btn sm ghost', type: 'button', text: '＋ 과목 칸 추가', style: 'margin-top:8px' });
    addSub.onclick = () => { sec.setuk.push(blankRow({ subject: '', grade: '', semester: '' })); renderRecordEditor(); };
    subBox.appendChild(addSub);
    host.appendChild(subBox);

    /* ③ 행동특성 및 종합의견 */
    const behBox = el('div', { class: 'redesign', style: 'margin-top:14px' });
    behBox.appendChild(el('h4', { text: '행동특성 및 종합의견' }));
    const behWrap = el('div', { class: 'recrows' });
    (sec.behavior || []).forEach(row => behWrap.appendChild(behRowEl(row)));
    behBox.appendChild(behWrap);
    const addBeh = el('button', { class: 'btn sm ghost', type: 'button', text: '＋ 칸 추가', style: 'margin-top:8px' });
    addBeh.onclick = () => { sec.behavior.push(blankRow({ grade: '' })); renderRecordEditor(); };
    behBox.appendChild(addBeh);
    host.appendChild(behBox);

    /* ④ 분석에 쓰지 않는 것 */
    if ((sec.reading || []).length || (sec.award || []).length || (sec.dropped || []).length) {
      const d = el('details', { style: 'margin-top:14px' });
      d.appendChild(el('summary', { class: 'note',
        text: `분석에 쓰지 않는 내용 보기 — 독서활동상황 ${(sec.reading || []).length}칸 · 수상경력 ${(sec.award || []).length}칸 · 표/머리글 등 제외한 줄 ${(sec.dropped || []).length}줄` }));
      const inner = el('div', { class: 'note', style: 'margin-top:8px;line-height:1.9' });
      inner.appendChild(el('div', { html: '<b>독서활동상황과 수상경력은 대입에 반영되지 않아 근거에서 뺍니다.</b> 활동 안에서 읽은 책은 창체·세특 칸에 적혀 있어야 읽힙니다.' }));
      (sec.reading || []).forEach(x => inner.appendChild(el('div', { text: `독서 ${x.grade ? x.grade + '학년 ' : ''}· ${x.text}` })));
      (sec.award || []).forEach(x => inner.appendChild(el('div', { text: `수상 · ${x.text}` })));
      (sec.dropped || []).forEach(x => inner.appendChild(el('div', { style: 'color:var(--muted)', text: `제외 · ${x}` })));
      d.appendChild(inner);
      host.appendChild(d);
    }

    /* ⑤ 단추 */
    const row = el('div', { class: 'btnrow', style: 'margin-top:14px' });
    const save = el('button', { class: 'btn sm', type: 'button', text: '💾 수정 내용 저장' });
    save.onclick = () => { saveSections(); };
    const saveRun = el('button', { class: 'btn sm', type: 'button', text: '저장하고 다시 진단 →' });
    saveRun.onclick = () => { if (saveSections({ quiet: true })) runDiagnosis(); };
    const reread = el('button', { class: 'btn sm ghost', type: 'button', text: '원문 다시 읽기' });
    reread.onclick = () => {
      if (!$('#recText').value.trim()) return banner('warn', '붙여넣기 칸이 비어 있습니다.', '원문이 있어야 다시 읽을 수 있습니다.');
      if (S.sections && S.sections.saved && !confirm('저장한 수정 내용이 지워지고 원문에서 다시 읽습니다. 계속할까요?')) return;
      readRecordDraft(Record.mask($('#recText').value));
      banner('info', '원문에서 다시 읽었습니다.', '확인 후 [수정 내용 저장]을 눌러 주세요.', { replaceKey: 'recread' });
    };
    const drop = el('button', { class: 'btn sm ghost', type: 'button', text: '읽은 내용 전체 지우기' });
    drop.onclick = () => {
      if (!confirm('읽어 들인 기록을 전부 지웁니다. 계속할까요?')) return;
      S.sections = null;
      if (S.profile && S.profile.record) { delete S.profile.record.sections; }
      renderRecordEditor();
      persist('기록 삭제', '읽어 들인 기록을 지웠습니다');
    };
    [save, saveRun, reread, drop].forEach(b => row.appendChild(b));
    host.appendChild(row);
  }

  function gradeSel(row, key, opts, width) {
    const s = el('select', { style: `width:${width || 72}px` });
    s.appendChild(el('option', { value: '', text: '–' }));
    opts.forEach(v => s.appendChild(el('option', { value: v, text: v })));
    s.value = row[key] || '';
    s.onchange = () => { row[key] = s.value; markDirty(); };
    return s;
  }
  function areaSel(row) {
    const s = el('select', { style: 'width:104px' });
    (Record.ACT_ORDER || ['자율활동', '동아리활동', '봉사활동', '진로활동']).forEach(v =>
      s.appendChild(el('option', { value: v, text: v })));
    s.value = row.area || '자율활동';
    s.onchange = () => { row.area = s.value; markDirty(); };
    return s;
  }
  function textArea(row) {
    const t = el('textarea', { rows: 3, style: 'width:100%' });
    t.value = row.text || '';
    t.oninput = () => { row.text = t.value; markDirty(); };
    return t;
  }
  function delBtn(list, row) {
    const b = el('button', { class: 'btn sm ghost', type: 'button', text: '삭제', style: 'white-space:nowrap' });
    b.onclick = () => { const i = list.indexOf(row); if (i >= 0) list.splice(i, 1); renderRecordEditor(); markDirty(); };
    return b;
  }
  function rowShell(head, body) {
    const w = el('div', { class: 'recrow' });
    const h = el('div', { class: 'recrow-h' });
    head.forEach(x => h.appendChild(x));
    w.appendChild(h); w.appendChild(body);
    return w;
  }
  const actRowEl = row => rowShell(
    [areaSel(row), gradeSel(row, 'grade', ['1', '2', '3']), el('span', { class: 'note', text: '학년' }), delBtn(S.sections.activities, row)],
    textArea(row));
  function setukRowEl(row) {
    const name = el('input', { type: 'text', placeholder: '과목명 (예: 공통국어1)', style: 'flex:1;min-width:140px' });
    name.value = row.subject || '';
    name.oninput = () => { row.subject = name.value; markDirty(); };
    return rowShell(
      [name, gradeSel(row, 'grade', ['1', '2', '3']), el('span', { class: 'note', text: '학년' }),
        gradeSel(row, 'semester', ['1', '2']), el('span', { class: 'note', text: '학기' }), delBtn(S.sections.setuk, row)],
      textArea(row));
  }
  const behRowEl = row => rowShell(
    [gradeSel(row, 'grade', ['1', '2', '3']), el('span', { class: 'note', text: '학년' }), delBtn(S.sections.behavior, row)],
    textArea(row));

  function markDirty() {
    if (S.sections) S.sections.saved = false;
    const b = $('#recSaveState');
    if (b) { b.textContent = '아직 저장하지 않았습니다 — [수정 내용 저장]을 눌러 주세요'; b.style.color = 'var(--warn)'; }
  }

  function saveSections(opts) {
    const sec = S.sections;
    if (!sec) return false;
    sec.activities = (sec.activities || []).filter(x => (x.text || '').trim());
    sec.setuk = (sec.setuk || []).filter(x => (x.text || '').trim());
    sec.behavior = (sec.behavior || []).filter(x => (x.text || '').trim());
    if (!sec.activities.length && !sec.setuk.length && !sec.behavior.length) {
      banner('warn', '저장할 내용이 없습니다.', '창의적 체험활동·세특·행동특성 중 하나는 있어야 합니다.');
      return false;
    }
    sec.saved = true; sec.savedAt = nowKST();
    S.profile.record = Object.assign(S.profile.record || {}, { consent: true, guardianConsent: true, sections: sec });
    persist('기록 저장', sectionCounts(sec));
    renderRecordEditor();
    if (!(opts && opts.quiet)) banner('info', '수정 내용을 저장했습니다.',
      '이제 진단·설계·리포트·전문가 과정이 모두 이 내용을 근거로 합니다.', { replaceKey: 'recsave' });
    return true;
  }

  const textStamp = t => String(t || '').length + '|' + String(t || '').slice(0, 60) + '|' + String(t || '').slice(-60);

  function analyze() {
    const text = Record.mask($('#recText').value || '');
    const n = text.trim().length;
    const haveSaved = !!(S.sections && (S.sections.activities || []).concat(S.sections.setuk || [], S.sections.behavior || []).length);

    if (!n && !haveSaved) {
      banner('warn', '붙여넣기 칸이 비어 있습니다.',
        '아래 칸에 생기부 내용을 붙여넣거나, 위에서 .txt·.pdf 파일을 올려 주세요. 파일을 올렸는데도 칸이 비어 있다면 그 파일에서 글자를 뽑지 못한 것이니(스캔본 등) 내용을 복사해 붙여넣어 주세요.');
      $('#recText').focus();
      return;
    }
    /* 원문이 비어 있어도 저장해 둔 기록이 있으면 그것으로 진단한다 */
    if (!n && haveSaved) { runDiagnosis(); return; }

    if (n < 50) {
      banner('warn', `분석할 내용이 너무 짧습니다. (현재 ${n}자 · 최소 50자)`,
        '세특·창체·독서 등 기록을 더 붙여넣어 주세요. 한 과목 세특만으로도 진단은 돌아가지만, 많을수록 정확합니다.');
      return;
    }
    if (text !== $('#recText').value) {
      $('#recText').value = text;   // 마스킹 결과를 화면에도 반영해 무엇이 지워졌는지 보이게 한다
      banner('info', '식별정보로 보이는 부분을 자동 마스킹했습니다.', '남아 있는 이름·학번이 있으면 직접 지운 뒤 다시 실행해 주세요.');
    }
    rawText = text;
    /* 세특 진단과 별개로, 교과학습발달상황 표에서 과목 성적을 읽어 둔다.
       전문가 과정 상담 진단실이 이 성적을 가져다 교과 경쟁력을 분석한다. */
    readGradesFrom(text);

    /* ★ 원문이 그대로면 사람이 고친 내용을 덮어쓰지 않는다 */
    const stamp = textStamp(text);
    if (haveSaved && S.sections.stamp === stamp) {
      saveSections({ quiet: true });
      runDiagnosis();
      banner('info', '저장된 기록으로 진단했습니다.', '원문에서 다시 읽으려면 아래 [원문 다시 읽기]를 누르세요.', { replaceKey: 'recsave' });
      return;
    }
    if (haveSaved && S.sections.saved && !confirm('원문이 바뀌었습니다. 다시 읽으면 저장한 수정 내용이 사라집니다. 계속할까요?')) {
      runDiagnosis();
      return;
    }
    const sec = readRecordDraft(text);
    sec.stamp = stamp;
    saveSections({ quiet: true });
    runDiagnosis();
    banner('info', '기록을 칸으로 나눠 읽었습니다.',
      '아래 [읽어 들인 기록 확인·수정]에서 잘못 들어간 칸을 고친 뒤 [저장하고 다시 진단]을 눌러 주세요.', { replaceKey: 'recread' });
  }

  /* 학교 편제(선택과목 + 학점배당표)에 있는 과목이면 그 '정확한 표기'를 돌려준다 */
  function schoolSubjectName(name) {
    const n = normSub(name);
    /* ★ 2015 과목명으로 적힌 학생부를 2022 편제와 맞출 때도 찾아야 한다 —
       대응표를 양쪽으로 본다 (수학Ⅰ ↔ 대수, 국어 ↔ 공통국어1 …) */
    const mine = subKeys(name);
    const same = x => subKeys(x).some(k => mine.includes(k));
    let hit = null;
    ((S.school && S.school.tracks) || []).forEach(t => (t.phases || []).forEach(p =>
      (p.options || []).forEach(o => { if (!hit && same(o.subject)) hit = o.subject; })));
    if (!hit && S.school && S.school.creditPlan) {
      Object.values(S.school.creditPlan.byGrade || {}).flat()
        .forEach(x => { if (!hit && same(x.subject)) hit = x.subject; });
      const alt = S.school.creditPlan.alt;
      if (!hit && alt) Object.values(alt.byGrade || {}).flat()
        .forEach(x => { if (!hit && same(x.subject)) hit = x.subject; });
    }
    if (!hit) ((S.school && S.school.professionalSubjects) || [])
      .forEach(x => { if (!hit && same(x.name)) hit = x.name; });
    return hit;
  }

  /* ★ 학생부에 적힌 과목은 '학생이 실제로 이수한 과목'이다.
     학교 편제에 있으면 이수 과목으로 체크하고, 편제에 없으면
     공동교육과정·온라인학교·전문교과로 들은 것으로 보아 직접 추가 과목에 넣는다.
     그러지 않으면 고급 생명과학처럼 학교 밖에서 이수한 과목이 설계에서 통째로 사라진다. */
  function applyRecordSubjects(opts) {
    const sec = S.sections;
    if (!sec || !S.school) return { added: [], taken: [] };
    const names = [...new Set(Record.sectionSubjects(sec))].filter(Boolean);
    const added = [], taken = [];
    names.forEach(raw => {
      const name = String(raw).trim();
      if (!name || name.length > 24) return;
      const real = schoolSubjectName(name);
      if (real) {
        if (!S.selected.has(real) && !S.taken.has(real)) { S.taken.add(real); taken.push(real); }
      } else if (!S.manual.some(x => normSub(x) === normSub(name))
              && !S.fromRecord.some(x => normSub(x) === normSub(name))) {
        /* ★ 공동교육과정이라고 단정하지 않는다. 학교 편제에 없을 뿐,
           2015 개정 시절 과목이거나 편제표에 안 적힌 과목일 수 있다.
           직접 입력한 과목(S.manual)과 구분해 '학생부 확인'으로 표시한다. */
        S.fromRecord.push(name); S.selected.add(name); added.push(name);
      }
    });
    sec.applied = true;
    if (added.length || taken.length) {
      if (S.track) renderBuilder();
      persist('학생부 이수 과목 반영', [taken.length ? `편제 과목 ${taken.length}개 이수 표시` : '', added.length ? `학교 밖 이수 ${added.length}개 추가` : ''].filter(Boolean).join(' · '));
      if (!(opts && opts.quiet)) banner('info', '학생부에 적힌 과목을 설계에 반영했습니다.',
        (taken.length ? `편제에서 찾아 이수 표시: ${taken.slice(0, 6).join(', ')}${taken.length > 6 ? ' 외' : ''}. ` : '') +
        (added.length ? `편제에서 찾지 못해 '학생부 확인 과목'으로 넣었습니다: ${added.slice(0, 6).join(', ')}${added.length > 6 ? ' 외' : ''}. 아니면 ⑤ 설계에서 지우세요.` : ''),
        { replaceKey: 'recsub' });
    }
    return { added, taken };
  }

  /* 저장된 칸으로 진단한다 — 분석의 근거는 언제나 '사람이 확인한 내용' */
  function runDiagnosis() {
    const sec = S.sections;
    if (!sec) return;
    const known = new Set(knownSubjectSet());
    Record.sectionSubjects(sec).forEach(x => known.add(x));

    const parsed = Record.sectionsToParsed(sec);
    const diag = Record.diagnose(parsed, {
      school: S.school, track: S.track, major: S.major, program: S.program,
      taken: [...S.taken], chosen: [...S.selected],
      entryGrade: S.profile.entryGrade, research: S.research,
      knownSubjects: [...known],
    });
    S.diagnosis = diag;
    S.profile.record = Object.assign(S.profile.record || {}, {
      consent: true, guardianConsent: true,
      rawStored: !!$('#keepRaw').checked,
      raw: $('#keepRaw').checked ? (rawText || Record.sectionsToText(sec)) : null,
      sections: sec,
      summary: { chars: diag.counts.chars, sections: diag.counts.sections, subjects: diag.counts.subjects },
      diagnosis: diag, at: nowKST(),
    });
    persist('생기부 진단', `영역 ${diag.counts.sections.length}개 · 과목 ${diag.counts.subjects.length}개 인식 · 보완점 ${(diag.gaps || []).length}건`);
    renderDiagnosis();
    checkCurriculum();
    applyRecordSubjects();
    renderUniv();                 // 이수 과목이 반영된 뒤에 대조한다
    renderGapBanners();
    if (S.track) renderBuilder();
  }

  function renderDiagnosis() {
    const box = $('#diagBox'); box.hidden = false; box.innerHTML = '';
    const d = S.diagnosis;
    if (!d) return;

    box.appendChild(el('div', { class: 'sec-title', text: '읽어 들인 내용' }));
    const kv = el('div', { class: 'kv' });
    kv.appendChild(el('span', { text: `${d.counts.chars.toLocaleString()}자` }));
    (d.counts.sections.length ? d.counts.sections : ['영역 구분 없음']).forEach(s => kv.appendChild(el('span', { text: s })));
    box.appendChild(kv);
    if (d.counts.subjects.length) {
      const kv2 = el('div', { class: 'kv' });
      d.counts.subjects.forEach(s => kv2.appendChild(el('span', { text: '📘 ' + s })));
      box.appendChild(kv2);
    } else {
      box.appendChild(el('p', { class: 'note', style: 'margin-top:8px', text: '과목별 세특을 구분하지 못했습니다. 「과목명」 형태로 줄을 시작하면 더 정확히 읽습니다.' }));
    }

    if ((d.gaps || []).length) {
      box.appendChild(el('div', { class: 'sec-title', style: 'margin-top:20px', text: '이후 설계에 반영될 보완점' }));
      const gb = el('div', { class: 'gapbanner' });
      gb.appendChild(el('div', { html: '<b>아래 보완점이 ④ 계열·⑤ 과목 설계에 자동 반영됩니다.</b>' }));
      d.gaps.forEach(g => {
        gb.appendChild(el('div', { class: 'evd gap', style: 'margin-top:8px', html:
          `<b>${esc(g.label)}</b> — ${esc(g.why)}<span class="q">보완 방향: ${esc(g.hint)}</span>` }));
      });
      box.appendChild(gb);
    }

    box.appendChild(el('div', { class: 'sec-title', style: 'margin-top:20px', text: '입학사정관 관점 3축 진단' }));
    const grid = el('div', { class: 'diag' });
    d.axes.forEach(a => {
      const c = el('div', { class: 'diag-card' });
      const label = a.level === 'hi' ? '강점' : a.level === 'mid' ? '보통' : '보완 필요';
      c.appendChild(el('h4', { html: `<span>${esc(a.key)}</span><span class="score ${a.level}">${label}</span>` }));
      c.appendChild(el('p', { class: 'note', text: a.sub }));
      a.ev.forEach(e => {
        const n = el('div', { class: 'evd' });
        n.appendChild(el('div', { html: '<b>기록에서 확인됨</b> — ' + esc(e.text) }));
        if (e.quote) n.appendChild(el('span', { class: 'q', text: '“' + e.quote + '”' }));
        c.appendChild(n);
      });
      a.gap.forEach(g => c.appendChild(el('div', { class: 'evd gap', html: '<b>기록에 없어 보완 필요</b> — ' + esc(g.text) })));
      grid.appendChild(c);
    });
    box.appendChild(grid);

    box.appendChild(el('div', { class: 'sec-title', style: 'margin-top:20px', text: '학교 편제에 비춘 해석' }));
    d.context.forEach(c => box.appendChild(el('div', { class: 'evd' + (c.kind === 'gap' ? ' gap' : ''), text: c.text })));

    box.appendChild(el('div', { class: 'sec-title', style: 'margin-top:20px', text: '기록을 한 단계 심화한 탐구 제안' }));
    if (!d.deepen.length) {
      box.appendChild(el('p', { class: 'note', text: '과목별 기록을 인식하지 못해 심화 제안을 생성하지 않았습니다. 없는 활동을 만들어 제안하지 않습니다.' }));
    }
    d.deepen.forEach(x => {
      const c = el('div', { class: 'diag-card', style: 'margin-top:10px' });
      c.appendChild(el('h4', { html: `<span>${esc(x.subject)}</span>` }));
      c.appendChild(el('div', { class: 'evd', html: '<b>기록에서 확인된 활동</b><span class="q">“' + esc(x.evidence) + '”</span>' }));
      c.appendChild(el('p', { class: 'note', text: x.note }));
      (x.topics || []).forEach(t => c.appendChild(el('div', { class: 'topic', text: t })));
      if (x.topics && x.topics.length) {
        const b = el('button', { class: 'btn ghost sm', type: 'button', text: '탐구 설계·도서·논문 보기', style: 'margin-top:10px' });
        b.onclick = () => openResearch(x.subject);
        c.appendChild(b);
      }
      box.appendChild(c);
    });

    box.appendChild(el('p', { class: 'disc', style: 'margin-top:16px',
      text: '이 진단은 붙여넣은 기록에 실제로 존재하는 표현만을 근거로 합니다. 합격 가능성이나 대학별 당락은 판단하지 않습니다.' }));
  }

  /* ---------- 대학별 서류평가 기준 대조 (계산은 univ.js, 자료는 data/univ-docs.json) ---------- */
  /* 희망 진로의 핵심 과목 가운데 '이미 들을 기회가 지나간' 과목만 이수 여부를 따진다.
     앞으로 들을 수 있거나 학교에 없는 과목은 학생의 부족함이 아니다 */
  function univCourse(rows) {
    const c = { need: [], done: [], planned: [], later: [], notOffered: [], grade: 0 };
    ((S.sections && S.sections.setuk) || []).concat(rows).forEach(r => { c.grade = Math.max(c.grade, Number(r.grade) || 0); });
    const core = S.program ? (S.program.coreSubjects || []) : wantedSubjects();
    const took = keySet(recordSubjectNames().concat([...S.taken])), plan = keySet([...S.selected]);
    const byGrade = {};
    ((S.track && S.track.phases) || []).forEach(p => (p.options || []).forEach(o =>
      subKeys(o.subject).forEach(k => (byGrade[k] = byGrade[k] || []).push(p.grade || 3))));
    core.forEach(n => {
      const at = [].concat(...subKeys(n).map(k => byGrade[k] || []));
      if (hasSub(took, n)) { c.done.push(n); c.need.push(n); }
      else if (hasSub(plan, n)) c.planned.push(n);
      else if (!at.length) c.notOffered.push(n);
      else if (at.some(g => g > c.grade) || !c.grade) c.later.push(n);
      else c.need.push(n);
    });
    return c;
  }
  /* 고급·심화 과목: 들은 것, 들을 것, 아직 들을 수 있는 것, 기회가 지나간 것 */
  function univAdvanced(rows, grade) {
    if (!Advanced.data) return null;
    const key = n => { const s = Advanced.find(n); return Advanced.norm(s ? s.name : n); };
    const done = new Map();
    Record.sectionSubjects(S.sections).concat(rows.map(r => r.subject), [...S.taken]).forEach(n => {
      const tier = n && Advanced.tierOf(n); if (tier && !done.has(Advanced.norm(n))) done.set(Advanced.norm(n), { name: n, tier, achievement: '',
        text: ((S.sections && S.sections.setuk) || []).filter(x => Advanced.norm(x.subject) === Advanced.norm(n)).map(x => x.text).join(' ') });
    });
    rows.forEach(r => { const d = done.get(Advanced.norm(r.subject)); if (d && r.achievement) d.achievement = r.achievement; });
    const had = new Set([...done.values()].map(d => key(d.name)));
    const planned = [...S.selected].filter(n => Advanced.tierOf(n) && !had.has(key(n))), plan = new Set(planned.map(key));
    /* 권할 과목은 진로에 맞는 것만. 진로를 고르기 전에는 이수한 과목만 읽는다 */
    const want = new Set(ctx() ? Advanced.recommend(S.program && S.program.programId, S.major && S.major.majorId).map(s => Advanced.norm(s.name)) : []);
    const open = [], missed = [], seen = new Set();
    advancedInSchool().filter(s => s.from === 'plan' && want.has(key(s.name))).forEach(s => {
      const k = key(s.name); if (had.has(k) || plan.has(k) || seen.has(k)) return; seen.add(k);
      const last = Math.max(0, ...((S.track && S.track.phases) || []).filter(p => (p.options || []).some(o => key(o.subject) === k)).map(p => Number(p.grade) || 3), Number(s.grade) || 0);
      (last > grade || !grade ? open : missed).push(s.name);
    });
    /* 학교 편제에 없으면 공동교육과정으로 들을 수 있다 (2022 개정 과목 기준, 3학년 기록이 있으면 권하지 않는다) */
    if (!is2015() && grade < 3) Advanced.recommend(S.program && S.program.programId, S.major && S.major.majorId).forEach(s => {
      const k = Advanced.norm(s.name);
      if (want.has(k) && !had.has(k) && !plan.has(k) && !seen.has(k)) open.push(`${s.name}(${noG3() ? '학교 개설 확인, 없으면 ' : ''}공동교육과정)`);
    });
    return { done: [...done.values()], planned, open, missed };
  }
  const GENERIC_KW = /^(사회|문화|국제|정보|과학|수학|국어|영어|자료|도시|언어|기술|시장|기업)$/;
  function univResult() {
    if (!UnivDocs.data || !S.sections) return null;
    const c = ctx(), rows = (S.grades && S.grades.rows) || [], focus = (c && c.focusAreas) || [];
    const areaKey = a => (/한국사|역사/.test(String(a || '')) ? '사회' : String(a || ''));
    const kws = c ? [...new Set([].concat(c.diagnosisKeywords || [], c.recommendKeywords || [], (S.major && S.major.diagnosisKeywords) || [],
      S.program ? [S.program.name.replace(/(공학과|학과|과)$/, '')] : []))].filter(k => !GENERIC_KW.test(k)) : [];
    const course = univCourse(rows);
    const sig = UnivDocs.signals({ sections: S.sections, rows, curr: is2015() ? '2015' : '2022', target: !!c,
      isMajor: (s, a) => !!recLevel(s) || focus.includes(areaKey(a)), course, adv: univAdvanced(rows, course.grade), keywords: kws });
    return { sig, list: UnivDocs.evaluate(UnivDocs.data, sig) };
  }
  const univTargets = () => (S.profile && S.profile.targetUnivs) || [];
  const uTone = v => ({ good: 'good', mid: 'same', fix: 'bad', open: 'more', hold: 'more' }[v]);
  const lvTag = l => (l == null ? '<span class="vb">자료 없음</span>' : `<span class="vb ${['bad', 'same', 'good'][l]}">${UnivDocs.LEVEL[l]}</span>`);
  const sTag = s => (s.plus && s.level === 1 ? '<span class="vb good">가산</span>' : lvTag(s.level));
  const univOf = id => UnivDocs.data.universities.find(u => u.univId === id);
  function univSummary(r) {
    const nm = l => l.slice(0, 3).map(s => s.label).join(', ');
    const w = r.disclosed && r.verdict !== 'hold' ? `강점인 요소의 비율 합 ${r.strong}%, 보완할 요소의 비율 합 ${r.weak}%. ` : '';
    return w + (r.pros.length ? `앞세울 항목: ${nm(r.pros)}. ` : '') + (r.cons.length ? `먼저 보완할 항목: ${nm(r.cons)}.` : '');
  }
  function univSumTable(list, cls) {
    return `<table class="${cls} uniT"><thead><tr><th>대학 · 전형</th><th>읽히는 방향</th><th>평가요소별 (비율)</th><th>이유</th></tr></thead><tbody>`
      + list.map(r => `<tr><th>${esc(r.univ)}<br><span class="note">${esc(r.track)}</span></th><td class="num"><span class="vb ${uTone(r.verdict)}">${UnivDocs.VERDICT[r.verdict]}</span></td>`
        + `<td>${r.axes.map(a => `<div class="uax">${lvTag(a.level)} ${esc(a.name)}${a.weight == null ? '' : ` <b>${a.weight}%</b>`}</div>`).join('')}</td>`
        + `<td>${esc(univSummary(r))}</td></tr>`).join('') + '</tbody></table>';
  }
  function univDetail(u, list) {
    const link = (x, y) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title)}</a>${x.page ? ' ' + esc(x.page) : ''}${y || ''}`;
    let h = '';
    list.filter(r => r.univId === u.univId).forEach(r => {
      h += `<p class="axlabel"><b>${esc(u.name)} ${esc(r.track)}</b> <span class="vb ${uTone(r.verdict)}">${UnivDocs.VERDICT[r.verdict]}</span></p>`
        + (r.note ? `<p class="note">${esc(r.note)}</p>` : '')
        + (r.noRank ? '<p class="note">이 전형은 석차등급을 보지 않아 성취도만으로 읽었습니다.</p>' : '')
        + '<table class="ach-table distT uniD"><thead><tr><th>대학이 보는 항목</th><th>내 학생부</th></tr></thead><tbody>'
        + r.axes.map(a => `<tr><th colspan="2">${esc(a.name)}${a.weight == null ? '' : ` ${a.weight}%`} ${lvTag(a.level)}</th></tr>` + a.items.map(i => '<tr>'
          + `<td>${i.key ? '◎ ' : ''}${esc(i.name)}${i.weight == null ? '' : ` <b>${i.weight}%</b>`}</td>`
          + `<td>${i.signals.length ? i.signals.map(s => `<div class="uax">${sTag(s)} ${esc(s.label)}: ${esc(s.why)}</div>`).join('') : '<span class="note">글만으로 읽기 어려워 상담에서 직접 확인해야 합니다.</span>'}</td></tr>`).join('')).join('')
        + '</tbody></table>';
      if (r.cons.length) h += '<ul class="note">' + r.cons.slice(0, 3).map(s => `<li><b>${esc(s.label)}</b> ${esc(s.next)}</li>`).join('') + '</ul>';
    });
    return h + `<p class="note"><b>2028학년도</b> ${esc(u.plan2028.text)}</p>` + (u.note ? `<p class="note">${esc(u.note)}</p>` : '')
      + `<p class="note">출처: ${link(u.rubric)}${u.rubric.extra ? ', ' + link(u.rubric.extra) : ''} / ${link(u.plan2028)}</p>`;
  }
  const univBasis = '강점·보통·보완을 가르는 선은 대학 기준이 아니라 이 대시보드가 상담용으로 추정한 것입니다. ‘유리’는 강점인 요소의 비율 합이 50% 이상이고 보완할 요소보다 30%p 이상 클 때(학업성취도가 ‘보완’이면 제외), ‘보완 먼저’는 보완할 요소의 비율 합이 40% 이상이고 강점보다 클 때입니다. 비율을 공개하지 않는 대학은 나누지 않습니다. 글은 관련 표현이 몇 칸에 나오는지로 읽으므로, 내용의 깊이는 근거 문장을 보고 직접 판단해 주세요. 고급·심화 과목은 서울대와 성균관대에서만 따로 읽으며, 이수하면 평가요소에 가산합니다. 그 과목의 세특에 이전 탐구를 깊게 이은 서술이 있으면 강점으로 올리고, 성취도가 C 이하이거나 전 교과 성취가 낮으면 더하지 않고 보통으로 둡니다.';

  function renderUniv() {
    const box = $('#univBox'); if (!box) return;
    const R = S.diagnosis ? univResult() : null;
    box.hidden = !R; if (!R) { box.innerHTML = ''; return; }
    const { sig, list } = R, U = UnivDocs.data, miss = [];
    if (sig.map.ach.level == null) miss.push('교과 성적을 넣어야 유리·보통·보완 먼저를 나눌 수 있습니다. 위의 성적 표나 엑셀 양식을 채워 주세요.');
    if (!ctx()) miss.push('④에서 희망 계열·학과를 고르고 돌아오면 전공 관련 항목까지 읽습니다.');
    if (sig.thin) miss.push(`읽은 기록이 ${sig.cells}칸뿐이라 결과가 거칠 수 있습니다. 학생부 전체를 넣으면 더 정확합니다.`);
    let h = `<div class="sec-title">대학별 서류평가 기준 대조${ctx() ? ` <span style="text-transform:none;font-weight:600">${esc(ctxName())} 기준</span>` : ''}</div>`
      + `<p class="note">${esc(U.about)}</p><p class="note">${esc(U.yearNote)}</p>`
      + (miss.length ? `<div class="banner warn" style="margin:10px 0"><div>${miss.map(esc).join('<br>')}</div></div>` : '')
      + `<div style="overflow:auto">${univSumTable(list, 'ach-table distT')}</div><p class="note" style="margin-top:8px">${esc(univBasis)}</p>`
      + '<details class="udet"><summary>내 학생부에서 읽은 항목과 근거 문장</summary>'
      + UnivDocs.SIGNALS.map(k => sig.map[k]).map(s => `<div class="evd${s.level === 0 ? ' gap' : ''}">${sTag(s)} <b>${esc(s.label)}</b> ${esc(s.why)}${s.more ? `<br>${esc(s.more)}` : ''}${s.quote ? `<span class="q">“${esc(s.quote.text)}” (${esc(s.quote.where)})</span>` : ''}</div>`).join('') + '</details>'
      + '<div class="sec-title" style="margin-top:20px">목표 대학 자세히 보기</div><p class="note">누른 대학은 항목별 해석이 펼쳐지고 리포트에도 실립니다.</p><div class="upick"></div><div class="uout"></div>';
    box.innerHTML = h;
    const pick = box.querySelector('.upick'), out = box.querySelector('.uout');
    const draw = () => {
      const t = univTargets();
      pick.querySelectorAll('button').forEach(b => { const on = t.includes(b.dataset.u); b.classList.toggle('ghost', !on); b.setAttribute('aria-pressed', on); });
      out.innerHTML = U.universities.filter(u => t.includes(u.univId)).map(u => `<div class="diag-card" style="margin-top:10px;overflow:auto">${univDetail(u, list)}</div>`).join('');
    };
    U.universities.forEach(u => {
      const b = el('button', { class: 'btn sm ghost', type: 'button', 'data-u': u.univId, text: u.name });
      b.onclick = () => { const t = univTargets(); S.profile.targetUnivs = t.includes(u.univId) ? t.filter(x => x !== u.univId) : t.concat(u.univId); persist('목표 대학', S.profile.targetUnivs.map(i => univOf(i).name).join(', ')); draw(); };
      pick.appendChild(b);
    });
    draw();
  }

  function univReport(r) {
    const R = univResult(); if (!R) return;
    r.appendChild(el('h3', { text: '대학별 서류평가 기준 대조' }));
    r.appendChild(el('p', { class: 'note', text: UnivDocs.data.about + ' ' + UnivDocs.data.yearNote }));
    r.appendChild(el('div', { html: univSumTable(R.list, 'distT') }).firstChild);
    r.appendChild(el('p', { class: 'note', text: univBasis }));
    UnivDocs.data.universities.filter(u => univTargets().includes(u.univId)).forEach(u => {
      const d = el('div', { html: univDetail(u, R.list) });
      while (d.firstChild) r.appendChild(d.firstChild);
    });
  }

  /* ===========================================================
     STEP 6 · 리포트
     =========================================================== */
  const SNU_IN_REPORT = false;
  function renderReport() {
    const r = $('#report'); r.innerHTML = '';
    const p = S.profile || {};
    const school = S.school, major = S.major, d = S.diagnosis;

    /* 표지 — 화면에는 안 보이고, PDF로 저장하거나 인쇄할 때만 첫 장이 된다 */
    const front = el('div', { class: 'front' });
    front.innerHTML = '<div class="front-frame"><div class="front-title">고교 진로 설계 리포트</div><table class="front-id"><tbody>'
      + `<tr><td>학교</td><td>${esc(school ? school.name : '')}</td></tr>`
      + `<tr><td>성명</td><td class="nm">${esc(p.studentName || p.studentKey || '')}</td></tr></tbody></table></div>`;
    r.appendChild(front);
    /* 표지 뒷면 — 양면 인쇄에서 본문이 새 장에서 시작하도록 비워 둔다 (PDF 저장은 pdfsave.js가 빈 쪽을 넣는다) */
    r.appendChild(el('div', { class: 'front-blank' }));

    const cover = el('div', { class: 'cover' });
    cover.appendChild(el('h1', { text: '고교 진로 설계 리포트' }));
    cover.appendChild(el('div', { class: 'meta', html:
      `${esc(school ? school.name : '학교 미선택')} · ${esc(major ? major.name : '계열 미선택')}<br>` +
      `${p.entryGrade ? p.entryGrade + '학년 진입' : ''} · 작성일 ${todayKST()} · 학생 <span class="idchip">${esc(p.studentName || p.studentKey || '-')}</span>` }));
    r.appendChild(cover);

    /* 1. 학교 편제 요약 */
    r.appendChild(el('h2', { text: '1. 학교 교과 편제 요약' }));
    if (!school) r.appendChild(el('p', { text: '학교가 선택되지 않았습니다.' }));
    else {
      r.appendChild(el('p', { html: `<b>${esc(school.name)}</b> (${esc(school.schoolType || '유형 미기재')}) · 과정: ${esc(S.track ? S.track.label : '-')}<br><span class="note">출처: ${esc(school.source || '미기재')}</span>` }));
      const t = el('table');
      t.innerHTML = '<thead><tr><th>구간</th><th>선택 규칙</th><th>개설 과목 수</th><th>진로+융합선택 수</th></tr></thead>';
      const tb = el('tbody');
      ((S.track && S.track.phases) || []).forEach(ph => {
        const adv = (ph.options || []).filter(o => /진로|융합/.test(o.category)).length;
        const tr = el('tr');
        [ph.label, (pickRule(ph) || '-') + (ph.totalCredits ? ` / ${ph.totalCredits}학점` : ''), String((ph.options || []).length), String(adv)]
          .forEach(v => tr.appendChild(el('td', { text: v })));
        tb.appendChild(tr);
      });
      t.appendChild(tb); r.appendChild(t);
      const pro = proList(school, S.track);
      r.appendChild(el('p', { html: '전문교과·심화과목: ' + (pro.length ? esc(pro.map(x => x.name).join(', ')) : '<span class="badge none">데이터 미입력</span>') }));
    }

    /* 2. 참조 바스켓 비교 */
    r.appendChild(el('h2', { text: '2. 참조 바스켓 비교 (서울대 수시 다수 배출 참조군)' }));
    const rg = S.refGroups, mt = school && school.metrics;
    if (!rg || !mt) r.appendChild(el('p', { html: '비교 데이터가 <span class="badge none">미입력</span>입니다. 없는 값은 만들어 넣지 않습니다.' }));
    else {
      const il = rg.groups.find(g => g.schoolType === '일반고') || rg.groups[0];
      const ja = rg.groups.find(g => g.schoolType === '자사고') || rg.groups[rg.groups.length - 1];
      /* 숫자만 늘어놓으면 '얼마나' 차이 나는지가 안 보인다 — 차이를 부호와 함께 같이 적는다 */
      const num = v => (v == null ? null : Number(v));
      const f1 = v => (v == null ? '—' : (Math.round(v * 10) / 10).toFixed(1));
      const diffCell = (mine, base) => {
        const a = num(mine), b = num(base);
        const td = el('td', { class: 'num' });
        if (a == null || b == null) { td.textContent = '—'; return td; }
        const d = Math.round((a - b) * 10) / 10;
        td.className = 'num ' + (d > 0 ? 'up' : d < 0 ? 'down' : 'flat');
        td.textContent = (d > 0 ? '+' : '') + d.toFixed(1);
        return td;
      };
      const verdict = (mine, base, tol) => {
        const a = num(mine), b = num(base);
        const td = el('td', { class: 'num' });
        if (a == null || b == null) { td.textContent = '—'; return td; }
        const d = a - b, t = tol == null ? 1 : tol;
        const cls = Math.abs(d) <= t ? 'same' : (d > 0 ? 'good' : 'bad');
        td.innerHTML = `<span class="vb ${cls}">${cls === 'same' ? '비슷' : cls === 'good' ? '유리' : '불리'}</span>`;
        return td;
      };
      const t = el('table');
      t.innerHTML = '<thead><tr><th>교과</th><th class="num">내 학교</th><th class="num">일반고 평균</th>'
        + '<th class="num">일반고 대비</th><th class="num">자사고 평균</th><th class="num">자사고 대비</th>'
        + '<th class="num">판정<br><span style="font-weight:400;font-size:10px">(일반고 기준)</span></th></tr></thead>';
      const tb = el('tbody');
      const addRow = (label, mine, ilv, jav, cls, tol) => {
        const tr = el('tr'); if (cls) tr.className = cls;
        tr.appendChild(el('th', { text: label }));
        [mine, ilv].forEach(v => tr.appendChild(el('td', { class: 'num', text: v == null ? '—' : f1(v) })));
        tr.appendChild(diffCell(mine, ilv));
        tr.appendChild(el('td', { class: 'num', text: jav == null ? '—' : f1(jav) }));
        tr.appendChild(diffCell(mine, jav));
        tr.appendChild(verdict(mine, ilv, tol));
        tb.appendChild(tr);
      };
      (rg.coreAreas || []).forEach(k => {
        const my = (mt.byArea || {})[k] || {}, i = (il.byArea || {})[k] || {}, j = (ja.byArea || {})[k] || {};
        addRow(k, my.avg, i.avg, j.avg, null, 1);
      });
      addRow('핵심 5교과 종합', mt.coreAvg, il.coreAvg, ja.coreAvg, 'sum', 1);
      if (mt.elective23Basis === '1학기') {
        /* 1학기 과목만 센 값은 1년 치 참조군과 비교하지 않는다 */
        const tr = el('tr', { class: 'year' });
        tr.appendChild(el('th', { text: '2·3학년 운영 과목 수' }));
        [mt.elective23, il.elective23, null, ja.elective23, null].forEach(v => tr.appendChild(el('td', { class: 'num', text: v == null ? '—' : f1(v) })));
        tr.appendChild(el('td', { class: 'num', text: '1학기만' }));
        tb.appendChild(tr);
      } else addRow('2·3학년 운영 과목 수', mt.elective23, il.elective23, ja.elective23, 'year', 3);
      t.appendChild(tb); r.appendChild(t);
      r.appendChild(el('p', { class: 'note', html:
        `일반고 참조군: ${esc(il.members.join(', '))} · 자사고 참조군: ${esc(ja.members.join(', '))}<br>` +
        `모두 <b>학교 평균</b>이며 개인 성적이 아닙니다. 출처: ${esc(il.source || '학교알리미')}` }));
      const selfGroups = [il, ja].filter(g => (g.members || []).some(mm => sameSchool(mm, school.name)));
      if (selfGroups.length) r.appendChild(el('p', { html:
        `<b>참고 —</b> ${esc(school.name)}은(는) ${esc(selfGroups.map(g => g.label).join('·'))}의 구성 학교입니다. ` +
        `해당 열의 평균에는 내 학교 값이 포함되어 있으므로, 상대 위치는 다른 유형 참조군 열을 기준으로 읽어 주세요.` }));
      r.appendChild(cmpCommentBox(mt, il, ja, proList(school, S.track)));
    }

    /* 3. 계열 방향 */
    r.appendChild(el('h2', { class: 'page-break', text: '3. 희망 계열·학과와 이수 방향' }));
    if (S.program) r.appendChild(el('p', { html: `<b>세부 학과</b> ${esc(S.program.name)} — ${esc(S.program.entryNote || '')}` }));
    if (!major) r.appendChild(el('p', { text: '계열이 선택되지 않았습니다.' }));
    else {
      r.appendChild(el('p', { html: `<b>${esc(major.name)}</b> — ${esc(major.desc || '')}` }));
      if (major.departments && major.departments.length) r.appendChild(el('p', { class: 'note', text: '관련 학과: ' + major.departments.join(', ') }));
      r.appendChild(el('p', { text: (major.guidance && major.guidance.lead) || '' }));
      const ul = el('ul');
      ((major.guidance && major.guidance.notes) || []).forEach(n => ul.appendChild(el('li', { html: n })));
      r.appendChild(ul);
    }

    /* 3. 내 과목 설계 */
    r.appendChild(el('h2', { text: '4. 내 과목 설계' }));

    /* ---------- 4-1. 이수한 과목의 성적 — 교과별·학기별로 모아서 ----------
       과목을 한 줄씩 늘어놓으면 표가 길기만 하고 읽히지 않는다.
       학기 × 교과로 모아 평균 등급과 평균 원점수를 내고, 성취도 분포를 따로 적는다.
       모든 평균은 이수단위 가중이고, 값이 없는 과목은 분모에서도 빠진다. */
    const gradeRows = (S.grades && S.grades.rows) || [];
    r.appendChild(el('h3', { text: '이수한 과목의 성적 (학교생활기록부 기준)' }));
    if (!gradeRows.length) {
      if (S.taken.size) {
        r.appendChild(el('p', { text: [...S.taken].join(', ') }));
        r.appendChild(el('p', { class: 'note', text: '※ 교과 성적을 읽지 못해 과목 이름만 싣습니다. STEP 3에서 성적을 넣으면 교과별·학기별 표가 여기에 들어갑니다.' }));
      } else {
        r.appendChild(el('p', { class: 'note', text: '이수한 과목으로 확인된 것이 없습니다. STEP 3에서 학교생활기록부를 넣으면 여기에 들어갑니다.' }));
      }
    } else {
      const AREA_ORDER = ['국어', '영어', '수학', '사회', '과학', '기술가정', '정보', '제2외국어', '한문', '체육', '예술', '교양'];
      const CORE5 = ['국어', '영어', '수학', '사회', '과학'];
      const areaOfRow = x => {
        const a = String(x.area || '').replace(/[·\s]/g, '');
        if (a === '한국사' || a === '역사') return '사회';
        if (a === '기술가정' || a === '기술' || a === '가정') return '기술가정';
        if (a.startsWith('제2외')) return '제2외국어';
        return a || '기타';
      };
      const rows = gradeRows.map(x => Object.assign({}, x, {
        _a: areaOfRow(x),
        _g: String(Number(x.grade) || 1),
        _s: String(Number(x.semester) === 2 ? 2 : 1),
        _c: Number(x.credits) || 1,
      }));
      const areas = AREA_ORDER.filter(a => rows.some(x => x._a === a))
        .concat([...new Set(rows.map(x => x._a))].filter(a => !AREA_ORDER.includes(a)));
      const wavg = (list, pick) => {
        let sum = 0, cr = 0;
        list.forEach(x => { const v = Number(pick(x)); if (!isFinite(v) || pick(x) == null || pick(x) === '') return; sum += v * x._c; cr += x._c; });
        return cr ? Math.round((sum / cr) * 100) / 100 : null;
      };
      const f2 = v => (v == null ? '–' : v.toFixed(2));
      const f1 = v => (v == null ? '–' : (Math.round(v * 10) / 10).toFixed(1));

      /* 세로축: 학기 → 그 학년 전체 → 전체 */
      const grades = [...new Set(rows.map(x => x._g))].sort();
      const lines = [];
      grades.forEach(g => {
        const sems = [...new Set(rows.filter(x => x._g === g).map(x => x._s))].sort();
        sems.forEach(sm => lines.push({ label: `${g}학년 ${sm}학기`, cls: '', pick: x => x._g === g && x._s === sm }));
        if (sems.length > 1) lines.push({ label: `${g}학년 전체`, cls: 'year', pick: x => x._g === g });
      });
      lines.push({ label: '전체', cls: 'sum', pick: () => true });

      const matrix = (title, pick, fmt, note) => {
        r.appendChild(el('p', { class: 'axlabel', html: `<b>${esc(title)}</b>` }));
        const t = el('table');
        t.innerHTML = '<thead><tr><th>구분</th>' + areas.map(a => `<th class="num">${esc(a)}</th>`).join('')
          + '<th class="num">전 교과</th><th class="num">주요 교과<br><span style="font-weight:400;font-size:10px">국·영·수·사·과</span></th></tr></thead>';
        const tb = el('tbody');
        lines.forEach(ln => {
          const sub = rows.filter(ln.pick);
          const tr = el('tr'); if (ln.cls) tr.className = ln.cls;
          tr.appendChild(el('th', { text: ln.label }));
          areas.forEach(a => {
            const v = wavg(sub.filter(x => x._a === a), pick);
            tr.appendChild(el('td', { class: 'num', text: v == null ? '–' : fmt(v) }));
          });
          const all = wavg(sub, pick);
          const core = wavg(sub.filter(x => CORE5.includes(x._a)), pick);
          tr.appendChild(el('td', { class: 'num hi', text: all == null ? '–' : fmt(all) }));
          tr.appendChild(el('td', { class: 'num hi', text: core == null ? '–' : fmt(core) }));
          tb.appendChild(tr);
        });
        t.appendChild(tb); r.appendChild(t);
        if (note) r.appendChild(el('p', { class: 'note', text: note }));
      };

      matrix('교과별·학기별 평균 등급', x => x.rank, f2,
        '이수단위로 가중한 평균입니다. 숫자가 작을수록 좋은 등급입니다.');
      if (rows.some(x => x.rawScore != null && x.rawScore !== ''))
        matrix('교과별·학기별 평균 원점수', x => x.rawScore, f1,
          '같은 등급이어도 원점수 폭은 다릅니다. 과목 난도를 함께 보세요.');

      /* 성취도 분포 — 과목 수 기준 */
      const ach = {};
      rows.forEach(x => {
        const g = String(x.achievement || '').toUpperCase();
        if (!/^[A-E]$/.test(g)) return;
        (ach[x._a] = ach[x._a] || { A: 0, B: 0, C: 0, D: 0, E: 0, n: 0, cr: 0 });
        ach[x._a][g] += 1; ach[x._a].n += 1; ach[x._a].cr += x._c;
      });
      const achAreas = areas.filter(a => ach[a]);
      if (achAreas.length) {
        r.appendChild(el('p', { class: 'axlabel', html: '<b>교과별 성취도와 이수단위</b>' }));
        const t = el('table');
        t.innerHTML = '<thead><tr><th>교과</th><th class="num">이수 과목</th><th class="num">이수단위</th>'
          + ['A', 'B', 'C', 'D', 'E'].map(g => `<th class="num">${g}</th>`).join('')
          + '<th class="num">A 받은 과목</th></tr></thead>';
        const tb = el('tbody');
        let tot = { A: 0, B: 0, C: 0, D: 0, E: 0, n: 0, cr: 0 };
        achAreas.forEach(a => {
          const v = ach[a];
          const tr = el('tr');
          tr.appendChild(el('th', { text: a }));
          tr.appendChild(el('td', { class: 'num', text: v.n + '과목' }));
          tr.appendChild(el('td', { class: 'num', text: String(v.cr) }));
          ['A', 'B', 'C', 'D', 'E'].forEach(g => { tr.appendChild(el('td', { class: 'num', text: v[g] || '–' })); tot[g] += v[g]; });
          tr.appendChild(el('td', { class: 'num hi', text: Math.round((v.A / v.n) * 100) + '%' }));
          tot.n += v.n; tot.cr += v.cr;
          tb.appendChild(tr);
        });
        const trs = el('tr', { class: 'sum' });
        trs.appendChild(el('th', { text: '전체' }));
        trs.appendChild(el('td', { class: 'num', text: tot.n + '과목' }));
        trs.appendChild(el('td', { class: 'num', text: String(tot.cr) }));
        ['A', 'B', 'C', 'D', 'E'].forEach(g => trs.appendChild(el('td', { class: 'num', text: tot[g] || '–' })));
        trs.appendChild(el('td', { class: 'num', text: tot.n ? Math.round((tot.A / tot.n) * 100) + '%' : '–' }));
        tb.appendChild(trs);
        t.appendChild(tb); r.appendChild(t);
        r.appendChild(el('p', { class: 'note', text: '이 학생이 받은 성취도를 과목 수로 센 표입니다. 각 과목에서 다른 학생들이 받은 성취도 비율은 아래 분포비율 해석에 있습니다.' }));
      }

      /* 성취도별 분포비율 — 같은 A라도 과목마다 값이 다르다 */
      const cur = is2015() ? '2015' : '2022', an = Dist.analyze(gradeRows, cur, careerOf);
      if (an.expected) {
        r.appendChild(el('p', { class: 'axlabel', html: '<b>성취도별 분포비율 해석</b>' }));
        r.appendChild(el('p', { class: 'note', text: Dist.RULES[cur] }));
        if (!an.items.length) r.appendChild(el('p', { class: 'note', text: '분포비율이 입력되지 않아 해석을 싣지 않습니다. STEP 3의 성적 표나 엑셀 양식에 학생부에 적힌 비율을 넣어 주세요.' }));
        else {
          const box = el('div', { html: distTable(an, 'distT') });
          r.appendChild(box.firstChild);
          const say = [];
          if (an.strong.length) say.push(`<li><b>앞세울 과목</b> ${esc(an.strong.join(', '))}: 높은 성취도를 받기 어려운 과목에서 거둔 좋은 성적입니다. 학생부종합전형에서 먼저 보여 줄 과목입니다.${an.items.some(x => x.read.tone === 'good' && x.row.achievement !== 'A') ? ' 다만 성취도를 점수로 바꾸는 학생부교과전형에서는 받은 성취도 그대로 계산됩니다.' : ''}</li>`);
          if (an.more.length) say.push(`<li><b>수업 활동으로 실력을 보여 줄 과목</b> ${esc(an.more.join(', '))}: A를 받은 학생이 많아 성적만으로는 실력 차이가 잘 보이지 않습니다. 세특(과목 선생님이 수업 활동을 적어 주는 칸)에 무엇을 궁금해했고 어떻게 탐구했는지가 남도록, 수행평가와 발표를 준비하세요. 성취도를 점수로 바꾸는 학생부교과전형에서는 A가 많아도 불리하지 않습니다.</li>`);
          if (an.caution.length) say.push(`<li><b>보완할 과목</b> ${esc(an.caution.join(', '))}: 절반이 넘는 학생이 더 높은 성적을 받은 과목입니다. 다음 학기에 먼저 끌어올려야 합니다.</li>`);
          if (say.length) r.appendChild(el('ul', { html: say.join('') }));
          if (an.items.length < an.expected) r.appendChild(el('p', { class: 'note', text: `분포비율이 적히는 과목 ${an.expected}개 중 ${an.items.length}개만 입력되어 그만큼만 해석했습니다.` }));
          r.appendChild(el('p', { class: 'note', text: '‘위에서 몇 %’는 분포비율을 A부터 더한 구간이며, 석차등급이 있으면 함께 좁혔습니다. ' + careerNote() + ' ' + distBasis() }));
          const ut = univTable(cur);
          if (ut) {
            r.appendChild(el('p', { class: 'axlabel', html: '<b>대학이 성취도와 분포비율을 보는 방식</b>' }));
            r.appendChild(el('p', { class: 'note', text: Dist.univ(cur).summary }));
            r.appendChild(el('div', { html: ut }).firstChild);
            r.appendChild(el('p', { class: 'note', text: univNote(cur) }));
          }
        }
      }

      /* 과목 하나하나도 확인할 수 있게 — 학년·학기 순 */
      r.appendChild(el('p', { class: 'axlabel', html: '<b>과목별 이수 내역</b>' }));
      const t3 = el('table');
      t3.innerHTML = '<thead><tr><th class="num">학년</th><th class="num">학기</th><th>교과</th><th>과목</th>'
        + '<th class="num">이수단위</th><th class="num">원점수</th><th class="num">과목평균</th>'
        + '<th class="num">성취도</th><th class="num">석차등급</th></tr></thead>';
      const tb3 = el('tbody');
      const n1 = v => (v == null || v === '' ? '–' : String(v));
      rows.slice().sort((a, b) => a._g.localeCompare(b._g) || a._s.localeCompare(b._s)
        || areas.indexOf(a._a) - areas.indexOf(b._a)).forEach(x => {
        const tr = el('tr');
        [x._g, x._s].forEach(v => tr.appendChild(el('td', { class: 'num', text: v })));
        tr.appendChild(el('td', { text: x.area || x._a }));
        tr.appendChild(el('th', { text: x.subject }));
        [x.credits, x.rawScore, x.mean, x.achievement, x.rank].forEach(v =>
          tr.appendChild(el('td', { class: 'num', text: n1(v) })));
        tb3.appendChild(tr);
      });
      t3.appendChild(tb3); r.appendChild(t3);
      r.appendChild(el('p', { class: 'note', text: '학교생활기록부에서 읽은 값 그대로입니다. 값이 없으면 “–”로 두고 채워 넣지 않습니다.' }));
    }

    /* ---------- 4-2. 앞으로 이수할 과목 ---------- */
    const gradedNames = new Set(gradeRows.map(x => normSub(x.subject)));
    const future = [...S.selected].filter(x => !gradedNames.has(normSub(x)) && !S.taken.has(x));
    r.appendChild(el('h3', { text: '앞으로 이수할 과목 (설계)' }));
    if (!future.length) r.appendChild(el('p', { class: 'note', text: '아직 고른 과목이 없습니다. STEP 5에서 선택하세요.' }));
    else {
      const meta = {}, phaseOf = {};
      ((S.track && S.track.phases) || []).forEach(ph => (ph.options || []).forEach(x => {
        meta[x.subject] = x; if (ph.grade != null) phaseOf[x.subject] = ph.grade;
      }));
      const t = el('table');
      t.innerHTML = '<thead><tr><th>학년</th><th>과목</th><th>교과</th><th>구분</th><th>학점</th><th>출처</th><th>계열 권장</th></tr></thead>';
      const tb = el('tbody');
      const order = x => phaseOf[x] || 9;
      const advRecNames = new Set(Advanced.recommend(S.program && S.program.programId, S.major && S.major.majorId).map(x => x.name));
      future.slice().sort((a, b) => order(a) - order(b)).forEach(x => {
        const m = meta[x] || {};
        const lv = recLevel(x);
        const src = S.manual.includes(x) ? '직접 추가 (공동교육과정·전문교과)'
          : S.fromRecord.includes(x) ? '학생부에서 확인'
          : '학교 편제에서 선택';
        const tr = el('tr');
        [phaseOf[x] ? phaseOf[x] + '학년' : '—', x, m.area || '—', m.category || '—',
         String(m.credits || achCredit(x) || '—'), src, lv === 'core' ? '★ 핵심' : lv === 'rec' ? '★ 권장' : advRecNames.has((Advanced.find(x) || {}).name) ? '심화 추천' : '자유 선택']
          .forEach(v => tr.appendChild(el('td', { text: v })));
        tb.appendChild(tr);
      });
      t.appendChild(tb); r.appendChild(t);
      const adv = Advanced.data && ctx() && !is2015() ? advancedPlan() : [];
      if (adv.length) {
        r.appendChild(el('h3', { text: '고급·심화 과목 이수 계획' }));
        const ta = el('table');
        ta.innerHTML = '<thead><tr><th>구분</th><th>과목</th><th>배우는 내용</th><th>먼저 들을 과목</th><th>이수 경로</th><th>설계</th></tr></thead>';
        const tab = el('tbody');
        adv.slice().sort((a, b) => b.done - a.done).forEach(({ s, st, done, taken }) => {
          const tr = el('tr');
          [s.tier, s.name, s.what || '—', [...s.must, ...s.should].join(', ') || '—', advRoute(st)[1] + (inSchool(st) && st.grade ? ` (${st.grade}학년)` : ''), taken ? '이수함' : done ? '담음' : '추천']
            .forEach((v, i) => tr.appendChild(el('td', { text: v, class: i === 0 ? 'kind' : null })));
          tab.appendChild(tr);
        });
        ta.appendChild(tab); r.appendChild(ta);
        const lk = Advanced.links(S.school && S.school.region && S.school.region.sido);
        r.appendChild(el('p', { class: 'note', text: '학교에 없는 과목은 공동교육과정·온라인학교로 신청합니다. 개설 과목과 신청 기간은 학기마다 다릅니다.' +
          (lk.length ? ' 신청: ' + lk.map(x => `${x.label} ${x.url}`).join(' / ') : '') }));
      }
      const miss = missingRec();
      if (miss.length) r.appendChild(el('p', { html: `<b>미확보 권장 과목:</b> ${esc(miss.join(', '))} — 학교 미개설이면 공동교육과정·온라인학교로 이수하거나 개인 탐구로 보완하세요.` }));
    }

    /* 4. 생기부 진단 */
    r.appendChild(el('h2', { class: 'page-break', text: '5. 학교생활기록부 진단' }));
    if (!d) r.appendChild(el('p', { text: '생기부 진단을 수행하지 않았습니다. (STEP 3에서 진행할 수 있습니다)' }));
    else {
      /* 축마다 강점과 보완점을 나눠 적는다. 보완점이 없으면 그 칸은 쓰지 않는다. */
      d.axes.forEach(a => {
        r.appendChild(el('h3', { text: `${a.key} (${esc(a.sub || '')})` }));
        if ((a.ev || []).length) {
          r.appendChild(el('p', { class: 'axlabel', html: '<b>강점</b> — 기록에서 확인된 것' }));
          const ul = el('ul');
          a.ev.forEach(e => ul.appendChild(el('li', { html:
            esc(e.text) + (e.quote ? `<br><span class="note">“${esc(e.quote)}”</span>` : '') })));
          r.appendChild(ul);
        } else {
          r.appendChild(el('p', { class: 'axlabel', html: '<b>강점</b> — 이 축에서 근거로 삼을 서술을 찾지 못했습니다.' }));
        }
        if ((a.gap || []).length) {
          r.appendChild(el('p', { class: 'axlabel', html: '<b>보완점</b>' }));
          const ul2 = el('ul');
          a.gap.forEach(g => ul2.appendChild(el('li', { text: g.text })));
          r.appendChild(ul2);
        }
      });
      r.appendChild(el('h3', { text: '학교 편제에 비춘 해석' }));
      const ul2 = el('ul');
      d.context.forEach(c => ul2.appendChild(el('li', { text: c.text })));
      r.appendChild(ul2);
      if ((d.gaps || []).length) {
        r.appendChild(el('h3', { text: '설계에 반영한 보완점' }));
        const ul3 = el('ul');
        d.gaps.forEach(g => ul3.appendChild(el('li', { html: `<b>${esc(g.label)}</b> — ${esc(g.why)} → ${esc(g.hint)}` })));
        r.appendChild(ul3);
      }
      univReport(r);
    }

    /* 6. 탐구 주제 및 설계 — 학과 주제 풀이 있으면 구조화된 설계를 그대로 싣는다 */
    r.appendChild(el('h2', { class: 'page-break', text: '6. 탐구 주제 · 탐구 과정 설계' }));
    /* 리포트에는 10과목까지만 싣는다. 직접 추가한 과목(공동교육과정 등)이 뒤로 밀려 빠지지 않게 앞에 둔다 */
    const picked = [...S.selected].sort((a, b) => S.manual.includes(b) - S.manual.includes(a));
    let printed = 0;
    const usedR = new Set();
    picked.slice(0, 10).forEach(sub => {
      const tf = topicFor(sub, usedR);
      if (tf) usedR.add(tf.topic.title);
      if (tf) {
        const t = tf.topic;
        printed++;
        r.appendChild(el('h3', { text: `${sub} — ${t.title}` }));
        r.appendChild(el('p', { html:
          `<b>배경·동기</b> ${esc(t.background)}<br><b>핵심 질문</b> ${esc(t.question)}` }));
        const ul = el('ul');
        (t.method || []).forEach(x => ul.appendChild(el('li', { text: x })));
        r.appendChild(ul);
        r.appendChild(el('p', { html:
          `<b>예상 산출물</b> ${esc(t.output)}<br><b>세특 연결</b> ${esc(t.setuk)}${t.codes ? ` (성취기준 ${esc(t.codes.join(', '))})` : ''}<br><b>심화·확장</b> ${esc(t.extend)}` }));
        return;
      }
      const x = S.research && S.research.subjects && S.research.subjects[sub];
      if (!x) return;
      printed++;
      r.appendChild(el('h3', { text: sub + (x.subtitle ? ` — ${x.subtitle}` : '') }));
      const ul = el('ul');
      (x.topics || []).forEach(t => ul.appendChild(el('li', { text: t })));
      r.appendChild(ul);
      if (x.design) r.appendChild(el('p', { html: x.design }));
    });
    if (!printed) r.appendChild(el('p', { text: '선택한 과목 중 사전 검증된 탐구자료가 있는 과목이 없습니다. 없는 자료는 만들어 넣지 않습니다.' }));
    const subjects = picked.filter(s => S.research && S.research.subjects && S.research.subjects[s]);

    /* 6. 도서·논문 */
    r.appendChild(el('h2', { text: '7. 검증된 추천 도서 · 참고 논문' }));
    const books = [], papers = [];
    subjects.forEach(s => {
      (S.research.subjects[s].books || []).forEach(b => books.push({ subj: s, ...b }));
      (S.research.subjects[s].papers || []).forEach(pp => papers.push({ subj: s, ...pp }));
    });
    const progRes = (ctx() && ctx().resources) || [];
    if (progRes.length) {
      r.appendChild(el('h3', { text: `${ctxName()} 자료 (${progRes.length}건)` }));
      const t = el('table'); t.innerHTML = '<thead><tr><th>구분</th><th>제목</th><th>저자</th><th>출판·수록</th><th>찾는 법</th></tr></thead>';
      const tb = el('tbody');
      /* '도서/논문' 칸은 좁아도 세로로 쪼개지지 않게 한다 */
      progRes.forEach(x => {
        const tr = el('tr');
        tr.appendChild(el('td', { class: 'kind', text: x.kind || '' }));
        [x.title, x.author, x.publisher, x.find].forEach(v => tr.appendChild(el('td', { text: v || '' })));
        tb.appendChild(tr);
      });
      t.appendChild(tb); r.appendChild(t);
    }
    if (!books.length && !papers.length && !progRes.length) r.appendChild(el('p', { text: '검증된 자료가 0건입니다.' }));
    if (books.length) {
      r.appendChild(el('h3', { text: `도서 (${books.length}건 · 모두 검색으로 실재 확인)` }));
      const t = el('table'); t.innerHTML = '<thead><tr><th>과목</th><th>제목</th><th>저자</th><th>출판사</th></tr></thead>';
      const tb = el('tbody');
      books.forEach(b => { const tr = el('tr'); [b.subj, b.t, b.a, b.p || ''].forEach(v => tr.appendChild(el('td', { text: v }))); tb.appendChild(tr); });
      t.appendChild(tb); r.appendChild(t);
    }
    if (papers.length) {
      r.appendChild(el('h3', { text: `논문 (${papers.length}건 · 검색 경로 병기)` }));
      const t = el('table'); t.innerHTML = '<thead><tr><th>과목</th><th>제목</th><th>수록</th><th>확인 경로</th></tr></thead>';
      const tb = el('tbody');
      papers.forEach(b => {
        const tr = el('tr');
        [b.subj, b.t, b.a || '', b.s || (b.u ? '링크 수록' : '제목으로 검색')].forEach(v => tr.appendChild(el('td', { text: v })));
        tb.appendChild(tr);
      });
      t.appendChild(tb); r.appendChild(t);
    }

    /* 7. 다음 액션 */
    r.appendChild(el('h2', { text: '8. 다음 액션 체크리스트' }));
    const acts = [];
    if (!S.selected.size) acts.push('STEP 5에서 학기별 선택 과목을 확정한다.');
    if (major) {
      const miss = missingRec();
      if (miss.length) acts.push(`미확보 권장 과목(${miss.slice(0, 4).join(', ')}${miss.length > 4 ? ' 외' : ''})의 개설 여부를 담당 선생님께 확인한다.`);
    }
    if (!d) acts.push('생기부를 STEP 3에 넣어 3축 진단을 받는다.');
    else {
      d.axes.forEach(a => a.gap.slice(0, 1).forEach(g => acts.push(`[${a.key}] ${g.text}`)));
    }
    acts.push('선택 과목별 탐구 주제를 1개씩 정하고, 수행평가·세특에 남길 산출물(보고서·발표)을 계획한다.');
    acts.push('탐구와 연결된 도서를 읽고 독서활동에 남긴다.');
    const ol = el('ul');
    acts.forEach(a => ol.appendChild(el('li', { text: '☐ ' + a })));
    r.appendChild(ol);

    r.appendChild(el('div', { class: 'disclaimer', html:
      '본 리포트는 학생의 자기주도적 설계를 돕기 위한 <b>참고용 자료</b>입니다. 특정 대학의 합격 여부를 예측하거나 보장하지 않습니다.<br>' +
      '학업성취 수치는 학교알리미 공시자료 기준의 <b>학교 전체 교과군 평균</b>이며 개인 성적이 아닙니다. 데이터가 없는 항목은 임의로 채우지 않고 "미입력"으로 표시했습니다.<br>' +
      '도서·논문은 검색으로 실재를 확인한 항목만 수록했습니다.<br>' +
      '<b>이 출력물에는 학생의 학습 이력이 담겨 있습니다.</b> 인쇄물 보관과 공유에 주의해 주세요.' }));

    /* 서울대 기준 불리 요인·보강 (snu.js) — 센터장님 요청(2026-12-28)으로 리포트에서는 뺐다. STEP 7 화면에는 그대로 있다.
       다시 넣으려면 SNU_IN_REPORT 를 true 로 바꾼다 (면책 문구 앞에 끼운다) */
    if (SNU_IN_REPORT && window.SnuAnalysis) {
      const disc = r.lastElementChild;
      SnuAnalysis.reportSection(S).then(n => { if (n && r.contains(disc)) r.insertBefore(n, disc); });
    }
    renderHistory();
  }

  function renderHistory() {
    const h = $('#hist'); if (!h) return;
    h.innerHTML = '';
    const hist = (S.profile && S.profile.history) || [];
    if (!hist.length) { h.appendChild(el('p', { class: 'note', text: '기록이 없습니다.' })); return; }
    hist.slice().reverse().forEach(x => h.appendChild(el('div', { text: `${x.at} · ${x.step}${x.detail ? ' — ' + x.detail : ''}` })));
  }

  /* ===========================================================
     부팅
     =========================================================== */
  /* Expert-Course 연결(bridge.js)용 — 상태와 몇 개 함수만 연다 */
  global_expose();
  function global_expose() {
    window.JinroHost = { S, go, persist, renderBuilder: () => renderBuilder(), banner };
    const rb = renderBuilder, rr = renderReport, g = go;
    renderBuilder = function () { rb.apply(this, arguments); if (window.JinroBridge) window.JinroBridge.onBuilder(S); };
    renderReport = function () { rr.apply(this, arguments); if (window.JinroBridge) window.JinroBridge.onReport(S); };
    /* 화면을 옮길 때마다 Expert-Course 연결 상태(학생·학과)를 다시 반영한다 */
    go = function (step) {
      const r = g.apply(this, arguments);
      if (window.JinroBridge && window.JinroBridge.onStep) {
        try { window.JinroBridge.onStep(S, step); } catch (e) { console.warn('Expert-Course 연결 갱신 실패', e); }
      }
      return r;
    };
  }

  async function boot() {
    await JinroAuth.ready;                       // 로그인을 켠 배포에서는 허용된 사람만 여기를 지난다
    $$('#steps button').forEach(b => b.onclick = () => go(b.dataset.step));
    $('#mClose').onclick = closeModal;
    $('#modal').onclick = e => { if (e.target.id === 'modal') closeModal(); };
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

    $('#applyRec').onclick = () => {
      if (!S.major) { banner('warn', '계열을 먼저 선택해 주세요.', ''); return; }
      const over = autoSelectRecommended();
      renderBuilder();
      persist('권장 과목 자동 선택', `${S.selected.size}과목`);
      if (over) banner('info', `학기별 선택 상한에 맞춰 ${S.selected.size}과목만 골랐습니다.`,
        `권장에 해당하는 과목이 상한보다 ${over}개 많습니다. 편제표의 택N을 넘길 수 없으므로 진로 연계가 강한 과목부터 담았습니다. 목록에서 직접 바꿀 수 있습니다.`);
    };
    $('#resetBtn').onclick = () => { S.selected.clear(); S.topicIdx = {}; $('#designOut').innerHTML = ''; renderBuilder(); persist('선택 초기화'); };
    $('#toRecord').onclick = () => go('record');
    /* 인쇄 — 종이로 뽑거나, 인쇄 창에서 [대상 → PDF로 저장]을 고르는 길 */
    $('#printBtn').onclick = () => {
      const name = (S.profile && (S.profile.studentName || S.profile.studentKey)) || '학생';
      const was = document.title;
      document.title = `고교진로설계리포트_${name}_${todayKST()}`;   // 저장 창의 기본 파일 이름이 된다
      banner('info', '인쇄 창에서 PDF로 저장하려면',
        '[대상]/[프린터]를 「PDF로 저장」으로 바꾸고 저장을 누르세요. '
        + '용지는 A4, 여백은 「기본」, 「배경 그래픽」을 켜면 표 색이 그대로 나옵니다. '
        + '파일이 바로 받아지길 원하시면 옆의 [PDF 파일로 저장]을 쓰세요.',
        { replaceKey: 'pdf' });
      setTimeout(() => { window.print(); document.title = was; }, 350);
    };

    /* PDF 파일로 저장 — 인쇄 창을 거치지 않고 파일 하나가 바로 받아진다.
       리포트를 A4 폭으로 다시 그려 쪽을 나눈 뒤 PDF로 묶는다.
       ★ 전부 브라우저 안에서 끝난다 — 생기부가 담긴 화면이라 바깥으로 내보내지 않는다. */
    const pdfBtn = $('#pdfBtn');
    pdfBtn.onclick = async () => {
      if (pdfBtn.disabled) return;
      if (!$('#report').children.length) {
        banner('warn', '리포트가 아직 만들어지지 않았습니다.', '먼저 리포트를 열어 주세요.', { replaceKey: 'pdf' });
        return;
      }
      const name = (S.profile && (S.profile.studentName || S.profile.studentKey)) || '학생';
      const was = pdfBtn.textContent;
      pdfBtn.disabled = true;
      pdfBtn.textContent = '📄 PDF 만드는 중…';
      banner('info', 'PDF 파일을 만들고 있습니다.',
        '쪽수가 많으면 10~30초쯤 걸립니다. 이 화면을 닫지 마세요.', { replaceKey: 'pdf' });
      try {
        const file = await PdfSave.save({
          sourceId: 'report',
          filename: `고교진로설계리포트_${name}_${todayKST()}`,
          onProgress: (i, n) => { pdfBtn.textContent = `📄 PDF 만드는 중… ${i}/${n}쪽`; },
        });
        banner('info', 'PDF 파일을 저장했습니다.',
          `${file} — 브라우저의 다운로드 폴더를 확인하세요. 실명과 성적이 담긴 파일이니 보관과 공유에 주의해 주세요.`,
          { replaceKey: 'pdf' });
      } catch (e) {
        banner('warn', 'PDF 파일을 만들지 못했습니다.',
          (e && e.message ? e.message + ' — ' : '')
          + '대신 [인쇄] 단추를 눌러 인쇄 창에서 [대상 → PDF로 저장]을 고르셔도 같은 결과가 나옵니다.',
          { replaceKey: 'pdf' });
      } finally {
        pdfBtn.disabled = false;
        pdfBtn.textContent = was;
      }
    };
    $('#saveBtn').onclick = () => { persist('저장', '수동 저장'); banner('info', '저장했습니다.', '이 브라우저에만 저장됩니다.'); };
    $('#exportBtn').onclick = exportJSON;
    $('#wipeBtn').onclick = () => {
      if (!S.profile) return;
      if (!confirm('이 학생의 모든 데이터(설계·진단·성적·이력)를 삭제할까요? 되돌릴 수 없습니다.')) return;
      Store.remove(S.profile.studentKey);
      S.profile = null; S.selected.clear(); S.taken.clear(); S.manual = []; S.topicIdx = {}; S.diagnosis = null;
      banner('info', '삭제했습니다.', '');
      location.reload();
    };

    /* 공동교육과정·전문교과 직접 추가 */
    const addManual = () => {
      const inp = $('#manualSub'), v = (inp.value || '').trim();
      if (!v) return;
      if (S.manual.includes(v)) { banner('info', '이미 추가된 과목입니다.', v); inp.value = ''; return; }
      S.manual.push(v); S.selected.add(v);
      inp.value = '';
      renderBuilder(); persist('직접 추가 과목', v);
    };
    $('#addManual').onclick = addManual;
    $('#manualSub').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addManual(); } };
    $('#genDesign').onclick = renderDesignOut;
    $('#toRecordFromSchool').onclick = () => go('record');
    $('#toMajorFromRecord').onclick = () => go('major');

    initStart();
    initRecord();
    await Promise.all([initSchool(), initMajor(), loadSubjectMap(), loadResearch(), loadReference(), loadAdvanced(), loadDistBenchmark(), loadUnivDocs()]);
    applyEntry(2);
    renderGapBanners();
    go('start');
  }

  async function loadAdvanced() {
    /* 없거나 깨져도 앱은 그대로 돌아간다 — 고급·심화 추천만 나오지 않는다 */
    Advanced.setData(await loadJSON('advanced.json', { schema: { subjects: '배열', programs: '객체', majors: '객체', regions: '객체', rules: '배열' } }));
  }
  async function loadDistBenchmark() {
    /* 없거나 깨져도 앱은 그대로 돌아간다 — 전국 비교 없이 위치만 계산한다 */
    Dist.setData(await loadJSON('dist-benchmark.json', { schema: { subjects: '객체', pool: '객체' } }));
    Dist.setUniv(await loadJSON('univ-achievement.json', { schema: { items: '배열' } }));
  }
  async function loadUnivDocs() {
    /* 없거나 깨져도 앱은 그대로 돌아간다 — 대학별 대조만 나오지 않는다 */
    UnivDocs.setData(await loadJSON('univ-docs.json', { schema: { universities: '배열' } }));
  }
  async function loadSubjectMap() {
    /* 없거나 깨져도 앱은 그대로 돌아간다 — 대응 없이 정확 일치만 하게 된다 */
    const data = await loadJSON('subject-map-2015.json', { schema: { pairs: '배열' } });
    buildSubjectAlias(data && data.pairs);
  }
  async function loadResearch() {
    S.research = await loadJSON('research/subjects.json', { schema: { subjects: '객체' } });
  }
  async function loadReference() {
    S.refGroups = await loadJSON('reference-groups.json', { schema: { groups: '배열' } });
  }

  function exportJSON() {
    if (!S.profile) return;
    const clone = JSON.parse(JSON.stringify(S.profile));
    if (clone.record) { delete clone.record.raw; clone.record.rawStored = false; }  // 원문은 내보내지 않음
    const blob = new Blob([JSON.stringify(clone, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `진로설계_${clone.studentKey}_${todayKST()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
