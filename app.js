let gameCode = 'DOLPHIN';
const ADMIN_PASSWORD = 'Eve';
let adminUnlocked = false;
let pendingAction = null;
const SERVER = location.protocol.startsWith('http');
const API = 'api.php';
let saveTimer = null;
let pollTimer = null;

const DB_NAME = 'dolphin_challenge';
const STORE = 'games';
const LS_PREFIX = 'ddc_game_';
let db = null;
const memCache = {};

function openDB() {
  return new Promise(resolve => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = e => {
        const d = e.target.result;
        if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE);
      };
      req.onsuccess = e => { db = e.target.result; resolve(true); };
      req.onerror = () => resolve(false);
    } catch (e) { resolve(false); }
  });
}
function dbGetAll() {
  return new Promise(resolve => {
    if (!db) return resolve([]);
    try {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    } catch (e) { resolve([]); }
  });
}
function dbPut(code, data) {
  if (!db) return;
  try { db.transaction(STORE, 'readwrite').objectStore(STORE).put(data, code); } catch (e) { }
}
function lsLoad(code) {
  try { const raw = localStorage.getItem(LS_PREFIX + code); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
}
function lsSave(code, data) {
  try { localStorage.setItem(LS_PREFIX + code, JSON.stringify(data)); } catch (e) { }
}
function loadState(code) {
  gameCode = (code || gameCode || 'DOLPHIN').toUpperCase();
  if (memCache[gameCode]) { memCache[gameCode].activeTeam = loadActive(gameCode); return memCache[gameCode]; }
  let data = db ? null : lsLoad(gameCode);
  if (data && data.gameCode) { data.activeTeam = loadActive(gameCode); memCache[gameCode] = data; return data; }
  const fresh = { teams: [], activeTeam: loadActive(gameCode), config: defaultConfig(), gameStarted: false, winner: null, gameCode };
  memCache[gameCode] = fresh;
  return fresh;
}
function activeKey(code) { return 'ddc_active_' + code; }
function loadActive(code) { try { return localStorage.getItem(activeKey(code)); } catch (e) { return null; } }
function storeActive(code, name) { try { if (name) localStorage.setItem(activeKey(code), name); else localStorage.removeItem(activeKey(code)); } catch (e) { } }
function setActiveTeam(name) {
  state.activeTeam = name || null;
  storeActive(gameCode, state.activeTeam);
}
function saveState() {
  if (!state) return;
  state.gameCode = gameCode;
  memCache[gameCode] = state;
  if (SERVER) { scheduleServerSave(); return; }
  if (db) dbPut(gameCode, state); else lsSave(gameCode, state);
}
function saveProgress() {
  if (!state) return;
  const t = activeTeamObj();
  memCache[gameCode] = state;
  if (SERVER) {
    fetch(API + '?action=progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gameCode, team: state.activeTeam, index: t ? t.index : 0, completed: t ? !!t.completed : false, winner: state.winner })
    }).catch(() => { });
    return;
  }
  if (db) dbPut(gameCode, state); else lsSave(gameCode, state);
}
function scheduleServerSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fetch(API + '?action=save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(state) }).catch(() => { });
  }, 150);
}
async function fetchState(code) {
  try {
    const r = await fetch(API + '?code=' + encodeURIComponent(code));
    const data = await r.json();
    if (!data || typeof data !== 'object') throw new Error('bad');
    if (!data.config) data.config = defaultConfig();
    if (!data.gameCode) data.gameCode = code;
    const active = loadActive(data.gameCode);
    data.activeTeam = (active && data.teams.find(t => t.name === active)) ? active : null;
    memCache[data.gameCode] = data;
    gameCode = data.gameCode;
    return data;
  } catch (e) {
    return { teams: [], activeTeam: null, config: defaultConfig(), gameStarted: false, winner: null, gameCode: code };
  }
}
function stateSignature(s) {
  return JSON.stringify({ t: s.teams.map(x => [x.name, x.routeId, x.index, x.completed]), g: s.gameStarted, w: s.winner, c: s.config });
}
function startPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(async () => {
    if (!SERVER || !state) return;
    const localActive = state.activeTeam;
    const prevSig = stateSignature(state);
    const latest = await fetchState(gameCode);
    if (localActive && latest.teams.find(t => t.name === localActive)) latest.activeTeam = localActive;
    const changed = stateSignature(latest) !== prevSig;
    state = latest;
    if (!changed) return;
    const scr = document.querySelector('.screen.active');
    if (scr && scr.id === 'home') {
      if (!adminUnlocked) renderGuest(); else { renderChips(); renderAdminStatus(); }
    }
  }, 3000);
}
const defaultConfig = () => ({
  questions: [
    { id: 'q1', text: 'What do dolphins use to communicate with each other?', options: ['Whistles and clicks', 'Songs only', 'Hand signals', 'Drums'], correct: 0, clue: '🐳', clueText: 'Look near the school library', code: 'LIB123' },
    { id: 'q2', text: 'Which ocean creature is a dolphin most closely related to?', options: ['Shark', 'Whale', 'Seal', 'Penguin'], correct: 1, clue: '📚', clueText: 'Check the classroom bookshelf', code: 'BOOK42' },
    { id: 'q3', text: 'How do dolphins hunt together?', options: ['Alone', 'In pods using teamwork', 'With nets', 'By hiding'], correct: 1, clue: '🎨', clueText: 'Visit the art room', code: 'ART99' },
    { id: 'q4', text: 'What is a group of dolphins called?', options: ['A herd', 'A pod', 'A pack', 'A school'], correct: 1, clue: '🏃', clueText: 'Head to the gym', code: 'GYM7' },
  ],
  routes: [
    { id: 'A', name: 'Route A', questionIds: ['q1', 'q2', 'q3', 'q4'], final: 'the library' },
    { id: 'B', name: 'Route B', questionIds: ['q2', 'q4', 'q1', 'q3'], final: 'the library' },
    { id: 'C', name: 'Route C', questionIds: ['q3', 'q1', 'q4', 'q2'], final: 'the library' },
  ],
  startLocation: 'classroom',
  finalDestination: 'the library',
});

