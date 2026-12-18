import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  StyleSheet,
  Platform,
  Switch,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import axios from 'axios';
import * as Location from 'expo-location';
import { Accelerometer } from 'expo-sensors';
import { API_BASE_URL } from '../config/api';
import { useAuth } from '../context/AuthContext';
import { useSync } from '../context/SyncContext';
import { joinAlertaRoom, leaveAlertaRoom, subscribeSocketEvent } from '../services/socketClient';

function formatMMSS(totalSec) {
  const s = Math.max(0, Math.floor(totalSec || 0));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export default function EscenaTacticaScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const { user, getAuthHeaders } = useAuth();
  const { executeOfflineSafe, setOfflineCache, getOfflineCache } = useSync();

  const alertaId = route?.params?.alertaId || route?.params?.alerta_id;

  const [loading, setLoading] = useState(true);
  const [escena, setEscena] = useState(null);
  const [bomberos, setBomberos] = useState([]);
  const [tickNow, setTickNow] = useState(Date.now());

  // Ingreso ERA form
  const [selectedBomberoId, setSelectedBomberoId] = useState(user?.id || '');
  const [parejaSector, setParejaSector] = useState('Binomio Alpha - Interior');
  const [presionBar, setPresionBar] = useState('300');
  const [autonomiaMin, setAutonomiaMin] = useState('32');

  // MAYDAY comando
  const [maydayTargetId, setMaydayTargetId] = useState(user?.id || '');
  const [maydayMotivo, setMaydayMotivo] = useState('ATRAPADO / SIN COMUNICACIÓN');
  const [submitting, setSubmitting] = useState(false);

  // Hombre Caído (acelerómetro opcional para rescates sin fuego)
  const [manDownEnabled, setManDownEnabled] = useState(false);
  const [manDownCountdown, setManDownCountdown] = useState(null);
  const stillCounterRef = useRef(0);

  const cargarDatos = useCallback(async () => {
    if (!alertaId) {
      setLoading(false);
      return;
    }
    try {
      const headers = getAuthHeaders();
      const [resEscena, resBomberos] = await Promise.all([
        axios.get(`${API_BASE_URL}/api/escena/${alertaId}`, { headers, timeout: 10000 }),
        axios.get(`${API_BASE_URL}/usuarios/bomberos`, { headers, timeout: 10000 }).catch(() => ({ data: [] })),
      ]);
      setEscena(resEscena.data);
      const lista = Array.isArray(resBomberos.data) ? resBomberos.data : [];
      setBomberos(lista);
      await setOfflineCache(`escena_${alertaId}`, resEscena.data);
      if (lista.length > 0 && !selectedBomberoId) {
        setSelectedBomberoId(lista[0].usuario_id);
        setMaydayTargetId(lista[0].usuario_id);
      }
    } catch (_err) {
      const cached = await getOfflineCache(`escena_${alertaId}`, null);
      if (cached) setEscena(cached);
    } finally {
      setLoading(false);
    }
  }, [alertaId, getAuthHeaders, setOfflineCache, getOfflineCache, selectedBomberoId]);

  useEffect(() => {
    cargarDatos();
  }, [cargarDatos]);

  useEffect(() => {
    if (!alertaId) return;
    joinAlertaRoom(alertaId);
    const u1 = subscribeSocketEvent('escena:zona_caliente', cargarDatos);
    const u2 = subscribeSocketEvent('escena:era_actualizado', cargarDatos);
    const u3 = subscribeSocketEvent('mayday:critico', cargarDatos);
    const u4 = subscribeSocketEvent('mayday:actualizado', cargarDatos);
    return () => {
      leaveAlertaRoom(alertaId);
      u1();
      u2();
      u3();
      u4();
    };
  }, [alertaId, cargarDatos]);

  useEffect(() => {
    const id = setInterval(() => setTickNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const triggerMayday = useCallback(
    async ({ afectadoId, origen, motivo }) => {
      if (!alertaId) return;
      setSubmitting(true);
      try {
        let coords = {};
        if (Platform.OS !== 'web') {
          try {
            const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
            coords = { latitud: loc.coords.latitude, longitud: loc.coords.longitude };
          } catch {}
        }

        const res = await executeOfflineSafe({
          method: 'POST',
          path: `/api/escena/${alertaId}/mayday`,
          data: {
            usuario_afectado_id: afectadoId || user?.id,
            origen,
            motivo,
            ...coords,
          },
          description: `MAYDAY ${origen} en alerta ${alertaId.slice(0, 6)}`,
        });

        Alert.alert(
          '🚨 MAYDAY EMITIDO',
          res.queuedOffline
            ? 'Sin señal: MAYDAY guardado en cola segura y listo para reenvío automático.'
            : 'Alerta crítica MAYDAY transmitida a Comando, Base y Dotación RIT.'
        );
        await cargarDatos();
      } catch (e) {
        Alert.alert('Error', e?.response?.data?.error || e.message);
      } finally {
        setSubmitting(false);
      }
    },
    [alertaId, user, executeOfflineSafe, cargarDatos]
  );

  // Sensor Hombre Caído opcional (solo móvil y si el bombero lo activa)
  useEffect(() => {
    if (!manDownEnabled || Platform.OS === 'web') {
      stillCounterRef.current = 0;
      return;
    }

    Accelerometer.setUpdateInterval(1000);
    const sub = Accelerometer.addListener(({ x, y, z }) => {
      const mag = Math.sqrt(x * x + y * y + z * z);
      const deltaG = Math.abs(mag - 1.0);
      if (deltaG < 0.04) {
        stillCounterRef.current += 1;
        if (stillCounterRef.current >= 25 && manDownCountdown === null) {
          setManDownCountdown(10);
        }
      } else {
        stillCounterRef.current = 0;
        if (manDownCountdown !== null) {
          setManDownCountdown(null);
        }
      }
    });

    return () => sub.remove();
  }, [manDownEnabled, manDownCountdown]);

  useEffect(() => {
    if (manDownCountdown === null) return;
    if (manDownCountdown <= 0) {
      setManDownCountdown(null);
      setManDownEnabled(false);
      triggerMayday({
        afectadoId: user?.id,
        origen: 'HOMBRE_CAIDO',
        motivo: 'SENSOR HOMBRE CAÍDO: Inmovilidad prolongada sin respuesta del efectivo.',
      });
      return;
    }
    const timer = setTimeout(() => setManDownCountdown((c) => (c !== null ? c - 1 : null)), 1000);
    return () => clearTimeout(timer);
  }, [manDownCountdown, triggerMayday, user?.id]);

  const handleToggleZonaCaliente = async (action) => {
    setSubmitting(true);
    try {
      const res = await executeOfflineSafe({
        method: 'POST',
        path: `/api/escena/${alertaId}/zona-caliente`,
        data: { action },
        description: `Zona Caliente ${action}`,
      });
      if (res.queuedOffline) {
        Alert.alert('Guardado Offline', 'Cambio de Zona Caliente en cola para sincronizar.');
      }
      await cargarDatos();
    } catch (e) {
      Alert.alert('Acción Bloqueada', e?.response?.data?.error || e.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegistrarIngresoEra = async () => {
    if (!selectedBomberoId) {
      Alert.alert('Seleccioná efectivo', 'Elegí qué bombero o binomio ingresa a Zona Caliente.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await executeOfflineSafe({
        method: 'POST',
        path: `/api/escena/${alertaId}/era/ingreso`,
        data: {
          usuario_id: selectedBomberoId,
          pareja_o_sector: parejaSector.trim() || 'Zona Caliente',
          presion_inicial_bar: parseInt(presionBar, 10) || 300,
          autonomia_min: parseInt(autonomiaMin, 10) || 32,
        },
        description: `Ingreso ERA (${parejaSector})`,
      });
      Alert.alert(
        res.queuedOffline ? 'Guardado Offline' : 'Ingreso ERA Registrado',
        res.queuedOffline
          ? 'Registro guardado localmente.'
          : 'Temporizador de aire autónomo iniciado. Alerta automática activada antes de reserva.'
      );
      await cargarDatos();
    } catch (e) {
      Alert.alert('No permitido', e?.response?.data?.error || e.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleEgresoEra = async (registroId) => {
    setSubmitting(true);
    try {
      await executeOfflineSafe({
        method: 'PATCH',
        path: `/api/escena/era/${registroId}/egreso`,
        data: { presion_salida_bar: 60 },
        description: 'Egreso seguro de Zona Caliente',
      });
      await cargarDatos();
    } catch (e) {
      Alert.alert('Error', e?.response?.data?.error || e.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResolverMayday = async (maydayId, estado) => {
    setSubmitting(true);
    try {
      await executeOfflineSafe({
        method: 'PATCH',
        path: `/api/escena/mayday/${maydayId}/resolver`,
        data: {
          estado,
          notas_resolucion:
            estado === 'RESCATADO'
              ? 'Equipo RIT completó extracción segura de efectivo'
              : 'Verificado por radio como falsa alarma',
        },
        description: `Resolver MAYDAY (${estado})`,
      });
      await cargarDatos();
    } catch (e) {
      Alert.alert('Error', e?.response?.data?.error || e.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <View style={[styles.root, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color="#ef4444" />
      </View>
    );
  }

  const estadoZona = escena?.alerta?.zona_caliente_estado || 'INACTIVA';
  const registros = escena?.registros_era || [];
  const maydays = escena?.maydays || [];
  const activosMayday = maydays.filter((m) => m.estado === 'ACTIVO');

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <MaterialCommunityIcons name="arrow-left" size={22} color="#f8fafc" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>CONTROL DE ESCENA & MAYDAY</Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            {escena?.alerta?.ubicacion || 'Incidente Activo'}
          </Text>
        </View>
        <TouchableOpacity onPress={cargarDatos} style={styles.backBtn}>
          <MaterialCommunityIcons name="refresh" size={20} color="#cbd5e1" />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        {/* BLOQUE 1: ZONA CALIENTE BAJO DEMANDA */}
        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={styles.sectionLabel}>MODO ZONA CALIENTE / FUEGO ACTIVO</Text>
              <Text style={styles.helperTxt}>
                Comienza apagado en toda emergencia y puede activarse al instante si surge fuego inesperado o ingreso con ERA.
              </Text>
            </View>
            <View
              style={[
                styles.stateBadge,
                estadoZona === 'ACTIVA'
                  ? styles.badgeHot
                  : estadoZona === 'CONTROLADA'
                    ? styles.badgeSafe
                    : styles.badgeOff,
              ]}
            >
              <Text style={styles.badgeTxt}>{estadoZona}</Text>
            </View>
          </View>

          <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
            {estadoZona !== 'ACTIVA' ? (
              <TouchableOpacity
                style={[styles.btn, styles.btnWarning]}
                onPress={() => handleToggleZonaCaliente(estadoZona === 'CONTROLADA' ? 'REABRIR' : 'ACTIVAR')}
                disabled={submitting}
              >
                <MaterialCommunityIcons name="fire" size={18} color="#fff" />
                <Text style={styles.btnTxt}>REPORTAR FUEGO / ACTIVAR ZONA CALIENTE</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={[
                  styles.btn,
                  escena?.puede_desactivar_zona ? styles.btnSafe : styles.btnDisabled,
                ]}
                onPress={() => handleToggleZonaCaliente('CONTROLAR')}
                disabled={submitting}
              >
                <MaterialCommunityIcons name="check-decagram" size={18} color="#fff" />
                <Text style={styles.btnTxt}>
                  MARCAR ZONA CONTROLADA ({escena?.efectivos_adentro_count || 0} ADENTRO)
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* BLOQUE 2: BOTONERA MAYDAY CRITICA */}
        <View style={[styles.card, { borderColor: '#dc2626' }]}>
          <Text style={[styles.sectionLabel, { color: '#fca5a5' }]}>
            PROTOCOLO MAYDAY (RADIO COMANDO + SOS BOMBERO)
          </Text>

          {activosMayday.map((md) => (
            <View key={md.id} style={styles.maydayAlertCard}>
              <Text style={styles.maydayAlertTitle}>
                🚨 MAYDAY ACTIVO [{md.origen}] —{' '}
                {md.usuario_afectado?.bombero
                  ? `${md.usuario_afectado.bombero.nombre} ${md.usuario_afectado.bombero.apellido}`
                  : md.usuario_afectado?.nombre_usuario}
              </Text>
              <Text style={styles.maydayAlertSub}>{md.motivo}</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                <TouchableOpacity
                  style={[styles.smallBtn, { backgroundColor: '#16a34a', flex: 1 }]}
                  onPress={() => handleResolverMayday(md.id, 'RESCATADO')}
                >
                  <Text style={styles.btnTxt}>RESCATADO / RIT OK</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.smallBtn, { backgroundColor: '#475569' }]}
                  onPress={() => handleResolverMayday(md.id, 'FALSO_POS')}
                >
                  <Text style={styles.btnTxt}>FALSO POS.</Text>
                </TouchableOpacity>
              </View>
            </View>
          ))}

          {/* SOS Personal Inmediato */}
          <TouchableOpacity
            style={styles.maydaySosBtn}
            onPress={() =>
              Alert.alert(
                'Confirmar MAYDAY Personal',
                'Esto activará sirena y prioridad máxima en Comando, Base y Equipo RIT.',
                [
                  { text: 'Cancelar', style: 'cancel' },
                  {
                    text: '🚨 ACTIVAR MAYDAY',
                    style: 'destructive',
                    onPress: () =>
                      triggerMayday({
                        afectadoId: user?.id,
                        origen: 'SOS_PERSONAL',
                        motivo: 'SOS ACTIVADO POR BOMBERO EN ESCENA',
                      }),
                  },
                ]
              )
            }
          >
            <MaterialCommunityIcons name="alert-octagon" size={24} color="#fff" />
            <Text style={styles.maydaySosTxt}>ACTIVAR MAYDAY PERSONAL (SOS)</Text>
          </TouchableOpacity>

          {/* Disparo desde Comando por reporte radial */}
          <Text style={styles.inputLabel}>Declarar MAYDAY por Radio (Jefe de Escena / Puesto Comando):</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 6 }}>
            {bomberos.map((b) => {
              const uid = b.usuario_id;
              const active = maydayTargetId === uid;
              return (
                <TouchableOpacity
                  key={uid}
                  style={[styles.chip, active && styles.chipDanger]}
                  onPress={() => setMaydayTargetId(uid)}
                >
                  <Text style={styles.chipTxt}>{b.nombre} {b.apellido}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
            {['ATRAPADO', 'HERIDO', 'SIN AIRE', 'DESORIENTADO'].map((tag) => (
              <TouchableOpacity
                key={tag}
                style={[styles.chip, maydayMotivo.includes(tag) && styles.chipActive]}
                onPress={() => setMaydayMotivo(`${tag} — Reporte radial en zona caliente`)}
              >
                <Text style={styles.chipTxt}>{tag}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <TouchableOpacity
            style={[styles.btn, { backgroundColor: '#991b1b' }]}
            onPress={() =>
              triggerMayday({
                afectadoId: maydayTargetId,
                origen: 'RADIO_COMANDO',
                motivo: maydayMotivo,
              })
            }
            disabled={submitting}
          >
            <MaterialCommunityIcons name="radio-handheld" size={18} color="#fff" />
            <Text style={styles.btnTxt}>DECLARAR MAYDAY POR RADIO</Text>
          </TouchableOpacity>

          {Platform.OS !== 'web' && (
            <View style={styles.manDownRow}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: '#f8fafc', fontWeight: '700', fontSize: 13 }}>
                  Modo "Hombre Caído" (Acelerómetro)
                </Text>
                <Text style={{ color: '#94a3b8', fontSize: 11 }}>
                  {manDownCountdown !== null
                    ? `⚠️ Sin movimiento detectado: MAYDAY en ${manDownCountdown}s (mové el teléfono para cancelar)`
                    : 'Útil en rescates externos/altura: alerta tras 25s de inmovilidad.'}
                </Text>
              </View>
              <Switch value={manDownEnabled} onValueChange={setManDownEnabled} />
            </View>
          )}
        </View>

        {/* BLOQUE 3: TABLERO PAR & CRONÓMETRO ERA */}
        <View style={styles.card}>
          <Text style={styles.sectionLabel}>TABLERO PAR Y CONTROL DE AIRE AUTÓNOMO (ERA)</Text>

          <Text style={styles.inputLabel}>Efectivo que ingresa:</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 6 }}>
            {bomberos.map((b) => {
              const uid = b.usuario_id;
              const active = selectedBomberoId === uid;
              return (
                <TouchableOpacity
                  key={uid}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => setSelectedBomberoId(uid)}
                >
                  <Text style={styles.chipTxt}>{b.nombre} {b.apellido}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <TextInput
            style={styles.input}
            placeholder="Pareja / Sector (ej: Binomio Alpha - Planta Baja)"
            placeholderTextColor="#64748b"
            value={parejaSector}
            onChangeText={setParejaSector}
          />

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.inputLabel}>Presión inicial (bar)</Text>
              <TextInput
                style={styles.input}
                keyboardType="numeric"
                value={presionBar}
                onChangeText={setPresionBar}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.inputLabel}>Autonomía (min)</Text>
              <TextInput
                style={styles.input}
                keyboardType="numeric"
                value={autonomiaMin}
                onChangeText={setAutonomiaMin}
              />
            </View>
          </View>

          <TouchableOpacity
            style={[styles.btn, { backgroundColor: '#ea580c', marginTop: 6 }]}
            onPress={handleRegistrarIngresoEra}
            disabled={submitting}
          >
            <MaterialCommunityIcons name="air-filter" size={18} color="#fff" />
            <Text style={styles.btnTxt}>REGISTRAR INGRESO CON ERA</Text>
          </TouchableOpacity>

          <View style={{ marginTop: 14, gap: 10 }}>
            {registros.length === 0 ? (
              <Text style={styles.helperTxt}>
                No hay efectivos registrados dentro de Zona Caliente.
              </Text>
            ) : (
              registros.map((r) => {
                const elapsedSec = Math.floor((tickNow - new Date(r.ingreso_en).getTime()) / 1000);
                const totalSec = (r.autonomia_min || 32) * 60;
                const remSec = Math.max(0, totalSec - elapsedSec);
                const expired = r.estado !== 'EGRESADO' && remSec === 0;
                const isReserve = r.estado === 'RESERVA' || (r.estado !== 'EGRESADO' && remSec <= 420);
                const nom = r.usuario?.bombero
                  ? `${r.usuario.bombero.nombre} ${r.usuario.bombero.apellido}`
                  : r.usuario?.nombre_usuario;

                return (
                  <View
                    key={r.id}
                    style={[
                      styles.eraRow,
                      r.estado === 'MAYDAY' || expired
                        ? styles.eraDanger
                        : isReserve && r.estado !== 'EGRESADO'
                          ? styles.eraWarn
                          : r.estado === 'EGRESADO'
                            ? styles.eraDone
                            : styles.eraOk,
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.eraName}>
                        {nom} · [{r.estado}]
                      </Text>
                      <Text style={styles.eraMeta}>
                        {r.pareja_o_sector || 'Zona Caliente'} · {r.presion_inicial_bar} bar
                      </Text>
                      {r.estado !== 'EGRESADO' && (
                        <Text style={styles.eraTimer}>
                          {expired ? '⛔ AIRE VENCIDO — RELEVO URGENTE' : `⏱️ Aire restante: ${formatMMSS(remSec)}`}
                        </Text>
                      )}
                    </View>
                    {r.estado !== 'EGRESADO' && (
                      <TouchableOpacity
                        style={styles.egresoBtn}
                        onPress={() => handleEgresoEra(r.id)}
                      >
                        <Text style={styles.egresoBtnTxt}>EGRESÓ OK</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                );
              })
            )}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#12141a' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: '#1a1d25',
    borderBottomWidth: 1,
    borderBottomColor: '#262933',
    gap: 10,
  },
  backBtn: { padding: 6, backgroundColor: '#232732', borderRadius: 10 },
  headerTitle: { color: '#f8fafc', fontSize: 15, fontWeight: '900' },
  headerSub: { color: '#94a3b8', fontSize: 12 },
  body: { padding: 14, paddingBottom: 40, gap: 14 },
  card: {
    backgroundColor: '#1b1e27',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#2c313d',
    padding: 14,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  sectionLabel: { color: '#f8fafc', fontSize: 13, fontWeight: '800', marginBottom: 4 },
  helperTxt: { color: '#94a3b8', fontSize: 12, lineHeight: 17 },
  stateBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  badgeHot: { backgroundColor: '#dc2626' },
  badgeSafe: { backgroundColor: '#16a34a' },
  badgeOff: { backgroundColor: '#334155' },
  badgeTxt: { color: '#fff', fontSize: 11, fontWeight: '900' },
  btn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 10,
  },
  btnWarning: { backgroundColor: '#ea580c' },
  btnSafe: { backgroundColor: '#16a34a' },
  btnDisabled: { backgroundColor: '#475569' },
  btnTxt: { color: '#fff', fontSize: 12, fontWeight: '800', textAlign: 'center' },
  maydaySosBtn: {
    backgroundColor: '#ef4444',
    paddingVertical: 16,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginVertical: 10,
    borderWidth: 2,
    borderColor: '#fca5a5',
  },
  maydaySosTxt: { color: '#fff', fontSize: 14, fontWeight: '900' },
  maydayAlertCard: {
    backgroundColor: 'rgba(185, 28, 28, 0.25)',
    borderWidth: 1,
    borderColor: '#ef4444',
    borderRadius: 10,
    padding: 10,
    marginBottom: 8,
  },
  maydayAlertTitle: { color: '#fef2f2', fontSize: 13, fontWeight: '900' },
  maydayAlertSub: { color: '#fecaca', fontSize: 12, marginTop: 2 },
  smallBtn: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8, alignItems: 'center' },
  inputLabel: { color: '#cbd5e1', fontSize: 12, fontWeight: '700', marginTop: 6 },
  input: {
    backgroundColor: '#12141a',
    borderWidth: 1,
    borderColor: '#2c313d',
    borderRadius: 10,
    color: '#f8fafc',
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    marginTop: 4,
    marginBottom: 6,
  },
  chip: {
    backgroundColor: '#252a36',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginRight: 8,
    borderWidth: 1,
    borderColor: '#334155',
  },
  chipActive: { backgroundColor: '#ea580c', borderColor: '#fb923c' },
  chipDanger: { backgroundColor: '#dc2626', borderColor: '#fca5a5' },
  chipTxt: { color: '#f8fafc', fontSize: 12, fontWeight: '700' },
  eraRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    gap: 10,
  },
  eraOk: { backgroundColor: 'rgba(16,185,129,0.1)', borderColor: '#10b981' },
  eraWarn: { backgroundColor: 'rgba(245,158,11,0.14)', borderColor: '#f59e0b' },
  eraDanger: { backgroundColor: 'rgba(239,68,68,0.2)', borderColor: '#ef4444' },
  eraDone: { backgroundColor: '#161922', borderColor: '#334155' },
  eraName: { color: '#f8fafc', fontSize: 13, fontWeight: '800' },
  eraMeta: { color: '#94a3b8', fontSize: 11, marginTop: 2 },
  eraTimer: { color: '#fde68a', fontSize: 13, fontWeight: '900', marginTop: 4 },
  egresoBtn: { backgroundColor: '#059669', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  egresoBtnTxt: { color: '#fff', fontSize: 11, fontWeight: '900' },
  manDownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#2c313d',
  },
});
