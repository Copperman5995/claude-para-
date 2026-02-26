const Database = require('better-sqlite3');
const path = require('path');

const db = new Database(path.join(__dirname, 'golf_betting.db'));

// Enable WAL mode for better performance
db.pragma('journal_mode = WAL');

function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS tournaments (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      course TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'upcoming',  -- upcoming, active, closed, completed
      takeout_pct REAL NOT NULL DEFAULT 0.15,
      winning_golfer_id TEXT,
      total_pool REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS golfers (
      id TEXT PRIMARY KEY,
      tournament_id TEXT NOT NULL,
      name TEXT NOT NULL,
      world_ranking INTEGER,
      total_bets REAL NOT NULL DEFAULT 0,
      FOREIGN KEY (tournament_id) REFERENCES tournaments(id)
    );

    CREATE TABLE IF NOT EXISTS bets (
      id TEXT PRIMARY KEY,
      tournament_id TEXT NOT NULL,
      golfer_id TEXT NOT NULL,
      bettor_name TEXT NOT NULL,
      amount REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',  -- pending, won, lost
      payout REAL,
      placed_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (tournament_id) REFERENCES tournaments(id),
      FOREIGN KEY (golfer_id) REFERENCES golfers(id)
    );
  `);

  // Seed demo data if empty
  const count = db.prepare('SELECT COUNT(*) as c FROM tournaments').get();
  if (count.c === 0) {
    seedDemoData();
  }
}

function seedDemoData() {
  const { v4: uuidv4 } = require('uuid');

  // Masters Tournament 2026
  const t1 = uuidv4();
  db.prepare(`INSERT INTO tournaments (id, name, course, start_date, end_date, status) VALUES (?, ?, ?, ?, ?, ?)`).run(
    t1, 'The Masters 2026', 'Augusta National Golf Club', '2026-04-09', '2026-04-12', 'active'
  );

  const mastersGolfers = [
    { name: 'Scottie Scheffler', ranking: 1 },
    { name: 'Rory McIlroy', ranking: 2 },
    { name: 'Xander Schauffele', ranking: 3 },
    { name: 'Collin Morikawa', ranking: 4 },
    { name: 'Ludvig Åberg', ranking: 5 },
    { name: 'Viktor Hovland', ranking: 6 },
    { name: 'Tommy Fleetwood', ranking: 7 },
    { name: 'Bryson DeChambeau', ranking: 8 },
  ];

  for (const g of mastersGolfers) {
    db.prepare(`INSERT INTO golfers (id, tournament_id, name, world_ranking) VALUES (?, ?, ?, ?)`).run(
      uuidv4(), t1, g.name, g.ranking
    );
  }

  // US Open 2026
  const t2 = uuidv4();
  db.prepare(`INSERT INTO tournaments (id, name, course, start_date, end_date, status) VALUES (?, ?, ?, ?, ?, ?)`).run(
    t2, 'US Open 2026', 'Oakmont Country Club', '2026-06-18', '2026-06-21', 'upcoming'
  );

  const usOpenGolfers = [
    { name: 'Scottie Scheffler', ranking: 1 },
    { name: 'Rory McIlroy', ranking: 2 },
    { name: 'Jon Rahm', ranking: 9 },
    { name: 'Wyndham Clark', ranking: 12 },
    { name: 'Max Homa', ranking: 15 },
    { name: 'Patrick Cantlay', ranking: 11 },
  ];

  for (const g of usOpenGolfers) {
    db.prepare(`INSERT INTO golfers (id, tournament_id, name, world_ranking) VALUES (?, ?, ?, ?)`).run(
      uuidv4(), t2, g.name, g.ranking
    );
  }

  // Completed tournament for demo
  const t3 = uuidv4();
  db.prepare(`INSERT INTO tournaments (id, name, course, start_date, end_date, status, total_pool) VALUES (?, ?, ?, ?, ?, ?, ?)`).run(
    t3, 'The Open Championship 2025', 'Royal Portrush', '2025-07-17', '2025-07-20', 'completed', 4500
  );

  const openGolfers = [
    { name: 'Rory McIlroy', ranking: 2 },
    { name: 'Scottie Scheffler', ranking: 1 },
    { name: 'Shane Lowry', ranking: 22 },
    { name: 'Tommy Fleetwood', ranking: 7 },
  ];

  const openGolferIds = [];
  for (const g of openGolfers) {
    const id = uuidv4();
    openGolferIds.push(id);
    db.prepare(`INSERT INTO golfers (id, tournament_id, name, world_ranking, total_bets) VALUES (?, ?, ?, ?, ?)`).run(
      id, t3, g.name, g.ranking, g.name === 'Rory McIlroy' ? 2000 : g.name === 'Scottie Scheffler' ? 1500 : 500
    );
  }

  // Mark Rory as winner
  db.prepare(`UPDATE tournaments SET winning_golfer_id = ? WHERE id = ?`).run(openGolferIds[0], t3);

  // Add some demo bets for the completed tournament
  const betData = [
    { golfer: openGolferIds[0], name: 'Alice', amount: 100 },
    { golfer: openGolferIds[0], name: 'Bob', amount: 200 },
    { golfer: openGolferIds[1], name: 'Carol', amount: 300 },
    { golfer: openGolferIds[2], name: 'Dave', amount: 150 },
  ];

  for (const b of betData) {
    const won = b.golfer === openGolferIds[0];
    const netPool = 4500 * (1 - 0.15);
    const winnerPool = 2000;
    const payout = won ? (b.amount / winnerPool) * netPool : 0;
    db.prepare(`INSERT INTO bets (id, tournament_id, golfer_id, bettor_name, amount, status, payout) VALUES (?, ?, ?, ?, ?, ?, ?)`).run(
      uuidv4(), t3, b.golfer, b.name, b.amount, won ? 'won' : 'lost', won ? payout : 0
    );
  }
}

module.exports = { db, initDatabase };
