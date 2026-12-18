import React, { useState, useEffect } from 'react';
import {
  ScrollView,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  SafeAreaView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import * as Location from 'expo-location';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import { useSync } from '../context/SyncContext';
import { API_BASE_URL } from '../config/api';
import LocationPicker from '../components/LocationPicker';
import { styles } from '../styles/NewAlertScreenStyles';

// ─── Componentes reutilizables (igual que antes) ──────────────────────────────
const InputField = ({ label, placeholder, value, onChangeText, multiline = false }) => (
  <View style={styles.inputGroup}>
    <Text style={styles.label}>{label}</Text>
    <View style={[styles.inputWrapper, multiline && styles.inputWrapperMultiline]}>
      <TextInput
        style={[styles.input, multiline && styles.inputMultiline]}
        placeholder={placeholder}
        placeholderTextColor="#52525b"
        value={value}
        onChangeText={onChangeText}
        multiline={multiline}
        textAlignVertical={multiline ? 'top' : 'center'}
      />
    </View>
  </View>
);

const DropdownField = ({ label, value, onPress }) => (
  <View style={styles.inputGroup}>
    <Text style={styles.label}>{label}</Text>
    <TouchableOpacity style={styles.dropdownWrapper} onPress={onPress}>
      <Text style={styles.dropdownValue}>{value}</Text>
      <MaterialCommunityIcons name="chevron-down" size={20} color="#a1a1aa" />
    </TouchableOpacity>
  </View>
);

// ─── Constantes ───────────────────────────────────────────────────────────────
const DEFAULT_LAT = -26.8083;
const DEFAULT_LNG = -65.2176;

const TIPOS_INCIDENTE = [
  { label: 'INCENDIO ESTRUCTURAL', id: '1' },
  { label: 'RESCATE AUTOMOVIL', id: '2' },
  { label: 'OTRO TIPO', id: '3' },
];

const NIVELES_PRIORIDAD = ['BAJA', 'MEDIA', 'ALTA'];

// ─── Componente principal ─────────────────────────────────────────────────────
export default function NewAlertScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { token, user, logout, getAuthHeaders } = useAuth();
  const { executeOfflineSafe, setOfflineCache, getOfflineCache } = useSync();

  const handleLogout = () => {
    Alert.alert(
      'Cerrar Sesión',
      '¿Estás seguro que deseas cerrar sesión?',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Confirmar', onPress: () => logout(), style: 'destructive' },
      ]
    );
  };

  const [formData, setFormData] = useState({
    type: 'INCENDIO ESTRUCTURAL',
    prioridad: 'ALTA',
    location: '',
    description: '',
    latitud: '',
    longitud: '',
  });

  const [isLoading, setIsLoading] = useState(false);
  const [showTypePicker, setShowTypePicker] = useState(false);
  const [showSeverityPicker, setShowSeverityPicker] = useState(false);
  const [fleetRec, setFleetRec] = useState(null);
  const [selectedUnidades, setSelectedUnidades] = useState([]);
  const [spatialWarnings, setSpatialWarnings] = useState([]);

  const parentState = navigation.getParent()?.getState();
  const isCurrentlyAdmin = parentState?.routeNames?.includes('Panel')
    || navigation.getState()?.routeNames?.includes('Panel')
    || false;

  const colorPrimario = isCurrentlyAdmin ? '#dc2626' : '#0284c7';

  // ─── Helpers ───────────────────────────────────────────────────────────────
  const updateForm = (key, value) => setFormData(prev => ({ ...prev, [key]: value }));

  const handleLocationSelect = ({ latitude, longitude, address }) => {
    updateForm('latitud', String(latitude));
    updateForm('longitud', String(longitude));
    if (address) {
      updateForm('location', address);
    }
  };

  // Recomendador de Móviles en base al tipo de incidente + Estado de Aptitud Real
  useEffect(() => {
    let active = true;
    const fetchRecommendations = async () => {
      try {
        const selectedType = TIPOS_INCIDENTE.find((t) => t.label === formData.type);
        const res = await axios.post(
          `${API_BASE_URL}/api/despacho/recomendar`,
          {
            sub_categoria_alerta_id: selectedType?.id || '1',
            categoria_nombre: formData.type,
            latitud: formData.latitud ? parseFloat(formData.latitud) : undefined,
            longitud: formData.longitud ? parseFloat(formData.longitud) : undefined,
          },
          { headers: getAuthHeaders(), timeout: 8000 }
        );
        if (!active) return;
        setFleetRec(res.data);
        await setOfflineCache('fleet_rec_last', res.data).catch(() => {});
        const topApto = res.data?.recomendadas?.[0]?.camion_id;
        if (topApto && selectedUnidades.length === 0) {
          setSelectedUnidades([topApto]);
        }
      } catch (_err) {
        const cached = await getOfflineCache('fleet_rec_last', null);
        if (active && cached) setFleetRec(cached);
      }
    };
    fetchRecommendations();
    return () => { active = false; };
  }, [formData.type, formData.latitud, formData.longitud, getAuthHeaders]);

  // Pre-análisis espacial de hidrantes y HAZMAT apenas selecciona coordenada
  useEffect(() => {
    const lat = parseFloat(formData.latitud);
    const lng = parseFloat(formData.longitud);
    if (Number.isNaN(lat) || Number.isNaN(lng)) {
      setSpatialWarnings([]);
      return;
    }
    axios
      .get(`${API_BASE_URL}/api/maps/analisis-escena`, {
        params: { latitud: lat, longitud: lng },
        headers: getAuthHeaders(),
        timeout: 6000,
      })
      .then((res) => setSpatialWarnings(res.data?.advertencias_tacticas || []))
      .catch(() => {});
  }, [formData.latitud, formData.longitud, getAuthHeaders]);

  const toggleUnidadSelect = (camion) => {
    if (camion.aptitud === 'FUERA_DE_SERVICIO') {
      Alert.alert(
        'Unidad Fuera de Servicio',
        `${camion.nombre_camion} presenta bloqueadores: ${camion.bloqueadores?.join(', ')}`,
        [
          { text: 'No seleccionar', style: 'cancel' },
          {
            text: 'Incluir bajo responsabilidad',
            style: 'destructive',
            onPress: () =>
              setSelectedUnidades((prev) =>
                prev.includes(camion.camion_id) ? prev : [...prev, camion.camion_id]
              ),
          },
        ]
      );
      return;
    }
    setSelectedUnidades((prev) =>
      prev.includes(camion.camion_id)
        ? prev.filter((id) => id !== camion.camion_id)
        : [...prev, camion.camion_id]
    );
  };

  // ─── Submit ────────────────────────────────────────────────────────────────
  const submitAlertData = async () => {
    if (!formData.location) {
      Alert.alert('Error', 'Por favor completá la ubicación de la emergencia.');
      return;
    }

    let lat = parseFloat(formData.latitud);
    let lng = parseFloat(formData.longitud);

    if (isNaN(lat) || isNaN(lng)) {
      try {
        const geocoded = await Location.geocodeAsync(formData.location);
        if (geocoded && geocoded.length > 0) {
          lat = geocoded[0].latitude;
          lng = geocoded[0].longitude;
        }
      } catch (err) {
        console.warn('Geocodificación nativa final falló:', err);
      }
    }

    if (isNaN(lat) || isNaN(lng)) {
      Alert.alert(
        'Coordenadas requeridas',
        'No pudimos determinar las coordenadas para esa dirección. Tocá el mapa para seleccionar la ubicación exacta.'
      );
      return;
    }

    setIsLoading(true);
    try {
      const selectedType = TIPOS_INCIDENTE.find(t => t.label === formData.type);
      const subCategoriaId = selectedType ? selectedType.id : '1';

      const body = {
        sub_categoria_alerta_id: subCategoriaId,
        ubicacion: formData.location,
        latitud: lat,
        longitud: lng,
        observaciones: formData.description || 'Sin descripción',
        prioridad: formData.prioridad,
        destinatariosIds: [],
        unidadesIds: selectedUnidades,
      };

      const res = await executeOfflineSafe({
        method: 'POST',
        path: '/alerta/crear-con-notificacion',
        data: body,
        description: `Alerta ${formData.type} (${formData.location})`,
      });
      const data = res.data || {};

      Alert.alert(
        res.queuedOffline ? 'Guardado en Cola Offline' : 'Despacho Confirmado',
        res.queuedOffline
          ? 'Sin señal: el despacho quedó persistido en SQLite y se emitirá automáticamente al reconectar.'
          : 'Las unidades recomendadas y el personal del cuartel fueron despachados.'
      );
      setFormData({
        type: 'INCENDIO ESTRUCTURAL',
        prioridad: 'ALTA',
        location: '',
        description: '',
        latitud: '',
        longitud: '',
      });
      if (user?.rol === 'ADMIN' || user?.rol === 'SUPERADMIN') {
        navigation.navigate('AdminApp', { screen: 'Panel' });
      } else {
        navigation.navigate('MainApp', {
          screen: 'Mapa',
          params: { alertaId: data.id || data.alerta_id },
        });
      }
    } catch (error) {
      Alert.alert('Error', error?.response?.data?.error || error.message || 'No se pudo crear la alerta.');
    } finally {
      setIsLoading(false);
    }
  };

  // ─── Render ────────────────────────────────────────────────────────────────
  return (
    <View style={styles.container}>
      <StatusBar style="light" backgroundColor="#1a1c23" />

      {/* Header (igual que antes) */}
      <View style={[styles.topBar, { paddingTop: insets.top + (Platform.OS === 'android' ? 20 : 10) }]}>
        <View style={styles.topBarLeft}>
          <TouchableOpacity onPress={() => navigation?.goBack()} style={styles.avatarPlaceholder}>
            <MaterialCommunityIcons name="arrow-left" size={20} color="#fff" />
          </TouchableOpacity>
          <Text style={styles.topBarTitle}>ALERTA</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <TouchableOpacity onPress={handleLogout} activeOpacity={0.7}>
            <MaterialCommunityIcons name="logout" size={20} color="#e11d48" />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => navigation?.goBack()}>
            <MaterialCommunityIcons name="close" size={24} color="#94a3b8" />
          </TouchableOpacity>
        </View>
      </View>

      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={{ flex: 1 }}
        >
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.headerTitleBox}>
              <View style={[styles.redBorder, { backgroundColor: colorPrimario }]} />
            </View>

            <View style={styles.formContainer}>

              {/* Tipo e incidente (igual que antes) */}
              <DropdownField
                label="TIPO DE INCIDENTE"
                value={formData.type}
                onPress={() => setShowTypePicker(!showTypePicker)}
              />
              {showTypePicker && (
                <View style={styles.pickerContainer}>
                  {TIPOS_INCIDENTE.map(tipo => (
                    <TouchableOpacity
                      key={tipo.label}
                      style={styles.pickerOption}
                      onPress={() => { updateForm('type', tipo.label); setShowTypePicker(false); }}
                    >
                      <Text style={styles.pickerOptionText}>{tipo.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              <DropdownField
                label="NIVEL DE PRIORIDAD"
                value={formData.prioridad}
                onPress={() => setShowSeverityPicker(!showSeverityPicker)}
              />
              {showSeverityPicker && (
                <View style={styles.pickerContainer}>
                  {NIVELES_PRIORIDAD.map(nivel => (
                    <TouchableOpacity
                      key={nivel}
                      style={styles.pickerOption}
                      onPress={() => { updateForm('prioridad', nivel); setShowSeverityPicker(false); }}
                    >
                      <Text style={styles.pickerOptionText}>{nivel}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              {/* Ubicación y coordenadas */}
              <LocationPicker
                initialLocation={
                  formData.latitud && formData.longitud
                    ? {
                      latitude: parseFloat(formData.latitud),
                      longitude: parseFloat(formData.longitud),
                    }
                    : undefined
                }
                initialAddress={formData.location}
                onLocationSelect={handleLocationSelect}
                mapHeight={350}
              />

              {/* Descripción (igual que antes) */}
              <InputField
                label="EVALUACIÓN INICIAL / DESCRIPCIÓN"
                placeholder="DETALLES TÁCTICOS DEL INCIDENTE..."
                value={formData.description}
                onChangeText={text => updateForm('description', text)}
                multiline
              />

              {/* Advertencias geoespaciales inmediatas (Hidrantes / HAZMAT) */}
              {spatialWarnings.length > 0 && (
                <View style={extraStyles.recBox}>
                  <Text style={extraStyles.recTitle}>🛰️ INTELIGENCIA GEOESPACIAL DE ZONA</Text>
                  {spatialWarnings.map((w, i) => (
                    <Text key={i} style={extraStyles.warnTxt}>{w}</Text>
                  ))}
                </View>
              )}

              {/* Recomendador inteligente de móviles & Semáforo de aptitud */}
              {fleetRec && (
                <View style={extraStyles.recBox}>
                  <Text style={extraStyles.recTitle}>
                    🚒 RECOMENDADOR DE FLOTA ({fleetRec.categoria_evaluada})
                  </Text>
                  {fleetRec.sin_moviles_aptos_locales && (
                    <View style={extraStyles.fallbackBox}>
                      <Text style={extraStyles.fallbackTxt}>
                        ⚠️ Tu cuartel no registra unidades 100% APTAS. Cuarteles vecinos disponibles:
                      </Text>
                      {(fleetRec.fallback_inter_cuartel || []).slice(0, 2).map((fb) => (
                        <Text key={fb.cuartel_id} style={extraStyles.fallbackSub}>
                          • {fb.codigo} ({fb.ciudad}) — {fb.distancia_km ?? '?'} km · ETA {fb.eta_min ?? '?'} min ({fb.unidades_aptas.length} móviles APTO)
                        </Text>
                      ))}
                      <TouchableOpacity
                        style={extraStyles.fallbackBtn}
                        onPress={() => navigation.navigate('CuartelesRed')}
                      >
                        <Text style={extraStyles.fallbackBtnTxt}>GESTIONAR APOYO INTER-CUARTEL</Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {[
                    ...(fleetRec.recomendadas || []),
                    ...(fleetRec.condicionales || []),
                    ...(fleetRec.bloqueadas || []),
                  ].map((cam) => {
                    const selected = selectedUnidades.includes(cam.camion_id);
                    const badgeColor =
                      cam.aptitud === 'APTO'
                        ? '#10b981'
                        : cam.aptitud === 'CONDICIONAL'
                          ? '#f59e0b'
                          : '#ef4444';
                    return (
                      <TouchableOpacity
                        key={cam.camion_id}
                        style={[
                          extraStyles.unitRow,
                          selected && { borderColor: '#38bdf8', backgroundColor: '#162336' },
                        ]}
                        onPress={() => toggleUnidadSelect(cam)}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={extraStyles.unitName}>
                            {selected ? '☑ ' : '☐ '}
                            {cam.nombre_camion}
                          </Text>
                          <Text style={extraStyles.unitSub} numberOfLines={2}>
                            {cam.razon_resumen}
                          </Text>
                        </View>
                        <View style={[extraStyles.aptBadge, { backgroundColor: badgeColor }]}>
                          <Text style={extraStyles.aptBadgeTxt}>{cam.aptitud}</Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {/* Botón submit */}
              <TouchableOpacity
                style={[styles.primaryButton, { backgroundColor: colorPrimario }]}
                onPress={submitAlertData}
                disabled={isLoading}
              >
                {isLoading ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <>
                    <MaterialCommunityIcons name="alert-decagram" size={20} color="#fff" />
                    <Text style={styles.buttonText}>INICIAR PROTOCOLO DE DESPACHO</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>

            <View style={{ height: 100 }} />
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
};

const extraStyles = StyleSheet.create({
  recBox: {
    backgroundColor: '#161a24',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#2d3340',
    padding: 12,
    marginBottom: 14,
    gap: 8,
  },
  recTitle: { color: '#f8fafc', fontSize: 12, fontWeight: '900', letterSpacing: 0.4 },
  warnTxt: { color: '#fcd34d', fontSize: 12, lineHeight: 17 },
  unitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#12151d',
    borderWidth: 1,
    borderColor: '#262b38',
    borderRadius: 10,
    padding: 10,
  },
  unitName: { color: '#f8fafc', fontSize: 13, fontWeight: '800' },
  unitSub: { color: '#94a3b8', fontSize: 11, marginTop: 2 },
  aptBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  aptBadgeTxt: { color: '#fff', fontSize: 10, fontWeight: '900' },
  fallbackBox: {
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderWidth: 1,
    borderColor: '#ef4444',
    borderRadius: 10,
    padding: 10,
    gap: 4,
  },
  fallbackTxt: { color: '#fecaca', fontSize: 12, fontWeight: '700' },
  fallbackSub: { color: '#fde68a', fontSize: 11 },
  fallbackBtn: {
    backgroundColor: '#0284c7',
    borderRadius: 8,
    paddingVertical: 7,
    alignItems: 'center',
    marginTop: 4,
  },
  fallbackBtnTxt: { color: '#fff', fontSize: 11, fontWeight: '900' },
});
