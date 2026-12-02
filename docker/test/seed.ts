// Seeds the throwaway Docker test database: a user "Liam" (password "password") linked to
// baby 1, plus a little data for the pages that the dev migration (002_seed_test_data) doesn't
// cover. Idempotent — safe to run on every container start.
import bcrypt from 'bcryptjs';
import { db } from '../../server/src/db';

const USERNAME = 'Liam';
const PASSWORD = 'password';
const BABY_ID = 1;

const ensureUser = (): number => {
  const existing = db.prepare<[string], { id: number }>('SELECT id FROM users WHERE username = ?').get(USERNAME);
  if (existing) return existing.id;
  const result = db
    .prepare(`INSERT INTO users (username, password_hash, role, baby_id, name) VALUES (?, ?, 'user', ?, ?)`)
    .run(USERNAME, bcrypt.hashSync(PASSWORD, 10), BABY_ID, USERNAME);
  return Number(result.lastInsertRowid);
};

const seedOnce = (table: string, sql: string, params: unknown[][]): void => {
  const { count } = db.prepare<[], { count: number }>(`SELECT COUNT(*) AS count FROM ${table} WHERE baby_id = ${BABY_ID}`).get() ?? { count: 0 };
  if (count > 0) return;
  const stmt = db.prepare(sql);
  params.forEach((p) => stmt.run(...p));
};

const userId = ensureUser();
db.prepare('UPDATE babies SET name = ? WHERE id = ?').run('Test Baby', BABY_ID);
db.prepare('INSERT OR IGNORE INTO baby_users (user_id, baby_id) VALUES (?, ?)').run(userId, BABY_ID);

seedOnce(
  'todo',
  `INSERT INTO todo (text, is_done, baby_id, created_by) VALUES (?, ?, ${BABY_ID}, ?)`,
  [['Buy diapers', 0, userId], ['Book health check', 0, userId], ['Wash bottles', 1, userId], ['Order vitamin D', 1, userId]],
);

seedOnce(
  'milestone',
  `INSERT INTO milestone (title, description, occurred_at, baby_id, created_by) VALUES (?, ?, date('now', ?), ${BABY_ID}, ?)`,
  [['First smile', 'Smiled at dad!', '-40 days', userId], ['First time rolling over', null, '-10 days', userId]],
);

seedOnce(
  'medicine',
  `INSERT INTO medicine (name, is_active, baby_id, created_by) VALUES (?, 1, ${BABY_ID}, ?)`,
  [['Vitamin D', userId]],
);

seedOnce(
  'pumping',
  `INSERT INTO pumping (created_at, baby_id, created_by) VALUES (datetime('now', ?), ${BABY_ID}, ?)`,
  [['-3 hours', userId], ['-1 days', userId]],
);

console.log(`[seed] user '${USERNAME}' ready (id ${userId}), baby ${BABY_ID} seeded.`);
