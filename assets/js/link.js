/* ===========================================================
   link.js — 입시컨설팅 진단실(Expert-Course)과의 '연결'을 한 곳에서 관리한다.

   두 보드는 원래 같은 주소 아래 나란히 있을 때 가장 잘 맞물린다.
     · 데이터: ../Expert-Course/ 를 상대 경로로 찾는다
     · 학생:   같은 주소라서 브라우저 저장소를 함께 읽는다
   하지만 저장소를 나누거나, 다른 계정·다른 컴퓨터로 떼어 놓는 일이 생긴다.
   그때도 각자 혼자 돌아가야 하고, 나중에 다시 붙이면 저절로 이어져야 한다.

   그래서 연결을 세 가지 상태로 본다.
     linked-same   붙어 있음 (같은 주소)   → 지금까지와 똑같이 동작
     linked-cross  붙어 있음 (다른 주소)   → 자료는 읽히지만 브라우저 저장소는 못 나눈다
                                            → 학생은 '파일'로 넘긴다
     off           떨어져 있음             → 넘기기 단추를 감추고, 파일 내보내기만 남긴다

   ★ 브라우저는 저장소를 주소 단위로 격리한다. 주소가 다르면 학생 목록을 함께 읽는 길이
     아예 없다. 코드로 뚫는 것이 아니라, 파일로 건네주는 길을 따로 둔다.
   =========================================================== */