let state;

function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
  if (id === 'home') { if (!adminUnlocked) renderGuest(); else { renderChips(); renderAdminStatus(); } }
}

function activeTeamObj() { return state.teams.find(t => t.name === state.activeTeam); }

function assignRoute() {
  if (!state.config.routes || state.config.routes.length === 0) return 'A';
  const counts = state.config.routes.map(r => ({ r, n: state.teams.filter(t => t.routeId === r.id).length }));
  counts.sort((a, b) => a.n - b.n);
  return counts[0].r.id;
}

// Password gate
function requireAdmin(action) {
  if (adminUnlocked) { action(); return; }
  pendingAction = action;
  const overlay = document.getElementById('passwordOverlay');
  overlay.classList.remove('hidden');
  document.getElementById('passwordInput').value = '';
  document.getElementById('passwordError').textContent = '';
  document.getElementById('passwordInput').focus();
}
function closePasswordOverlay() {
  document.getElementById('passwordOverlay').classList.add('hidden');
  pendingAction = null;
}
function setAdmin(on) {
  adminUnlocked = on;
  const btn = document.getElementById('loginBtn');
  if (btn) btn.textContent = on ? '🚪 Logout' : '🔑 Login';
  ['gameCodeInput', 'teamNameInput', 'teamChips', 'addTeamBtn', 'startBtn', 'quizMasterToggle', 'resetGameHome'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('hidden', !on);
  });
  const gp = document.getElementById('guestPanel');
  if (gp) gp.classList.toggle('hidden', on);
  const as = document.getElementById('adminStatus');
  if (as) as.classList.toggle('hidden', !on);
  if (!on) renderGuest(); else { renderChips(); renderAdminStatus(); }
}

