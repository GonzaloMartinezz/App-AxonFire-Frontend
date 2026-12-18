import * as SQLite from 'expo-sqlite';

let dbPromise = null;

async function getDb() {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync('axonfire_offline.db');
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS outbox_queue (
          id TEXT PRIMARY KEY NOT NULL,
          idempotency_key TEXT UNIQUE NOT NULL,
          method TEXT NOT NULL,
          url TEXT NOT NULL,
          payload TEXT NOT NULL,
          description TEXT,
          status TEXT NOT NULL DEFAULT 'PENDING',
          retry_count INTEGER NOT NULL DEFAULT 0,
          last_error TEXT,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS offline_cache (
          cache_key TEXT PRIMARY KEY NOT NULL,
          json_value TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);
      return db;
    })();
  }
  return dbPromise;
}

export async function getOutboxItems() {
  const db = await getDb();
  const rows = await db.getAllAsync(
    `SELECT * FROM outbox_queue ORDER BY created_at ASC`
  );
  return rows.map((r) => ({
    ...r,
    payload: safeParse(r.payload, {}),
  }));
}

export async function insertOutboxItem(item) {
  const db = await getDb();
  await db.runAsync(
    `INSERT OR IGNORE INTO outbox_queue (id, idempotency_key, method, url, payload, description, status, retry_count, last_error, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      item.id,
      item.idempotency_key,
      item.method,
      item.url,
      JSON.stringify(item.payload || {}),
      item.description || '',
      item.status || 'PENDING',
      item.retry_count || 0,
      item.last_error || null,
      item.created_at,
    ]
  );
}

export async function updateOutboxItem(id, patch) {
  const db = await getDb();
  await db.runAsync(
    `UPDATE outbox_queue SET status = ?, retry_count = ?, last_error = ? WHERE id = ?`,
    [patch.status, patch.retry_count, patch.last_error || null, id]
  );
}

export async function deleteOutboxItem(id) {
  const db = await getDb();
  await db.runAsync(`DELETE FROM outbox_queue WHERE id = ?`, [id]);
}

export async function clearAllOutbox() {
  const db = await getDb();
  await db.runAsync(`DELETE FROM outbox_queue`);
}

export async function setOfflineCache(key, value) {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO offline_cache (cache_key, json_value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(cache_key) DO UPDATE SET json_value = excluded.json_value, updated_at = excluded.updated_at`,
    [key, JSON.stringify(value), new Date().toISOString()]
  );
}

export async function getOfflineCache(key, fallback = null) {
  const db = await getDb();
  const row = await db.getFirstAsync(
    `SELECT json_value FROM offline_cache WHERE cache_key = ?`,
    [key]
  );
  if (!row) return fallback;
  return safeParse(row.json_value, fallback);
}

export const SQLITE_ENGINE_NAME = 'expo-sqlite (Nativo)';

function safeParse(str, fallback) {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}