(function (global) {
  'use strict';

  const DEFAULT_PARTNER = '../Expert-Course/';
  const PROBE = 'js/config.js';          // 진단실에 반드시 있는 파일
  const KEY = 'jinro.link.v1';           // { mode:'auto'|'off'|'url', url }

  const S = { state: 'unknown', url: DEFAULT_PARTNER, sameOrigin: true, checked: false, error: '' };

  /* ★ 이 보드는 '단독'이 기본이다 (mode:'off').
     진단실 연결 단추·칸을 화면 어디에도 띄우지 않는다.
     다시 붙이려면 브라우저 콘솔에서 한 줄:
       localStorage.setItem('jinro.link.v1', '{"mode":"auto"}'); location.reload();
     (두 보드를 한 주소 아래 나란히 두었을 때만 뜻이 있다) */
  const DEFAULT_MODE = 'off';
  function cfg() {
    try { return Object.assign({ mode: DEFAULT_MODE, url: DEFAULT_PARTNER }, JSON.parse(localStorage.getItem(KEY) || '{}')); }
    catch (e) { return { mode: DEFAULT_MODE, url: DEFAULT_PARTNER }; }
  }
  const isOff = () => cfg().mode === 'off';
  function setCfg(next) {
    const c = Object.assign(cfg(), next || {});
    try { localStorage.setItem(KEY, JSON.stringify(c)); } catch (e) { /* 저장 못 해도 이번 세션은 동작 */ }
    S.checked = false;
    return c;
  }
  function partnerUrl() {
    const c = cfg();
    let u = (c.mode === 'url' && c.url) ? c.url : DEFAULT_PARTNER;
    if (!/\/$/.test(u)) u += '/';
    return u;
  }
  function absolute(u) { try { return new URL(u, location.href).href; } catch (e) { return u; } }
  function isSameOrigin(u) {
    try { return new URL(u, location.href).origin === location.origin; } catch (e) { return false; }
  }

  /* 확인 결과는 이 탭에서 한 번만 — 새로 고칠 때마다 없는 주소를 두드려
     콘솔에 404를 남기지 않게 한다. [연결 확인]을 누르면 다시 두드린다. */
  const CACHE = 'jinro.link.probe.v1';
  function cached(url) {
    try { const v = JSON.parse(sessionStorage.getItem(CACHE) || 'null'); return (v && v.url === url) ? v : null; }
    catch (e) { return null; }
  }
  function remember(url, state) {
    try { sessionStorage.setItem(CACHE, JSON.stringify({ url, state })); } catch (e) { /* 사생활 보호 모드 등 */ }
  }

  async function check(force) {
    const c = cfg();
    if (c.mode === 'off') { Object.assign(S, { state: 'off', url: partnerUrl(), sameOrigin: false, checked: true, error: '' }); return S; }
    if (S.checked && !force) return S;
    const url = partnerUrl();
    S.url = url; S.sameOrigin = isSameOrigin(url);
    const hit = !force && cached(url);
    if (hit) { S.state = hit.state; S.checked = true; S.error = ''; return S; }
    try {
      const res = await fetch(absolute(url) + PROBE, { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      S.state = S.sameOrigin ? 'linked-same' : 'linked-cross';
      S.error = '';
    } catch (e) {
      S.state = 'off';
      S.error = e.message || String(e);
    }
    S.checked = true;
    remember(url, S.state);
    return S;
  }

  const linked = () => S.state === 'linked-same' || S.state === 'linked-cross';
  /* 브라우저 저장소를 함께 읽을 수 있는가 — 같은 주소일 때만 참 */
  const shareStorage = () => S.state === 'linked-same';

  const LABEL = {
    'linked-same': '연결됨',
    'linked-cross': '연결됨 (다른 주소)',
    off: '연결 안 됨',
    unknown: '확인 중',
  };
  function describe() {
    if (S.state === 'linked-same') return '진단실이 같은 주소에 있습니다. 학생·성적·편제가 그대로 이어집니다.';
    if (S.state === 'linked-cross') return '진단실이 다른 주소에 있습니다. 자료는 읽히지만 브라우저 저장소는 주소가 다르면 함께 쓸 수 없어, 학생은 <b>파일로</b> 넘겨야 합니다.';
    if (S.state === 'off') return '진단실을 찾지 못했습니다. 지금은 이 보드만으로도 모든 기능이 동작합니다. 학생을 넘기려면 <b>파일로 내보낸 뒤</b> 진단실에서 불러오세요.';
    return '연결 상태를 확인하는 중입니다.';
  }

  /* ---------- 학생 전달 파일 ----------
     주소가 달라 저장소를 못 나눌 때 쓰는 통로.
     ★ 담는 것은 '사실'뿐이다 — 이름·학교·편제·선택 과목·성적·진단 결과.
       진단실이 혼자서도 읽을 수 있도록 학교 편제와 학과 과목 목록을 함께 담는다.
     ★ 이 파일에는 실명과 성적이 들어 있다. 공개 저장소에 올리지 않는다. */
  function buildHandoff(S0) {
    const p = S0.profile;
    if (!p) return null;
    const school = S0.school, track = S0.track, program = S0.program;
    const subjects = [];
    if (school) {
      const seen = new Map();
      (school.tracks || []).filter(t => !track || t.trackId === track.trackId).forEach(t =>
        (t.phases || []).forEach(ph => (ph.options || []).forEach(o => {
          const prev = seen.get(o.subject) || {};
          seen.set(o.subject, {
            subject: o.subject, area: o.area, category: o.category,
            credits: o.credits != null ? o.credits : prev.credits,
            grades: [...new Set([...(prev.grades || []), ph.grade].filter(x => x != null))],
          });
        })));
      (school.professionalSubjects || []).forEach(x => {
        if (!seen.has(x.name)) seen.set(x.name, { subject: x.name, area: x.track, category: '전문교과', grades: [x.grade].filter(Boolean) });
      });
      subjects.push(...seen.values());
    }
    const clone = JSON.parse(JSON.stringify(p));
    if (clone.record) { delete clone.record.raw; clone.record.rawStored = false; }   // 원문은 내보내지 않는다
    return {
      kind: 'jinro-handoff',
      version: 1,
      at: (global.Core && Core.nowKST) ? Core.nowKST() : new Date().toISOString(),
      source: location.href.split('?')[0],
      profile: clone,
      school: school ? {
        name: school.name, schoolType: school.schoolType,
        trackId: track ? track.trackId : '', trackLabel: track ? track.label : '',
        tracks: (school.tracks || []).map(t => ({ id: t.trackId, label: t.label })),
        subjects,
      } : null,
      program: program ? {
        programId: program.programId, name: program.name,
        core: program.coreSubjects || [], recommended: program.recommendedSubjects || [],
      } : null,
      note: '진로설계 보드에서 내보낸 학생 전달 파일입니다. 실명과 성적이 들어 있으니 공개 저장소에 올리지 마세요.',
    };
  }

  function exportHandoff(S0) {
    const data = buildHandoff(S0);
    if (!data) return null;
    const name = (data.profile.studentName || data.profile.studentKey || '학생').replace(/[\\/:*?"<>|]/g, '');
    const day = (global.Core && Core.todayKST) ? Core.todayKST() : new Date().toISOString().slice(0, 10);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `진단실전달_${name}_${day}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return data;
  }

  global.JinroLink = {
    check, state: () => S, linked, shareStorage, isOff, partnerUrl, absolute,
    cfg, setCfg, label: () => LABEL[S.state] || LABEL.unknown, describe,
    buildHandoff, exportHandoff, DEFAULT_PARTNER,
  };
})(window);
