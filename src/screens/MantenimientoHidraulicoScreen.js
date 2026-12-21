import React, { useState, useEffect, useCallback } from 'react';
import {
  ScrollView,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  SafeAreaView,
  KeyboardAvoidingView,
  Platform,
  Modal,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import { useSync } from '../context/SyncContext';
import { API_BASE_URL } from '../config/api';
import TacticalHeaderBar from '../components/TacticalHeaderBar';
import { styles } from '../styles/MantenimientoHidraulicoScreenStyles';

const HYDRAULIC_IDS_STORAGE_KEY = 'custom_hydraulic_tool_ids';

const HYDRAULIC_KEYWORDS = [
  'hidraul',
  'hidrául',
  'holmatro',
  'cizalla',
  'separador',
  'expansor',
  'ram',
  'bomba motriz',
];

function esHerramientaHidraulica(herramienta, customIds = []) {
  if (!herramienta) return false;
  if (customIds.includes(String(herramienta.id))) return true;
  const nombre = (herramienta.nombre_herramienta || '').toLowerCase();
  const desc = (herramienta.descripcion || '').toLowerCase();
  return HYDRAULIC_KEYWORDS.some((kw) => nombre.includes(kw) || desc.includes(kw));
}

async function getStoredHydraulicIds() {
  try {
    const raw = await AsyncStorage.getItem(HYDRAULIC_IDS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

async function saveStoredHydraulicIds(ids) {
  try {
    await AsyncStorage.setItem(HYDRAULIC_IDS_STORAGE_KEY, JSON.stringify([...new Set(ids.map(String))]));
  } catch (e) {
    console.warn('No se pudieron guardar IDs hidráulicos locales:', e);
  }
}

export default function MantenimientoHidraulicoScreen({ navigation, isEmbedded = false }) {
  const insets = useSafeAreaInsets();
  const { token, logout, activeCuartelId, getAuthHeaders, isSuperAdmin } = useAuth();
  const { executeOfflineSafe } = useSync();

  const [herramientas, setHerramientas] = useState([]);
  const [todasHerramientas, setTodasHerramientas] = useState([]);
  const [customHydraulicIds, setCustomHydraulicIds] = useState([]);
  const [cargandoHerramientas, setCargandoHerramientas] = useState(true);
  const [herramientaSeleccionada, setHerramientaSeleccionada] = useState(null);
  const [showPicker, setShowPicker] = useState(false);

  // Estados del formulario
  const [nivelAceite, setNivelAceite] = useState(null);
  const [estadoMangueras, setEstadoMangueras] = useState(null);
  const [presionTrabajo, setPresionTrabajo] = useState(null);
  const [estadoLimpieza, setEstadoLimpieza] = useState(null);
  const [observaciones, setObservaciones] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [formFeedback, setFormFeedback] = useState(null);

  // Estados ABM
  const [abmModalVisible, setAbmModalVisible] = useState(false);
  const [nuevaHerramientaNombre, setNuevaHerramientaNombre] = useState('');
  const [guardandoABM, setGuardandoABM] = useState(false);
  const [abmFeedback, setAbmFeedback] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [eliminandoId, setEliminandoId] = useState(null);
  const [mostrarTodasCuartel, setMostrarTodasCuartel] = useState(false);

  const handleLogout = () => {
    if (Platform.OS === 'web') {
      logout();
      return;
    }
    Alert.alert(
      'Cerrar Sesión',
      '¿Estás seguro que deseas cerrar sesión?',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Confirmar', onPress: () => logout(), style: 'destructive' },
      ]
    );
  };

  const cargarHerramientas = useCallback(async (overrideCustomIds = null, showFullSpinner = true) => {
    if (showFullSpinner) setCargandoHerramientas(true);
    try {
      const [res, storedIds] = await Promise.all([
        axios.get(`${API_BASE_URL}/herramientas`, {
          headers: getAuthHeaders(),
        }),
        overrideCustomIds ? Promise.resolve(overrideCustomIds) : getStoredHydraulicIds(),
      ]);

      const data = Array.isArray(res.data) ? res.data : [];
      setTodasHerramientas(data);
      setCustomHydraulicIds(storedIds);

      const filtradas = data.filter((h) => esHerramientaHidraulica(h, storedIds));
      setHerramientas(filtradas);
    } catch (err) {
      console.error('Error cargando herramientas:', err);
      setFormFeedback({ type: 'error', message: 'No se pudieron cargar las herramientas del cuartel.' });
    } finally {
      setCargandoHerramientas(false);
    }
  }, [token, activeCuartelId, getAuthHeaders]);

  useEffect(() => {
    setHerramientaSeleccionada(null);
    cargarHerramientas();
  }, [cargarHerramientas]);

  const abrirModalGestion = () => {
    setAbmFeedback(null);
    setConfirmDeleteId(null);
    setAbmModalVisible(true);
  };

  const cerrarModalGestion = () => {
    if (guardandoABM || eliminandoId) return;
    setAbmModalVisible(false);
    setAbmFeedback(null);
    setConfirmDeleteId(null);
  };

  const handleGuardarNuevaHerramienta = async () => {
    const nombreLimpio = nuevaHerramientaNombre.trim();
    if (!nombreLimpio) {
      setAbmFeedback({ type: 'error', message: 'Ingresá un nombre válido para la herramienta.' });
      return;
    }

    setAbmFeedback(null);
    setGuardandoABM(true);
    try {
      const res = await axios.post(
        `${API_BASE_URL}/herramientas`,
        {
          nombre_herramienta: nombreLimpio,
          cantidad_disponible: 1,
        },
        {
          headers: getAuthHeaders(),
        }
      );

      const creada = res.data;
      let nextCustomIds = customHydraulicIds;
      if (creada?.id) {
        nextCustomIds = [...new Set([...customHydraulicIds, String(creada.id)])];
        await saveStoredHydraulicIds(nextCustomIds);
      }

      setNuevaHerramientaNombre('');
      setAbmFeedback({
        type: 'success',
        message: `Herramienta "${creada?.nombre_herramienta || nombreLimpio}" agregada correctamente.`,
      });

      await cargarHerramientas(nextCustomIds, false);
      if (creada?.id) {
        setHerramientaSeleccionada(creada);
      }
    } catch (err) {
      console.error('Error agregando herramienta:', err);
      const msg = err?.response?.data?.error || err?.message || 'No se pudo agregar la herramienta.';
      setAbmFeedback({ type: 'error', message: msg });
    } finally {
      setGuardandoABM(false);
    }
  };

  const handleToggleVincularExistente = async (herr) => {
    const idStr = String(herr.id);
    const yaVinculada = customHydraulicIds.includes(idStr);
    const nextIds = yaVinculada
      ? customHydraulicIds.filter((id) => id !== idStr)
      : [...customHydraulicIds, idStr];
    await saveStoredHydraulicIds(nextIds);
    setCustomHydraulicIds(nextIds);
    const filtradas = todasHerramientas.filter((h) => esHerramientaHidraulica(h, nextIds));
    setHerramientas(filtradas);
    setAbmFeedback({
      type: 'success',
      message: yaVinculada
        ? `"${herr.nombre_herramienta}" quitada de herramientas hidráulicas.`
        : `"${herr.nombre_herramienta}" vinculada a herramientas hidráulicas.`,
    });
  };

  const handleEliminarHerramienta = async (id) => {
    setEliminandoId(id);
    setAbmFeedback(null);
    try {
      await axios.delete(`${API_BASE_URL}/herramientas/${id}`, {
        headers: getAuthHeaders(),
      });

      const nextCustomIds = customHydraulicIds.filter((cid) => cid !== String(id));
      await saveStoredHydraulicIds(nextCustomIds);

      if (herramientaSeleccionada?.id === id) setHerramientaSeleccionada(null);
      setConfirmDeleteId(null);
      setAbmFeedback({ type: 'success', message: 'Herramienta eliminada correctamente.' });
      await cargarHerramientas(nextCustomIds, false);
    } catch (err) {
      console.error('Error eliminando herramienta:', err);
      const msg = err?.response?.data?.error || err?.message || 'No se pudo eliminar la herramienta.';
      setAbmFeedback({ type: 'error', message: msg });
      setConfirmDeleteId(null);
    } finally {
      setEliminandoId(null);
    }
  };

  const guardarMantenimiento = async () => {
    if (!herramientaSeleccionada) {
      setFormFeedback({ type: 'error', message: 'Debe seleccionar una herramienta hidráulica.' });
      return;
    }
    if (!nivelAceite || !estadoMangueras || !presionTrabajo || !estadoLimpieza) {
      setFormFeedback({ type: 'error', message: 'Por favor complete todos los campos de control.' });
      return;
    }

    setFormFeedback(null);
    setGuardando(true);
    try {
      const body = {
        herramientaId: herramientaSeleccionada.id,
        nivel_aceite: nivelAceite,
        estado_mangueras: estadoMangueras,
        presion_trabajo: presionTrabajo,
        estado_limpieza: estadoLimpieza,
        observaciones: observaciones.trim() || undefined,
      };

      await executeOfflineSafe({
        method: 'POST',
        path: '/mantenimiento_herramientas/guardar',
        data: body,
        description: `Mantenimiento ${herramientaSeleccionada.nombre_herramienta}`,
      });

      const nombreGuardado = herramientaSeleccionada.nombre_herramienta;
      setHerramientaSeleccionada(null);
      setNivelAceite(null);
      setEstadoMangueras(null);
      setPresionTrabajo(null);
      setEstadoLimpieza(null);
      setObservaciones('');
      setFormFeedback({
        type: 'success',
        message: `Mantenimiento de "${nombreGuardado}" registrado correctamente.`,
      });

      if (!isEmbedded && navigation?.canGoBack?.()) {
        Alert.alert('Éxito', 'El registro de mantenimiento se guardó correctamente.', [
          { text: 'Aceptar', onPress: () => navigation.goBack() },
        ]);
      }
    } catch (err) {
      console.error('Error al guardar mantenimiento:', err);
      const msg = err?.response?.data?.error || 'No se pudo guardar el registro de mantenimiento.';
      setFormFeedback({ type: 'error', message: msg });
    } finally {
      setGuardando(false);
    }
  };

  const renderStatusButton = (currentValue, valueToMatch, setter, activeStyle, activeTextStyle, displayLabel) => {
    const isActive = currentValue === valueToMatch;
    return (
      <TouchableOpacity
        style={[styles.statusButton, isActive && activeStyle]}
        onPress={() => setter(valueToMatch)}
      >
        <Text style={[styles.statusButtonText, isActive && activeTextStyle]}>
          {displayLabel || valueToMatch}
        </Text>
      </TouchableOpacity>
    );
  };

  const Container = isEmbedded ? View : SafeAreaView;
  const ContentContainer = isEmbedded ? View : ScrollView;
  const modalHerramientas = mostrarTodasCuartel ? todasHerramientas : herramientas;

  return (
    <View style={{ flex: 1, backgroundColor: isEmbedded ? 'transparent' : '#0f172a' }}>
      <Container style={[styles.container, isEmbedded && { flex: 1, backgroundColor: 'transparent' }]}>
        {!isEmbedded && <StatusBar style="light" />}
        {!isEmbedded && (
          <>
            <View style={[styles.topBar, { paddingTop: insets.top + (Platform.OS === 'android' ? 20 : 10) }]}>
              <View style={styles.topBarLeft}>
                <TouchableOpacity onPress={() => navigation?.goBack()} style={styles.backButton}>
                  <MaterialCommunityIcons name="arrow-left" size={20} color="#fff" />
                </TouchableOpacity>
                <Text style={styles.topBarTitle}>MANTENIMIENTO HERRAMIENTAS</Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <TouchableOpacity onPress={() => navigation?.goBack()}>
                  <MaterialCommunityIcons name="close" size={24} color="#94a3b8" />
                </TouchableOpacity>
                <TouchableOpacity onPress={handleLogout}>
                  <MaterialCommunityIcons name="logout" size={20} color="#e11d48" />
                </TouchableOpacity>
              </View>
            </View>
            {isSuperAdmin && (
              <TacticalHeaderBar
                showSync={false}
                onPressCuarteles={() => navigation?.navigate?.('CuartelesRed')}
              />
            )}
          </>
        )}

        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={{ flex: 1 }}
        >
          {cargandoHerramientas ? (
            <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 40 }}>
              <ActivityIndicator size="large" color="#dc2626" />
              <Text style={{ color: '#94a3b8', marginTop: 12, fontSize: 13, fontWeight: '700' }}>
                Cargando herramientas hidráulicas...
              </Text>
            </View>
          ) : (
            <ContentContainer
              {...(isEmbedded ? {
                style: [styles.scrollContent, { paddingBottom: 40, padding: 0 }],
              } : {
                contentContainerStyle: [styles.scrollContent, { paddingBottom: insets.bottom + 40 }],
                showsVerticalScrollIndicator: false,
                keyboardShouldPersistTaps: 'handled',
              })}
            >
              <View style={[styles.formContainer, isEmbedded && { marginTop: 0, paddingHorizontal: 0, backgroundColor: 'transparent', borderWidth: 0 }]}>
                {formFeedback && (
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 8,
                      padding: 12,
                      borderRadius: 8,
                      marginBottom: 16,
                      backgroundColor: formFeedback.type === 'success' ? 'rgba(16, 185, 129, 0.14)' : 'rgba(239, 68, 68, 0.14)',
                      borderWidth: 1,
                      borderColor: formFeedback.type === 'success' ? 'rgba(16, 185, 129, 0.4)' : 'rgba(239, 68, 68, 0.4)',
                    }}
                  >
                    <MaterialCommunityIcons
                      name={formFeedback.type === 'success' ? 'check-circle' : 'alert-circle'}
                      size={18}
                      color={formFeedback.type === 'success' ? '#34d399' : '#fca5a5'}
                    />
                    <Text style={{ color: '#f8fafc', fontSize: 12, fontWeight: '700', flex: 1 }}>
                      {formFeedback.message}
                    </Text>
                  </View>
                )}

                {/* Selector de Herramienta */}
                <View style={styles.inputGroup}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <Text style={[styles.label, { marginBottom: 0 }]}>Herramienta Hidráulica</Text>
                    <TouchableOpacity onPress={abrirModalGestion} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                      <Text style={{ color: '#ef4444', fontSize: 12, fontWeight: '700' }}>GESTIONAR</Text>
                    </TouchableOpacity>
                  </View>
                  <TouchableOpacity
                    style={styles.dropdownWrapper}
                    onPress={() => setShowPicker(!showPicker)}
                  >
                    <Text style={styles.dropdownValue}>
                      {herramientaSeleccionada
                        ? herramientaSeleccionada.nombre_herramienta?.toUpperCase()
                        : 'SELECCIONAR HERRAMIENTA...'}
                    </Text>
                    <MaterialCommunityIcons
                      name={showPicker ? 'chevron-up' : 'chevron-down'}
                      size={20}
                      color="#a1a1aa"
                    />
                  </TouchableOpacity>
                </View>

                {showPicker && (
                  <View style={styles.pickerContainer}>
                    {herramientas.length === 0 ? (
                      <View style={{ padding: 16, alignItems: 'center' }}>
                        <Text style={{ color: '#64748b', fontSize: 13 }}>No hay herramientas hidráulicas cargadas</Text>
                      </View>
                    ) : (
                      herramientas.map((herramienta) => (
                        <TouchableOpacity
                          key={herramienta.id}
                          style={styles.pickerOption}
                          onPress={() => {
                            setHerramientaSeleccionada(herramienta);
                            setShowPicker(false);
                          }}
                        >
                          <MaterialCommunityIcons name="wrench" size={16} color="#e11d48" />
                          <Text style={styles.pickerOptionText}>
                            {herramienta.nombre_herramienta?.toUpperCase()}
                          </Text>
                        </TouchableOpacity>
                      ))
                    )}
                  </View>
                )}

                {/* Formulario de Mantenimiento */}
                {herramientaSeleccionada && (
                  <View style={{ marginTop: 10 }}>
                    {/* Nivel de Aceite */}
                    <View style={styles.fluidSection}>
                      <Text style={styles.fluidLabel}>NIVEL DE ACEITE HIDRÁULICO</Text>
                      <View style={styles.statusRow}>
                        {renderStatusButton(nivelAceite, 'OK', setNivelAceite, styles.statusOkActive, styles.statusOkActiveText)}
                        {renderStatusButton(nivelAceite, 'BAJO', setNivelAceite, styles.statusBajoActive, styles.statusBajoActiveText)}
                        {renderStatusButton(nivelAceite, 'CRITICO', setNivelAceite, styles.statusCriticoActive, styles.statusCriticoActiveText)}
                      </View>
                    </View>

                    {/* Estado de Mangueras */}
                    <View style={styles.fluidSection}>
                      <Text style={styles.fluidLabel}>MANGUERAS Y ACOPLES</Text>
                      <View style={styles.statusRow}>
                        {renderStatusButton(estadoMangueras, 'OK', setEstadoMangueras, styles.statusOkActive, styles.statusOkActiveText)}
                        {renderStatusButton(estadoMangueras, 'DANADO', setEstadoMangueras, styles.statusCriticoActive, styles.statusCriticoActiveText, 'DAÑADO')}
                      </View>
                    </View>

                    {/* Presión de Trabajo */}
                    <View style={styles.fluidSection}>
                      <Text style={styles.fluidLabel}>PRESIÓN DE TRABAJO (OPERATIVA)</Text>
                      <View style={styles.statusRow}>
                        {renderStatusButton(presionTrabajo, 'OK', setPresionTrabajo, styles.statusOkActive, styles.statusOkActiveText)}
                        {renderStatusButton(presionTrabajo, 'DESVIACION', setPresionTrabajo, styles.statusBajoActive, styles.statusBajoActiveText, 'DESVIACIÓN')}
                      </View>
                    </View>

                    {/* Estado de Limpieza */}
                    <View style={styles.fluidSection}>
                      <Text style={styles.fluidLabel}>LIMPIEZA Y FILTRACIÓN</Text>
                      <View style={styles.statusRow}>
                        {renderStatusButton(estadoLimpieza, 'OK', setEstadoLimpieza, styles.statusOkActive, styles.statusOkActiveText)}
                        {renderStatusButton(estadoLimpieza, 'REQUIERE_LIMPIEZA', setEstadoLimpieza, styles.statusBajoActive, styles.statusBajoActiveText, 'REQUERIDA')}
                      </View>
                    </View>

                    {/* Observaciones */}
                    <View style={styles.inputGroup}>
                      <Text style={styles.label}>Observaciones / Novedades</Text>
                      <View style={styles.inputWrapperMultiline}>
                        <TextInput
                          style={styles.inputMultiline}
                          placeholder="Describa fallas mecánicas, fugas o estado general..."
                          placeholderTextColor="#52525b"
                          value={observaciones}
                          onChangeText={setObservaciones}
                          multiline
                          numberOfLines={3}
                        />
                      </View>
                    </View>

                    {/* Botón Guardar */}
                    <TouchableOpacity
                      style={styles.submitButton}
                      onPress={guardarMantenimiento}
                      disabled={guardando}
                      activeOpacity={0.8}
                    >
                      <LinearGradient
                        colors={['#dc2626', '#b91c1c']}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={styles.gradientButton}
                      >
                        {guardando ? (
                          <ActivityIndicator color="#fff" />
                        ) : (
                          <>
                            <MaterialCommunityIcons name="content-save-check" size={20} color="#fff" />
                            <Text style={styles.submitButtonText}>REGISTRAR MANTENIMIENTO</Text>
                          </>
                        )}
                      </LinearGradient>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            </ContentContainer>
          )}
        </KeyboardAvoidingView>
      </Container>

      {/* Modal ABM fuera de KeyboardAvoidingView y del condicional de carga */}
      <Modal
        visible={abmModalVisible}
        transparent
        animationType="fade"
        onRequestClose={cerrarModalGestion}
      >
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
          <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', justifyContent: 'center', alignItems: 'center', padding: 20 }}>
            <View style={{ width: '100%', maxWidth: 460, backgroundColor: '#1e293b', borderRadius: 12, padding: 20, borderWidth: 1, borderColor: '#334155' }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                <Text style={{ color: '#fff', fontSize: 16, fontWeight: '800' }}>GESTIONAR HERRAMIENTAS</Text>
                <TouchableOpacity onPress={cerrarModalGestion} disabled={guardandoABM || Boolean(eliminandoId)}>
                  <MaterialCommunityIcons name="close" size={24} color="#94a3b8" />
                </TouchableOpacity>
              </View>

              <View style={{ marginBottom: 14 }}>
                <Text style={{ color: '#94a3b8', fontSize: 12, marginBottom: 8, fontWeight: '600' }}>AGREGAR NUEVA</Text>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <TextInput
                    style={{ flex: 1, backgroundColor: '#0f172a', color: '#fff', padding: 12, borderRadius: 8, borderWidth: 1, borderColor: '#334155' }}
                    placeholder="Nombre de la herramienta..."
                    placeholderTextColor="#64748b"
                    value={nuevaHerramientaNombre}
                    onChangeText={setNuevaHerramientaNombre}
                    onSubmitEditing={handleGuardarNuevaHerramienta}
                    editable={!guardandoABM}
                  />
                  <TouchableOpacity
                    style={{ backgroundColor: '#dc2626', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16, borderRadius: 8, minWidth: 50, opacity: guardandoABM ? 0.6 : 1 }}
                    onPress={handleGuardarNuevaHerramienta}
                    disabled={guardandoABM}
                  >
                    {guardandoABM ? <ActivityIndicator size="small" color="#fff" /> : <MaterialCommunityIcons name="plus" size={24} color="#fff" />}
                  </TouchableOpacity>
                </View>
              </View>

              {abmFeedback && (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                    padding: 10,
                    borderRadius: 8,
                    marginBottom: 14,
                    backgroundColor: abmFeedback.type === 'success' ? 'rgba(16, 185, 129, 0.14)' : 'rgba(239, 68, 68, 0.14)',
                    borderWidth: 1,
                    borderColor: abmFeedback.type === 'success' ? 'rgba(16, 185, 129, 0.4)' : 'rgba(239, 68, 68, 0.4)',
                  }}
                >
                  <MaterialCommunityIcons
                    name={abmFeedback.type === 'success' ? 'check-circle' : 'alert-circle'}
                    size={16}
                    color={abmFeedback.type === 'success' ? '#34d399' : '#fca5a5'}
                  />
                  <Text style={{ color: '#f8fafc', fontSize: 12, fontWeight: '600', flex: 1 }}>
                    {abmFeedback.message}
                  </Text>
                </View>
              )}

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <Text style={{ color: '#94a3b8', fontSize: 12, fontWeight: '600' }}>
                  {mostrarTodasCuartel ? 'TODAS LAS DEL CUARTEL' : 'HERRAMIENTAS HIDRÁULICAS'}
                </Text>
                <TouchableOpacity onPress={() => setMostrarTodasCuartel((v) => !v)}>
                  <Text style={{ color: '#38bdf8', fontSize: 11, fontWeight: '700' }}>
                    {mostrarTodasCuartel ? 'VER SOLO HIDRÁULICAS' : 'VINCULAR DEL CUARTEL'}
                  </Text>
                </TouchableOpacity>
              </View>

              <ScrollView style={{ maxHeight: 280 }}>
                {modalHerramientas.length === 0 ? (
                  <Text style={{ color: '#64748b', fontSize: 13, textAlign: 'center', marginVertical: 20 }}>
                    No hay herramientas.
                  </Text>
                ) : (
                  modalHerramientas.map((herr) => {
                    const esHidraulica = esHerramientaHidraulica(herr, customHydraulicIds);
                    const esCustom = customHydraulicIds.includes(String(herr.id));
                    const isConfirmingDelete = confirmDeleteId === herr.id;
                    const isDeletingThis = eliminandoId === herr.id;

                    return (
                      <View
                        key={herr.id}
                        style={{
                          flexDirection: 'row',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: 12,
                          backgroundColor: '#0f172a',
                          borderRadius: 8,
                          marginBottom: 8,
                          borderWidth: 1,
                          borderColor: '#334155',
                          gap: 8,
                        }}
                      >
                        <Text style={{ color: '#e2e8f0', fontSize: 13, flex: 1 }}>{herr.nombre_herramienta}</Text>

                        {mostrarTodasCuartel && (
                          <TouchableOpacity
                            onPress={() => handleToggleVincularExistente(herr)}
                            style={{
                              paddingHorizontal: 8,
                              paddingVertical: 4,
                              borderRadius: 6,
                              backgroundColor: esHidraulica ? 'rgba(16, 185, 129, 0.16)' : 'rgba(56, 189, 248, 0.16)',
                              borderWidth: 1,
                              borderColor: esHidraulica ? '#10b981' : '#38bdf8',
                            }}
                          >
                            <Text style={{ color: esHidraulica ? '#34d399' : '#38bdf8', fontSize: 10, fontWeight: '800' }}>
                              {esCustom ? 'QUITAR' : esHidraulica ? 'HIDRÁULICA' : 'VINCULAR'}
                            </Text>
                          </TouchableOpacity>
                        )}

                        {isConfirmingDelete ? (
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <TouchableOpacity
                              onPress={() => handleEliminarHerramienta(herr.id)}
                              disabled={isDeletingThis}
                              style={{ backgroundColor: '#dc2626', paddingHorizontal: 8, paddingVertical: 5, borderRadius: 6 }}
                            >
                              {isDeletingThis ? (
                                <ActivityIndicator size="small" color="#fff" />
                              ) : (
                                <Text style={{ color: '#fff', fontSize: 10, fontWeight: '800' }}>ELIMINAR</Text>
                              )}
                            </TouchableOpacity>
                            <TouchableOpacity
                              onPress={() => setConfirmDeleteId(null)}
                              disabled={isDeletingThis}
                              style={{ backgroundColor: '#334155', paddingHorizontal: 8, paddingVertical: 5, borderRadius: 6 }}
                            >
                              <Text style={{ color: '#e2e8f0', fontSize: 10, fontWeight: '700' }}>NO</Text>
                            </TouchableOpacity>
                          </View>
                        ) : (
                          <TouchableOpacity onPress={() => setConfirmDeleteId(herr.id)}>
                            <MaterialCommunityIcons name="trash-can-outline" size={20} color="#ef4444" />
                          </TouchableOpacity>
                        )}
                      </View>
                    );
                  })
                )}
              </ScrollView>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