function gameActive() { return !!(state.gameStarted && state.teams.length); }

function statusHtml() {
  if (state.teams.length === 0) return '<strong>No game active</strong>';
  if (state.gameStarted) {
    return `🏁 <strong>Game Started</strong> &nbsp;|&nbsp; Code: <strong>${escapeHtml(gameCode)}</strong>`;
  }
  return `✅ <strong>Game Active</strong> &nbsp;|&nbsp; ⏳ <strong>Not started yet</strong> &nbsp;|&nbsp; Code: <strong>${escapeHtml(gameCode)}</strong>`;
}

function renderAdminStatus() {
  const el = document.getElementById('adminStatus');
  if (el) el.innerHTML = statusHtml();
}

function renderGuest() {
  const status = document.getElementById('guestStatus');
  const teamsEl = document.getElementById('guestTeams');
  if (!status || !teamsEl) return;
  if (state.teams.length === 0) {
    status.innerHTML = '<strong>No game active</strong>';
    teamsEl.innerHTML = '';
    return;
  }
  const joined = state.activeTeam ? ` &nbsp;|&nbsp; Joined: <strong>${escapeHtml(state.activeTeam)}</strong>` : '';
  status.innerHTML = `${statusHtml()}${joined}`;
  teamsEl.innerHTML = state.teams.map(t => {
    const sel = t.name === state.activeTeam ? ' selected' : '';
    return `<button class="guest-team-btn${sel}" data-team="${escapeHtml(t.name)}">${escapeHtml(t.name)}</button>`;
  }).join('');
  teamsEl.querySelectorAll('.guest-team-btn').forEach(b => b.addEventListener('click', () => {
    setActiveTeam(b.dataset.team);
    renderGuest();
    if (!state.gameStarted) return;
    const t = activeTeamObj();
    if (t && t.completed) showFinal(); else renderQuestion();
  }));
}
document.getElementById('loginBtn').addEventListener('click', () => {
  if (adminUnlocked) { setAdmin(false); return; }
  requireAdmin(() => {});
});
document.getElementById('passwordSubmit').addEventListener('click', () => {
  const val = document.getElementById('passwordInput').value;
  if (val === ADMIN_PASSWORD) {
    setAdmin(true);
    closePasswordOverlay();
    if (pendingAction) { const a = pendingAction; pendingAction = null; a(); }
  } else {
    document.getElementById('passwordError').textContent = 'Wrong password';
  }
});
document.getElementById('passwordCancel').addEventListener('click', closePasswordOverlay);
document.getElementById('passwordInput').addEventListener('keydown', e => {
  if (e.key === 'Enter') document.getElementById('passwordSubmit').click();
});

// Home
async function switchCode(code) {
  const c = (code || '').trim();
  if (!c || c.toUpperCase() === gameCode) return;
  state = SERVER ? await fetchState(c) : loadState(c);
  if (!SERVER) saveState();
}
const teamNameInput = document.getElementById('teamNameInput');
document.getElementById('addTeamBtn').addEventListener('click', () => {
  requireAdmin(async () => {
    await switchCode(document.getElementById('gameCodeInput').value);
    const name = teamNameInput.value.trim();
    if (!name) { alert('Enter a team name'); return; }
    if (state.teams.find(t => t.name === name)) { alert('Team already added'); return; }
    state.teams.push({ name, routeId: assignRoute(), index: 0, completed: false });
    teamNameInput.value = '';
    saveState();
    renderChips();
  });
});
function renderChips() {
  document.getElementById('teamChips').innerHTML = state.teams.map((t, i) => `<span class="chip">${escapeHtml(t.name)} <button data-i="${i}" class="chip-x">x</button></span>`).join(' ');
  document.querySelectorAll('.chip-x').forEach(b => b.addEventListener('click', () => {
    state.teams.splice(parseInt(b.dataset.i), 1);
    saveState();
    renderChips();
  }));
  renderAdminStatus();
}

