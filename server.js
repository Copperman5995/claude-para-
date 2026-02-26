const express = require('express');
const cors = require('cors');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { db, initDatabase } = require('./database');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

initDatabase();

// ── Tournaments ──────────────────────────────────────────────────────────────

// GET all tournaments
app.get('/api/tournaments', (req, res) => {
  const tournaments = db.prepare(`
    SELECT t.*,
      (SELECT COUNT(*) FROM bets b WHERE b.tournament_id = t.id) as bet_count
    FROM tournaments t
    ORDER BY t.start_date DESC
  `).all();
  res.json(tournaments);
});

// GET single tournament with golfers
app.get('/api/tournaments/:id', (req, res) => {
  const tournament = db.prepare('SELECT * FROM tournaments WHERE id = ?').get(req.params.id);
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' });

  const golfers = db.prepare('SELECT * FROM golfers WHERE tournament_id = ? ORDER BY total_bets DESC').all(req.params.id);
  const totalPool = tournament.total_pool;
  const netPool = totalPool * (1 - tournament.takeout_pct);

  const golfersWithOdds = golfers.map(g => {
    const impliedOdds = totalPool > 0 ? (g.total_bets / totalPool) : 0;
    const payoutMultiplier = g.total_bets > 0 ? (netPool / g.total_bets) : null;
    return { ...g, implied_odds: impliedOdds, payout_multiplier: payoutMultiplier };
  });

  res.json({ ...tournament, golfers: golfersWithOdds });
});

