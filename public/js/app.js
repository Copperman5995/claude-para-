/* ── State ─────────────────────────────────────────────────────────────────── */
const state = {
  view: 'home',          // 'home' | 'tournament' | 'admin'
  tournaments: [],
  currentTournament: null,
  bets: [],
};

/* ── API helpers ──────────────────────────────────────────────────────────── */
const api = {
  base: '/api',
  async get(path) {
    const r = await fetch(this.base + path);
    if (!r.ok) throw new Error((await r.json()).error || 'Request failed');
    return r.json();
  },
  async post(path, body) {
    const r = await fetch(this.base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error((await r.json()).error || 'Request failed');
    return r.json();
  },
  async patch(path, body) {
    const r = await fetch(this.base + path, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error((await r.json()).error || 'Request failed');
    return r.json();
  },
};

/* ── Toast ────────────────────────────────────────────────────────────────── */
function toast(msg, type = 'success') {
  const container = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

/* ── Router ───────────────────────────────────────────────────────────────── */
function navigate(view, data = {}) {
  state.view = view;
  if (data.tournament) state.currentTournament = data.tournament;
  renderApp();
}

/* ── Formatters ───────────────────────────────────────────────────────────── */
const fmt = {
  money: n => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  pct:   n => (n * 100).toFixed(1) + '%',
  mult:  n => n != null ? n.toFixed(2) + 'x' : '—',
  date:  d => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
};

function statusBadge(status) {
  return `<span class="badge badge-${status}">${status}</span>`;
}

function bannerColor(status) {
  const map = { active: '#40916c', upcoming: '#0d6efd', closed: '#fd7e14', completed: '#6c757d' };
  return map[status] || '#aaa';
}

/* ── Views ────────────────────────────────────────────────────────────────── */

// ── Home (tournament list) ──
async function renderHome() {
  const main = document.getElementById('main');
  main.innerHTML = '<div class="loading">Loading tournaments…</div>';

  try {
    state.tournaments = await api.get('/tournaments');
  } catch (e) {
    main.innerHTML = `<div class="empty-state"><div class="icon">⚠️</div><p>${e.message}</p></div>`;
    return;
  }

  const grouped = { active: [], upcoming: [], completed: [], closed: [] };
  for (const t of state.tournaments) (grouped[t.status] || grouped.completed).push(t);

  const sections = [
    { key: 'active',    label: '⛳ Active Tournaments' },
    { key: 'upcoming',  label: '📅 Upcoming Tournaments' },
    { key: 'closed',    label: '🔒 Closed for Betting' },
    { key: 'completed', label: '🏆 Completed' },
  ];

  let html = '';
  for (const { key, label } of sections) {
    if (!grouped[key].length) continue;
    html += `<div class="section-header"><h2>${label}</h2></div>`;
    html += '<div class="tournament-grid">';
    for (const t of grouped[key]) {
      html += `
        <div class="tournament-card" onclick="openTournament('${t.id}')">
          <div class="tournament-card-banner" style="background:${bannerColor(t.status)}"></div>
          <div class="tournament-card-body">
            <h3>${t.name}</h3>
            <div class="tournament-meta">
              <span>📍 ${t.course}</span>
              <span>📆 ${fmt.date(t.start_date)} – ${fmt.date(t.end_date)}</span>
              <span>🎰 ${t.bet_count} bets placed</span>
            </div>
            <div class="tournament-footer">
              ${statusBadge(t.status)}
              <span class="pool-amount">${fmt.money(t.total_pool)} pool</span>
            </div>
          </div>
        </div>`;
    }
    html += '</div><br>';
  }

  if (!state.tournaments.length) {
    html = '<div class="empty-state"><div class="icon">⛳</div><p>No tournaments yet.</p></div>';
  }

  main.innerHTML = html;
}

// ── Tournament Detail ──
async function renderTournament(id) {
  const main = document.getElementById('main');
  main.innerHTML = '<div class="loading">Loading tournament…</div>';

  let t, bets;
  try {
    [t, bets] = await Promise.all([
      api.get(`/tournaments/${id}`),
      api.get(`/tournaments/${id}/bets`),
    ]);
    state.currentTournament = t;
    state.bets = bets;
  } catch (e) {
    main.innerHTML = `<div class="empty-state"><div class="icon">⚠️</div><p>${e.message}</p></div>`;
    return;
  }

  const isActive    = t.status === 'active';
  const isCompleted = t.status === 'completed';
  const winner      = isCompleted ? t.golfers.find(g => g.id === t.winning_golfer_id) : null;

  // Build winner banner
  const winnerHtml = winner
    ? `<div class="winner-banner"><span class="trophy">🏆</span> Winner: ${winner.name}</div>`
    : '';

  // Admin panel
  const adminHtml = `
    <div class="admin-panel">
      <h3>⚙️ Admin Controls</h3>
      <div class="admin-actions">
        ${t.status === 'upcoming' ? `<button class="btn btn-primary btn-sm" onclick="setStatus('${t.id}','active')">Open Betting</button>` : ''}
        ${t.status === 'active'   ? `<button class="btn btn-outline btn-sm" onclick="setStatus('${t.id}','closed')">Close Betting</button>` : ''}
        ${(t.status === 'active' || t.status === 'closed') ? `<button class="btn btn-gold btn-sm" onclick="openSettleModal('${t.id}')">Declare Winner &amp; Settle</button>` : ''}
        ${t.status !== 'completed' ? `<button class="btn btn-sm btn-outline" onclick="openAddGolferModal('${t.id}')">+ Add Golfer</button>` : ''}
      </div>
    </div>`;

  // Golfer rows
  const golferRows = t.golfers.map(g => {
    const isWinner = g.id === t.winning_golfer_id;
    return `
      <tr ${isWinner ? 'style="background:#fffbea"' : ''}>
        <td>
          <div class="golfer-name">${isWinner ? '🏆 ' : ''}${g.name}</div>
          ${g.world_ranking ? `<div class="golfer-rank">WR #${g.world_ranking}</div>` : ''}
        </td>
        <td>${fmt.money(g.total_bets)}</td>
        <td>
          <div class="share-bar-wrap">
            <div class="share-bar-bg">
              <div class="share-bar-fill" style="width:${(g.implied_odds * 100).toFixed(1)}%"></div>
            </div>
            <span class="share-pct">${fmt.pct(g.implied_odds)}</span>
          </div>
        </td>
        <td class="payout-mult">${fmt.mult(g.payout_multiplier)}</td>
        ${isActive ? `<td><button class="btn btn-gold btn-sm" onclick="selectGolfer('${g.id}','${g.name.replace(/'/g, "\\'")}')">Bet</button></td>` : '<td></td>'}
      </tr>`;
  }).join('');

  // Bet form
  const betFormHtml = isActive ? `
    <div class="bet-form" id="betForm">
      <div class="bet-form-header">🎰 Place a Bet</div>
      <div class="bet-form-body">
        <div class="form-group">
          <label>Your Name</label>
          <input type="text" class="form-control" id="bettorName" placeholder="Enter your name" maxlength="50">
        </div>
        <div class="form-group">
          <label>Pick a Golfer</label>
          <select class="form-control" id="golferSelect" onchange="updatePreview()">
            <option value="">— Select golfer —</option>
            ${t.golfers.map(g => `<option value="${g.id}" data-mult="${g.payout_multiplier ?? 0}">${g.name} (${fmt.pct(g.implied_odds)} pool)</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label>Bet Amount ($)</label>
          <input type="number" class="form-control" id="betAmount" placeholder="0.00" min="1" step="0.01" oninput="updatePreview()">
        </div>
        <div class="bet-preview" id="betPreview" style="display:none">
          <div class="preview-row"><span>Golfer</span><span id="pvGolfer">—</span></div>
          <div class="preview-row"><span>Stake</span><span id="pvStake">—</span></div>
          <div class="preview-row"><span>Est. payout multiplier</span><span id="pvMult">—</span></div>
          <div class="preview-row preview-payout"><span>Est. payout</span><span id="pvPayout">—</span></div>
          <div style="font-size:0.75rem;color:var(--gray-600);margin-top:0.25rem">
            * Payout is estimated and changes as more bets are placed.
          </div>
        </div>
        <button class="btn btn-gold" style="width:100%;margin-top:1rem;justify-content:center" onclick="placeBet('${t.id}')">
          Place Bet
        </button>
      </div>
    </div>` : '';

  // Bets feed
  const betsHtml = bets.length
    ? bets.map(b => `
      <div class="bet-item">
        <div class="bet-info">
          <span class="bet-bettor">${b.bettor_name}</span>
          <span class="bet-golfer">on ${b.golfer_name}</span>
        </div>
        <div style="display:flex;align-items:center;gap:0.75rem">
          <span class="bet-amount">${fmt.money(b.amount)}</span>
          <span class="bet-status-${b.status}">${b.status}${b.status === 'won' ? ' · ' + fmt.money(b.payout) : ''}</span>
        </div>
      </div>`).join('')
    : '<div class="empty-state" style="padding:1.5rem"><div class="icon">🎰</div><p>No bets yet. Be the first!</p></div>';

  main.innerHTML = `
    <button class="back-btn" onclick="navigate('home')">← Back to Tournaments</button>
    ${winnerHtml}
    ${adminHtml}

    <div class="detail-header">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:0.75rem">
        <div>
          <h2>${t.name}</h2>
          <div>📍 ${t.course} &nbsp;|&nbsp; ${statusBadge(t.status)}</div>
        </div>
      </div>
      <div class="detail-meta">
        <div class="detail-stat">
          <span class="label">Total Pool</span>
          <span class="value">${fmt.money(t.total_pool)}</span>
        </div>
        <div class="detail-stat">
          <span class="label">Net Prize Pool</span>
          <span class="value">${fmt.money(t.total_pool * (1 - t.takeout_pct))}</span>
        </div>
        <div class="detail-stat">
          <span class="label">House Rake</span>
          <span class="value">${fmt.pct(t.takeout_pct)}</span>
        </div>
        <div class="detail-stat">
          <span class="label">Dates</span>
          <span class="value" style="font-size:0.95rem">${fmt.date(t.start_date)} – ${fmt.date(t.end_date)}</span>
        </div>
      </div>
    </div>

    <div class="two-col">
      <div>
        <div class="card">
          <div class="card-header">
            <strong>⛳ Golfers & Odds</strong>
            <small style="color:var(--gray-600)">Pool updates live</small>
          </div>
          <div style="overflow-x:auto">
            <table class="golfer-table">
              <thead>
                <tr>
                  <th>Golfer</th>
                  <th>Total Bets</th>
                  <th>Pool Share</th>
                  <th>Est. Payout/$ if wins</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>${golferRows}</tbody>
            </table>
          </div>
        </div>

        <br>
        <div class="card">
          <div class="card-header"><strong>📋 Recent Bets</strong></div>
          <div class="card-body">
            <div class="bet-feed">${betsHtml}</div>
          </div>
        </div>
      </div>

      <div>
        ${betFormHtml}
      </div>
    </div>`;
}

// ── Admin Create Tournament ──
function renderAdmin() {
  const main = document.getElementById('main');
  main.innerHTML = `
    <button class="back-btn" onclick="navigate('home')">← Back to Tournaments</button>
    <div class="create-form">
      <h3>➕ Create New Tournament</h3>
      <div class="form-group">
        <label>Tournament Name</label>
        <input type="text" class="form-control" id="newName" placeholder="e.g. The Masters 2027">
      </div>
      <div class="form-group">
        <label>Golf Course</label>
        <input type="text" class="form-control" id="newCourse" placeholder="e.g. Augusta National">
      </div>
      <div class="form-row">
        <div class="form-group">
          <label>Start Date</label>
          <input type="date" class="form-control" id="newStart">
        </div>
        <div class="form-group">
          <label>End Date</label>
          <input type="date" class="form-control" id="newEnd">
        </div>
      </div>
      <div class="form-group">
        <label>House Rake % (0–30)</label>
        <input type="number" class="form-control" id="newRake" value="15" min="0" max="30" step="0.5">
      </div>
      <button class="btn btn-primary" style="width:100%;justify-content:center" onclick="createTournament()">
        Create Tournament
      </button>
    </div>`;
}

/* ── Bet form helpers ─────────────────────────────────────────────────────── */
function selectGolfer(id, name) {
  const sel = document.getElementById('golferSelect');
  if (!sel) return;
  sel.value = id;
  document.getElementById('betForm').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  updatePreview();
}

function updatePreview() {
  const sel    = document.getElementById('golferSelect');
  const amount = parseFloat(document.getElementById('betAmount')?.value);
  const preview = document.getElementById('betPreview');
  if (!sel || !preview) return;

  const opt = sel.options[sel.selectedIndex];
  const mult = opt?.dataset?.mult ? parseFloat(opt.dataset.mult) : null;
  const golferName = opt?.text?.split(' (')[0] || '—';

  if (!sel.value || !amount || amount <= 0 || !mult) {
    preview.style.display = 'none';
    return;
  }

  preview.style.display = 'flex';
  document.getElementById('pvGolfer').textContent = golferName;
  document.getElementById('pvStake').textContent  = fmt.money(amount);
  document.getElementById('pvMult').textContent   = fmt.mult(mult);
  document.getElementById('pvPayout').textContent = mult ? fmt.money(amount * mult) : '—';
}

/* ── Actions ──────────────────────────────────────────────────────────────── */
async function openTournament(id) {
  navigate('tournament');
  await renderTournament(id);
}

async function placeBet(tournamentId) {
  const name   = document.getElementById('bettorName')?.value?.trim();
  const golfId = document.getElementById('golferSelect')?.value;
  const amount = parseFloat(document.getElementById('betAmount')?.value);

  if (!name)          return toast('Please enter your name.', 'error');
  if (!golfId)        return toast('Please select a golfer.', 'error');
  if (!amount || amount <= 0) return toast('Please enter a valid bet amount.', 'error');

  try {
    await api.post('/bets', { tournament_id: tournamentId, golfer_id: golfId, bettor_name: name, amount });
    toast(`Bet of ${fmt.money(amount)} placed!`);
    await renderTournament(tournamentId);
  } catch (e) {
    toast(e.message, 'error');
  }
}

async function setStatus(id, status) {
  try {
    await api.patch(`/tournaments/${id}/status`, { status });
    toast(`Status updated to ${status}.`);
    await renderTournament(id);
  } catch (e) {
    toast(e.message, 'error');
  }
}

async function createTournament() {
  const name  = document.getElementById('newName')?.value?.trim();
  const course = document.getElementById('newCourse')?.value?.trim();
  const start = document.getElementById('newStart')?.value;
  const end   = document.getElementById('newEnd')?.value;
  const rake  = parseFloat(document.getElementById('newRake')?.value) / 100;

  if (!name || !course || !start || !end) return toast('All fields are required.', 'error');
  if (end < start) return toast('End date must be after start date.', 'error');

  try {
    await api.post('/tournaments', { name, course, start_date: start, end_date: end, takeout_pct: rake });
    toast('Tournament created!');
    navigate('home');
    renderHome();
  } catch (e) {
    toast(e.message, 'error');
  }
}

/* ── Settle Modal ─────────────────────────────────────────────────────────── */
function openSettleModal(tournamentId) {
  const t = state.currentTournament;
  if (!t) return;

  const options = t.golfers.map(g => `<option value="${g.id}">${g.name}</option>`).join('');
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.id = 'settleModal';
  overlay.innerHTML = `
    <div class="modal">
      <h3>🏆 Declare Winner</h3>
      <p>Select the winning golfer. This will settle all bets and cannot be undone.</p>
      <div class="form-group">
        <label>Winning Golfer</label>
        <select class="form-control" id="winnerSelect">
          <option value="">— Select winner —</option>
          ${options}
        </select>
      </div>
      <div class="modal-actions">
        <button class="btn btn-outline" onclick="closeModal()">Cancel</button>
        <button class="btn btn-gold" onclick="settleTournament('${tournamentId}')">Settle & Pay Out</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
}

function closeModal() {
  document.getElementById('settleModal')?.remove();
  document.getElementById('addGolferModal')?.remove();
}

async function settleTournament(tournamentId) {
  const golferId = document.getElementById('winnerSelect')?.value;
  if (!golferId) return toast('Please select a winner.', 'error');

  try {
    const res = await api.post(`/tournaments/${tournamentId}/settle`, { golfer_id: golferId });
    closeModal();
    toast(res.message || 'Tournament settled!');
    await renderTournament(tournamentId);
  } catch (e) {
    toast(e.message, 'error');
  }
}

/* ── Add Golfer Modal ─────────────────────────────────────────────────────── */
function openAddGolferModal(tournamentId) {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.id = 'addGolferModal';
  overlay.innerHTML = `
    <div class="modal">
      <h3>➕ Add Golfer</h3>
      <div class="form-group">
        <label>Golfer Name</label>
        <input type="text" class="form-control" id="newGolferName" placeholder="e.g. Tiger Woods">
      </div>
      <div class="form-group">
        <label>World Ranking (optional)</label>
        <input type="number" class="form-control" id="newGolferRank" placeholder="e.g. 10" min="1">
      </div>
      <div class="modal-actions">
        <button class="btn btn-outline" onclick="closeModal()">Cancel</button>
        <button class="btn btn-primary" onclick="addGolfer('${tournamentId}')">Add Golfer</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
}

async function addGolfer(tournamentId) {
  const name    = document.getElementById('newGolferName')?.value?.trim();
  const ranking = parseInt(document.getElementById('newGolferRank')?.value) || null;
  if (!name) return toast('Golfer name is required.', 'error');

  try {
    await api.post(`/tournaments/${tournamentId}/golfers`, { name, world_ranking: ranking });
    closeModal();
    toast(`${name} added!`);
    await renderTournament(tournamentId);
  } catch (e) {
    toast(e.message, 'error');
  }
}

/* ── Nav ──────────────────────────────────────────────────────────────────── */
function renderNav() {
  document.querySelectorAll('nav button').forEach(b => b.classList.remove('active'));
  const key = state.view === 'admin' ? 'admin' : 'home';
  document.querySelector(`nav button[data-view="${key}"]`)?.classList.add('active');
}

/* ── Boot ─────────────────────────────────────────────────────────────────── */
function renderApp() {
  renderNav();
  if (state.view === 'home')    renderHome();
  else if (state.view === 'admin') renderAdmin();
  // 'tournament' view is rendered by openTournament/renderTournament
}

document.addEventListener('DOMContentLoaded', () => {
  document.querySelector('[data-view="home"]').addEventListener('click', () => navigate('home'));
  document.querySelector('[data-view="admin"]').addEventListener('click', () => navigate('admin'));
  renderApp();
});
