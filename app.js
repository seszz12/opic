// 화면, 녹음, 저장. 외부 AI 호출 없이 브라우저 기능만 쓴다.
(function () {
  const { TOPICS, ROLEPLAYS, DRILLS, DRILL_CATS, UNIVERSAL, STAGES, DIAG_DRILLS, ALLQ } = window.OPIC;
  const E = window.ENGINE;
  const MODES = E.MODES;
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => (n < 10 ? '0' : '') + n;
  const dayKey = (d) => { d = d ? new Date(d) : new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const today = () => dayKey();
  const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return dayKey(d); };
  const fmtSec = (s) => Math.floor(s / 60) + ':' + pad(Math.floor(s % 60));
  const fmtMin = (s) => (s >= 3600 ? Math.floor(s / 3600) + '시간 ' + Math.round((s % 3600) / 60) + '분' : s >= 60 ? Math.round(s / 60) + '분' : Math.round(s) + '초');
  const hash = (s) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; };
  const TYPE_KO = { desc: '묘사', habit: '습관', past: '과거 경험', compare: '비교·변화', role: '질문하기', problem: '문제 해결' };

  /* ---------- 저장 ---------- */
  const KEY = 'opic_ih_v1';
  const fresh = () => ({ v: 1, updatedAt: 0, profile: { stage: 1, diagnosed: false, survey: [], rate: 0.85 }, days: {}, drills: {}, weak: {}, weakEx: {}, phrases: {}, attempts: [], mocks: [] });
  function loadLocal() {
    try { const j = JSON.parse(localStorage.getItem(KEY)); if (j && j.v === 1) return Object.assign(fresh(), j); } catch (e) { /* 저장소를 쓸 수 없는 환경 */ }
    return fresh();
  }
  let S = loadLocal();
  const cloud = { db: null, uid: null, ready: false, status: 'local', timer: null, busy: false, last: {} };
  function writeLocal() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* 무시 */ } }
  function save() {
    S.updatedAt = Date.now();
    const keys = Object.keys(S.days).sort();
    while (keys.length > 120) delete S.days[keys.shift()];
    if (S.attempts.length > 120) S.attempts = S.attempts.slice(-120);
    if (S.mocks.length > 10) S.mocks = S.mocks.slice(-10);
    writeLocal();
    if (cloud.ready) { clearTimeout(cloud.timer); cloud.timer = setTimeout(cloudPush, 2000); }
  }
  function parts() {
    return {
      main: { v: 1, updatedAt: S.updatedAt, profile: S.profile, days: S.days, drills: S.drills, weak: S.weak, weakEx: S.weakEx, phrases: S.phrases },
      log: { updatedAt: S.updatedAt, attempts: S.attempts },
      mocks: { updatedAt: S.updatedAt, mocks: S.mocks },
    };
  }
  async function cloudPush() {
    if (!cloud.ready || cloud.busy) { if (cloud.busy) cloud.timer = setTimeout(cloudPush, 1500); return; }
    cloud.busy = true;
    try {
      const p = parts(), col = cloud.db.collection('data/users/' + cloud.uid);
      for (const name of ['main', 'log', 'mocks']) {
        const body = JSON.stringify(p[name] === p.main ? Object.assign({}, p.main, { updatedAt: 0 }) : p[name][name === 'log' ? 'attempts' : 'mocks']);
        if (cloud.last[name] === body) continue;
        await col.doc(name).set(JSON.parse(JSON.stringify(p[name])));
        cloud.last[name] = body;
      }
      cloud.status = 'synced';
    } catch (e) { cloud.status = 'error'; }
    cloud.busy = false; paintSync();
  }
  async function cloudInit() {
    if (!window.claude || !window.claude.use) return;
    cloud.status = 'connecting'; paintSync();
    try {
      const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
      const uid = user ? await user.id() : null;
      if (!db || !uid) { cloud.status = 'local'; paintSync(); return; }
      cloud.db = db; cloud.uid = uid;
      const col = db.collection('data/users/' + uid);
      const wait = new Promise((r, rej) => setTimeout(() => rej(new Error('timeout')), 10000));
      const snaps = await Promise.race([Promise.all(['main', 'log', 'mocks'].map((n) => col.doc(n).get())), wait]);
      const [m, l, k] = snaps;
      if (m.exists) {
        const rm = m.data();
        if ((rm.updatedAt || 0) > (S.updatedAt || 0)) {
          S = Object.assign(fresh(), JSON.parse(JSON.stringify(rm)));
          S.attempts = l.exists ? JSON.parse(JSON.stringify(l.data().attempts || [])) : [];
          S.mocks = k.exists ? JSON.parse(JSON.stringify(k.data().mocks || [])) : [];
          writeLocal(); render();
        }
        cloud.ready = true;
      } else if (!(m.metadata && m.metadata.fromCache)) {
        cloud.ready = true; // 저장된 것이 없다고 확인된 경우에만 새로 쓴다
      }
      cloud.status = cloud.ready ? 'synced' : 'offline';
      if (cloud.ready && S.updatedAt) cloudPush();
    } catch (e) { cloud.status = 'offline'; }
    paintSync();
  }
  function paintSync() {
    const el = $('#sync-chip'); if (!el) return;
    const t = { local: '이 기기에만 저장', connecting: '계정 저장소 연결 중', synced: '계정에 저장됨 (기기 간 동기화)', offline: '계정 저장소에 연결하지 못함 · 이 기기에 저장', error: '계정 저장 실패 · 이 기기에 저장' }[cloud.status];
    el.textContent = t; el.dataset.s = cloud.status;
  }

  function dayRec() {
    const k = today();
    if (!S.days[k]) S.days[k] = { sec: 0, ans: 0, drill: 0, done: {} };
    return S.days[k];
  }

  /* ---------- 음성: 인식과 읽어 주기 (브라우저 내장, 무료) ---------- */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const isAndroid = /Android/i.test(navigator.userAgent);
  const rec = { on: false, r: null, final: '', cur: '', interim: '', t0: 0, sec: 0, tick: null, opt: null, denied: false, err: '', done: true, fast: 0, lastSpin: 0 };
  function recText() { return (rec.final + ' ' + rec.cur + ' ' + rec.interim).replace(/\s+/g, ' ').trim(); }
  function recStart(opt) {
    if (!SR || rec.denied) return false;
    stopSpeak();
    Object.assign(rec, { on: true, final: '', cur: '', interim: '', t0: Date.now(), sec: 0, opt, err: '', done: false, fast: 0 });
    try { spin(); } catch (e) { rec.on = false; rec.done = true; return false; }
    rec.tick = setInterval(() => {
      const s = (Date.now() - rec.t0) / 1000;
      if (opt.onTick) opt.onTick(s);
      if (opt.max && s >= opt.max) recStop();
    }, 250);
    return true;
  }
  function spin() {
    const r = new SR();
    r.lang = 'en-US'; r.interimResults = true; r.maxAlternatives = 1;
    r.continuous = !rec.opt.single && !isAndroid;
    rec.cur = ''; rec.interim = '';
    r.onresult = (e) => {
      let f = '', i = '';
      for (let k = 0; k < e.results.length; k++) {
        const t = e.results[k][0].transcript;
        if (e.results[k].isFinal) f += t + ' '; else i += t;
      }
      rec.cur = f; rec.interim = i;
      if (rec.opt.onText) rec.opt.onText(recText());
    };
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { rec.denied = true; rec.err = 'denied'; rec.on = false; }
      else if (e.error === 'audio-capture') { rec.err = 'nomic'; rec.on = false; }
      else if (e.error === 'network') { rec.err = 'network'; rec.on = false; }
    };
    r.onend = () => {
      rec.final += rec.cur + (rec.interim ? rec.interim + ' ' : '');
      rec.cur = ''; rec.interim = '';
      const now = Date.now();
      rec.fast = now - rec.lastSpin < 400 ? rec.fast + 1 : 0;
      if (rec.on && !rec.opt.single && rec.fast < 6) { try { spin(); return; } catch (e) { /* 아래에서 종료 */ } }
      recFinish();
    };
    rec.r = r; rec.lastSpin = Date.now();
    r.start();
  }
  function recStop() {
    if (rec.done) return;
    rec.on = false;
    try { rec.r.stop(); } catch (e) { /* 이미 끝남 */ }
    setTimeout(recFinish, 1500); // onend가 오지 않는 브라우저 대비
  }
  function recFinish() {
    if (rec.done) return;
    rec.done = true; rec.on = false;
    clearInterval(rec.tick);
    rec.sec = Math.max(1, Math.round((Date.now() - rec.t0) / 1000));
    const o = rec.opt;
    if (o && o.onEnd) o.onEnd(recText(), rec.sec, rec.err);
  }
  function micNote() {
    if (!SR) return '이 브라우저는 음성 인식을 지원하지 않습니다. 크롬(Chrome)에서 열면 마이크를 쓸 수 있고, 지금은 글로 입력할 수 있습니다.';
    if (rec.denied) return '마이크 사용이 허용되지 않았습니다. 주소창의 자물쇠 아이콘에서 마이크를 허용한 뒤 새로 고치거나, 글로 입력하세요.';
    if (rec.err === 'nomic') return '마이크를 찾지 못했습니다. 마이크 연결을 확인하거나 글로 입력하세요.';
    if (rec.err === 'network') return '음성 인식 서버에 연결하지 못했습니다. 인터넷 연결을 확인하세요.';
    return '';
  }
  const canSpeak = 'speechSynthesis' in window;
  // 영어 음성을 직접 골라서 읽는다. 음성을 지정하지 않으면 한국어 기본 음성이 잡혀 소리가 나지 않는 PC가 있다.
  let VOICES = [];
  const keepUtter = []; // 재생 중인 문장이 메모리에서 지워지지 않게 잡아 둔다
  const NO_VOICE = '이 브라우저에 영어 음성이 없어 소리를 낼 수 없습니다. 크롬이나 엣지에서 열거나, 윈도우 설정 › 시간 및 언어 › 음성 › 「음성 추가」에서 영어(미국)를 설치하세요.';
  function loadVoices() { try { VOICES = speechSynthesis.getVoices() || []; } catch (e) { VOICES = []; } }
  function enVoice() {
    const en = VOICES.filter((v) => /^en/i.test(v.lang));
    const us = en.filter((v) => /^en[-_]US/i.test(v.lang));
    const pool = us.length ? us : en;
    return pool.find((v) => /Natural|Online/i.test(v.name)) || pool.find((v) => /Google/i.test(v.name)) || pool[0] || null;
  }
  // 1순위: 앱에 들어 있는 음성 파일(브라우저 음성·인터넷과 무관). 파일이 없는 문장만 브라우저 음성으로 읽는다.
  const CLIPS = window.OPIC_AUDIO || {};
  let player = null;
  function speak(text) {
    text = String(text || '').trim();
    const key = hash(text).toString(36);
    const pack = CLIPS[key];
    if (!pack) return speakTTS(text);
    stopSpeak();
    const ticket = ++speakSeq;
    ((window.OPIC_PACK || {})[key] ? Promise.resolve() : loadPack(pack)).then(() => {
      if (ticket !== speakSeq) return; // 그사이 다른 버튼을 눌렀다
      const b64 = (window.OPIC_PACK || {})[key];
      if (!b64) { speakTTS(text); return; }
      try {
        const bin = atob(b64), bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        if (clipUrl) URL.revokeObjectURL(clipUrl);
        clipUrl = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
        if (!player) player = new Audio();
        player.onerror = () => { player.onerror = null; speakTTS(text); };
        player.src = clipUrl;
        player.playbackRate = S.profile.rate || 0.85;
        const p = player.play();
        if (p && p.catch) p.catch((e) => { if (e && e.name === 'NotAllowedError') toast('브라우저가 소리 재생을 막았습니다. 같은 버튼을 한 번 더 눌러 주세요.', 7000); else if (e && e.name !== 'AbortError') speakTTS(text); });
      } catch (e) { speakTTS(text); }
    }, () => { if (ticket === speakSeq) speakTTS(text); });
    return true;
  }
  let speakSeq = 0, clipUrl = null;
  const packLoads = {};
  function loadPack(name) {
    if (!packLoads[name]) {
      packLoads[name] = new Promise((ok, fail) => {
        const s = document.createElement('script');
        s.src = 'audio/p_' + name + '.js';
        s.onload = ok;
        s.onerror = () => { delete packLoads[name]; fail(new Error('pack')); };
        document.head.appendChild(s);
      });
    }
    return packLoads[name];
  }
  function speakTTS(text) {
    if (!canSpeak) { toast('이 브라우저는 읽어 주기를 지원하지 않습니다. 크롬이나 엣지에서 열어 주세요.', 7000); return false; }
    const run = () => {
      const v = enVoice();
      if (!v) { toast(NO_VOICE, 9000); return; }
      try { speechSynthesis.cancel(); } catch (e) { /* 무시 */ }
      // cancel 직후 바로 speak 하면 묻히는 브라우저가 있어 잠깐 기다린다
      setTimeout(() => {
        try { speechSynthesis.resume(); } catch (e) { /* 무시 */ }
        // 긴 글은 문장 단위로 나눠야 중간에 끊기지 않는다
        const parts = (text.match(/[^.!?]+[.!?]*\s*/g) || [text]).map((p) => p.trim()).filter(Boolean);
        let started = false;
        keepUtter.length = 0;
        parts.forEach((p, i) => {
          const u = new SpeechSynthesisUtterance(p);
          u.voice = v; u.lang = v.lang; u.rate = S.profile.rate || 0.85;
          u.onstart = () => { started = true; };
          u.onerror = (e) => { if (e.error !== 'canceled' && e.error !== 'interrupted') toast('소리를 재생하지 못했습니다 (' + e.error + '). 인터넷 연결과 기기 음량을 확인하세요.', 7000); };
          if (i === parts.length - 1) u.onend = () => { if (!started) toast('음성 「' + v.name + '」이 소리를 내지 못했습니다. 기기 음량을 확인하거나 다른 브라우저에서 열어 보세요.', 7000); };
          keepUtter.push(u);
          speechSynthesis.speak(u);
        });
      }, 80);
    };
    if (!VOICES.length) loadVoices();
    if (VOICES.length) { run(); return true; }
    // 음성 목록이 늦게 오는 브라우저: 목록이 오거나 1.2초가 지나면 시작
    let fired = false;
    const once = () => { if (fired) return; fired = true; loadVoices(); run(); };
    try { speechSynthesis.addEventListener('voiceschanged', once, { once: true }); } catch (e) { /* 무시 */ }
    setTimeout(once, 1200);
    return true;
  }
  function voiceLabel() { if (Object.keys(CLIPS).length) return '앱에 들어 있는 음성 파일 ' + Object.keys(CLIPS).length + '개'; if (!canSpeak) return '지원하지 않는 브라우저'; const v = enVoice(); return v ? v.name : VOICES.length ? '영어 음성 없음 (설치 필요)' : '음성 목록을 불러오는 중'; }
  function stopSpeak() { try { if (player) { player.pause(); } } catch (e) { /* 무시 */ } try { if (canSpeak) speechSynthesis.cancel(); } catch (e) { /* 무시 */ } }

  /* ---------- 학습 로직 ---------- */
  const avg = (arr, f) => (arr.length ? arr.reduce((s, x) => s + f(x), 0) / arr.length : 0);
  const learned = () => Object.keys(S.drills).filter((k) => S.drills[k].box >= 2).length;
  function stageProgress() {
    const st = S.profile.stage, a5 = S.attempts.slice(-5), n = a5.length;
    const w = Math.round(avg(a5, (a) => a.words)), c = Math.round(avg(a5, (a) => a.conn) * 10) / 10;
    let items = [];
    if (st === 1) items = [{ label: '익힌 문장', cur: learned(), need: 20 }, { label: '최근 답변 5개 평균 단어', cur: n >= 5 ? w : 0, need: 15, note: n < 5 ? '답변 ' + n + '/5개' : '' }];
    if (st === 2) items = [{ label: '최근 답변 5개 평균 단어', cur: n >= 5 ? w : 0, need: 40, note: n < 5 ? '답변 ' + n + '/5개' : '' }, { label: '평균 연결어 종류', cur: n >= 5 ? c : 0, need: 3 }];
    if (st === 3) items = [{ label: '최근 답변 5개 평균 단어', cur: n >= 5 ? w : 0, need: 70, note: n < 5 ? '답변 ' + n + '/5개' : '' }, { label: '시제 점검 통과 (최근 5개 중)', cur: a5.filter((a) => a.tense).length, need: 3 }];
    items.forEach((i) => { i.ok = i.cur >= i.need; });
    return { items, ok: items.length > 0 && items.every((i) => i.ok) };
  }
  function maybePromote() {
    if (S.profile.stage < 4 && stageProgress().ok) {
      S.profile.stage++;
      delete dayRec().plan;
      toast(S.profile.stage + '단계 「' + STAGES[S.profile.stage - 1].name + '」로 올라갔습니다. 질문 난이도가 높아집니다.');
    }
  }
  const countQ = (qid) => S.attempts.filter((a) => a.qid === qid).length;
  function pickQs(types, n, topicFilter) {
    const seed = today();
    let pool = [];
    TOPICS.forEach((t) => { if (topicFilter(t)) t.qs.forEach((q) => { if (types.indexOf(q.type) >= 0) pool.push(q); }); });
    pool.sort((a, b) => countQ(a.id) - countQ(b.id) || hash(seed + a.id) - hash(seed + b.id));
    const out = [], seen = {};
    pool.forEach((q) => { if (out.length < n && !seen[q.topic]) { out.push(q.id); seen[q.topic] = 1; } });
    return out;
  }
  const stageMode = () => STAGES[S.profile.stage - 1].mode;
  function plan() {
    const d = dayRec(), st = S.profile.stage, SG = STAGES[st - 1];
    if (!d.plan || d.plan.stage !== st) {
      const types = SG.types.filter((t) => t !== 'role' && t !== 'problem');
      d.plan = { stage: st, qs: pickQs(types, st === 1 ? 3 : 2, (t) => t.id !== 'sudden'), sudden: st >= 3 ? pickQs(['desc', 'past', 'compare'], 1, (t) => t.id === 'sudden')[0] : null };
      writeLocal();
    }
    const drillN = [10, 8, 6, 5][st - 1];
    const doneToday = (qid) => S.attempts.some((a) => a.qid === qid && dayKey(a.t) === today());
    const tasks = [{ id: 'drill', title: '문장 만들기 ' + drillN + '개', sub: '한국어 문장을 영어로 말합니다 · ' + Math.min(d.drill, drillN) + '/' + drillN, done: d.drill >= drillN, act: 'nav', arg: 'basics' }];
    d.plan.qs.forEach((id) => { const q = ALLQ[id]; tasks.push({ id, title: MODES[SG.mode].ko + ' 말하기 · ' + q.topicKo, sub: q.ko, done: doneToday(id), act: 'start-q', arg: id }); });
    if (d.plan.sudden) { const q = ALLQ[d.plan.sudden]; tasks.push({ id: q.id, title: '돌발 질문 대응', sub: q.ko, done: doneToday(q.id), act: 'start-q', arg: q.id }); }
    tasks.push({ id: 'phr', title: '표현 복습 5개', sub: '저장한 표현과 만능 표현을 소리 내어 읽습니다', done: !!d.done.phr, act: 'nav', arg: 'basics-phrases' });
    if (st === 4) {
      const last = S.mocks[S.mocks.length - 1];
      const recent = last && Date.now() - last.t < 3 * 864e5;
      if (!recent) tasks.push({ id: 'mock', title: '실전 모의시험 15문항', sub: last ? '마지막 응시 ' + dayKey(last.t) : '아직 응시 기록이 없습니다', done: false, act: 'nav', arg: 'mock' });
    }
    return tasks;
  }
  function streak() {
    let n = 0;
    for (let i = 0; i < 400; i++) {
      const d = S.days[addDays(-i)];
      if (d && d.ans + d.drill > 0) n++; else if (i > 0) break;
    }
    return n;
  }
  function recordAttempt(q, r, mode, opts) {
    const tenseCheck = r.checks.find((c) => c.id === 'tense' || c.id === 'ask' || c.id === 'alt');
    S.attempts.push({ t: Date.now(), qid: q.id, mode, text: r.raw.slice(0, 700), sec: r.sec || 0, words: r.words, conn: r.conn.length, errs: r.errors.filter((e) => !e.soft).length, passed: r.passed, total: r.checks.length, band: r.band, tense: tenseCheck ? tenseCheck.ok : true, mock: !!(opts && opts.mock) });
    r.errors.forEach((e) => {
      S.weak[e.tag] = (S.weak[e.tag] || 0) + 1;
      const ex = S.weakEx[e.tag] || (S.weakEx[e.tag] = []);
      ex.unshift({ found: e.found, fix: e.fix, why: e.why }); if (ex.length > 4) ex.pop();
    });
    r.checks.forEach((c) => { if (!c.ok && c.id !== 'length') { const k = '답변 구성: ' + c.label.replace(/ \(.*/, ''); S.weak[k] = (S.weak[k] || 0) + 1; } });
    r.missKeys.forEach((k) => { if (!S.phrases[k.en]) S.phrases[k.en] = { ko: k.ko, t: Date.now(), from: q.topicKo }; });
    const d = dayRec(); d.sec += r.sec || 0; d.ans++;
  }

  /* ---------- 화면 상태 ---------- */
  const U = { view: 'today', topic: null, A: null, drill: null, mock: null, diag: null, tab: 'drill', cat: 'rec', filter: 'all', modal: null, openMock: null };
  const NAV = [
    ['today', '오늘의 학습', '오늘', 'M4 6h16v14H4z M4 10h16 M8 3v5 M16 3v5'],
    ['basics', '기초 영어 훈련', '기초', 'M5 20V4h9l5 5v11z M9 12h6 M9 16h6'],
    ['topics', '주제별 OPIc 학습', '주제', 'M4 4h7v7H4z M13 4h7v7h-7z M4 13h7v7H4z M13 13h7v7h-7z'],
    ['speak', 'AI 스피킹 연습', '스피킹', 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z M6 11a6 6 0 0 0 12 0 M12 17v4'],
    ['mock', '실전 모의시험', '모의', 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z M12 8v4l3 2'],
    ['stats', '나의 학습 현황', '현황', 'M5 20V10 M12 20V4 M19 20v-7'],
  ];
  const icon = (d) => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>';
  function shell() {
    $('#nav').innerHTML = NAV.map((n) => '<a href="#' + n[0] + '" data-v="' + n[0] + '">' + icon(n[3]) + '<span class="full">' + n[1] + '</span><span class="short">' + n[2] + '</span></a>').join('');
  }
  function go(v) { if (location.hash !== '#' + v) location.hash = v; else route(); }
  // 뒤로가기: 메뉴 사이 이동은 viewHist에, 화면 안에서 한 단계 들어간 것(주제 상세, 질문, 훈련, 지난 결과)은 브라우저 기록에 남긴다.
  const viewHist = [];
  let backing = false, subId = 0;
  function enterSub() { try { history.pushState({ sub: ++subId }, ''); } catch (e) { /* 기록을 쓸 수 없는 환경: 화면의 뒤로 버튼만 동작 */ } }
  function onSubEntry() { try { return !!(history.state && history.state.sub); } catch (e) { return false; } }
  function subOf() {
    const v = U.view;
    if (v === 'speak' && U.A) return 'A';
    if (v === 'basics' && U.drill) return 'drill';
    if (v === 'mock' && U.openMock != null) return 'open';
    if (v === 'mock' && U.mock && U.mock.result) return 'result';
    if (v === 'topics' && U.topic) return 'topic';
    return null;
  }
  function closeTop() {
    const s = subOf();
    if (rec.on) recStop();
    stopSpeak();
    if (s === 'A') {
      const from = U.A.from; U.A = null;
      if (from) { if (viewHist[viewHist.length - 1] === from) viewHist.pop(); backing = true; go(from); }
    } else if (s === 'drill') U.drill = null;
    else if (s === 'open') U.openMock = null;
    else if (s === 'result') U.mock = null;
    else if (s === 'topic') U.topic = null;
    window.scrollTo(0, 0);
  }
  function route() {
    let h = (location.hash || '#today').slice(1);
    if (rec.on) recStop();
    stopSpeak();
    if (h === 'basics-phrases') { U.tab = 'phr'; h = 'basics'; }
    if (!NAV.some((n) => n[0] === h)) h = 'today';
    const wasBack = backing; backing = false;
    if (h !== U.view) {
      if (U.view === 'speak') U.A = null;
      if (U.view === 'basics') U.drill = null;
      if (U.view === 'mock') U.openMock = null;
      if (viewHist[viewHist.length - 1] === h) viewHist.pop();
      else if (!wasBack) { viewHist.push(U.view); if (viewHist.length > 30) viewHist.shift(); }
    }
    U.view = h;
    render();
    window.scrollTo(0, 0);
  }
  function toast(msg, ms) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), ms || 4200);
  }
  function render() {
    document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('on', a.dataset.v === U.view));
    const V = { today: vToday, basics: vBasics, topics: vTopics, speak: vSpeak, mock: vMock, stats: vStats };
    const showBack = !U.diag && (U.view !== 'today' || subOf());
    $('#main').innerHTML = (showBack ? '<div class="topbar"><button class="back" data-act="back">‹ 뒤로</button></div>' : '') + (U.diag ? vDiag() : V[U.view]()) + (U.modal ? vModal() : '');
    paintSync();
  }
  const head = (title, sub) => '<header class="vh"><h1>' + title + '</h1>' + (sub ? '<p>' + sub + '</p>' : '') + '</header>';
  const listenBtn = (text, label) => (canSpeak || window.OPIC_AUDIO ? '<button class="btn ghost sm" data-act="say" data-text="' + esc(text) + '">▶ ' + (label || '듣기') + '</button>' : '');

  /* ---------- 오늘의 학습 ---------- */
  function vToday() {
    if (!S.profile.diagnosed) {
      return head('OPIc IH 스피킹 코치', '영어를 직접 말하는 시간을 늘리는 것이 목표입니다.') +
        '<section class="card hero"><h2>먼저 지금 실력을 확인합니다</h2><p>문장 5개를 영어로 바꾸고, 자기소개를 한 번 말합니다. 3분 정도 걸리며, 결과에 맞는 단계에서 시작합니다.</p>' +
        '<div class="row"><button class="btn primary" data-act="diag-start">실력 진단 시작</button><button class="btn" data-act="diag-skip">1단계부터 바로 시작</button></div>' +
        '<p class="fine">이 앱은 AI 서버를 쓰지 않습니다. 음성 인식과 읽어 주기는 브라우저 기능이고, 답변 분석은 앱에 들어 있는 규칙으로 합니다. 그래서 비용이 들지 않습니다.</p></section>';
    }
    const st = S.profile.stage, SG = STAGES[st - 1], tasks = plan(), done = tasks.filter((t) => t.done).length, d = dayRec();
    const pct = Math.round((done / tasks.length) * 100);
    return head('오늘의 학습', new Date().toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' })) +
      '<section class="card stagebar"><div><span class="chip solid">' + st + '단계</span><strong>' + SG.name + '</strong><p>' + SG.goal + '</p></div>' +
      '<div class="ring" style="--p:' + pct + '"><b>' + done + '/' + tasks.length + '</b></div></section>' +
      '<div class="tiles"><div class="tile"><b>' + fmtMin(d.sec) + '</b><span>오늘 말한 시간</span></div><div class="tile"><b>' + streak() + '일</b><span>연속 학습</span></div><div class="tile"><b>' + d.ans + '개</b><span>오늘 답변</span></div></div>' +
      '<ol class="tasks">' + tasks.map((t) => '<li class="' + (t.done ? 'done' : '') + '"><button data-act="' + t.act + '" data-arg="' + t.arg + '"><span class="tick">' + (t.done ? '✓' : '') + '</span><span class="tt"><strong>' + esc(t.title) + '</strong><em>' + esc(t.sub) + '</em></span><span class="arrow">›</span></button></li>').join('') + '</ol>' +
      (done === tasks.length ? '<p class="note good">오늘 목표를 모두 마쳤습니다. 더 하고 싶다면 스피킹 연습에서 다른 질문을 골라 보세요.</p>' : '');
  }

  /* ---------- 기초 영어 훈련 ---------- */
  const dueDrills = () => DRILLS.filter((x) => { const s = S.drills[x.id]; return !s || s.due <= today(); });
  function drillQueue(cat) {
    const st = S.profile.stage;
    let pool = cat === 'rec' ? DRILLS.filter((x) => x.st <= st + 1 || STAGES[st - 1].cats.indexOf(x.cat) >= 0) : DRILLS.filter((x) => x.cat === cat);
    const due = pool.filter((x) => { const s = S.drills[x.id]; return !s || s.due <= today(); });
    if (cat !== 'rec' && !due.length) return pool.slice(0, 10).map((x) => x.id);
    due.sort((a, b) => ((S.drills[a.id] || {}).box || 0) - ((S.drills[b.id] || {}).box || 0) || a.st - b.st || hash(today() + a.id) - hash(today() + b.id));
    return due.slice(0, 10).map((x) => x.id);
  }
  function vBasics() {
    const tabs = '<div class="tabs"><button data-act="tab" data-arg="drill" class="' + (U.tab === 'drill' ? 'on' : '') + '">문장 만들기</button><button data-act="tab" data-arg="phr" class="' + (U.tab === 'phr' ? 'on' : '') + '">표현 복습</button></div>';
    if (U.tab === 'phr') return head('기초 영어 훈련', '한 문장을 정확히 말하는 힘을 기릅니다.') + tabs + vPhrases();
    if (U.drill) return head('기초 영어 훈련') + tabs + vDrill();
    const cats = [['rec', '오늘 추천']].concat(Object.keys(DRILL_CATS).map((k) => [k, DRILL_CATS[k]]));
    const rows = Object.keys(DRILL_CATS).map((k) => {
      const all = DRILLS.filter((x) => x.cat === k), ok = all.filter((x) => (S.drills[x.id] || {}).box >= 2).length;
      return '<li><span>' + DRILL_CATS[k] + '</span><span class="bar"><i style="width:' + (ok / all.length) * 100 + '%"></i></span><span class="num">' + ok + '/' + all.length + '</span></li>';
    }).join('');
    return head('기초 영어 훈련', '한국어 문장을 보고 영어로 말합니다. 틀려도 끝까지 말한 뒤 모범 문장과 비교하세요.') + tabs +
      '<section class="card"><h2>연습할 범위</h2><div class="chips">' + cats.map((c) => '<button class="chip ' + (U.cat === c[0] ? 'on' : '') + '" data-act="cat" data-arg="' + c[0] + '">' + c[1] + '</button>').join('') + '</div>' +
      '<p class="fine">오늘 복습할 문장 ' + dueDrills().length + '개 · 익힌 문장 ' + learned() + '/' + DRILLS.length + '개</p>' +
      '<button class="btn primary" data-act="drill-start">10문장 시작</button></section>' +
      '<section class="card"><h2>범주별 익힌 문장</h2><ul class="bars">' + rows + '</ul><p class="fine">「익혔어요」를 두 번 고른 문장을 익힌 것으로 셉니다. 익힌 문장은 1일 → 3일 → 7일 → 14일 간격으로 다시 나옵니다.</p></section>';
  }
  function vDrill() {
    const D = U.drill, x = DRILLS.find((d) => d.id === D.ids[D.i]);
    const prog = '<div class="prog"><i style="width:' + (D.i / D.ids.length) * 100 + '%"></i></div><p class="fine">' + (D.i + 1) + ' / ' + D.ids.length + ' · ' + DRILL_CATS[x.cat] + '</p>';
    if (!D.res) {
      return '<section class="card drill">' + prog + '<p class="ko-big">' + esc(x.ko) + '</p>' +
        '<div class="ansrow"><input id="drill-in" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="영어로 말하거나 입력하세요" value="' + esc(D.text || '') + '">' +
        (SR && !rec.denied ? '<button class="mic ' + (rec.on ? 'live' : '') + '" data-act="drill-mic" aria-label="마이크로 말하기">' + icon(NAV[3][3]) + '</button>' : '') + '</div>' +
        (micNote() ? '<p class="fine warn">' + micNote() + '</p>' : '') +
        '<div class="row"><button class="btn primary" data-act="drill-check">확인</button><button class="btn" data-act="drill-giveup">모르겠어요</button><button class="btn ghost" data-act="drill-quit">그만하기</button></div></section>';
    }
    const r = D.res, pctv = Math.round(r.score * 100);
    const sug = D.gaveUp ? 0 : r.score >= 0.85 ? 2 : r.score >= 0.55 ? 1 : 0;
    return '<section class="card drill">' + prog + '<p class="ko-big">' + esc(x.ko) + '</p>' +
      (D.gaveUp ? '' : '<p class="lbl">내 문장</p><p class="en mine">' + esc(D.text) + '</p>') +
      '<p class="lbl">모범 문장</p><p class="en model">' + esc(r.target) + ' ' + listenBtn(r.target) + '</p>' +
      (x.alt.length ? '<p class="fine">이렇게도 말할 수 있어요: ' + x.alt.map(esc).join(' / ') + '</p>' : '') +
      (D.gaveUp ? '' : '<p class="meter"><span class="bar"><i style="width:' + pctv + '%"></i></span> 단어 일치 ' + pctv + '%' + (r.missing.length ? ' · 빠진 단어: <b class="en">' + esc(r.missing.join(', ')) + '</b>' : '') + '</p>') +
      '<p class="tip">' + esc(x.tip) + '</p>' +
      '<p class="lbl">모범 문장을 소리 내어 한 번 읽은 뒤 고르세요</p>' +
      '<div class="row rate">' + [['몰랐어요', 0], ['헷갈려요', 1], ['익혔어요', 2]].map((b) => '<button class="btn ' + (sug === b[1] ? 'primary' : '') + '" data-act="drill-rate" data-arg="' + b[1] + '">' + b[0] + '</button>').join('') + '</div></section>';
  }
  function vPhrases() {
    const saved = Object.keys(S.phrases).sort((a, b) => S.phrases[b].t - S.phrases[a].t);
    const d = dayRec();
    const card = (en, ko, tag, del) => '<li><details><summary>' + esc(ko) + (tag ? ' <span class="chip">' + esc(tag) + '</span>' : '') + '</summary><p class="en">' + esc(en) + ' ' + listenBtn(en.replace(/~|\.\.\./g, ' ')) + (del ? ' <button class="btn ghost sm" data-act="phr-del" data-arg="' + esc(en) + '">외웠어요</button>' : '') + '</p></details></li>';
    return '<section class="card"><h2>복습할 표현 ' + saved.length + '개</h2><p class="fine">피드백에서 쓰지 못한 핵심 표현이 자동으로 모입니다. 한국어를 보고 영어로 말한 뒤 눌러서 확인하세요.</p>' +
      (saved.length ? '<ul class="flash">' + saved.slice(0, 30).map((k) => card(k, S.phrases[k].ko, S.phrases[k].from, true)).join('') + '</ul>' : '<p class="empty">아직 저장된 표현이 없습니다. 스피킹 연습을 하면 여기에 쌓입니다.</p>') + '</section>' +
      '<section class="card"><h2>어떤 질문에도 쓰는 만능 표현</h2><ul class="flash">' + UNIVERSAL.map((u) => card(u[0], u[1], u[2])).join('') + '</ul>' +
      '<button class="btn ' + (d.done.phr ? '' : 'primary') + '" data-act="phr-done"' + (d.done.phr ? ' disabled' : '') + '>' + (d.done.phr ? '오늘 표현 복습 완료' : '5개 이상 소리 내어 읽었어요') + '</button></section>';
  }

  /* ---------- 주제별 학습 ---------- */
  function vTopics() {
    if (!U.topic) {
      return head('주제별 OPIc 학습', '주제마다 묘사, 과거 경험, 비교 질문이 하나씩 들어 있습니다.') +
        '<div class="grid">' + TOPICS.map((t) => { const n = t.qs.reduce((s, q) => s + countQ(q.id), 0); return '<button class="card topic" data-act="topic" data-arg="' + t.id + '"><strong>' + t.ko + '</strong><span class="en">' + t.en + '</span><em>' + t.qs.length + '문항 · 연습 ' + n + '회</em></button>'; }).join('') + '</div>';
    }
    const t = TOPICS.find((x) => x.id === U.topic);
    return head(t.ko, t.en) +
      t.qs.map((q, i) => '<section class="card qcard"><p class="fine"><span class="chip">' + TYPE_KO[q.type] + '</span> 연습 ' + countQ(q.id) + '회</p>' +
        '<h2 class="en q">' + esc(q.q) + '</h2><div class="row">' + listenBtn(q.q, '질문 듣기') + '</div>' +
        '<details><summary>질문 해석</summary><p>' + esc(q.ko) + '</p></details>' +
        '<details' + (i === 0 ? ' open' : '') + '><summary>핵심 단어와 표현</summary><ul class="keys">' + q.keys.map((k) => '<li><span class="en">' + esc(k.en) + '</span><span>' + esc(k.ko) + '</span></li>').join('') + '</ul></details>' +
        '<details><summary>초보자용 답변 예시</summary><p class="en ans">' + esc(q.basic) + '</p>' + listenBtn(q.basic) + '</details>' +
        '<details><summary>IH 목표 답변 예시</summary><p class="en ans">' + esc(q.ih) + '</p>' + listenBtn(q.ih) + '<p class="fine">통째로 외우지 말고, 연결어와 문장 틀만 가져와서 내 이야기로 바꾸세요.</p></details>' +
        '<button class="btn primary" data-act="start-q" data-arg="' + q.id + '">직접 말하고 피드백 받기</button></section>').join('');
  }

  /* ---------- 스피킹 연습 ---------- */
  function startQ(qid, mode) {
    const q = ALLQ[qid];
    const prev = S.attempts.filter((a) => a.qid === qid).slice(-1)[0] || null;
    const had = U.view === 'speak' && !!U.A, from = had ? U.A.from : (U.view !== 'speak' ? U.view : null);
    U.A = { q, mode: mode || stageMode(), phase: 'idle', text: '', sec: null, hint: 0, showText: S.profile.stage <= 2, showKo: false, fb: null, prev, from };
    U.topicBack = from === 'topics';
    if (U.view === 'speak' && !had) enterSub();
    go('speak');
  }
  function vSpeak() {
    if (U.A) return vAnswer();
    const st = S.profile.stage;
    const filters = [['all', '전체'], ['desc', '묘사'], ['habit', '습관'], ['past', '과거 경험'], ['compare', '비교·변화'], ['role', '롤플레이']];
    const groups = TOPICS.map((t) => ({ ko: t.ko, qs: t.qs })).concat(ROLEPLAYS.map((r) => ({ ko: '롤플레이 · ' + r.ko, qs: r.qs })));
    const match = (q) => U.filter === 'all' || q.type === U.filter || (U.filter === 'role' && (q.type === 'problem' || /^rp_/.test(q.id)));
    const list = groups.map((g) => { const qs = g.qs.filter(match); return qs.length ? '<h3>' + g.ko + '</h3><ul class="qlist">' + qs.map((q) => '<li><button data-act="start-q" data-arg="' + q.id + '"><span class="en">' + esc(q.q) + '</span><em>' + TYPE_KO[q.type] + ' · 연습 ' + countQ(q.id) + '회</em></button></li>').join('') + '</ul>' : ''; }).join('');
    return head('AI 스피킹 연습', '질문을 듣고, 말하고, 6단계 피드백을 받은 뒤 다시 말합니다.') +
      '<section class="card"><h2>바로 시작</h2><p>' + st + '단계에 맞는 질문을 골라 드립니다. 덜 연습한 질문이 먼저 나옵니다.</p><div class="row"><button class="btn primary" data-act="speak-random">추천 질문으로 시작</button><button class="btn" data-act="speak-weak">가장 덜 연습한 주제</button></div>' +
      (micNote() ? '<p class="fine warn">' + micNote() + '</p>' : '') + '</section>' +
      '<section class="card"><h2>질문 고르기</h2><div class="chips">' + filters.map((f) => '<button class="chip ' + (U.filter === f[0] ? 'on' : '') + '" data-act="filter" data-arg="' + f[0] + '">' + f[1] + '</button>').join('') + '</div>' + list + '</section>';
  }
  function vAnswer() {
    const A = U.A, q = A.q, M = MODES[A.mode];
    let h = '' +
      '<section class="card qcard"><p class="fine"><span class="chip">' + esc(q.topicKo) + '</span> <span class="chip">' + TYPE_KO[q.type] + '</span></p>' +
      (A.showText ? '<h2 class="en q">' + esc(q.q) + '</h2>' : '<h2 class="q hidden-q">질문을 듣고 답해 보세요</h2>') +
      (A.showKo ? '<p class="qko">' + esc(q.ko) + '</p>' : '') +
      '<div class="row">' + listenBtn(q.q, '질문 듣기') + '<button class="btn ghost sm" data-act="ans-toggle" data-arg="showText">' + (A.showText ? '글자 숨기기' : '글자 보기') + '</button><button class="btn ghost sm" data-act="ans-toggle" data-arg="showKo">' + (A.showKo ? '해석 숨기기' : '해석 보기') + '</button></div></section>';
    if (A.phase === 'fb') return h + vFeedback(A.q, A.fb, { prev: A.prev, retry: true });
    h += '<section class="card"><div class="chips modes">' + Object.keys(MODES).map((k) => '<button class="chip ' + (A.mode === k ? 'on' : '') + '" data-act="ans-mode" data-arg="' + k + '"' + (A.phase === 'rec' ? ' disabled' : '') + '>' + MODES[k].ko + '</button>').join('') + '<span class="fine">목표 ' + M.words + '단어 이상</span></div>';
    if (A.phase === 'rec') {
      h += '<div class="recbox"><div class="timer"><b id="rec-time">0:00</b><span> / ' + fmtSec(M.sec) + '</span></div><p id="rec-live" class="en live">말씀하세요. 듣고 있습니다.</p><button class="btn rec" data-act="ans-stop">말하기 끝</button></div>';
    } else {
      h += (SR && !rec.denied ? '<div class="recbox"><button class="btn recstart" data-act="ans-rec">' + icon(NAV[3][3]) + (A.text ? '다시 녹음' : '말하기 시작') + '</button></div>' : '') +
        (micNote() ? '<p class="fine warn">' + micNote() + '</p>' : '') +
        '<label class="lbl" for="ans-text">' + (A.sec ? '인식된 문장입니다. 잘못 들은 단어만 고치세요 (문법은 고치지 마세요)' : '마이크 대신 글로 써도 됩니다') + '</label>' +
        '<textarea id="ans-text" rows="5" placeholder="I usually ...">' + esc(A.text) + '</textarea>' +
        '<div class="row"><button class="btn primary" id="ans-go" data-act="ans-analyze"' + (A.text.trim() ? '' : ' disabled') + '>피드백 보기</button>' +
        '<button class="btn" data-act="ans-hint">' + ['막혔어요 · 힌트', '힌트 더 보기', '예시 답변 보기', '힌트 닫기'][A.hint] + '</button></div>';
    }
    if (A.hint >= 1) h += '<div class="hint"><p class="lbl">이 표현을 써 보세요</p><ul class="keys">' + q.keys.map((k) => '<li><span class="en">' + esc(k.en) + '</span><span>' + esc(k.ko) + '</span></li>').join('') + '</ul></div>';
    if (A.hint >= 2) h += '<div class="hint"><p class="lbl">이렇게 시작해 보세요</p><ul class="keys">' + q.starters.map((k) => '<li><span class="en">' + esc(k.en) + '</span><span>' + esc(k.ko) + '</span></li>').join('') + '</ul></div>';
    if (A.hint >= 3) h += '<div class="hint"><p class="lbl">초보자용 예시 (읽은 뒤 가리고 내 말로 해 보세요)</p><p class="en ans">' + esc(q.basic) + '</p></div>';
    return h + '</section>';
  }
  function vFeedback(q, r, o) {
    o = o || {};
    const hard = r.errors.filter((e) => !e.soft), soft = r.errors.filter((e) => e.soft);
    const errLi = (e) => '<li><p><span class="en bad">' + esc(e.found) + '</span>' + (e.fix ? ' → <span class="en good">' + esc(e.fix) + '</span>' : '') + ' <span class="chip">' + e.tag + '</span></p><p class="why">' + esc(e.why) + '</p></li>';
    const fails = r.checks.filter((c) => !c.ok);
    let h = '<section class="card fb"><h2><span class="no">1</span>내가 말한 원문</h2><p class="en mine">' + esc(r.raw) + '</p>' +
      '<div class="tiles sm"><div class="tile"><b>' + r.words + '</b><span>단어</span></div><div class="tile"><b>' + (r.sec ? fmtSec(r.sec) : '–') + '</b><span>' + (r.sec ? '말한 시간' : '글로 입력') + '</span></div><div class="tile"><b>' + (r.wpm || '–') + '</b><span>분당 단어</span></div><div class="tile"><b>' + r.conn.length + '</b><span>연결어 종류</span></div></div>' +
      (r.wpm ? '<p class="fine">분당 단어는 침묵을 포함한 속도입니다. 실제 시험 답변은 보통 분당 90~130단어 정도입니다.</p>' : '') + '</section>';
    h += '<section class="card fb"><h2><span class="no">2</span>틀린 부분과 설명</h2>' +
      (hard.length ? '<ul class="errs">' + hard.map(errLi).join('') + '</ul>' : '<p>규칙으로 찾을 수 있는 오류는 없었습니다.</p>') +
      (soft.length ? '<p class="lbl">더 자연스럽게</p><ul class="errs soft">' + soft.map(errLi).join('') + '</ul>' : '') +
      '<p class="fine">한국어 사용자가 자주 틀리는 유형 50여 가지(시제, 전치사, 수 일치, 동사 형태 등)만 검사합니다. 여기에 없다고 문법이 완벽하다는 뜻은 아닙니다. 발음과 억양은 평가하지 않습니다.</p></section>';
    h += '<section class="card fb"><h2><span class="no">3</span>수정한 문장</h2>' + (r.errors.some((e) => e.fix) ? '<p class="en model">' + esc(r.corrected) + '</p>' + listenBtn(r.corrected) : '<p class="fine">고칠 부분이 감지되지 않아 원문과 같습니다.</p>') +
      (r.rep.length ? '<p class="tip">같은 단어를 많이 썼어요: ' + r.rep.map((x) => '<b class="en">' + esc(x.w) + '</b> ' + x.n + '번').join(', ') + '. 다른 단어로 바꿔 보세요.</p>' : '') +
      (r.andN >= 5 && r.andN / r.words > 0.07 ? '<p class="tip">and를 ' + r.andN + '번 썼어요. 일부를 so, but, because, after that으로 바꾸면 훨씬 자연스럽습니다.</p>' : '') + '</section>';
    h += '<section class="card fb"><h2><span class="no">4</span>IH 수준으로 발전시키기</h2><ul class="checks">' + r.checks.map((c) => '<li class="' + (c.ok ? 'ok' : 'no') + '"><span class="mark">' + (c.ok ? '✓' : '✕') + '</span><div><strong>' + esc(c.label) + '</strong> <span class="fine">' + esc(c.detail) + '</span>' + (c.ok ? '' : '<p class="why">' + esc(c.tip) + '</p>') + '</div></li>').join('') + '</ul>' +
      (r.extras.some((c) => !c.ok) ? '<p class="lbl">더하면 좋은 것</p><ul class="plain">' + r.extras.filter((c) => !c.ok).map((c) => '<li><strong>' + esc(c.label) + '</strong> · ' + esc(c.tip) + '</li>').join('') + '</ul>' : '') +
      (fails.length && q.starters ? '<p class="lbl">내 답변에 이 문장을 덧붙여 보세요</p><ul class="keys">' + q.starters.map((k) => '<li><span class="en">' + esc(k.en) + '</span><span>' + esc(k.ko) + '</span></li>').join('') + '</ul>' : '') +
      '<p class="lbl">같은 질문의 IH 목표 답변 (미리 준비된 예시)</p><p class="en ans">' + esc(q.ih) + '</p>' + listenBtn(q.ih) +
      '<div class="band"><strong>이번 답변의 참고 범위: ' + r.bandInfo.name + ' <span class="fine">(' + r.bandInfo.ref + ')</span></strong><p class="fine">근거: ' + r.why.join(' · ') + '. 공식 OPIc 등급이 아니라 이 앱이 측정한 값으로 본 참고 범위입니다. 실제 등급은 발음, 유창성, 여러 문항의 일관성을 함께 봅니다.</p></div></section>';
    h += '<section class="card fb"><h2><span class="no">5</span>꼭 외울 핵심 표현</h2><ul class="keys">' + r.usedKeys.map((k) => '<li class="used"><span class="en">' + esc(k.en) + '</span><span>' + esc(k.ko) + ' · 사용함 ✓</span></li>').join('') + r.missKeys.map((k) => '<li><span class="en">' + esc(k.en) + '</span><span>' + esc(k.ko) + '</span></li>').join('') + '</ul>' +
      (r.missKeys.length ? '<p class="fine">쓰지 않은 표현 ' + r.missKeys.length + '개를 「기초 영어 훈련 › 표현 복습」에 저장했습니다.</p>' : '') + '</section>';
    if (o.retry) {
      const p = o.prev;
      h += '<section class="card fb"><h2><span class="no">6</span>다시 말하기</h2>' +
        (p ? '<table class="cmp"><thead><tr><th></th><th>지난번</th><th>이번</th></tr></thead><tbody><tr><td>단어 수</td><td>' + p.words + '</td><td>' + r.words + '</td></tr><tr><td>연결어 종류</td><td>' + p.conn + '</td><td>' + r.conn.length + '</td></tr><tr><td>감지된 오류</td><td>' + p.errs + '</td><td>' + hard.length + '</td></tr><tr><td>점검 통과</td><td>' + p.passed + '/' + p.total + '</td><td>' + r.passed + '/' + r.checks.length + '</td></tr></tbody></table>' : '') +
        '<p>' + (fails.length ? '이번에는 <b>' + esc(fails[0].label.replace(/ \(.*/, '')) + '</b> 하나만 고쳐서 같은 질문에 다시 답해 보세요.' : '모든 점검을 통과했습니다. 한 단계 긴 시간으로 다시 말해 보세요.') + '</p>' +
        '<div class="row"><button class="btn primary" data-act="ans-retry">같은 질문 다시 말하기</button><button class="btn" data-act="ans-next">다른 질문</button></div></section>';
    }
    return h;
  }
  function analyzeAnswer() {
    const A = U.A;
    const ta = $('#ans-text'); if (ta) A.text = ta.value;
    if (!A.text.trim()) return;
    const r = E.analyze(A.text, A.sec, A.q, A.mode);
    A.prev = S.attempts.filter((a) => a.qid === A.q.id).slice(-1)[0] || null;
    recordAttempt(A.q, r, A.mode);
    maybePromote();
    save();
    A.fb = r; A.phase = 'fb'; A.showText = true;
    render(); window.scrollTo(0, 0);
  }

  /* ---------- 실력 진단 ---------- */
  function vDiag() {
    const G = U.diag;
    if (G.step < DIAG_DRILLS.length) {
      const x = DRILLS.find((d) => d.id === DIAG_DRILLS[G.step]);
      return head('실력 진단', '문장 ' + (G.step + 1) + ' / ' + DIAG_DRILLS.length) + '<section class="card drill"><p class="ko-big">' + esc(x.ko) + '</p>' +
        '<div class="ansrow"><input id="drill-in" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="영어로 말하거나 입력하세요" value="' + esc(G.text || '') + '">' +
        (SR && !rec.denied ? '<button class="mic ' + (rec.on ? 'live' : '') + '" data-act="drill-mic" aria-label="마이크로 말하기">' + icon(NAV[3][3]) + '</button>' : '') + '</div>' +
        (micNote() ? '<p class="fine warn">' + micNote() + '</p>' : '') +
        '<div class="row"><button class="btn primary" data-act="diag-next">다음</button><button class="btn" data-act="diag-next" data-arg="skip">모르겠어요</button></div></section>';
    }
    if (G.step === DIAG_DRILLS.length) {
      const q = ALLQ.intro1;
      let h = head('실력 진단', '마지막입니다. 30초 정도 자기소개를 해 보세요.') + '<section class="card qcard"><h2 class="en q">' + esc(q.q) + '</h2><p class="qko">' + esc(q.ko) + '</p><div class="row">' + listenBtn(q.q, '질문 듣기') + '</div></section><section class="card">';
      if (G.rec) h += '<div class="recbox"><div class="timer"><b id="rec-time">0:00</b><span> / 0:45</span></div><p id="rec-live" class="en live">말씀하세요. 듣고 있습니다.</p><button class="btn rec" data-act="diag-stop">말하기 끝</button></div>';
      else h += (SR && !rec.denied ? '<div class="recbox"><button class="btn recstart" data-act="diag-rec">' + icon(NAV[3][3]) + (G.ans ? '다시 녹음' : '말하기 시작') + '</button></div>' : '') + (micNote() ? '<p class="fine warn">' + micNote() + '</p>' : '') +
        '<label class="lbl" for="ans-text">마이크 대신 글로 써도 됩니다</label><textarea id="ans-text" rows="4">' + esc(G.ans || '') + '</textarea><div class="row"><button class="btn primary" data-act="diag-finish">진단 결과 보기</button></div>';
      return h + '</section>';
    }
    const SG = STAGES[G.stage - 1];
    return head('진단 결과') + '<section class="card hero"><span class="chip solid">' + G.stage + '단계에서 시작</span><h2>' + SG.name + '</h2><p>' + SG.goal + '</p>' +
      '<ul class="plain"><li>문장 만들기: ' + DIAG_DRILLS.length + '개 중 ' + G.right + '개가 모범 문장과 70% 이상 일치</li><li>자기소개: ' + G.words + '단어' + (G.sec ? ' · ' + G.sec + '초' : '') + ' · 연결어 ' + G.conn + '종류</li></ul>' +
      '<p class="fine">단계는 학습 기록에 따라 자동으로 올라가며, 「나의 학습 현황」에서 직접 바꿀 수도 있습니다.</p>' +
      '<h3>이 단계에서 익히는 것</h3><ul class="plain">' + SG.focus.map((f) => '<li>' + f + '</li>').join('') + '</ul>' +
      '<button class="btn primary" data-act="diag-done">오늘의 학습 시작</button></section>';
  }

  /* ---------- 모의시험 ---------- */
  function buildMock(survey) {
    const shuffled = survey.slice().sort(() => Math.random() - 0.5).slice(0, 3);
    let ids = ['intro1'];
    shuffled.forEach((tid) => { TOPICS.find((t) => t.id === tid).qs.forEach((q) => ids.push(q.id)); });
    ROLEPLAYS[Math.floor(Math.random() * ROLEPLAYS.length)].qs.forEach((q) => ids.push(q.id));
    const sud = TOPICS.find((t) => t.id === 'sudden').qs.slice().sort(() => Math.random() - 0.5).slice(0, 2);
    sud.forEach((q) => ids.push(q.id));
    return ids;
  }
  function vMock() {
    const K = U.mock;
    if (U.openMock != null) return vMockResult(S.mocks[U.openMock], true);
    if (!K) {
      const sv = S.profile.survey;
      return head('실전 모의시험', '실제 시험처럼 15문항을 이어서 답합니다. 문항마다 질문은 두 번까지 들을 수 있고, 피드백은 끝난 뒤 한꺼번에 나옵니다.') +
        '<section class="card"><h2>서베이: 주제 3개 이상 선택</h2><div class="chips">' + TOPICS.filter((t) => t.survey).map((t) => '<button class="chip ' + (sv.indexOf(t.id) >= 0 ? 'on' : '') + '" data-act="survey" data-arg="' + t.id + '">' + t.ko + '</button>').join('') + '</div>' +
        '<p class="fine">선택한 주제 중 3개가 출제됩니다. 구성: 자기소개 1 + 선택 주제 9 + 롤플레이 3 + 돌발 2. 문항당 최대 2분, 전체 20~30분.</p>' +
        '<label class="check"><input type="checkbox" id="mock-text"' + (S.profile.mockText ? ' checked' : '') + ' data-act="mock-text"> 질문 글자도 함께 보기 (실제 시험에는 글자가 나오지 않습니다)</label>' +
        '<div class="row"><button class="btn primary" data-act="mock-start"' + (sv.length >= 3 ? '' : ' disabled') + '>모의시험 시작</button></div>' +
        (micNote() ? '<p class="fine warn">' + micNote() + '</p>' : '') + '</section>' +
        '<section class="card"><h2>응시 기록</h2>' + (S.mocks.length ? '<ul class="qlist">' + S.mocks.map((m, i) => '<li><button data-act="mock-open" data-arg="' + i + '"><span>' + dayKey(m.t) + ' · ' + m.items.filter((x) => x.words > 0).length + '/' + m.items.length + '문항 답변</span><em>평균 ' + m.avgWords + '단어 · ' + esc(m.bandName) + '</em></button></li>').reverse().join('') + '</ul>' : '<p class="empty">아직 응시 기록이 없습니다.</p>') + '</section>';
    }
    if (K.result) return vMockResult(K.result, false);
    const q = ALLQ[K.ids[K.i]], it = K.items[K.i];
    let h = '<div class="prog"><i style="width:' + (K.i / K.ids.length) * 100 + '%"></i></div>' + head('문항 ' + (K.i + 1) + ' / ' + K.ids.length) + '<section class="card qcard">' +
      (S.profile.mockText || !(canSpeak || window.OPIC_AUDIO) ? '<h2 class="en q">' + esc(q.q) + '</h2>' : '<h2 class="q hidden-q">질문을 듣고 답하세요</h2>') +
      (canSpeak || window.OPIC_AUDIO ? '<div class="row"><button class="btn" data-act="mock-play"' + (K.plays >= 2 || K.phase === 'rec' ? ' disabled' : '') + '>▶ 질문 듣기 (남은 횟수 ' + (2 - K.plays) + ')</button></div>' : '') + '</section><section class="card">';
    if (K.phase === 'rec') h += '<div class="recbox"><div class="timer"><b id="rec-time">0:00</b><span> / 2:00</span></div><p id="rec-live" class="en live">말씀하세요. 듣고 있습니다.</p><button class="btn rec" data-act="mock-stop">답변 끝</button></div>';
    else if (it.done) h += '<p class="note good">답변을 저장했습니다 (' + it.words + '단어' + (it.sec ? ' · ' + fmtSec(it.sec) : '') + ').</p><div class="row"><button class="btn primary" data-act="mock-next">' + (K.i + 1 < K.ids.length ? '다음 문항' : '시험 끝내고 결과 보기') + '</button></div>';
    else h += (SR && !rec.denied ? '<div class="recbox"><button class="btn recstart" data-act="mock-rec">' + icon(NAV[3][3]) + '답변 시작</button></div>' : '<p class="fine warn">' + micNote() + '</p>') +
      '<details' + (SR && !rec.denied && !K.draft ? '' : ' open') + '><summary>마이크를 쓸 수 없다면 글로 답하기</summary><textarea id="ans-text" rows="4">' + esc(K.draft || '') + '</textarea><div class="row"><button class="btn" data-act="mock-typed">이 답변 저장</button></div></details>' +
      '<div class="row"><button class="btn ghost" data-act="mock-skip">이 문항 건너뛰기</button></div>';
    return h + '</section><button class="btn ghost" data-act="mock-quit">시험 중단</button>';
  }
  function finishMock() {
    const K = U.mock;
    const items = K.ids.map((id, i) => ({ qid: id, text: (K.items[i].text || '').slice(0, 700), sec: K.items[i].sec || 0 }));
    const res = items.map((it) => E.analyze(it.text, it.sec, ALLQ[it.qid], 's60'));
    items.forEach((it, i) => { it.words = res[i].words; it.band = res[i].band; if (res[i].words > 0) recordAttempt(ALLQ[it.qid], res[i], 's60', { mock: true }); });
    const ans = res.filter((r) => r.words > 0);
    const bands = ans.map((r) => r.band).sort();
    const med = bands.length ? bands[Math.floor((bands.length - 1) / 2)] : 0;
    const m = { t: Date.now(), survey: S.profile.survey.slice(), items, avgWords: Math.round(avg(ans, (r) => r.words)), bandName: ans.length ? ans[0] && ['단어·짧은 문장 단계', '문장 나열 단계', '문장 연결 단계', '문단 구성 단계'][med] : '답변 없음' };
    S.mocks.push(m);
    maybePromote(); save();
    K.result = m;
  }
  function vMockResult(m, old) {
    const res = m.items.map((it) => E.analyze(it.text, it.sec, ALLQ[it.qid], 's60'));
    const ans = res.filter((r) => r.words > 0);
    const totalSec = m.items.reduce((s, x) => s + (x.sec || 0), 0);
    const chk = {};
    ans.forEach((r) => r.checks.forEach((c) => { const k = c.label.replace(/ \(.*/, ''); const o = chk[k] || (chk[k] = { ok: 0, n: 0, tip: c.tip }); o.n++; if (c.ok) o.ok++; }));
    const rows = Object.keys(chk).map((k) => ({ k, rate: chk[k].ok / chk[k].n, o: chk[k] })).sort((a, b) => a.rate - b.rate);
    const tags = {};
    ans.forEach((r) => r.errors.forEach((e) => { if (!e.soft) tags[e.tag] = (tags[e.tag] || 0) + 1; }));
    const byType = {};
    m.items.forEach((it, i) => { const t = TYPE_KO[ALLQ[it.qid].type]; const o = byType[t] || (byType[t] = { w: 0, n: 0 }); o.w += res[i].words; o.n++; });
    const weakRows = rows.filter((r) => r.rate < 0.6).slice(0, 3);
    const wpms = ans.filter((r) => r.wpm).map((r) => r.wpm);
    let h = head('모의시험 결과', dayKey(m.t)) +
      '<div class="tiles"><div class="tile"><b>' + ans.length + '/' + m.items.length + '</b><span>답변한 문항</span></div><div class="tile"><b>' + fmtMin(totalSec) + '</b><span>말한 시간</span></div><div class="tile"><b>' + m.avgWords + '</b><span>문항당 평균 단어</span></div><div class="tile"><b>' + (wpms.length ? Math.round(avg(wpms, (x) => x)) : '–') + '</b><span>평균 분당 단어</span></div></div>' +
      '<section class="card"><h2>예상 수준과 근거</h2><div class="band"><strong>' + esc(m.bandName) + '</strong><p class="fine">문항별 참고 범위의 중간값입니다. 공식 OPIc 등급이 아니며, 앱이 측정한 분량·연결어·시제·구체성만 반영합니다. 발음과 유창성은 포함되지 않습니다.</p></div>' +
      '<p class="lbl">IH 목표 대비 항목별 통과율</p><ul class="bars">' + rows.map((r) => '<li><span>' + esc(r.k) + '</span><span class="bar ' + (r.rate < 0.6 ? 'low' : '') + '"><i style="width:' + r.rate * 100 + '%"></i></span><span class="num">' + r.o.ok + '/' + r.o.n + '</span></li>').join('') + '</ul>' +
      '<p class="lbl">질문 유형별 평균 단어 (IH 목표: 문항당 80단어 이상)</p><ul class="bars">' + Object.keys(byType).map((t) => { const w = Math.round(byType[t].w / byType[t].n); return '<li><span>' + t + '</span><span class="bar ' + (w < 80 ? 'low' : '') + '"><i style="width:' + Math.min(100, (w / 120) * 100) + '%"></i></span><span class="num">' + w + '</span></li>'; }).join('') + '</ul>' +
      (Object.keys(tags).length ? '<p class="lbl">감지된 오류 유형</p><p>' + Object.keys(tags).sort((a, b) => tags[b] - tags[a]).map((t) => '<span class="chip">' + t + ' ' + tags[t] + '건</span>').join(' ') + '</p>' : '') + '</section>' +
      '<section class="card"><h2>다음 모의시험에서 고칠 것</h2>' + (weakRows.length ? '<ol class="plain">' + weakRows.map((r) => '<li><strong>' + esc(r.k) + '</strong> (' + r.o.ok + '/' + r.o.n + ' 통과)<br>' + esc(r.o.tip) + '</li>').join('') + '</ol>' : ans.length ? '<p>모든 항목의 통과율이 60% 이상입니다. 답변 길이를 문항당 100단어 이상으로 늘려 보세요.</p>' : '<p>답변한 문항이 없습니다.</p>') +
      (ans.length < m.items.length ? '<p class="tip">답하지 못한 문항이 ' + (m.items.length - ans.length) + '개 있습니다. 실제 시험에서는 짧게라도 모든 문항에 답하는 것이 중요합니다.</p>' : '') + '</section>' +
      '<section class="card"><h2>문항별 피드백</h2>' + m.items.map((it, i) => { const q = ALLQ[it.qid], r = res[i]; return '<details class="mq"><summary><span class="num">' + (i + 1) + '</span> <span class="en">' + esc(q.q) + '</span> <em>' + r.words + '단어 · 점검 ' + r.passed + '/' + r.checks.length + '</em></summary>' + (r.words ? '<div class="inner">' + vFeedback(q, r, {}) + '</div>' : '<p class="empty">답변 없음</p><p class="lbl">IH 목표 답변</p><p class="en ans">' + esc(q.ih) + '</p>') + '</details>'; }).join('') + '</section>' +
      (old ? '' : '<div class="row"><button class="btn primary" data-act="mock-close">확인</button></div>');
    return h;
  }

  /* ---------- 학습 현황 ---------- */
  function vStats() {
    const st = S.profile.stage, pr = stageProgress();
    const total = Object.keys(S.days).reduce((s, k) => s + (S.days[k].sec || 0), 0);
    const days = []; for (let i = 13; i >= 0; i--) { const k = addDays(-i); days.push({ k, sec: (S.days[k] || {}).sec || 0 }); }
    const maxS = Math.max(60, Math.max.apply(null, days.map((d) => d.sec)));
    const at = S.attempts.slice(-20);
    const maxW = Math.max(100, Math.max.apply(null, at.map((a) => a.words).concat([0])));
    const pts = at.map((a, i) => (at.length > 1 ? (i / (at.length - 1)) * 300 : 150) + ',' + (80 - (a.words / maxW) * 72).toFixed(1));
    const weak = Object.keys(S.weak).sort((a, b) => S.weak[b] - S.weak[a]).slice(0, 8), maxWk = weak.length ? S.weak[weak[0]] : 1;
    const tp = TOPICS.map((t) => ({ ko: t.ko, n: t.qs.reduce((s, q) => s + countQ(q.id), 0) })), maxT = Math.max(1, Math.max.apply(null, tp.map((x) => x.n)));
    const delHead = (title, kind, on) => '<div class="cardhead"><h2>' + title + '</h2>' + (on ? '<button class="btn sm" data-act="clear-open" data-arg="' + kind + '">모두 지우기</button>' : '') + '</div>';
    const attRows = S.attempts.map((a, i) => ({ a, i })).slice(-20).reverse();
    const attCard = '<section class="card">' + delHead('답변 기록 (최근 ' + attRows.length + '개)', 'attempts', S.attempts.length) +
      (attRows.length ? '<ul class="dellist">' + attRows.map((x) => { const q = ALLQ[x.a.qid]; return '<li><span class="tt"><span class="en">' + esc(q ? q.q : x.a.qid) + '</span><em>' + dayKey(x.a.t) + ' · ' + x.a.words + '단어' + (x.a.mock ? ' · 모의시험' : '') + '</em></span><button class="btn sm" data-act="att-del" data-arg="' + x.i + '">지우기</button></li>'; }).join('') + '</ul>' +
        (S.attempts.length > 20 ? '<p class="fine">저장된 답변은 모두 ' + S.attempts.length + '개입니다. 「모두 지우기」는 전부 지웁니다.</p>' : '') : '<p class="empty">아직 기록이 없습니다.</p>') + '</section>';
    const mockCard = '<section class="card">' + delHead('모의시험 기록', 'mocks', S.mocks.length) +
      (S.mocks.length ? '<ul class="dellist">' + S.mocks.map((m, i) => '<li><span class="tt"><span>' + dayKey(m.t) + ' · ' + m.items.filter((x) => x.words > 0).length + '/' + m.items.length + '문항 답변</span><em>평균 ' + m.avgWords + '단어 · ' + esc(m.bandName) + '</em></span><button class="btn sm" data-act="mock-del" data-arg="' + i + '">지우기</button></li>').reverse().join('') + '</ul>' : '<p class="empty">아직 기록이 없습니다.</p>') + '</section>';
    return head('나의 학습 현황') +
      '<section class="card"><h2>학습 단계</h2><ol class="steps">' + STAGES.map((g) => '<li class="' + (g.n === st ? 'now' : g.n < st ? 'past' : '') + '"><b>' + g.n + '</b><span>' + g.name + '</span></li>').join('') + '</ol>' +
      (pr.items.length ? '<p class="lbl">' + (st + 1) + '단계로 올라가는 조건</p><ul class="bars">' + pr.items.map((i) => '<li><span>' + i.label + (i.note ? ' <em class="fine">' + i.note + '</em>' : '') + '</span><span class="bar"><i style="width:' + Math.min(100, (i.cur / i.need) * 100) + '%"></i></span><span class="num">' + i.cur + '/' + i.need + '</span></li>').join('') + '</ul>' : '<p class="fine">' + STAGES[3].pass + '</p>') +
      '<label class="lbl" for="stage-sel">단계 직접 바꾸기</label><select id="stage-sel" data-act="stage-set">' + STAGES.map((g) => '<option value="' + g.n + '"' + (g.n === st ? ' selected' : '') + '>' + g.n + '단계 · ' + g.name + '</option>').join('') + '</select></section>' +
      '<div class="tiles"><div class="tile"><b>' + streak() + '일</b><span>연속 학습</span></div><div class="tile"><b>' + fmtMin(total) + '</b><span>누적 말한 시간</span></div><div class="tile"><b>' + S.attempts.length + '</b><span>최근 저장된 답변</span></div><div class="tile"><b>' + learned() + '/' + DRILLS.length + '</b><span>익힌 문장</span></div></div>' +
      '<section class="card"><h2>최근 14일 말한 시간</h2><div class="cols">' + days.map((d) => '<div title="' + d.k + ' · ' + fmtMin(d.sec) + '"><i style="height:' + (d.sec / maxS) * 100 + '%"></i><span>' + Number(d.k.slice(8)) + '</span></div>').join('') + '</div><p class="fine">막대 최고 높이 = ' + fmtMin(maxS) + '</p></section>' +
      '<section class="card"><h2>답변 길이 변화 (최근 ' + at.length + '개)</h2>' + (at.length ? '<svg class="spark" viewBox="-6 0 312 88" role="img" aria-label="최근 답변의 단어 수 변화"><line x1="0" x2="300" y1="' + (80 - (80 / maxW) * 72) + '" y2="' + (80 - (80 / maxW) * 72) + '" class="goal"/><polyline points="' + pts.join(' ') + '"/>' + (pts.length ? '<circle cx="' + pts[pts.length - 1].split(',')[0] + '" cy="' + pts[pts.length - 1].split(',')[1] + '" r="4"/>' : '') + '</svg><p class="fine">점선 = 80단어(1분 답변 목표). 가장 최근 답변 ' + at[at.length - 1].words + '단어.</p>' : '<p class="empty">답변 기록이 쌓이면 그래프가 나타납니다.</p>') + '</section>' +
      attCard +
      '<section class="card">' + delHead('자주 틀리는 부분', 'weak', weak.length) + (weak.length ? '<ul class="weak">' + weak.map((w) => '<li><div class="wrow"><span>' + esc(w) + '</span><span class="bar low"><i style="width:' + (S.weak[w] / maxWk) * 100 + '%"></i></span><span class="num">' + S.weak[w] + '회</span><button class="btn sm" data-act="weak-del" data-arg="' + esc(w) + '">지우기</button></div>' + ((S.weakEx[w] || []).slice(0, 2).map((e) => '<p class="why"><span class="en bad">' + esc(e.found) + '</span>' + (e.fix ? ' → <span class="en good">' + esc(e.fix) + '</span>' : '') + ' · ' + esc(e.why) + '</p>').join('')) + '</li>').join('') + '</ul>' : '<p class="empty">아직 기록이 없습니다.</p>') + '</section>' +
      mockCard +
      '<section class="card"><h2>주제별 연습 횟수</h2><ul class="bars">' + tp.map((x) => '<li><span>' + x.ko + '</span><span class="bar"><i style="width:' + (x.n / maxT) * 100 + '%"></i></span><span class="num">' + x.n + '</span></li>').join('') + '</ul></section>' +
      '<section class="card"><h2>설정</h2><label class="lbl" for="rate">질문 읽는 속도 <span id="rate-v">' + (S.profile.rate || 0.85) + '</span>배</label><input id="rate" type="range" min="0.6" max="1.1" step="0.05" value="' + (S.profile.rate || 0.85) + '" data-act="rate">' +
      '<p class="lbl">읽어 주는 음성</p><div class="row"><span id="voice-name" class="chip">' + esc(voiceLabel()) + '</span><button class="btn sm" data-act="say" data-text="Hello. This is a sound test. Can you hear me?">▶ 소리 시험</button></div>' +
      '<p class="lbl">저장 위치</p><p><span id="sync-chip" class="chip"></span></p>' +
      '<p class="lbl">학습 기록 백업</p><div class="row"><button class="btn" data-act="backup">기록 복사</button><button class="btn" data-act="restore-open">기록 붙여넣어 복원</button></div>' +
      '<p class="lbl">기록 지우기</p><div class="row"><button class="btn" data-act="clear-open" data-arg="drills">문장 훈련 기록 지우기</button><button class="btn danger" data-act="reset-open">전체 기록 모두 지우기</button></div>' +
      '<p class="fine">전체 기록을 지우면 단계, 말한 시간, 답변, 익힌 문장, 모의시험 기록이 모두 사라집니다.</p></section>';
  }
  function vModal() {
    const m = U.modal;
    if (m === 'reset') return '<div class="modal"><div class="card"><h2>학습 기록을 모두 지울까요?</h2><p>단계, 답변 기록, 익힌 문장이 모두 사라지고 되돌릴 수 없습니다.</p><div class="row"><button class="btn danger" data-act="reset-do">모두 지우기</button><button class="btn" data-act="modal-close">취소</button></div></div></div>';
    if (m === 'quit') return '<div class="modal"><div class="card"><h2>모의시험을 중단할까요?</h2><p>지금까지 답한 내용은 저장되지 않습니다.</p><div class="row"><button class="btn danger" data-act="quit-do">중단</button><button class="btn" data-act="modal-close">계속 응시</button></div></div></div>';
    if (m && m.indexOf('clear:') === 0) {
      const k = m.slice(6), name = { attempts: '답변 기록', weak: '자주 틀리는 부분 기록', mocks: '모의시험 기록', drills: '문장 훈련 기록' }[k];
      return '<div class="modal"><div class="card"><h2>' + name + '을 모두 지울까요?</h2><p>지운 기록은 되돌릴 수 없습니다.' + (k === 'drills' ? ' 익힌 문장 수가 0으로 돌아갑니다.' : '') + '</p><div class="row"><button class="btn danger" data-act="clear-do" data-arg="' + k + '">모두 지우기</button><button class="btn" data-act="modal-close">취소</button></div></div></div>';
    }
    if (m === 'restore') return '<div class="modal"><div class="card"><h2>기록 복원</h2><p>「기록 복사」로 복사해 둔 내용을 붙여 넣으세요. 지금 기록은 덮어씁니다.</p><textarea id="restore-text" rows="6"></textarea><div class="row"><button class="btn primary" data-act="restore-do">복원</button><button class="btn" data-act="modal-close">취소</button></div></div></div>';
    return '';
  }

  /* ---------- 동작 ---------- */
  function liveRec(onEnd, max, single) {
    return recStart({ max, single,
      onTick: (s) => { const el = $('#rec-time'); if (el) el.textContent = fmtSec(s); },
      onText: (t) => { const el = $('#rec-live'); if (el) el.textContent = t || '말씀하세요. 듣고 있습니다.'; const di = $('#drill-in'); if (di && single) di.value = t; },
      onEnd });
  }
  function rateDrill(v) {
    const D = U.drill, id = D.ids[D.i], s = S.drills[id] || { box: 0, due: today(), right: 0, wrong: 0 };
    if (v === 2) { s.box = Math.min(5, s.box + 1); s.due = addDays([1, 1, 3, 7, 14, 30][s.box]); s.right++; }
    else if (v === 1) { s.due = addDays(1); s.wrong++; }
    else { s.box = 0; s.due = today(); s.wrong++; if (D.ids.filter((x) => x === id).length < 2) D.ids.push(id); }
    S.drills[id] = s;
    dayRec().drill++;
    maybePromote(); save();
    D.i++; D.res = null; D.text = ''; D.gaveUp = false;
    if (D.i >= D.ids.length) { U.drill = null; toast('문장 훈련을 마쳤습니다.'); }
  }
  const ACT = {
    nav: (a) => go(a),
    say: (a, el) => { speak(el.dataset.text); return false; },
    tab: (a) => { U.tab = a; U.drill = null; },
    cat: (a) => { U.cat = a; },
    filter: (a) => { U.filter = a; },
    back: () => {
      if (U.modal) { U.modal = null; return; }
      if (U.view === 'mock' && U.mock && !U.mock.result && U.openMock == null) { U.modal = 'quit'; return; }
      if (subOf()) { if (onSubEntry()) { history.back(); return false; } closeTop(); return; }
      const prev = viewHist.pop(); backing = true; go(prev && prev !== U.view ? prev : 'today'); return false;
    },
    'quit-do': () => { U.modal = null; ACT['mock-quit'](); },
    topic: (a) => { const had = !!U.topic; U.topic = a || null; if (a && !had) enterSub(); window.scrollTo(0, 0); },
    'start-q': (a) => { startQ(a); return false; },
    'speak-random': () => { const SG = STAGES[S.profile.stage - 1]; const id = pickQs(SG.types, 1, (t) => S.profile.stage >= 3 || t.id !== 'sudden')[0]; startQ(id); return false; },
    'speak-weak': () => { const t = TOPICS.slice().sort((a, b) => a.qs.reduce((s, q) => s + countQ(q.id), 0) - b.qs.reduce((s, q) => s + countQ(q.id), 0))[0]; const q = t.qs.slice().sort((a, b) => countQ(a.id) - countQ(b.id))[0]; startQ(q.id); return false; },

    'drill-start': () => { const ids = drillQueue(U.cat); if (!ids.length) { toast('오늘 복습할 문장을 모두 마쳤습니다. 다른 범주를 골라 보세요.'); return; } U.drill = { ids, i: 0, res: null, text: '' }; enterSub(); },
    'drill-mic': () => {
      if (rec.on) { recStop(); return false; }
      const ok = liveRec((t) => { const tgt = U.diag || U.drill; if (tgt) tgt.text = t; render(); }, 15, true);
      if (!ok) toast(micNote() || '마이크를 시작하지 못했습니다.');
    },
    'drill-check': () => { const D = U.drill; D.text = $('#drill-in').value.trim(); if (!D.text) { toast('먼저 영어로 말하거나 입력하세요. 모르면 「모르겠어요」를 누르세요.'); return false; } D.res = E.similarity(D.text, DRILLS.find((d) => d.id === D.ids[D.i])); },
    'drill-giveup': () => { const D = U.drill; D.gaveUp = true; D.text = ''; D.res = E.similarity('', DRILLS.find((d) => d.id === D.ids[D.i])); },
    'drill-rate': (a) => rateDrill(Number(a)),
    'drill-quit': () => ACT.back(),
    'phr-del': (a) => { delete S.phrases[a]; save(); },
    'phr-done': () => { dayRec().done.phr = true; save(); toast('표현 복습을 기록했습니다.'); },

    'ans-close': () => ACT.back(),
    'ans-toggle': (a) => { U.A[a] = !U.A[a]; keepText(); },
    'ans-mode': (a) => { U.A.mode = a; keepText(); },
    'ans-hint': () => { U.A.hint = (U.A.hint + 1) % 4; keepText(); },
    'ans-rec': () => {
      const A = U.A; A.phase = 'rec'; A.text = ''; render();
      const ok = liveRec((t, sec) => { A.text = t; A.sec = t ? sec : null; A.phase = 'idle'; render(); if (!t && !micNote()) toast('인식된 말이 없습니다. 마이크에 조금 더 가까이 말해 보세요.'); }, 150);
      if (!ok) { A.phase = 'idle'; render(); toast(micNote() || '마이크를 시작하지 못했습니다.'); }
      return false;
    },
    'ans-stop': () => { recStop(); return false; },
    'ans-analyze': () => { analyzeAnswer(); return false; },
    'ans-retry': () => { const A = U.A; A.phase = 'idle'; A.text = ''; A.sec = null; A.fb = null; A.hint = 0; window.scrollTo(0, 0); },
    'ans-next': () => { ACT['speak-random'](); return false; },

    'diag-start': () => { U.diag = { step: 0, right: 0, text: '' }; },
    'diag-skip': () => { S.profile.diagnosed = true; S.profile.stage = 1; save(); },
    'diag-next': (a) => {
      const G = U.diag, x = DRILLS.find((d) => d.id === DIAG_DRILLS[G.step]);
      const t = a === 'skip' ? '' : $('#drill-in').value.trim();
      if (!t && a !== 'skip') { toast('영어로 말하거나 입력하세요. 모르면 「모르겠어요」를 누르세요.'); return false; }
      if (t && E.similarity(t, x).score >= 0.7) G.right++;
      G.step++; G.text = '';
    },
    'diag-rec': () => {
      const G = U.diag; G.rec = true; render();
      const ok = liveRec((t, sec) => { G.rec = false; G.ans = t; G.ansSec = t ? sec : 0; render(); }, 45);
      if (!ok) { G.rec = false; render(); toast(micNote() || '마이크를 시작하지 못했습니다.'); }
      return false;
    },
    'diag-stop': () => { recStop(); return false; },
    'diag-finish': () => {
      const G = U.diag, t = $('#ans-text').value.trim();
      const r = E.analyze(t, G.ans === t ? G.ansSec : null, ALLQ.intro1, 's30');
      G.words = r.words; G.sec = r.sec; G.conn = r.conn.length;
      G.stage = r.words < 15 || G.right <= 2 ? 1 : r.words < 40 ? 2 : r.words < 80 ? 3 : 4;
      if (r.words > 0) recordAttempt(ALLQ.intro1, r, 's30');
      G.step++;
    },
    'diag-done': () => { S.profile.stage = U.diag.stage; S.profile.diagnosed = true; U.diag = null; save(); go('today'); return false; },

    survey: (a) => { const sv = S.profile.survey, i = sv.indexOf(a); if (i >= 0) sv.splice(i, 1); else sv.push(a); save(); },
    'mock-text': (a, el) => { S.profile.mockText = el.checked; save(); return false; },
    'mock-start': () => { const ids = buildMock(S.profile.survey); U.mock = { ids, i: 0, plays: 0, phase: 'idle', items: ids.map(() => ({ text: '', sec: 0, words: 0, done: false })) }; window.scrollTo(0, 0); },
    'mock-play': () => { const K = U.mock; if (K.plays < 2) { K.plays++; speak(ALLQ[K.ids[K.i]].q); } },
    'mock-rec': () => {
      const K = U.mock; K.phase = 'rec'; render();
      const ok = liveRec((t, sec) => { const it = K.items[K.i]; it.text = t; it.sec = t ? sec : 0; it.words = E.tokenize(t).length; it.done = !!t; K.phase = 'idle'; render(); if (!t) toast('인식된 말이 없습니다. 다시 답하거나 글로 입력하세요.'); }, 120);
      if (!ok) { K.phase = 'idle'; render(); toast(micNote() || '마이크를 시작하지 못했습니다.'); }
      return false;
    },
    'mock-stop': () => { recStop(); return false; },
    'mock-typed': () => { const K = U.mock, t = $('#ans-text').value.trim(); if (!t) return false; const it = K.items[K.i]; it.text = t; it.sec = 0; it.words = E.tokenize(t).length; it.done = true; },
    'mock-skip': () => { ACT['mock-next'](); },
    'mock-next': () => { const K = U.mock; stopSpeak(); K.draft = ''; if (K.i + 1 < K.ids.length) { K.i++; K.plays = 0; K.phase = 'idle'; } else finishMock(); window.scrollTo(0, 0); },
    'mock-quit': () => { if (rec.on) recStop(); U.mock = null; toast('모의시험을 중단했습니다. 기록은 저장되지 않았습니다.'); },
    'mock-close': () => { U.mock = null; },
    'mock-open': (a) => { if (a === '') return ACT.back(); U.openMock = Number(a); enterSub(); window.scrollTo(0, 0); },

    'stage-set': (a, el) => { S.profile.stage = Number(el.value); delete dayRec().plan; save(); },
    rate: (a, el) => { S.profile.rate = Number(el.value); $('#rate-v').textContent = el.value; save(); return false; },
    backup: () => {
      const txt = JSON.stringify(S);
      const fail = () => { U.modal = 'restore'; render(); $('#restore-text').value = txt; toast('자동 복사가 막혀 있습니다. 아래 내용을 직접 복사해 보관하세요.'); };
      try { navigator.clipboard.writeText(txt).then(() => toast('학습 기록을 복사했습니다. 메모장 등에 붙여 넣어 보관하세요.'), fail); } catch (e) { fail(); }
      return false;
    },
    'restore-open': () => { U.modal = 'restore'; },
    'restore-do': () => { try { const j = JSON.parse($('#restore-text').value); if (!j || j.v !== 1) throw 0; S = Object.assign(fresh(), j); save(); U.modal = null; toast('기록을 복원했습니다.'); } catch (e) { toast('복원할 수 없는 내용입니다. 「기록 복사」로 복사한 내용을 그대로 붙여 넣으세요.'); return false; } },
    'reset-open': () => { U.modal = 'reset'; },
    'clear-open': (a) => { U.modal = 'clear:' + a; },
    'clear-do': (a) => {
      if (a === 'attempts') S.attempts = [];
      else if (a === 'weak') { S.weak = {}; S.weakEx = {}; }
      else if (a === 'mocks') { S.mocks = []; U.openMock = null; }
      else if (a === 'drills') S.drills = {};
      U.modal = null; save(); toast('지웠습니다.');
    },
    'att-del': (a) => { S.attempts.splice(Number(a), 1); save(); },
    'weak-del': (a) => { delete S.weak[a]; delete S.weakEx[a]; save(); },
    'mock-del': (a) => { S.mocks.splice(Number(a), 1); U.openMock = null; save(); },
    'reset-do': () => { S = fresh(); save(); U.modal = null; U.A = null; U.drill = null; U.mock = null; go('today'); return false; },
    'modal-close': () => { U.modal = null; },
  };
  function keepText() { const ta = $('#ans-text'); if (ta && U.A) U.A.text = ta.value; }

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled || /^(SELECT|INPUT)$/.test(el.tagName)) return;
    const f = ACT[el.dataset.act]; if (!f) return;
    if (f(el.dataset.arg, el) !== false) render();
  });
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (!el.dataset || !el.dataset.act || !/^(SELECT|INPUT)$/.test(el.tagName)) return;
    const f = ACT[el.dataset.act];
    if (f && f(el.dataset.arg, el) !== false) render();
  });
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el.id === 'ans-text' && U.A && !U.diag) { U.A.text = el.value; const b = $('#ans-go'); if (b) b.disabled = !el.value.trim(); }
    if (el.id === 'rate') { $('#rate-v').textContent = el.value; }
    if (el.id === 'ans-text' && U.mock && !U.A) U.mock.draft = el.value;
    if (el.id === 'ans-text' && U.diag) U.diag.ans = el.value;
    if (el.id === 'drill-in') { const tgt = U.diag || U.drill; if (tgt) tgt.text = el.value; }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.id === 'drill-in') { e.preventDefault(); (ACT[U.diag ? 'diag-next' : 'drill-check']() !== false) && render(); }
  });
  window.addEventListener('hashchange', route);
  // 폰·브라우저의 뒤로 버튼: 같은 메뉴 안에서 한 단계 들어가 있었다면 그 단계를 닫는다
  window.addEventListener('popstate', (e) => {
    if (e.state && e.state.sub) return;
    let h = (location.hash || '#today').slice(1); if (h === 'basics-phrases') h = 'basics';
    if (h === U.view && subOf()) { closeTop(); render(); }
  });
  if (canSpeak) {
    loadVoices();
    try { speechSynthesis.addEventListener('voiceschanged', () => { loadVoices(); const el = $('#voice-name'); if (el) el.textContent = voiceLabel(); }); } catch (e) { /* 무시 */ }
  }

  shell();
  route();
  cloudInit();
})();