document.getElementById('startBtn').addEventListener('click', () => {
  requireAdmin(async () => {
    await switchCode(document.getElementById('gameCodeInput').value);
    if (state.teams.length === 0) { alert('Add at least one team'); return; }
    state.gameStarted = true;
    if (!state.activeTeam) setActiveTeam(state.teams[0].name);
    saveState();
    renderChips();
    showScreen('home');
  });
});

function renderQuestion() {
  const t = activeTeamObj();
  const route = state.config.routes.find(r => r.id === t.routeId);
  if (t.index >= route.questionIds.length) { showFinal(); return; }
  const qid = route.questionIds[t.index];
  const q = state.config.questions.find(x => x.id === qid);
  document.getElementById('qProgress').textContent = `Team: ${t.name} | Question ${t.index + 1} of ${route.questionIds.length}`;
  document.getElementById('qText').textContent = q.text;
  const opts = document.getElementById('qOptions');
  opts.innerHTML = '';
  q.options.forEach((o, i) => {
    const b = document.createElement('button');
    b.className = 'option-btn';
    b.textContent = o;
    b.dataset.idx = i;
    b.addEventListener('click', () => {
      opts.querySelectorAll('.option-btn').forEach(x => x.classList.remove('selected'));
      b.classList.add('selected');
    });
    opts.appendChild(b);
  });
  document.getElementById('qFeedback').textContent = '';
  document.getElementById('qFeedback').className = 'feedback';
  document.getElementById('timerBox').classList.add('hidden');
  const btn = document.getElementById('submitAnswerBtn');
  btn.disabled = false;
  btn.onclick = () => checkAnswer(q, t);
  showScreen('question');
}

function checkAnswer(q, t) {
  const sel = document.querySelector('#qOptions .option-btn.selected');
  if (!sel) { alert('Select an answer'); return; }
  const idx = parseInt(sel.dataset.idx);
  const btn = document.getElementById('submitAnswerBtn');
  if (idx === q.correct) {
    document.getElementById('qFeedback').textContent = 'Correct! Great teamwork!';
    document.getElementById('qFeedback').className = 'feedback ok';
    setTimeout(() => showClue(q), 600);
  } else {
    document.getElementById('qFeedback').textContent = 'Not quite — try again after the timer.';
    document.getElementById('qFeedback').className = 'feedback bad';
    btn.disabled = true;
    let n = 20;
    const box = document.getElementById('timerBox');
    box.classList.remove('hidden');
    document.getElementById('timerNum').textContent = n;
    const iv = setInterval(() => {
      n--;
      document.getElementById('timerNum').textContent = n;
      if (n <= 0) {
        clearInterval(iv);
        box.classList.add('hidden');
        btn.disabled = false;
      }
    }, 1000);
  }
}

function showClue(q) {
  document.getElementById('clueTitle').textContent = 'Correct! Great teamwork!';
  const img = document.getElementById('clueImg');
  if (q.clue && q.clue.startsWith('http')) {
    img.innerHTML = `<img src="${q.clue}" alt="clue">`;
  } else {
    img.textContent = q.clue || '📍';
  }
  document.getElementById('clueText').textContent = q.clueText;
  document.getElementById('codeInput').value = '';
  document.getElementById('codeFeedback').textContent = '';
  document.getElementById('codeFeedback').className = 'feedback';
  document.getElementById('submitCodeBtn').onclick = () => checkCode(q);
  showScreen('clue');
}

function checkCode(q) {
  const val = document.getElementById('codeInput').value.trim();
  const fb = document.getElementById('codeFeedback');
  if (val.toUpperCase() === String(q.code).toUpperCase()) {
    fb.textContent = 'Code accepted! Next question unlocked!';
    fb.className = 'feedback ok';
    const t = activeTeamObj();
    t.index++;
    saveProgress();
    setTimeout(() => renderQuestion(), 800);
  } else {
    fb.textContent = 'Code incorrect. Check the code and try again.';
    fb.className = 'feedback bad';
  }
}

