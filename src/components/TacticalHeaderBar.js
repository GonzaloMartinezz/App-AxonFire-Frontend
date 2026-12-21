import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Modal, ScrollView } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { useSync } from '../context/SyncContext';

export default function TacticalHeaderBar({ onPressCuarteles, showSync = true }) {
  const { user, activeCuartelId, activeCuartel, cuarteles, setActiveCuartelId, refreshCuarteles } = useAuth();
  const { isOnline, socketConnected, pendingCount, openSyncMonitor } = useSync();
  const [switcherOpen, setSwitcherOpen] = useState(false);

  const isSuperAdmin = user?.rol === 'SUPERADMIN';
  const isProvincialAll = isSuperAdmin && (!activeCuartelId || activeCuartelId === 'ALL');

  const labelCuartel = isProvincialAll
    ? 'PROVINCIAL (TODOS)'
    : activeCuartel?.codigo
      ? `${activeCuartel.codigo}${activeCuartel.ciudad ? ` · ${activeCuartel.ciudad}` : ''}`
      : user?.cuartel?.codigo
        ? `${user.cuartel.codigo}${user.cuartel.ciudad ? ` · ${user.cuartel.ciudad}` : ''}`
        : activeCuartelId || 'CUARTEL';

  const handlePressCuartelPill = () => {
    if (isSuperAdmin) {
      refreshCuarteles().catch(() => {});
      setSwitcherOpen(true);
      return;
    }
    onPressCuarteles?.();
  };

  return (
    <View style={styles.container}>
      <TouchableOpacity
        style={[styles.pill, isSuperAdmin && styles.pillSuper]}
        onPress={handlePressCuartelPill}
        activeOpacity={0.75}
      >
        <MaterialCommunityIcons name="office-building-marker" size={14} color="#38bdf8" />
        <Text style={styles.pillTxt}>{labelCuartel}</Text>
        {isSuperAdmin && <MaterialCommunityIcons name="chevron-down" size={14} color="#38bdf8" />}
      </TouchableOpacity>

      {showSync && (
        <TouchableOpacity
          style={[
            styles.pill,
            !isOnline ? styles.pillOffline : pendingCount > 0 ? styles.pillWarn : styles.pillOk,
          ]}
          onPress={openSyncMonitor}
          activeOpacity={0.75}
        >
          <MaterialCommunityIcons
            name={!isOnline ? 'cloud-off-outline' : socketConnected ? 'access-point' : 'cloud-check'}
            size={14}
            color={!isOnline ? '#fbbf24' : pendingCount > 0 ? '#fbbf24' : '#34d399'}
          />
          <Text style={styles.pillTxt}>
            {!isOnline
              ? `OFFLINE (${pendingCount})`
              : pendingCount > 0
                ? `SYNC ${pendingCount}`
                : socketConnected
                  ? 'VIVO'
                  : 'ONLINE'}
          </Text>
        </TouchableOpacity>
      )}

      {isSuperAdmin && (
        <Modal
          visible={switcherOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setSwitcherOpen(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <MaterialCommunityIcons name="office-building-marker" size={20} color="#38bdf8" />
                  <Text style={styles.modalTitle}>CAMBIAR CUARTEL ACTIVO</Text>
                </View>
                <TouchableOpacity onPress={() => setSwitcherOpen(false)}>
                  <MaterialCommunityIcons name="close" size={22} color="#94a3b8" />
                </TouchableOpacity>
              </View>

              <ScrollView style={{ maxHeight: 360 }} showsVerticalScrollIndicator={false}>
                <TouchableOpacity
                  style={[styles.scopeOption, isProvincialAll && styles.scopeOptionActive]}
                  onPress={() => {
                    setActiveCuartelId('ALL');
                    setSwitcherOpen(false);
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.scopeTitle}>PROVINCIAL (TODOS LOS CUARTELES)</Text>
                    <Text style={styles.scopeSub}>Vista consolidada de toda la red provincial</Text>
                  </View>
                  {isProvincialAll && <MaterialCommunityIcons name="check-circle" size={20} color="#38bdf8" />}
                </TouchableOpacity>

                {cuarteles
                  .filter((c) => c.activo !== false)
                  .map((c) => {
                    const selected = activeCuartelId === c.id;
                    return (
                      <TouchableOpacity
                        key={c.id}
                        style={[styles.scopeOption, selected && styles.scopeOptionActive]}
                        onPress={() => {
                          setActiveCuartelId(c.id);
                          setSwitcherOpen(false);
                        }}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={styles.scopeTitle}>
                            {c.codigo} · {c.ciudad}
                          </Text>
                          <Text style={styles.scopeSub} numberOfLines={2}>
                            {c.nombre}
                          </Text>
                        </View>
                        {selected && <MaterialCommunityIcons name="check-circle" size={20} color="#38bdf8" />}
                      </TouchableOpacity>
                    );
                  })}
              </ScrollView>

              {typeof onPressCuarteles === 'function' && (
                <TouchableOpacity
                  style={styles.manageBtn}
                  onPress={() => {
                    setSwitcherOpen(false);
                    onPressCuarteles();
                  }}
                >
                  <MaterialCommunityIcons name="lan" size={16} color="#fff" />
                  <Text style={styles.manageBtnTxt}>GESTIONAR RED Y CUARTELES</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 6,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#1b1f2a',
    borderWidth: 1,
    borderColor: '#2d3340',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  pillSuper: {
    borderColor: 'rgba(56, 189, 248, 0.45)',
    backgroundColor: 'rgba(56, 189, 248, 0.1)',
  },
  pillOk: {
    borderColor: 'rgba(16, 185, 129, 0.45)',
    backgroundColor: 'rgba(16, 185, 129, 0.1)',
  },
  pillWarn: {
    borderColor: 'rgba(245, 158, 11, 0.5)',
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
  },
  pillOffline: {
    borderColor: 'rgba(239, 68, 68, 0.55)',
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
  },
  pillTxt: {
    color: '#e2e8f0',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#171b24',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#2d3544',
    padding: 16,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  modalTitle: {
    color: '#f8fafc',
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  scopeOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#11151d',
    borderWidth: 1,
    borderColor: '#262d3b',
    borderRadius: 10,
    padding: 12,
    marginBottom: 8,
  },
  scopeOptionActive: {
    borderColor: '#38bdf8',
    backgroundColor: 'rgba(56, 189, 248, 0.12)',
  },
  scopeTitle: {
    color: '#f8fafc',
    fontSize: 13,
    fontWeight: '800',
  },
  scopeSub: {
    color: '#94a3b8',
    fontSize: 11,
    marginTop: 2,
  },
  manageBtn: {
    marginTop: 8,
    backgroundColor: '#0284c7',
    borderRadius: 10,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  manageBtnTxt: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '800',
  },
});
