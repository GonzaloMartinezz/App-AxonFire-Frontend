import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { Platform, Modal, View, Text, TouchableOpacity, ScrollView, StyleSheet } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from './AuthContext';
import {
  getOutboxItems,
  flushOutboxQueue,
  sendOrEnqueueMutation,
  setOfflineCache,
  getOfflineCache,
  clearAllOutbox,
  SQLITE_ENGINE_NAME,
} from '../offline/outboxSync';
import { subscribeSocketEvent } from '../services/socketClient';

const SyncContext = createContext(null);

export const useSync = () => {
  const ctx = useContext(SyncContext);
  if (!ctx) throw new Error('useSync must be used within SyncProvider');
  return ctx;
};

export const SyncProvider = ({ children }) => {
  const { token, activeCuartelId, getAuthHeaders } = useAuth();
  const [isOnline, setIsOnline] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);
  const [outboxItems, setOutboxItems] = useState([]);
  const [lastSyncAt, setLastSyncAt] = useState(null);
  const [monitorVisible, setMonitorVisible] = useState(false);
  const syncingRef = useRef(false);

  const refreshOutbox = useCallback(async () => {
    const items = await getOutboxItems();
    setOutboxItems(items);
    return items;
  }, []);

  const syncNow = useCallback(async () => {
    if (!token || syncingRef.current) return { synced: 0, remaining: outboxItems.length };
    syncingRef.current = true;
    setIsSyncing(true);
    try {
      const result = await flushOutboxQueue({ token, activeCuartelId });
      await refreshOutbox();
      if (result.synced > 0) {
        setLastSyncAt(new Date().toISOString());
      }
      return result;
    } finally {
      syncingRef.current = false;
      setIsSyncing(false);
    }
  }, [token, activeCuartelId, refreshOutbox, outboxItems.length]);

  useEffect(() => {
    refreshOutbox();
  }, [refreshOutbox]);

  useEffect(() => {
    const unsubNet = NetInfo.addEventListener((state) => {
      const connected = Boolean(state.isConnected && state.isInternetReachable !== false);
      setIsOnline(connected);
      if (connected && token) {
        syncNow();
      }
    });

    let onWebOnline;
    let onWebOffline;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      setIsOnline(navigator.onLine);
      onWebOnline = () => {
        setIsOnline(true);
        if (token) syncNow();
      };
      onWebOffline = () => setIsOnline(false);
      window.addEventListener('online', onWebOnline);
      window.addEventListener('offline', onWebOffline);
    }

    return () => {
      unsubNet();
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.removeEventListener('online', onWebOnline);
        window.removeEventListener('offline', onWebOffline);
      }
    };
  }, [token, syncNow]);

  useEffect(() => {
    const unsubConnect = subscribeSocketEvent('connect', () => setSocketConnected(true));
    const unsubDisconnect = subscribeSocketEvent('disconnect', () => setSocketConnected(false));
    return () => {
      unsubConnect();
      unsubDisconnect();
    };
  }, []);

  const executeOfflineSafe = useCallback(
    async ({ method = 'POST', path, data, description, headers }) => {
      const res = await sendOrEnqueueMutation({
        method,
        path,
        data,
        description,
        headers: getAuthHeaders(headers),
      });
      await refreshOutbox();
      return res;
    },
    [getAuthHeaders, refreshOutbox]
  );

  const pendingCount = outboxItems.length;

  return (
    <SyncContext.Provider
      value={{
        isOnline,
        isSyncing,
        socketConnected,
        pendingCount,
        outboxItems,
        lastSyncAt,
        sqliteEngine: SQLITE_ENGINE_NAME,
        syncNow,
        refreshOutbox,
        executeOfflineSafe,
        setOfflineCache,
        getOfflineCache,
        openSyncMonitor: () => {
          refreshOutbox();
          setMonitorVisible(true);
        },
        closeSyncMonitor: () => setMonitorVisible(false),
      }}
    >
      {children}

      <Modal
        visible={monitorVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setMonitorVisible(false)}
      >
        <View style={modalStyles.overlay}>
          <View style={modalStyles.card}>
            <View style={modalStyles.header}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <MaterialCommunityIcons
                  name={isOnline ? 'cloud-check' : 'cloud-off-outline'}
                  size={22}
                  color={isOnline ? '#10b981' : '#f59e0b'}
                />
                <Text style={modalStyles.title}>Motor Offline-First & Sync</Text>
              </View>
              <TouchableOpacity onPress={() => setMonitorVisible(false)}>
                <MaterialCommunityIcons name="close" size={22} color="#94a3b8" />
              </TouchableOpacity>
            </View>

            <View style={modalStyles.statusRow}>
              <Text style={modalStyles.meta}>Motor local: {SQLITE_ENGINE_NAME}</Text>
              <Text style={modalStyles.meta}>
                Estado red: {isOnline ? 'ONLINE' : 'SIN INTERNET'} · WS: {socketConnected ? 'VIVO' : 'STANDBY'}
              </Text>
              <Text style={modalStyles.meta}>
                Pendientes en cola Outbox: {pendingCount}
              </Text>
            </View>

            <ScrollView style={modalStyles.list}>
              {outboxItems.length === 0 ? (
                <Text style={modalStyles.empty}>
                  Sin operaciones pendientes. Toda la actividad local está sincronizada con PostgreSQL.
                </Text>
              ) : (
                outboxItems.map((it) => (
                  <View key={it.id} style={modalStyles.item}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <Text style={modalStyles.itemTitle}>{it.description || it.url}</Text>
                      <Text
                        style={[
                          modalStyles.badge,
                          it.status === 'FAILED' ? modalStyles.badgeFail : modalStyles.badgePending,
                        ]}
                      >
                        {it.status} ({it.retry_count || 0})
                      </Text>
                    </View>
                    <Text style={modalStyles.itemSub}>
                      {it.method} {it.url} · Key: {it.idempotency_key?.slice(-10)}
                    </Text>
                    {!!it.last_error && (
                      <Text style={modalStyles.itemErr}>{it.last_error}</Text>
                    )}
                  </View>
                ))
              )}
            </ScrollView>

            <View style={modalStyles.actions}>
              <TouchableOpacity
                style={[modalStyles.btn, modalStyles.btnPrimary]}
                onPress={syncNow}
                disabled={isSyncing}
              >
                <Text style={modalStyles.btnTxt}>
                  {isSyncing ? 'Sincronizando...' : 'Sincronizar Ahora'}
                </Text>
              </TouchableOpacity>
              {pendingCount > 0 && (
                <TouchableOpacity
                  style={[modalStyles.btn, modalStyles.btnDanger]}
                  onPress={async () => {
                    await clearAllOutbox();
                    await refreshOutbox();
                  }}
                >
                  <Text style={modalStyles.btnTxt}>Limpiar Cola</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        </View>
      </Modal>
    </SyncContext.Provider>
  );
};

const modalStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  card: {
    width: '100%',
    maxWidth: 460,
    maxHeight: '82%',
    backgroundColor: '#1b1d24',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#2d3139',
    padding: 16,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  title: { color: '#f8fafc', fontSize: 16, fontWeight: '800' },
  statusRow: {
    backgroundColor: '#13161c',
    borderRadius: 10,
    padding: 10,
    marginBottom: 12,
    gap: 4,
  },
  meta: { color: '#cbd5e1', fontSize: 12 },
  list: { maxHeight: 280, marginBottom: 12 },
  empty: { color: '#94a3b8', fontSize: 13, textAlign: 'center', paddingVertical: 24 },
  item: {
    backgroundColor: '#13161c',
    borderRadius: 10,
    padding: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#26282f',
  },
  itemTitle: { color: '#f8fafc', fontSize: 13, fontWeight: '700', flex: 1, marginRight: 8 },
  itemSub: { color: '#94a3b8', fontSize: 11, marginTop: 4 },
  itemErr: { color: '#f87171', fontSize: 11, marginTop: 4 },
  badge: { fontSize: 10, fontWeight: '800', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  badgePending: { backgroundColor: '#78350f', color: '#fde68a' },
  badgeFail: { backgroundColor: '#7f1d1d', color: '#fecaca' },
  actions: { flexDirection: 'row', gap: 10 },
  btn: { flex: 1, paddingVertical: 11, borderRadius: 10, alignItems: 'center' },
  btnPrimary: { backgroundColor: '#0284c7' },
  btnDanger: { backgroundColor: '#b91c1c' },
  btnTxt: { color: '#fff', fontWeight: '700', fontSize: 13 },
});