function showFinal() {
  const t = activeTeamObj();
  const route = state.config.routes.find(r => r.id === t.routeId);
  document.getElementById('finalDest').textContent = route.final;
  t.completed = true;
  saveProgress();
  showScreen('final');
}

document.getElementById('foundDolphinBtn').addEventListener('click', () => {
  const t = activeTeamObj();
  if (!state.winner) state.winner = t.name;
  saveProgress();
  if (state.winner === t.name) {
    document.getElementById('winnerName').textContent = t.name;
    showScreen('victory');
    launchConfetti();
  } else {
    showScreen('complete');
  }
});

document.getElementById('homeBtn1').addEventListener('click', () => { setActiveTeam(null); showScreen('home'); });
document.getElementById('homeBtn2').addEventListener('click', () => { setActiveTeam(null); showScreen('home'); });

// Teacher panel
document.getElementById('applyCodeBtn').addEventListener('click', async () => {
  const code = document.getElementById('tpGameCode').value.trim();
  if (!code) return;
  await switchCode(code);
  setActiveTeam(loadActive(gameCode));
  renderTeacher();
  alert('Switched to game code: ' + gameCode);
});
document.getElementById('resetGameHome').addEventListener('click', () => {
  requireAdmin(() => {
    if (!confirm('Reset game? All team progress will be lost.')) return;
    state = { teams: [], activeTeam: null, config: state.config, gameStarted: false, winner: null };
    storeActive(gameCode, null);
    saveState();
    showScreen('home');
  });
});
document.getElementById('quizMasterToggle').addEventListener('click', () => { requireAdmin(() => { document.getElementById('quizMasterPanel').classList.remove('hidden'); renderTeacher(); }); });
document.getElementById('closeTeacher').addEventListener('click', () => { document.getElementById('quizMasterPanel').classList.add('hidden'); });

function renderTeacher() {
  document.getElementById('tpGameCode').value = gameCode;
  // teams
  const tl = document.getElementById('teamList');
  tl.innerHTML = state.teams.map(t => `<div class="team-item">${t.name} — ${t.routeId} — Q${t.index + 1}${t.completed ? ' (done)' : ''}</div>`).join('') || '<em>No teams yet</em>';
  // questions
  const ql = document.getElementById('qList');
  ql.innerHTML = state.config.questions.map(q => `
    <div class="q-item">
      <input class="tp" data-qid="${q.id}" data-field="text" value="${escapeHtml(q.text)}">
      ${q.options.map((o, i) => `<input class="tp" data-qid="${q.id}" data-field="opt${i}" value="${escapeHtml(o)}">`).join('')}
      <label>Correct index (0-3): <input class="tp" style="width:60px" data-qid="${q.id}" data-field="correct" value="${q.correct}"></label>
      <input class="tp" data-qid="${q.id}" data-field="clue" value="${escapeHtml(q.clue)}" placeholder="clue emoji/url">
      <input class="tp" data-qid="${q.id}" data-field="clueText" value="${escapeHtml(q.clueText)}" placeholder="clue text">
      <input class="tp" data-qid="${q.id}" data-field="code" value="${escapeHtml(q.code)}" placeholder="secret code">
    </div>`).join('');
  ql.querySelectorAll('input.tp').forEach(inp => {
    inp.addEventListener('change', (e) => {
      const qid = inp.dataset.qid; const field = inp.dataset.field;
      const q = state.config.questions.find(x => x.id === qid);
      if (field === 'text') q.text = inp.value;
      else if (field.startsWith('opt')) q.options[parseInt(field.slice(3))] = inp.value;
      else if (field === 'correct') q.correct = parseInt(inp.value);
      else q[field] = inp.value;
      saveState();
    });
  });
  // routes
  const rl = document.getElementById('routeList');
  rl.innerHTML = state.config.routes.map(r => `
    <div class="route-item">
      Name: <input class="tp" data-rid="${r.id}" data-field="name" value="${escapeHtml(r.name)}">
      ID: <input class="tp" style="width:60px" data-rid="${r.id}" data-field="id" value="${escapeHtml(r.id)}">
      Question IDs (comma): <input class="tp" data-rid="${r.id}" data-field="qids" value="${r.questionIds.join(',')}">
      Final destination: <input class="tp" data-rid="${r.id}" data-field="final" value="${escapeHtml(r.final)}">
    </div>`).join('');
  rl.querySelectorAll('input.tp').forEach(inp => {
    inp.addEventListener('change', () => {
      const r = state.config.routes.find(x => x.id === inp.dataset.rid);
      if (inp.dataset.field === 'qids') r.questionIds = inp.value.split(',').map(s => s.trim()).filter(Boolean);
      else if (inp.dataset.field === 'name') r.name = inp.value;
      else if (inp.dataset.field === 'id') r.id = inp.value;
      else if (inp.dataset.field === 'final') r.final = inp.value;
      saveState();
    });
  });
}