// POST create tournament (admin)
app.post('/api/tournaments', (req, res) => {
  const { name, course, start_date, end_date, takeout_pct } = req.body;
  if (!name || !course || !start_date || !end_date) {
    return res.status(400).json({ error: 'name, course, start_date, end_date are required' });
  }
  const id = uuidv4();
  db.prepare(`
    INSERT INTO tournaments (id, name, course, start_date, end_date, takeout_pct)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, name, course, start_date, end_date, takeout_pct ?? 0.15);
  res.status(201).json({ id });
});

// PATCH update tournament status (admin)
app.patch('/api/tournaments/:id/status', (req, res) => {
  const { status } = req.body;
  const valid = ['upcoming', 'active', 'closed', 'completed'];
  if (!valid.includes(status)) return res.status(400).json({ error: 'Invalid status' });
  db.prepare('UPDATE tournaments SET status = ? WHERE id = ?').run(status, req.params.id);
  res.json({ success: true });
});

// POST declare winner and settle bets
app.post('/api/tournaments/:id/settle', (req, res) => {
  const { golfer_id } = req.body;
  if (!golfer_id) return res.status(400).json({ error: 'golfer_id is required' });

  const tournament = db.prepare('SELECT * FROM tournaments WHERE id = ?').get(req.params.id);
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' });
  if (tournament.status === 'completed') return res.status(400).json({ error: 'Tournament already settled' });

  const winner = db.prepare('SELECT * FROM golfers WHERE id = ? AND tournament_id = ?').get(golfer_id, req.params.id);
  if (!winner) return res.status(404).json({ error: 'Golfer not found in this tournament' });

  const settle = db.transaction(() => {
    const totalPool = tournament.total_pool;
    const netPool = totalPool * (1 - tournament.takeout_pct);
    const winnerPool = winner.total_bets;

    // Settle winning bets
    const winBets = db.prepare('SELECT * FROM bets WHERE tournament_id = ? AND golfer_id = ? AND status = ?')
      .all(req.params.id, golfer_id, 'pending');
    for (const bet of winBets) {
      const payout = winnerPool > 0 ? (bet.amount / winnerPool) * netPool : 0;
      db.prepare('UPDATE bets SET status = ?, payout = ? WHERE id = ?').run('won', payout, bet.id);
    }

    // Mark losing bets
    db.prepare(`UPDATE bets SET status = 'lost', payout = 0 WHERE tournament_id = ? AND golfer_id != ? AND status = 'pending'`)
      .run(req.params.id, golfer_id);

    // Update tournament
    db.prepare(`UPDATE tournaments SET status = 'completed', winning_golfer_id = ? WHERE id = ?`)
      .run(golfer_id, req.params.id);
  });

  settle();
  res.json({ success: true, message: `${winner.name} declared winner. Bets settled.` });
});

// ── Golfers ──────────────────────────────────────────────────────────────────

// POST add golfer to tournament
app.post('/api/tournaments/:id/golfers', (req, res) => {
  const { name, world_ranking } = req.body;
  if (!name) return res.status(400).json({ error: 'name is required' });

  const tournament = db.prepare('SELECT * FROM tournaments WHERE id = ?').get(req.params.id);
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' });
  if (tournament.status === 'completed') return res.status(400).json({ error: 'Cannot add golfers to a completed tournament' });

  const id = uuidv4();
  db.prepare('INSERT INTO golfers (id, tournament_id, name, world_ranking) VALUES (?, ?, ?, ?)').run(
    id, req.params.id, name, world_ranking ?? null
  );
  res.status(201).json({ id });
});

// ── Bets ─────────────────────────────────────────────────────────────────────

// GET bets for a tournament
app.get('/api/tournaments/:id/bets', (req, res) => {
  const bets = db.prepare(`
    SELECT b.*, g.name as golfer_name
    FROM bets b
    JOIN golfers g ON b.golfer_id = g.id
    WHERE b.tournament_id = ?
    ORDER BY b.placed_at DESC
  `).all(req.params.id);
  res.json(bets);
});

// POST place a bet
app.post('/api/bets', (req, res) => {
  const { tournament_id, golfer_id, bettor_name, amount } = req.body;
  if (!tournament_id || !golfer_id || !bettor_name || !amount) {
    return res.status(400).json({ error: 'tournament_id, golfer_id, bettor_name, amount are required' });
  }
  if (amount <= 0) return res.status(400).json({ error: 'Amount must be positive' });
  if (typeof bettor_name !== 'string' || bettor_name.trim().length === 0) {
    return res.status(400).json({ error: 'Invalid bettor name' });
  }

  const tournament = db.prepare('SELECT * FROM tournaments WHERE id = ?').get(tournament_id);
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' });
  if (tournament.status !== 'active') return res.status(400).json({ error: 'Betting is only open for active tournaments' });

  const golfer = db.prepare('SELECT * FROM golfers WHERE id = ? AND tournament_id = ?').get(golfer_id, tournament_id);
  if (!golfer) return res.status(404).json({ error: 'Golfer not found in this tournament' });

  const placeBet = db.transaction(() => {
    const id = uuidv4();
    db.prepare('INSERT INTO bets (id, tournament_id, golfer_id, bettor_name, amount) VALUES (?, ?, ?, ?, ?)').run(
      id, tournament_id, golfer_id, bettor_name.trim(), amount
    );
    db.prepare('UPDATE golfers SET total_bets = total_bets + ? WHERE id = ?').run(amount, golfer_id);
    db.prepare('UPDATE tournaments SET total_pool = total_pool + ? WHERE id = ?').run(amount, tournament_id);
    return id;
  });

  const id = placeBet();
  res.status(201).json({ id, message: 'Bet placed successfully' });
});

// GET pool summary for a tournament
app.get('/api/tournaments/:id/pool', (req, res) => {
  const tournament = db.prepare('SELECT * FROM tournaments WHERE id = ?').get(req.params.id);
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' });

  const golfers = db.prepare('SELECT * FROM golfers WHERE tournament_id = ? ORDER BY total_bets DESC').all(req.params.id);
  const totalPool = tournament.total_pool;
  const houseRake = totalPool * tournament.takeout_pct;
  const netPool = totalPool - houseRake;

  const breakdown = golfers.map(g => ({
    golfer_id: g.id,
    golfer_name: g.name,
    total_bets: g.total_bets,
    share: totalPool > 0 ? (g.total_bets / totalPool) : 0,
    payout_per_dollar: g.total_bets > 0 ? (netPool / g.total_bets) : null,
  }));

  res.json({ total_pool: totalPool, house_rake: houseRake, net_pool: netPool, takeout_pct: tournament.takeout_pct, breakdown });
});

// Catch-all: serve frontend
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Golf Betting server running on http://localhost:${PORT}`);
});
