import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  StyleSheet,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import axios from 'axios';
import { API_BASE_URL } from '../config/api';
import { useAuth } from '../context/AuthContext';
import { useSync } from '../context/SyncContext';
import { subscribeSocketEvent } from '../services/socketClient';

export default function CuartelesRedScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const { user, activeCuartelId, setActiveCuartelId, getAuthHeaders, isAdminOrSuper } = useAuth();
  const { executeOfflineSafe, setOfflineCache, getOfflineCache } = useSync();

  const preselectedAlertaId = route?.params?.alertaId || null;

  const [loading, setLoading] = useState(true);
  const [cuarteles, setCuarteles] = useState([]);
  const [alertasActivas, setAlertasActivas] = useState([]);
  const [apoyos, setApoyos] = useState([]);

  // Solicitud de apoyo mutuo
  const [selectedAlertaId, setSelectedAlertaId] = useState(preselectedAlertaId || '');
  const [targetCuartelId, setTargetCuartelId] = useState('');
  const [recursoSol, setRecursoSol] = useState('Autobomba + Dotación de Apoyo');
  const [submitting, setSubmitting] = useState(false);

  const cargarRed = useCallback(async () => {
    try {
      const headers = getAuthHeaders();
      const [resResumen, resApoyos] = await Promise.all([
        axios.get(`${API_BASE_URL}/api/cuarteles/provincial/resumen`, { headers, timeout: 10000 }),
        axios.get(`${API_BASE_URL}/api/cuarteles/apoyos/activos`, { headers, timeout: 10000 }),
      ]);
      const listaCuarteles = resResumen.data?.cuarteles || [];
      const listaAlertas = resResumen.data?.alertas_activas || [];
      setCuarteles(listaCuarteles);
      setAlertasActivas(listaAlertas);
      setApoyos(Array.isArray(resApoyos.data) ? resApoyos.data : []);
      await setOfflineCache('cuarteles_red', listaCuarteles);

      if (!selectedAlertaId && listaAlertas.length > 0) {
        setSelectedAlertaId(listaAlertas[0].id);
      }
      if (!targetCuartelId) {
        const vecino = listaCuarteles.find((c) => !c.es_mi_cuartel);
        if (vecino) setTargetCuartelId(vecino.id);
      }
    } catch (_err) {
      const cached = await getOfflineCache('cuarteles_red', []);
      if (cached?.length) setCuarteles(cached);
    } finally {
      setLoading(false);
    }
  }, [getAuthHeaders, setOfflineCache, getOfflineCache, selectedAlertaId, targetCuartelId]);

  useEffect(() => {
    cargarRed();
  }, [cargarRed]);

  useEffect(() => {
    const u1 = subscribeSocketEvent('apoyo:solicitado', cargarRed);
    const u2 = subscribeSocketEvent('apoyo:actualizado', cargarRed);
    const u3 = subscribeSocketEvent('cuartel:actualizado', cargarRed);
    const u4 = subscribeSocketEvent('mando:traspaso', cargarRed);
    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, [cargarRed]);

  const handleSolicitarApoyo = async () => {
    if (!selectedAlertaId || !targetCuartelId || !recursoSol.trim()) {
      Alert.alert('Campos requeridos', 'Seleccioná una emergencia activa, un cuartel vecino y el recurso requerido.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await executeOfflineSafe({
        method: 'POST',
        path: '/api/cuarteles/apoyos/solicitar',
        data: {
          alerta_id: selectedAlertaId,
          cuartel_destino_id: targetCuartelId,
          recurso_solicitado: recursoSol.trim(),
        },
        description: `Apoyo mutuo -> ${targetCuartelId}`,
      });
      Alert.alert(
        res.queuedOffline ? 'Guardado Offline' : 'Apoyo Mutuo Solicitado',
        res.queuedOffline
          ? 'Se enviará al recuperar señal.'
          : 'El cuartel vecino recibió la solicitud en tiempo real.'
      );
      await cargarRed();
    } catch (e) {
      Alert.alert('Error', e?.response?.data?.error || e.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResponderApoyo = async (apoyoId, estado) => {
    setSubmitting(true);
    try {
      await executeOfflineSafe({
        method: 'PATCH',
        path: `/api/cuarteles/apoyos/${apoyoId}/responder`,
        data: {
          estado,
          notas_respuesta:
            estado === 'ACEPTADO'
              ? 'Unidad en apresto para despacho inmediato'
              : 'Dotación completa asignada en otra emergencia',
        },
        description: `Responder apoyo ${estado}`,
      });
      await cargarRed();
    } catch (e) {
      Alert.alert('Error', e?.response?.data?.error || e.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleTraspasoMando = async (alertaId, cuartelDestino) => {
    setSubmitting(true);
    try {
      await executeOfflineSafe({
        method: 'POST',
        path: `/api/cuarteles/apoyos/${alertaId}/traspaso-mando`,
        data: {
          cuartel_nuevo_id: cuartelDestino.id,
          comandante_nuevo: `Oficial a cargo ${cuartelDestino.codigo}`,
          motivo: 'Relevo operativo coordinado en escena',
        },
        description: `Traspaso de mando a ${cuartelDestino.codigo}`,
      });
      Alert.alert('Mando Transferido', `El mando táctico quedó registrado bajo ${cuartelDestino.nombre}.`);
      await cargarRed();
    } catch (e) {
      Alert.alert('Error', e?.response?.data?.error || e.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <View style={[styles.root, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color="#38bdf8" />
      </View>
    );
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.iconBtn}>
          <MaterialCommunityIcons name="arrow-left" size={22} color="#f8fafc" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>RED MULTI-CUARTEL & APOYO MUTUO</Text>
          <Text style={styles.headerSub}>Federación provincial y coordinación inter-cuartel</Text>
        </View>
        <TouchableOpacity onPress={cargarRed} style={styles.iconBtn}>
          <MaterialCommunityIcons name="refresh" size={20} color="#cbd5e1" />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        {/* Selector de ámbito para Comando Provincial SUPERADMIN */}
        {user?.rol === 'SUPERADMIN' && (
          <View style={[styles.card, { borderColor: '#38bdf8' }]}>
            <Text style={[styles.sectionTitle, { color: '#38bdf8' }]}>
              COMANDO PROVINCIAL (CAMBIAR VISTA DE CUARTEL)
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }}>
              <TouchableOpacity
                style={[styles.scopeChip, activeCuartelId === 'ALL' && styles.scopeChipActive]}
                onPress={() => setActiveCuartelId('ALL')}
              >
                <Text style={styles.chipTxt}>TODOS LOS CUARTELES</Text>
              </TouchableOpacity>
              {cuarteles.map((c) => (
                <TouchableOpacity
                  key={c.id}
                  style={[styles.scopeChip, activeCuartelId === c.id && styles.scopeChipActive]}
                  onPress={() => setActiveCuartelId(c.id)}
                >
                  <Text style={styles.chipTxt}>{c.codigo} — {c.ciudad}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        )}

        {/* Listado de Cuarteles de la Provincia */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>ESTADO DE CUARTELES EN LA PROVINCIA</Text>
          <View style={{ gap: 10, marginTop: 8 }}>
            {cuarteles.map((c) => (
              <View
                key={c.id}
                style={[styles.stationCard, c.es_mi_cuartel && { borderColor: '#38bdf8' }]}
              >
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.stationName}>
                      {c.codigo} · {c.ciudad} {c.es_mi_cuartel ? '(MI CUARTEL)' : ''}
                    </Text>
                    <Text style={styles.stationFull} numberOfLines={2}>{c.nombre}</Text>
                    <Text style={styles.stationMeta}>
                      📍 {c.direccion} {c.distancia_km != null ? `· ${c.distancia_km} km (${c.eta_aproximado_min} min)` : ''}
                    </Text>
                  </View>
                  <View style={styles.statusPill}>
                    <Text style={styles.statusPillTxt}>{c.estado_operativo}</Text>
                  </View>
                </View>

                <View style={styles.metricsRow}>
                  <Text style={[styles.metricBadge, { color: '#34d399' }]}>
                    🟢 Aptos: {c.resumen_flota?.aptos ?? 0}
                  </Text>
                  <Text style={[styles.metricBadge, { color: '#fbbf24' }]}>
                    🟡 Cond: {c.resumen_flota?.condicionales ?? 0}
                  </Text>
                  <Text style={[styles.metricBadge, { color: '#f87171' }]}>
                    🔴 F/S: {c.resumen_flota?.fuera_de_servicio ?? 0}
                  </Text>
                  <Text style={[styles.metricBadge, { color: '#cbd5e1' }]}>
                    🚒 Alertas: {c.alertas_activas ?? 0}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        </View>

        {/* Solicitar Apoyo Inter-Cuartel */}
        {isAdminOrSuper && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>SOLICITAR APOYO MUTUO A OTRO CUARTEL</Text>
            {alertasActivas.length === 0 ? (
              <Text style={styles.stationMeta}>No hay emergencias activas para solicitar apoyo.</Text>
            ) : (
              <>
                <Text style={styles.label}>Emergencia activa:</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 6 }}>
                  {alertasActivas.map((a) => (
                    <TouchableOpacity
                      key={a.id}
                      style={[styles.scopeChip, selectedAlertaId === a.id && styles.scopeChipActive]}
                      onPress={() => setSelectedAlertaId(a.id)}
                    >
                      <Text style={styles.chipTxt} numberOfLines={1}>
                        [{a.cuartel?.codigo}] {a.ubicacion}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>

                <Text style={styles.label}>Cuartel vecino a convocar:</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 6 }}>
                  {cuarteles
                    .filter((c) => !c.es_mi_cuartel)
                    .map((c) => (
                      <TouchableOpacity
                        key={c.id}
                        style={[styles.scopeChip, targetCuartelId === c.id && styles.scopeChipActive]}
                        onPress={() => setTargetCuartelId(c.id)}
                      >
                        <Text style={styles.chipTxt}>
                          {c.codigo} ({c.ciudad}) — {c.resumen_flota?.aptos ?? 0} APTO
                        </Text>
                      </TouchableOpacity>
                    ))}
                </ScrollView>

                <TextInput
                  style={styles.input}
                  placeholder="Recurso solicitado (ej: Cisterna 10.000L / Rescate Pesado)"
                  placeholderTextColor="#64748b"
                  value={recursoSol}
                  onChangeText={setRecursoSol}
                />

                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={handleSolicitarApoyo}
                  disabled={submitting}
                >
                  <MaterialCommunityIcons name="handshake" size={18} color="#fff" />
                  <Text style={styles.btnTxt}>DESPACHAR PEDIDO DE APOYO MUTUO</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        )}

        {/* Apoyos Activos / Entrantes */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>SOLICITUDES Y TRASPASO DE MANDO</Text>
          {apoyos.length === 0 ? (
            <Text style={styles.stationMeta}>No hay solicitudes inter-cuarteles registradas.</Text>
          ) : (
            apoyos.map((ap) => {
              const esDestinoMio = ap.cuartel_destino_id === user?.cuartel_id || user?.rol === 'SUPERADMIN';
              return (
                <View key={ap.id} style={styles.apoyoCard}>
                  <Text style={styles.stationName}>
                    {ap.cuartel_solicitante?.codigo} ➔ {ap.cuartel_destino?.codigo} [{ap.estado}]
                  </Text>
                  <Text style={styles.stationFull}>
                    {ap.recurso_solicitado} · 📍 {ap.alerta?.ubicacion || 'Incidente'}
                  </Text>
                  {!!ap.notas_respuesta && (
                    <Text style={styles.stationMeta}>Nota: {ap.notas_respuesta}</Text>
                  )}

                  {isAdminOrSuper && ap.estado === 'PENDIENTE' && esDestinoMio && (
                    <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                      <TouchableOpacity
                        style={[styles.smallBtn, { backgroundColor: '#16a34a', flex: 1 }]}
                        onPress={() => handleResponderApoyo(ap.id, 'ACEPTADO')}
                      >
                        <Text style={styles.btnTxt}>ACEPTAR APOYO</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.smallBtn, { backgroundColor: '#dc2626' }]}
                        onPress={() => handleResponderApoyo(ap.id, 'RECHAZADO')}
                      >
                        <Text style={styles.btnTxt}>RECHAZAR</Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {isAdminOrSuper && ap.estado === 'ACEPTADO' && (
                    <TouchableOpacity
                      style={[styles.smallBtn, { backgroundColor: '#0284c7', marginTop: 8 }]}
                      onPress={() => handleTraspasoMando(ap.alerta_id, ap.cuartel_destino)}
                    >
                      <Text style={styles.btnTxt}>
                        TRASPASAR COMANDO DE INCIDENTE A {ap.cuartel_destino?.codigo}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              );
            })
          )}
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
    padding: 14,
    backgroundColor: '#1a1d25',
    borderBottomWidth: 1,
    borderBottomColor: '#262933',
    gap: 10,
  },
  iconBtn: { padding: 6, backgroundColor: '#232732', borderRadius: 10 },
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
  sectionTitle: { color: '#f8fafc', fontSize: 13, fontWeight: '800', marginBottom: 4 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  stationCard: {
    backgroundColor: '#13161c',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#26282f',
    padding: 12,
  },
  stationName: { color: '#38bdf8', fontSize: 13, fontWeight: '900' },
  stationFull: { color: '#f8fafc', fontSize: 13, fontWeight: '700', marginTop: 2 },
  stationMeta: { color: '#94a3b8', fontSize: 12, marginTop: 3 },
  statusPill: { backgroundColor: '#0f172a', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, borderWidth: 1, borderColor: '#334155' },
  statusPillTxt: { color: '#cbd5e1', fontSize: 10, fontWeight: '800' },
  metricsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#222631' },
  metricBadge: { fontSize: 11, fontWeight: '800' },
  scopeChip: {
    backgroundColor: '#232732',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    marginRight: 8,
    borderWidth: 1,
    borderColor: '#334155',
  },
  scopeChipActive: { backgroundColor: '#0284c7', borderColor: '#38bdf8' },
  chipTxt: { color: '#f8fafc', fontSize: 12, fontWeight: '700' },
  label: { color: '#cbd5e1', fontSize: 12, fontWeight: '700', marginTop: 6 },
  input: {
    backgroundColor: '#12141a',
    borderWidth: 1,
    borderColor: '#2c313d',
    borderRadius: 10,
    color: '#f8fafc',
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    marginTop: 6,
    marginBottom: 10,
  },
  primaryBtn: {
    backgroundColor: '#0284c7',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 10,
  },
  smallBtn: { paddingVertical: 9, paddingHorizontal: 12, borderRadius: 8, alignItems: 'center' },
  btnTxt: { color: '#fff', fontSize: 12, fontWeight: '800' },
  apoyoCard: {
    backgroundColor: '#13161c',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#26282f',
    padding: 10,
    marginTop: 8,
  },
});