document.getElementById('addRouteBtn').addEventListener('click', () => {
  const id = 'R' + (state.config.routes.length + 1);
  state.config.routes.push({ id, name: 'Route ' + id, questionIds: [], final: 'the library' });
  saveState(); renderTeacher();
});

document.getElementById('addQBtn').addEventListener('click', () => {
  const id = 'q' + (state.config.questions.length + 1);
  state.config.questions.push({ id, text: 'New question', options: ['A', 'B', 'C', 'D'], correct: 0, clue: '📍', clueText: 'Somewhere', code: 'CODE1' });
  saveState(); renderTeacher();
});

document.getElementById('resetGameBtn').addEventListener('click', () => {
  if (!confirm('Reset game? All team progress will be lost.')) return;
  state = { teams: [], activeTeam: null, config: state.config, gameStarted: false, winner: null };
  storeActive(gameCode, null);
  saveState();
  renderTeacher();
  showScreen('home');
});

function escapeHtml(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

function launchConfetti() {
  const c = document.getElementById('confetti');
  c.innerHTML = '';
  for (let i = 0; i < 60; i++) {
    const d = document.createElement('div');
    d.style.position = 'absolute';
    d.style.left = Math.random() * 100 + 'vw';
    d.style.top = '-20px';
    d.style.width = '10px'; d.style.height = '10px';
    d.style.background = ['#ffd60a', '#00b4d8', '#ff6b6b', '#90e0ef', '#2a9d8f'][Math.floor(Math.random() * 5)];
    d.style.animation = `fall ${2 + Math.random() * 2}s linear forwards`;
    c.appendChild(d);
  }
  const style = document.createElement('style');
  style.textContent = '@keyframes fall { to { transform: translateY(110vh) rotate(720deg); } }';
  document.head.appendChild(style);
}

document.querySelectorAll('.backHome').forEach(b => b.addEventListener('click', () => {
  setActiveTeam(null);
  showScreen('home');
}));

(async function init() {
  if (SERVER) {
    state = await fetchState('DOLPHIN');
    startPolling();
  } else {
    await openDB();
    const all = await dbGetAll();
    if (all.length === 0) {
      const legacy = lsLoad('DOLPHIN');
      if (legacy && legacy.gameCode) { memCache[legacy.gameCode] = legacy; dbPut(legacy.gameCode, legacy); }
    } else {
      all.forEach(s => { if (s && s.gameCode) memCache[s.gameCode] = s; });
    }
    state = loadState('DOLPHIN');
  }
  if (state.activeTeam && state.gameStarted) {
    const t = activeTeamObj();
    if (t && t.completed) showFinal(); else if (t) renderQuestion(); else showScreen('home');
  } else showScreen('home');
  setAdmin(false);
})();
