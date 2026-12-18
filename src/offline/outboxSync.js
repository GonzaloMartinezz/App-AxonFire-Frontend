import axios from 'axios';
import { API_BASE_URL } from '../config/api';
import {
  getOutboxItems,
  insertOutboxItem,
  updateOutboxItem,
  deleteOutboxItem,
  clearAllOutbox,
  setOfflineCache,
  getOfflineCache,
  SQLITE_ENGINE_NAME,
} from './sqliteDriver';

export {
  getOutboxItems,
  clearAllOutbox,
  setOfflineCache,
  getOfflineCache,
  SQLITE_ENGINE_NAME,
};

export function createIdempotencyKey(prefix = 'op') {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`;
}

export function isNetworkOfflineError(error) {
  if (!error) return false;
  if (!error.response) return true;
  const st = error.response.status;
  return st === 502 || st === 503 || st === 504 || st === 0;
}

/**
 * Envía la petición con X-Idempotency-Key. Si hay corte de señal o fallo de red,
 * persiste la operación en la cola Outbox SQLite sin perder ningún dato.
 */
export async function sendOrEnqueueMutation({
  method = 'POST',
  path,
  data = {},
  headers = {},
  description = 'Operación operativa',
  idempotencyKey,
}) {
  const key = idempotencyKey || createIdempotencyKey('axf');
  const fullUrl = path.startsWith('http') ? path : `${API_BASE_URL}${path}`;
  const reqHeaders = {
    'Content-Type': 'application/json',
    ...headers,
    'X-Idempotency-Key': key,
  };

  try {
    const response = await axios({
      method: method.toLowerCase(),
      url: fullUrl,
      data,
      headers: reqHeaders,
      timeout: 15000,
    });
    return {
      queuedOffline: false,
      idempotencyKey: key,
      data: response.data,
    };
  } catch (error) {
    if (!isNetworkOfflineError(error)) {
      throw error;
    }

    const item = {
      id: key,
      idempotency_key: key,
      method: method.toUpperCase(),
      url: path.startsWith('http') ? path : path,
      payload: data,
      description,
      status: 'PENDING',
      retry_count: 0,
      last_error: error?.message || 'Sin conexión a internet',
      created_at: new Date().toISOString(),
    };
    await insertOutboxItem(item);

    return {
      queuedOffline: true,
      idempotencyKey: key,
      outboxItem: item,
      data: null,
    };
  }
}

/**
 * Procesa en orden FIFO todas las mutaciones pendientes de SQLite al recuperar señal.
 * Gracias a X-Idempotency-Key en el backend, los reintentos nunca duplican filas ni descuentos de stock.
 */
export async function flushOutboxQueue({ token, activeCuartelId } = {}) {
  const items = await getOutboxItems();
  const pending = items.filter((i) => i.status === 'PENDING' || i.status === 'FAILED');
  if (pending.length === 0) {
    return { synced: 0, remaining: 0, failed: 0 };
  }

  let synced = 0;
  let failed = 0;

  for (const item of pending) {
    const fullUrl = item.url.startsWith('http') ? item.url : `${API_BASE_URL}${item.url}`;
    try {
      await axios({
        method: item.method.toLowerCase(),
        url: fullUrl,
        data: item.payload,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(activeCuartelId ? { 'x-cuartel-id': activeCuartelId } : {}),
          'X-Idempotency-Key': item.idempotency_key,
        },
        timeout: 15000,
      });
      await deleteOutboxItem(item.id);
      synced += 1;
    } catch (error) {
      if (isNetworkOfflineError(error)) {
        // Cortar el flush si seguimos offline para reintentar al volver la red
        await updateOutboxItem(item.id, {
          status: 'PENDING',
          retry_count: (item.retry_count || 0) + 1,
          last_error: error?.message || 'Sin conexión',
        });
        break;
      }
      // Error funcional definitivo (4xx) -> marcar FAILED para revisión en el Monitor de Sync
      failed += 1;
      await updateOutboxItem(item.id, {
        status: 'FAILED',
        retry_count: (item.retry_count || 0) + 1,
        last_error: error?.response?.data?.error || error?.message || 'Error al sincronizar',
      });
    }
  }

  const left = await getOutboxItems();
  return { synced, failed, remaining: left.length };
}
