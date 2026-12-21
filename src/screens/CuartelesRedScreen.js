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
  Modal,
  Platform,
  KeyboardAvoidingView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import axios from 'axios';
import { API_BASE_URL } from '../config/api';
import { useAuth } from '../context/AuthContext';
import { useSync } from '../context/SyncContext';
import { subscribeSocketEvent } from '../services/socketClient';

const ESTADOS_CUARTEL = [
  { id: 'OPERATIVO', label: 'OPERATIVO', color: '#34d399' },
  { id: 'APOYO_LIMITADO', label: 'APOYO LIMITADO', color: '#fbbf24' },
  { id: 'FUERA_DE_SERVICIO', label: 'FUERA DE SERVICIO', color: '#f87171' },
];

const EMPTY_CUARTEL_FORM = {
  nombre: '',
  codigo: '',
  ciudad: '',
  jurisdiccion: '',
  direccion: '',
  telefono: '',
  resolucion: '',
  latitud: '-26.8167',
  longitud: '-65.3167',
  radio_geofence_m: '120',
  estado_operativo: 'OPERATIVO',
  activo: true,
};

export default function CuartelesRedScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const { user, activeCuartelId, setActiveCuartelId, getAuthHeaders, isAdminOrSuper, refreshCuarteles } = useAuth();
  const { executeOfflineSafe, setOfflineCache, getOfflineCache } = useSync();

  const isSuperAdmin = user?.rol === 'SUPERADMIN';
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

  // Modal ABM Cuartel (Crear / Editar)
  const [cuartelModalVisible, setCuartelModalVisible] = useState(false);
  const [editingCuartel, setEditingCuartel] = useState(null);
  const [cuartelForm, setCuartelForm] = useState(EMPTY_CUARTEL_FORM);
  const [cuartelFormError, setCuartelFormError] = useState(null);
  const [savingCuartel, setSavingCuartel] = useState(false);

  const notifyMessage = (title, msg) => {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.alert === 'function') {
      window.alert(`${title}: ${msg}`);
    } else {
      Alert.alert(title, msg);
    }
  };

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
        const vecino = listaCuarteles.find((c) => !c.es_mi_cuartel && c.activo !== false);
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
    const u3 = subscribeSocketEvent('cuartel:actualizado', () => {
      cargarRed();
      refreshCuarteles().catch(() => {});
    });
    const u4 = subscribeSocketEvent('mando:traspaso', cargarRed);
    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, [cargarRed, refreshCuarteles]);

  const openCreateCuartelModal = () => {
    setEditingCuartel(null);
    setCuartelForm({ ...EMPTY_CUARTEL_FORM });
    setCuartelFormError(null);
    setCuartelModalVisible(true);
  };

  const openEditCuartelModal = (c) => {
    setEditingCuartel(c);
    setCuartelForm({
      nombre: c.nombre || '',
      codigo: c.codigo || '',
      ciudad: c.ciudad || '',
      jurisdiccion: c.jurisdiccion || '',
      direccion: c.direccion || '',
      telefono: c.telefono || '',
      resolucion: c.resolucion || '',
      latitud: c.latitud != null ? String(c.latitud) : '-26.8167',
      longitud: c.longitud != null ? String(c.longitud) : '-65.3167',
      radio_geofence_m: c.radio_geofence_m != null ? String(c.radio_geofence_m) : '120',
      estado_operativo: c.estado_operativo || 'OPERATIVO',
      activo: c.activo !== false,
    });
    setCuartelFormError(null);
    setCuartelModalVisible(true);
  };

  const handleSaveCuartel = async () => {
    setCuartelFormError(null);
    const {
      nombre,
      codigo,
      ciudad,
      jurisdiccion,
      direccion,
      telefono,
      resolucion,
      latitud,
      longitud,
      radio_geofence_m,
      estado_operativo,
      activo,
    } = cuartelForm;

    if (!nombre.trim() || !codigo.trim() || !ciudad.trim() || !jurisdiccion.trim() || !direccion.trim()) {
      setCuartelFormError('Completá nombre, código, ciudad, jurisdicción y dirección.');
      return;
    }

    const latNum = parseFloat(latitud);
    const lngNum = parseFloat(longitud);
    const radioNum = parseInt(radio_geofence_m, 10);
    if (Number.isNaN(latNum) || latNum < -90 || latNum > 90 || Number.isNaN(lngNum) || lngNum < -180 || lngNum > 180) {
      setCuartelFormError('Ingresá coordenadas de latitud y longitud válidas (ej. -26.8167 y -65.3167).');
      return;
    }

    setSavingCuartel(true);
    try {
      const headers = getAuthHeaders();
      const payload = {
        nombre: nombre.trim(),
        ...(isSuperAdmin ? { codigo: codigo.trim().toUpperCase() } : {}),
        ciudad: ciudad.trim(),
        jurisdiccion: jurisdiccion.trim(),
        direccion: direccion.trim(),
        telefono: telefono.trim() || undefined,
        resolucion: resolucion.trim() || undefined,
        latitud: latNum,
        longitud: lngNum,
        radio_geofence_m: !Number.isNaN(radioNum) && radioNum > 0 ? radioNum : 120,
        estado_operativo,
        ...(editingCuartel && isSuperAdmin ? { activo } : {}),
      };

      if (editingCuartel) {
        await axios.patch(`${API_BASE_URL}/api/cuarteles/${editingCuartel.id}`, payload, {
          headers,
          timeout: 12000,
        });
      } else {
        await axios.post(`${API_BASE_URL}/api/cuarteles`, payload, {
          headers,
          timeout: 12000,
        });
      }

      setCuartelModalVisible(false);
      await Promise.all([cargarRed(), refreshCuarteles()]);
      notifyMessage(
        editingCuartel ? 'Cuartel Actualizado' : 'Cuartel Registrado',
        editingCuartel
          ? 'Los datos del cuartel se actualizaron correctamente.'
          : 'El nuevo cuartel ya está disponible en la red provincial.'
      );
    } catch (e) {
      const msg = e?.response?.data?.error || e.message || 'No se pudo guardar el cuartel.';
      setCuartelFormError(msg);
    } finally {
      setSavingCuartel(false);
    }
  };

  const handleSolicitarApoyo = async () => {
    if (!selectedAlertaId || !targetCuartelId || !recursoSol.trim()) {
      notifyMessage('Campos requeridos', 'Seleccioná una emergencia activa, un cuartel vecino y el recurso requerido.');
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
      notifyMessage(
        res.queuedOffline ? 'Guardado Offline' : 'Apoyo Mutuo Solicitado',
        res.queuedOffline
          ? 'Se enviará al recuperar señal.'
          : 'El cuartel vecino recibió la solicitud en tiempo real.'
      );
      await cargarRed();
    } catch (e) {
      notifyMessage('Error', e?.response?.data?.error || e.message);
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
      notifyMessage('Error', e?.response?.data?.error || e.message);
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
      notifyMessage('Mando Transferido', `El mando táctico quedó registrado bajo ${cuartelDestino.nombre}.`);
      await cargarRed();
    } catch (e) {
      notifyMessage('Error', e?.response?.data?.error || e.message);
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
        {isSuperAdmin && (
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
              {cuarteles
                .filter((c) => c.activo !== false)
                .map((c) => (
                  <TouchableOpacity
                    key={c.id}
                    style={[styles.scopeChip, activeCuartelId === c.id && styles.scopeChipActive]}
                    onPress={() => setActiveCuartelId(c.id)}
                  >
                    <Text style={styles.chipTxt}>
                      {c.codigo} — {c.ciudad}
                    </Text>
                  </TouchableOpacity>
                ))}
            </ScrollView>
          </View>
        )}

        {/* Listado de Cuarteles de la Provincia */}
        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={[styles.sectionTitle, { flex: 1 }]}>ESTADO DE CUARTELES EN LA PROVINCIA</Text>
            {isSuperAdmin && (
              <TouchableOpacity style={styles.addStationBtn} onPress={openCreateCuartelModal}>
                <MaterialCommunityIcons name="plus-circle-outline" size={16} color="#fff" />
                <Text style={styles.addStationBtnTxt}>NUEVO CUARTEL</Text>
              </TouchableOpacity>
            )}
          </View>
          <View style={{ gap: 10, marginTop: 8 }}>
            {cuarteles.map((c) => {
              const isVistaActiva = activeCuartelId === c.id;
              const canEditStation = isSuperAdmin || (user?.rol === 'ADMIN' && c.es_mi_cuartel);
              return (
                <View
                  key={c.id}
                  style={[
                    styles.stationCard,
                    (isVistaActiva || c.es_mi_cuartel) && { borderColor: isVistaActiva ? '#38bdf8' : '#334155' },
                    c.activo === false && { opacity: 0.65 },
                  ]}
                >
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.stationName}>
                        {c.codigo} · {c.ciudad}{' '}
                        {isVistaActiva ? '(VISTA ACTIVA)' : c.es_mi_cuartel ? '(MI CUARTEL)' : ''}
                      </Text>
                      <Text style={styles.stationFull} numberOfLines={2}>
                        {c.nombre}
                      </Text>
                      <Text style={styles.stationMeta}>
                        📍 {c.direccion}{' '}
                        {c.distancia_km != null ? `· ${c.distancia_km} km (${c.eta_aproximado_min} min)` : ''}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 4 }}>
                      <View style={styles.statusPill}>
                        <Text style={styles.statusPillTxt}>{c.estado_operativo}</Text>
                      </View>
                      {c.activo === false && (
                        <View style={[styles.statusPill, { borderColor: '#ef4444' }]}>
                          <Text style={[styles.statusPillTxt, { color: '#fca5a5' }]}>INACTIVO</Text>
                        </View>
                      )}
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
                    <Text style={[styles.metricBadge, { color: '#93c5fd' }]}>
                      👥 Efectivos: {c.efectivos_activos ?? 0}
                    </Text>
                  </View>

                  {(canEditStation || (isSuperAdmin && c.activo !== false)) && (
                    <View style={styles.stationActionsRow}>
                      {isSuperAdmin && c.activo !== false && (
                        <TouchableOpacity
                          style={[
                            styles.stationActionBtn,
                            isVistaActiva ? styles.stationActionBtnActive : styles.stationActionBtnCyan,
                          ]}
                          onPress={() => setActiveCuartelId(c.id)}
                          disabled={isVistaActiva}
                        >
                          <MaterialCommunityIcons
                            name={isVistaActiva ? 'check-circle' : 'login-variant'}
                            size={14}
                            color="#38bdf8"
                          />
                          <Text style={[styles.stationActionTxt, { color: '#38bdf8' }]}>
                            {isVistaActiva ? 'SELECCIONADO' : 'ENTRAR A ESTE CUARTEL'}
                          </Text>
                        </TouchableOpacity>
                      )}
                      {canEditStation && (
                        <TouchableOpacity
                          style={[styles.stationActionBtn, styles.stationActionBtnEdit]}
                          onPress={() => openEditCuartelModal(c)}
                        >
                          <MaterialCommunityIcons name="pencil-outline" size={14} color="#cbd5e1" />
                          <Text style={[styles.stationActionTxt, { color: '#cbd5e1' }]}>EDITAR</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  )}
                </View>
              );
            })}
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
                    .filter((c) => !c.es_mi_cuartel && c.activo !== false)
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
              const esDestinoMio = ap.cuartel_destino_id === user?.cuartel_id || isSuperAdmin;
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

      {/* Modal Crear / Editar Cuartel */}
      <Modal
        visible={cuartelModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => !savingCuartel && setCuartelModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={{ width: '100%', maxWidth: 480, maxHeight: '90%' }}
          >
            <View style={styles.modalCard}>
              <View style={styles.rowBetween}>
                <Text style={styles.modalTitle}>
                  {editingCuartel ? 'EDITAR CUARTEL' : 'NUEVO CUARTEL PROVINCIAL'}
                </Text>
                <TouchableOpacity
                  onPress={() => !savingCuartel && setCuartelModalVisible(false)}
                  disabled={savingCuartel}
                >
                  <MaterialCommunityIcons name="close" size={22} color="#94a3b8" />
                </TouchableOpacity>
              </View>

              <ScrollView style={{ marginTop: 10 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                <Text style={styles.modalLabel}>NOMBRE COMPLETO DEL CUARTEL</Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="Ej. CUARTEL BOMBEROS VOLUNTARIOS DE CONCEPCIÓN"
                  placeholderTextColor="#64748b"
                  value={cuartelForm.nombre}
                  onChangeText={(v) => setCuartelForm((p) => ({ ...p, nombre: v }))}
                />

                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.modalLabel}>CÓDIGO</Text>
                    <TextInput
                      style={[styles.modalInput, !isSuperAdmin && { opacity: 0.6 }]}
                      placeholder="Ej. CON-04"
                      placeholderTextColor="#64748b"
                      autoCapitalize="characters"
                      editable={isSuperAdmin && !savingCuartel}
                      value={cuartelForm.codigo}
                      onChangeText={(v) => setCuartelForm((p) => ({ ...p, codigo: v.toUpperCase() }))}
                    />
                  </View>
                  <View style={{ flex: 1.4 }}>
                    <Text style={styles.modalLabel}>CIUDAD</Text>
                    <TextInput
                      style={styles.modalInput}
                      placeholder="Ej. Concepción"
                      placeholderTextColor="#64748b"
                      value={cuartelForm.ciudad}
                      onChangeText={(v) => setCuartelForm((p) => ({ ...p, ciudad: v }))}
                    />
                  </View>
                </View>

                <Text style={styles.modalLabel}>JURISDICCIÓN</Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="Ej. Zona Sur / Chicligasta"
                  placeholderTextColor="#64748b"
                  value={cuartelForm.jurisdiccion}
                  onChangeText={(v) => setCuartelForm((p) => ({ ...p, jurisdiccion: v }))}
                />

                <Text style={styles.modalLabel}>DIRECCIÓN</Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="Ej. Av. España 450, Concepción, Tucumán"
                  placeholderTextColor="#64748b"
                  value={cuartelForm.direccion}
                  onChangeText={(v) => setCuartelForm((p) => ({ ...p, direccion: v }))}
                />

                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.modalLabel}>TELÉFONO</Text>
                    <TextInput
                      style={styles.modalInput}
                      placeholder="0381-..."
                      placeholderTextColor="#64748b"
                      value={cuartelForm.telefono}
                      onChangeText={(v) => setCuartelForm((p) => ({ ...p, telefono: v }))}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.modalLabel}>RESOLUCIÓN D.P.J.</Text>
                    <TextInput
                      style={styles.modalInput}
                      placeholder="Ej. D.P.J. 315/18"
                      placeholderTextColor="#64748b"
                      value={cuartelForm.resolucion}
                      onChangeText={(v) => setCuartelForm((p) => ({ ...p, resolucion: v }))}
                    />
                  </View>
                </View>

                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.modalLabel}>LATITUD</Text>
                    <TextInput
                      style={styles.modalInput}
                      placeholder="-26.8167"
                      placeholderTextColor="#64748b"
                      keyboardType="numbers-and-punctuation"
                      value={cuartelForm.latitud}
                      onChangeText={(v) => setCuartelForm((p) => ({ ...p, latitud: v }))}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.modalLabel}>LONGITUD</Text>
                    <TextInput
                      style={styles.modalInput}
                      placeholder="-65.3167"
                      placeholderTextColor="#64748b"
                      keyboardType="numbers-and-punctuation"
                      value={cuartelForm.longitud}
                      onChangeText={(v) => setCuartelForm((p) => ({ ...p, longitud: v }))}
                    />
                  </View>
                  <View style={{ flex: 0.8 }}>
                    <Text style={styles.modalLabel}>GEOCERCA (M)</Text>
                    <TextInput
                      style={styles.modalInput}
                      placeholder="120"
                      placeholderTextColor="#64748b"
                      keyboardType="numeric"
                      value={cuartelForm.radio_geofence_m}
                      onChangeText={(v) => setCuartelForm((p) => ({ ...p, radio_geofence_m: v.replace(/[^0-9]/g, '') }))}
                    />
                  </View>
                </View>

                <Text style={styles.modalLabel}>ESTADO OPERATIVO</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                  {ESTADOS_CUARTEL.map((est) => {
                    const selected = cuartelForm.estado_operativo === est.id;
                    return (
                      <TouchableOpacity
                        key={est.id}
                        style={[
                          styles.modalChip,
                          selected && { borderColor: est.color, backgroundColor: 'rgba(255,255,255,0.08)' },
                        ]}
                        onPress={() => setCuartelForm((p) => ({ ...p, estado_operativo: est.id }))}
                      >
                        <Text style={[styles.modalChipTxt, selected && { color: est.color }]}>{est.label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {editingCuartel && isSuperAdmin && (
                  <>
                    <Text style={styles.modalLabel}>DISPONIBILIDAD EN RED</Text>
                    <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                      {[
                        { val: true, label: 'CUARTEL ACTIVO', color: '#34d399' },
                        { val: false, label: 'DESACTIVADO', color: '#f87171' },
                      ].map((opt) => {
                        const selected = cuartelForm.activo === opt.val;
                        return (
                          <TouchableOpacity
                            key={String(opt.val)}
                            style={[
                              styles.modalChip,
                              { flex: 1, alignItems: 'center' },
                              selected && { borderColor: opt.color, backgroundColor: 'rgba(255,255,255,0.08)' },
                            ]}
                            onPress={() => setCuartelForm((p) => ({ ...p, activo: opt.val }))}
                          >
                            <Text style={[styles.modalChipTxt, selected && { color: opt.color }]}>{opt.label}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </>
                )}

                {cuartelFormError && (
                  <View style={styles.modalErrorBox}>
                    <MaterialCommunityIcons name="alert-circle" size={16} color="#fca5a5" />
                    <Text style={styles.modalErrorTxt}>{cuartelFormError}</Text>
                  </View>
                )}

                <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                  <TouchableOpacity
                    style={[styles.modalActionBtn, { backgroundColor: '#262b36' }]}
                    onPress={() => setCuartelModalVisible(false)}
                    disabled={savingCuartel}
                  >
                    <Text style={styles.btnTxt}>CANCELAR</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.modalActionBtn, { backgroundColor: '#0284c7' }, savingCuartel && { opacity: 0.6 }]}
                    onPress={handleSaveCuartel}
                    disabled={savingCuartel}
                  >
                    {savingCuartel ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <Text style={styles.btnTxt}>
                        {editingCuartel ? 'GUARDAR CAMBIOS' : 'CREAR CUARTEL'}
                      </Text>
                    )}
                  </TouchableOpacity>
                </View>
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>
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
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  addStationBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#0284c7',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  addStationBtnTxt: { color: '#fff', fontSize: 11, fontWeight: '800' },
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
  stationActionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  stationActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  stationActionBtnCyan: {
    borderColor: 'rgba(56, 189, 248, 0.4)',
    backgroundColor: 'rgba(56, 189, 248, 0.08)',
  },
  stationActionBtnActive: {
    borderColor: '#38bdf8',
    backgroundColor: 'rgba(56, 189, 248, 0.2)',
  },
  stationActionBtnEdit: {
    borderColor: '#334155',
    backgroundColor: '#1b202b',
  },
  stationActionTxt: { fontSize: 11, fontWeight: '800' },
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
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalCard: {
    backgroundColor: '#181c25',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#2e3544',
    padding: 16,
  },
  modalTitle: { color: '#f8fafc', fontSize: 15, fontWeight: '900' },
  modalLabel: { color: '#94a3b8', fontSize: 10, fontWeight: '800', letterSpacing: 0.8, marginBottom: 5 },
  modalInput: {
    backgroundColor: '#11141b',
    borderWidth: 1,
    borderColor: '#2b3240',
    borderRadius: 8,
    color: '#f8fafc',
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 13,
    marginBottom: 10,
  },
  modalChip: {
    backgroundColor: '#11141b',
    borderWidth: 1,
    borderColor: '#2b3240',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  modalChipTxt: { color: '#94a3b8', fontSize: 11, fontWeight: '800' },
  modalErrorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(220, 38, 38, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.4)',
    padding: 10,
    borderRadius: 8,
    marginBottom: 10,
  },
  modalErrorTxt: { color: '#fca5a5', fontSize: 12, fontWeight: '600', flex: 1 },
  modalActionBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
