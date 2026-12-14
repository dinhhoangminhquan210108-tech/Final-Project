const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

// Everything customers upload lives in DATA_DIR, outside the code in git.
// On Vercel only the temporary folder can be written to, and it is wiped
// often, so posts there are not kept (see README).
const defaultDir = process.env.VERCEL
  ? path.join(require('os').tmpdir(), 'cottage-bakery')
  : path.join(__dirname, '..', 'storage');
const DATA_DIR = path.resolve(process.env.DATA_DIR || defaultDir);
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new Database(path.join(DATA_DIR, 'community.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS order_codes (
    code       TEXT PRIMARY KEY,
    note       TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    used_at    TEXT
  );

  CREATE TABLE IF NOT EXISTS posts (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    bake_id    TEXT NOT NULL,
    name       TEXT NOT NULL,
    rating     INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
    body       TEXT NOT NULL,
    photo      TEXT NOT NULL,
    code       TEXT NOT NULL REFERENCES order_codes(code),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS posts_bake ON posts (bake_id, created_at);
`);

const statements = {
  ratingSummary: db.prepare(
    'SELECT bake_id, AVG(rating) AS avg, COUNT(*) AS count FROM posts GROUP BY bake_id'
  ),
  countPosts: db.prepare('SELECT COUNT(*) AS n FROM posts WHERE (@bake IS NULL OR bake_id = @bake)'),
  listPosts: db.prepare(`
    SELECT * FROM posts WHERE (@bake IS NULL OR bake_id = @bake)
    ORDER BY created_at DESC, id DESC LIMIT @limit OFFSET @offset`),
  findCode: db.prepare('SELECT * FROM order_codes WHERE code = ?'),
  useCode: db.prepare("UPDATE order_codes SET used_at = datetime('now') WHERE code = ? AND used_at IS NULL"),
  insertPost: db.prepare(`
    INSERT INTO posts (bake_id, name, rating, body, photo, code)
    VALUES (@bake_id, @name, @rating, @body, @photo, @code)`),
  getPost: db.prepare('SELECT * FROM posts WHERE id = ?'),
  deletePost: db.prepare('DELETE FROM posts WHERE id = ?'),
  insertCode: db.prepare('INSERT INTO order_codes (code, note) VALUES (?, ?)'),
  listCodes: db.prepare(`
    SELECT c.*, p.id AS post_id FROM order_codes c LEFT JOIN posts p ON p.code = c.code
    ORDER BY c.used_at IS NOT NULL, c.created_at DESC LIMIT 300`),
  deleteUnusedCode: db.prepare('DELETE FROM order_codes WHERE code = ? AND used_at IS NULL'),
};

function ratingSummary() {
  const out = {};
  for (const row of statements.ratingSummary.all()) {
    out[row.bake_id] = { avg: Math.round(row.avg * 10) / 10, count: row.count };
  }
  return out;
}

function listPosts({ bake = null, page = 1, perPage = 24 }) {
  const total = statements.countPosts.get({ bake }).n;
  const posts = statements.listPosts.all({ bake, limit: perPage, offset: (page - 1) * perPage });
  return { posts, total, pages: Math.max(1, Math.ceil(total / perPage)) };
}

// Uses the code and saves the post together, so one code can never make two posts.
const createPost = db.transaction((post) => {
  const code = statements.findCode.get(post.code);
  if (!code) return { error: 'unknown' };
  if (code.used_at) return { error: 'used' };
  statements.useCode.run(post.code);
  const { lastInsertRowid } = statements.insertPost.run(post);
  return { id: Number(lastInsertRowid) };
});

function checkCode(value) {
  const code = statements.findCode.get(value);
  if (!code) return 'unknown';
  if (code.used_at) return 'used';
  return 'ok';
}

const createCodes = db.transaction((codes, note) => {
  for (const code of codes) statements.insertCode.run(code, note);
});

module.exports = {
  db,
  DATA_DIR,
  UPLOAD_DIR,
  ratingSummary,
  listPosts,
  createPost,
  checkCode,
  createCodes,
  getPost: (id) => statements.getPost.get(id),
  deletePost: (id) => statements.deletePost.run(id),
  listCodes: () => statements.listCodes.all(),
  codeExists: (code) => Boolean(statements.findCode.get(code)),
  deleteUnusedCode: (code) => statements.deleteUnusedCode.run(code).changes > 0,
};
