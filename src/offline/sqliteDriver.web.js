import AsyncStorage from '@react-native-async-storage/async-storage';

const OUTBOX_KEY = '@axonfire_sqlite_fallback_outbox';
const CACHE_PREFIX = '@axonfire_sqlite_fallback_cache:';

async function readOutboxRaw() {
  try {
    const raw = await AsyncStorage.getItem(OUTBOX_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

async function writeOutboxRaw(list) {
  await AsyncStorage.setItem(OUTBOX_KEY, JSON.stringify(list));
}

export async function getOutboxItems() {
  return await readOutboxRaw();
}

export async function insertOutboxItem(item) {
  const items = await readOutboxRaw();
  if (!items.some((x) => x.idempotency_key === item.idempotency_key)) {
    items.push(item);
    await writeOutboxRaw(items);
  }
}

export async function updateOutboxItem(id, patch) {
  const items = await readOutboxRaw();
  const next = items.map((it) => (it.id === id ? { ...it, ...patch } : it));
  await writeOutboxRaw(next);
}

export async function deleteOutboxItem(id) {
  const items = await readOutboxRaw();
  await writeOutboxRaw(items.filter((it) => it.id !== id));
}

export async function clearAllOutbox() {
  await writeOutboxRaw([]);
}

export async function setOfflineCache(key, value) {
  try {
    await AsyncStorage.setItem(
      `${CACHE_PREFIX}${key}`,
      JSON.stringify({ value, updated_at: new Date().toISOString() })
    );
  } catch (e) {
    console.warn('Error guardando caché offline web:', e);
  }
}

export async function getOfflineCache(key, fallback = null) {
  try {
    const raw = await AsyncStorage.getItem(`${CACHE_PREFIX}${key}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed?.value !== undefined ? parsed.value : fallback;
  } catch {
    return fallback;
  }
}

export const SQLITE_ENGINE_NAME = 'IndexedDB / AsyncStorage Outbox (Web)';
