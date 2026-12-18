import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { useSync } from '../context/SyncContext';

export default function TacticalHeaderBar({ onPressCuarteles }) {
  const { user, activeCuartelId } = useAuth();
  const { isOnline, socketConnected, pendingCount, openSyncMonitor } = useSync();

  const labelCuartel =
    user?.rol === 'SUPERADMIN' && (!activeCuartelId || activeCuartelId === 'ALL')
      ? 'PROVINCIAL (TODOS)'
      : user?.cuartel?.codigo || activeCuartelId || 'CUARTEL';

  return (
    <View style={styles.container}>
      <TouchableOpacity
        style={styles.pill}
        onPress={onPressCuarteles}
        activeOpacity={0.75}
      >
        <MaterialCommunityIcons name="office-building-marker" size={14} color="#38bdf8" />
        <Text style={styles.pillTxt}>{labelCuartel}</Text>
      </TouchableOpacity>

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
});
