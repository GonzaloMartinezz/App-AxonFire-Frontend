// src/screens/MapScreen.js
// Mapa táctico principal — react-native-maps (nativo)
//
// F1: Mapa base nativo + ubicación del usuario en tiempo real
// F2: Marcador de incidente activo + ruta cuartel→incidente (Polyline)
// F3: POI markers por categoría con toggle de capas
//
// ENDPOINTS:
//   GET /api/maps/config    → { latitud, longitud }
//   GET /api/maps/pois      → [{ id, categoria, nombre, descripcion, latitud, longitud }]
//   GET /alerta/rango       → alertas activas (contador del banner)

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  StatusBar,
  Platform,
  ActivityIndicator,
  Animated,
  Alert,
  Modal,
  ScrollView,
  Linking,
} from 'react-native';
import MapView, { Marker, Polyline, Callout } from '../components/NativeMap';
import * as Location from 'expo-location';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons, MaterialIcons } from '@expo/vector-icons';
import { Colors, Spacing, Radius } from '../theme';
import { useAuth } from '../context/AuthContext';
import { useSync } from '../context/SyncContext';
import { subscribeSocketEvent } from '../services/socketClient';
import { computeOfflineSpatialAnalysis } from '../utils/geoHelper';
import { API_BASE_URL } from '../config/api';
import { styles } from '../styles/MapScreenStyles';

// ─── Constantes ───────────────────────────────────────────────────────────────
const FALLBACK_LAT = -26.8083;
const FALLBACK_LNG = -65.2176;
const DEFAULT_DELTA = 0.015;

// F3 — Configuración de cada capa de POI
const CAPAS_CONFIG = [
  { value: 'HIDRANTE', label: 'Hidrantes', icono: 'water', color: '#1565c0' },
  { value: 'SALUD', label: 'Salud', icono: 'hospital-box', color: '#2e7d32' },
  { value: 'MATERIAL_PELIGROSO', label: 'Mat. Peligroso', icono: 'alert-octagon', color: '#c2410c' },
  { value: 'CUARTEL_APOYO', label: 'Cuarteles', icono: 'shield', color: '#37474f' },
];

const POI_ICONS = {
  HIDRANTE: 'water',
  SALUD: 'hospital-box',
  MATERIAL_PELIGROSO: 'alert-octagon',
  CUARTEL_APOYO: 'shield',
};

const POI_COLORS = {
  HIDRANTE: '#1565c0',
  SALUD: '#2e7d32',
  MATERIAL_PELIGROSO: '#c2410c',
  CUARTEL_APOYO: '#37474f',
};

function parseCoordinate(value) {
  const parsed = typeof value === 'number' ? value : parseFloat(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function showFeedback(title, message) {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.alert === 'function') {
    window.alert(`${title}\n\n${message}`);
  } else {
    Alert.alert(title, message);
  }
}

function normalizePoi(poi) {
  const latitud = parseCoordinate(poi?.latitud ?? poi?.latitude ?? poi?.lat);
  const longitud = parseCoordinate(poi?.longitud ?? poi?.longitude ?? poi?.lng);

  if (latitud == null || longitud == null) return null;
  if (latitud === 0 && longitud === 0) return null;

  const categoria = String(poi?.categoria || '').trim().toUpperCase();
  return { ...poi, categoria, latitud, longitud };
}

// Estilo táctico oscuro para Google Maps (Android)
// En iOS se usa Apple Maps estándar (no soporta customMapStyle)
const tacticalMapStyle = [
  { elementType: 'geometry', stylers: [{ color: '#242f3e' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#242f3e' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#746855' }] },
  { featureType: 'administrative.locality', elementType: 'labels.text.fill', stylers: [{ color: '#d59563' }] },
  { featureType: 'poi', elementType: 'labels.text.fill', stylers: [{ color: '#d59563' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#263c3f' }] },
  { featureType: 'poi.park', elementType: 'labels.text.fill', stylers: [{ color: '#6b9a76' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#38414e' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#212a37' }] },
  { featureType: 'road', elementType: 'labels.text.fill', stylers: [{ color: '#9ca5b3' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#746855' }] },
  { featureType: 'road.highway', elementType: 'geometry.stroke', stylers: [{ color: '#1f2835' }] },
  { featureType: 'road.highway', elementType: 'labels.text.fill', stylers: [{ color: '#f3d19c' }] },
  { featureType: 'transit', elementType: 'geometry', stylers: [{ color: '#2f3948' }] },
  { featureType: 'transit.station', elementType: 'labels.text.fill', stylers: [{ color: '#d59563' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#17263c' }] },
  { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#515c6d' }] },
  { featureType: 'water', elementType: 'labels.text.stroke', stylers: [{ color: '#17263c' }] },
];

// ─── Componente ───────────────────────────────────────────────────────────────
export default function MapScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const { user, token, logout, getAuthHeaders, activeCuartelId } = useAuth();
  const { setOfflineCache, getOfflineCache, isOnline } = useSync();

  const mapRef = useRef(null);
  const iframeRef = useRef(null);
  const lastFittedRouteKeyRef = useRef(null);
  const latestWebStateRef = useRef(null);

  // Animaciones
  const bannerPulseAnim = useRef(new Animated.Value(1)).current;
  const incidentPulseOpacity = useRef(new Animated.Value(1)).current;
  const incidentPulseScale = useRef(new Animated.Value(1)).current;

  // ── F1 — Estado base ────────────────────────────────────────────────────────
  const [coords, setCoords] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);
  const [webMapError, setWebMapError] = useState(null);
  const [webMapKey, setWebMapKey] = useState(0);
  const [mapaListo, setMapaListo] = useState(false);
  const [currentRegion, setCurrentRegion] = useState(null);
  const [alertasActivas, setAlertasActivas] = useState(0);

  // Ubicación del usuario
  const [locationGranted, setLocationGranted] = useState(false);
  const [userCoords, setUserCoords] = useState(null);

  // F2: Incidente
  const [incidente, setIncidente] = useState(null);
  const [alertasData, setAlertasData] = useState([]);
  const [routeCoords, setRouteCoords] = useState([]);
  const [responders, setResponders] = useState([]);
  const [modalBomberosVisible, setModalBomberosVisible] = useState(false);
  const [liveTelemetry, setLiveTelemetry] = useState([]);
  const [spatialAnalysis, setSpatialAnalysis] = useState(null);
  const [spatialModalVisible, setSpatialModalVisible] = useState(false);
  const [cuartelesCache, setCuartelesCache] = useState([]);

  // F3: POIs y capas
  const [pois, setPois] = useState([]);
  const [panelCapasVisible, setPanelCapasVisible] = useState(false);
  const [capasActivas, setCapasActivas] = useState({
    HIDRANTE: true,
    SALUD: true,
    MATERIAL_PELIGROSO: true,
    CUARTEL_APOYO: true,
  });

  const poisVisibles = useMemo(
    () => pois.filter(p => capasActivas[p.categoria] !== false),
    [pois, capasActivas]
  );

  const [routeOrigin, setRouteOrigin] = useState('STATION'); // 'STATION' or 'USER'

  const headers = useMemo(() => getAuthHeaders(), [getAuthHeaders]);

  // ─── Handlers de autenticación ──────────────────────────────────────────────
  const handleLogout = () => {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.confirm === 'function') {
      if (window.confirm('¿Deseas cerrar sesión?')) {
        logout();
      }
      return;
    }
    Alert.alert('Cerrar Sesión', '¿Deseas cerrar sesión?', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Salir', style: 'destructive', onPress: () => logout() },
    ]);
  };

  const abrirNavegacionGPS = () => {
    if (!incidente) {
      showFeedback('Sin incidente', 'No hay ningún incidente activo seleccionado.');
      return;
    }
    const { latitud, longitud, direccion_exacta } = incidente;
    if (!Number.isFinite(Number(latitud)) || !Number.isFinite(Number(longitud))) {
      showFeedback('Ubicación inválida', 'El incidente seleccionado no tiene coordenadas válidas.');
      return;
    }
    const address = direccion_exacta || '';
    const hasNumber = /\b\d+\b/.test(address);
    const destination = hasNumber ? encodeURIComponent(address) : `${latitud},${longitud}`;
    const url = `https://www.google.com/maps/dir/?api=1&destination=${destination}&travelmode=driving`;

    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.open === 'function') {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }

    Linking.canOpenURL(url)
      .then((supported) => {
        if (supported) {
          Linking.openURL(url);
        } else {
          const fallback = hasNumber
            ? `http://maps.google.com/maps?daddr=${encodeURIComponent(address)}`
            : `http://maps.google.com/maps?daddr=${latitud},${longitud}`;
          Linking.openURL(fallback);
        }
      })
      .catch(() => {
        showFeedback('Error', 'No se pudo abrir la aplicación de mapas.');
      });
  };

  // ─── Controles de mapa ──────────────────────────────────────────────────────
  function centerOnStation() {
    if (!coords) return;
    if (Platform.OS === 'web') {
      iframeRef.current?.contentWindow?.postMessage({
        type: 'CENTER_STATION',
        stationCoords: { lat: coords.latitud, lng: coords.longitud }
      }, '*');
    } else {
      if (!mapRef.current) return;
      mapRef.current.animateToRegion({
        latitude: coords.latitud,
        longitude: coords.longitud,
        latitudeDelta: DEFAULT_DELTA,
        longitudeDelta: DEFAULT_DELTA,
      }, 500);
    }
  }

  async function centerOnUser() {
    try {
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const nextUserCoords = { lat: loc.coords.latitude, lng: loc.coords.longitude };
      setUserCoords(nextUserCoords);
      if (Platform.OS === 'web') {
        iframeRef.current?.contentWindow?.postMessage({
          type: 'CENTER_USER',
          userCoords: nextUserCoords
        }, '*');
      } else {
        mapRef.current?.animateToRegion({
          latitude: loc.coords.latitude,
          longitude: loc.coords.longitude,
          latitudeDelta: 0.005,
          longitudeDelta: 0.005,
        }, 500);
      }
    } catch (e) {
      showFeedback('Ubicación', 'No se pudo obtener tu ubicación actual.');
    }
  }

  function adjustZoom(scaleFactor, webMessageType) {
    if (Platform.OS === 'web') {
      iframeRef.current?.contentWindow?.postMessage({ type: webMessageType }, '*');
      return;
    }
    if (!mapRef.current) return;
    const region = currentRegion || {
      latitude: coords?.latitud ?? FALLBACK_LAT,
      longitude: coords?.longitud ?? FALLBACK_LNG,
      latitudeDelta: DEFAULT_DELTA,
      longitudeDelta: DEFAULT_DELTA,
    };
    const nextRegion = {
      ...region,
      latitudeDelta: Math.min(Math.max(region.latitudeDelta * scaleFactor, 0.0004), 5),
      longitudeDelta: Math.min(Math.max(region.longitudeDelta * scaleFactor, 0.0004), 5),
    };
    setCurrentRegion(nextRegion);
    mapRef.current.animateToRegion(nextRegion, 300);
  }

  function zoomIn() {
    adjustZoom(0.5, 'ZOOM_IN');
  }

  function zoomOut() {
    adjustZoom(2, 'ZOOM_OUT');
  }

  function handleToggleCapa(categoria) {
    setCapasActivas(prev => ({ ...prev, [categoria]: !prev[categoria] }));
  }

  // ─── Animaciones ────────────────────────────────────────────────────────────
  // Pulso del banner de alertas
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(bannerPulseAnim, { toValue: 0.2, duration: 800, useNativeDriver: true }),
        Animated.timing(bannerPulseAnim, { toValue: 1, duration: 800, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, []);

  // Pulso del marcador de incidente
  useEffect(() => {
    if (!incidente) return;
    const loop = Animated.loop(
      Animated.parallel([
        Animated.sequence([
          Animated.timing(incidentPulseScale, { toValue: 2.2, duration: 1500, useNativeDriver: true }),
          Animated.timing(incidentPulseScale, { toValue: 1, duration: 0, useNativeDriver: true }),
        ]),
        Animated.sequence([
          Animated.timing(incidentPulseOpacity, { toValue: 0, duration: 1500, useNativeDriver: true }),
          Animated.timing(incidentPulseOpacity, { toValue: 1, duration: 0, useNativeDriver: true }),
        ]),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [incidente]);

  // ─── F1: Ubicación del usuario ──────────────────────────────────────────────
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (active && status === 'granted') {
          setLocationGranted(true);
          try {
            const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
            if (active && loc?.coords) {
              setUserCoords({ lat: loc.coords.latitude, lng: loc.coords.longitude });
            }
          } catch (_) {
            // La ubicación inicial es opcional; si falla no bloquea el mapa
          }
        }
      } catch (e) {
        console.warn('Error requesting location permission:', e);
      }
    })();
    return () => { active = false; };
  }, []);

  // ─── F1: GET /api/maps/config ───────────────────────────────────────────────
  const cargarConfig = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/maps/config`, { headers });
      if (res.status === 401) throw new Error('No autorizado. Volvé a iniciar sesión.');
      if (!res.ok) throw new Error(`Error ${res.status} al obtener la configuración del mapa.`);
      const data = await res.json();
      if (typeof data.latitud !== 'number' || typeof data.longitud !== 'number') {
        throw new Error('Coordenadas inválidas en la respuesta del servidor.');
      }
      setCoords({ latitud: data.latitud, longitud: data.longitud });
      await setOfflineCache('map_config', { latitud: data.latitud, longitud: data.longitud }).catch(() => {});
    } catch (err) {
      console.warn('Error al cargar config de mapa:', err.message);
      const cachedCfg = await getOfflineCache('map_config', null);
      setCoords((prev) => cachedCfg || prev || { latitud: FALLBACK_LAT, longitud: FALLBACK_LNG });
      if (!cachedCfg) setError(err.message);
    } finally {
      setCargando(false);
    }
  }, [headers, setOfflineCache, getOfflineCache]);

  // ─── F1: Contador de alertas activas ────────────────────────────────────────
  async function cargarAlertasActivas() {
    try {
      const hasta = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(); // +24h en el futuro para mitigar clock skew
      const desde = new Date(Date.now() - 86400000).toISOString();
      const url = `${API_BASE_URL}/alerta/rango?fecha_desde=${encodeURIComponent(desde)}&fecha_hasta=${encodeURIComponent(hasta)}`;
      const res = await fetch(url, { method: 'GET', headers });
      if (!res.ok) return;
      const data = await res.json();
      const rawList = Array.isArray(data?.alertas) ? data.alertas : Array.isArray(data) ? data : [];

      // Filtrar alertas finalizadas / resueltas / cerradas
      const list = rawList.filter(a => {
        const estadoObj = a.estadoAlerta || a.estado || {};
        const nombreEstado = typeof estadoObj === 'string'
          ? estadoObj
          : (estadoObj.nombre_estado || estadoObj.nombre || '');
        const e = nombreEstado.toUpperCase();
        if (e === 'FINALIZADO' || e.includes('RESUEL') || e.includes('CERRAD')) return false;
        return true;
      });

      list.sort((a, b) => new Date(b.fecha_hora) - new Date(a.fecha_hora));
      setAlertasActivas(list.length);
      setAlertasData(list);
    } catch (_) { }
  }

  // ─── F2: Incidente activo ───────────────────────────────────────────────────
  async function cargarIncidente(idIncidente) {
    if (!idIncidente) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/maps/incidents/${idIncidente}`, { headers });
      if (res.status === 404) {
        const pinnedId = route?.params?.incidenteId || route?.params?.alertaId;
        if (pinnedId && String(pinnedId) === String(idIncidente)) {
          navigation.setParams({ alertaId: undefined, incidenteId: undefined });
        }
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      const lat = parseFloat(data.latitud);
      const lng = parseFloat(data.longitud);
      if (!isNaN(lat) && !isNaN(lng)) {
        const resolvedId = data.id || data.id_alerta || idIncidente;
        setIncidente({
          ...data,
          id: resolvedId,
          id_alerta: data.id_alerta || resolvedId,
          latitud: lat,
          longitud: lng,
        });
      }
      cargarResponders(idIncidente);
    } catch (_) { }
  }

  async function cargarResponders(idIncidente) {
    try {
      const res = await fetch(`${API_BASE_URL}/respuestas_alertas/${idIncidente}`, { headers });
      if (!res.ok) return;
      const responsesData = await res.json();
      const aceptados = (Array.isArray(responsesData) ? responsesData : [])
        .filter(r => r.estado_respuesta === 'ACEPTADO')
        .map((r, i) => {
          const b = r.usuarioId?.bombero || r.bombero || {};
          return {
            id: r.id || String(i),
            name: `${b.nombre || 'B.'} ${b.apellido || ''}`.trim().toUpperCase(),
            role: b.rangoBombero?.nombre_rol || b.rango || 'BOMBERO',
            hora: r.fecha_hora ? new Date(r.fecha_hora).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—',
          };
        });
      setResponders(aceptados);
    } catch (_) { }
  }

  // ─── F2: Ruta cuartel → incidente (OSRM) ───────────────────────────────────
  async function fetchRoute(cuartelLat, cuartelLng, incLat, incLng, routeKey) {
    try {
      const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${cuartelLng},${cuartelLat};${incLng},${incLat}?overview=full&geometries=geojson`;
      const res = await fetch(osrmUrl);
      const json = await res.json();

      if (json.code === 'Ok' && json.routes?.length > 0) {
        const routePoints = json.routes[0].geometry.coordinates.map(c => ({
          latitude: c[1],
          longitude: c[0],
        }));
        setRouteCoords(routePoints);

        // Ajustar cámara para ver toda la ruta solo cuando cambia el incidente/origen
        if (mapRef.current && routePoints.length > 1 && lastFittedRouteKeyRef.current !== routeKey) {
          lastFittedRouteKeyRef.current = routeKey;
          mapRef.current.fitToCoordinates(routePoints, {
            edgePadding: { top: 120, right: 60, bottom: 120, left: 60 },
            animated: true,
          });
        }
      } else {
        throw new Error('No route');
      }
    } catch (_) {
      // Fallback: línea recta
      setRouteCoords([
        { latitude: cuartelLat, longitude: cuartelLng },
        { latitude: incLat, longitude: incLng },
      ]);
    }
  }

  // ─── F3: Cargar POIs ────────────────────────────────────────────────────────
  const cargarPOIs = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/maps/pois?t=${Date.now()}`, {
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      if (res.status === 403) {
        console.warn('[MapScreen/F3] POIs no disponibles para este rol.');
        setPois([]);
        return;
      }
      if (!res.ok) throw new Error(`Error ${res.status}`);
      const data = await res.json();
      const rawPois = Array.isArray(data)
        ? data
        : Array.isArray(data?.pois)
          ? data.pois
          : Array.isArray(data?.data)
            ? data.data
            : [];
      const normalized = rawPois.map(normalizePoi).filter(Boolean);
      setPois(normalized);
      await setOfflineCache('pois_offline_cache', normalized).catch(() => {});
    } catch (err) {
      console.warn('[MapScreen/F3] POIs:', err.message);
      const cachedPois = await getOfflineCache('pois_offline_cache', []);
      setPois(Array.isArray(cachedPois) ? cachedPois : []);
    }
  }, [headers, setOfflineCache, getOfflineCache]);

  // Cargar análisis espacial táctico (online o radar offline con SQLite + Haversine)
  useEffect(() => {
    const targetLat = incidente?.latitud ?? userCoords?.lat ?? coords?.latitud;
    const targetLng = incidente?.longitud ?? userCoords?.lng ?? coords?.longitud;
    if (targetLat == null || targetLng == null) return;

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `${API_BASE_URL}/api/maps/analisis-escena?${
            incidente?.id
              ? `alertaId=${encodeURIComponent(incidente.id)}`
              : `latitud=${targetLat}&longitud=${targetLng}`
          }`,
          { headers }
        );
        if (res.ok && !cancelled) {
          const data = await res.json();
          setSpatialAnalysis(data);
          return;
        }
      } catch (_e) {}

      if (!cancelled) {
        const cachedCuarteles = await getOfflineCache('cuarteles_red', cuartelesCache);
        const offline = computeOfflineSpatialAnalysis(targetLat, targetLng, pois, cachedCuarteles || []);
        if (offline) setSpatialAnalysis(offline);
      }
    })();

    return () => { cancelled = true; };
  }, [incidente?.id, incidente?.latitud, incidente?.longitud, userCoords?.lat, userCoords?.lng, coords?.latitud, pois, headers]);

  // Suscripción Socket.IO para telemetría viva GPS, POIs y nuevas alertas
  useEffect(() => {
    fetch(`${API_BASE_URL}/api/maps/telemetria-viva`, { headers })
      .then((r) => (r.ok ? r.json() : []))
      .then((pts) => Array.isArray(pts) && setLiveTelemetry(pts))
      .catch(() => {});

    fetch(`${API_BASE_URL}/api/cuarteles`, { headers })
      .then((r) => (r.ok ? r.json() : []))
      .then((cs) => {
        if (Array.isArray(cs)) {
          setCuartelesCache(cs);
          setOfflineCache('cuarteles_red', cs).catch(() => {});
        }
      })
      .catch(() => {});

    const uSnap = subscribeSocketEvent('gps:snapshot', (pts) => {
      if (Array.isArray(pts)) setLiveTelemetry(pts);
    });
    const uPt = subscribeSocketEvent('gps:actualizacion', (pt) => {
      if (!pt) return;
      setLiveTelemetry((prev) => {
        const keyFn = (x) => (x.movil_id ? `m:${x.movil_id}` : `u:${x.usuario_id}`);
        const k = keyFn(pt);
        const next = prev.filter((x) => keyFn(x) !== k);
        next.push(pt);
        return next;
      });
    });
    const uPoi = subscribeSocketEvent('poi:actualizado', () => cargarPOIs());
    const uAlert = subscribeSocketEvent('alerta:nueva', () => cargarAlertasActivas());
    const uAlertUpd = subscribeSocketEvent('alerta:actualizada', () => cargarAlertasActivas());
    return () => {
      uSnap();
      uPt();
      uPoi();
      uAlert();
      uAlertUpd();
    };
  }, [headers, cargarPOIs, setOfflineCache]);

  // ─── Effects ────────────────────────────────────────────────────────────────
  useEffect(() => {
    cargarConfig();
  }, [cargarConfig]);

  latestWebStateRef.current = coords
    ? {
        type: 'UPDATE_STATE',
        stationCoords: { lat: coords.latitud, lng: coords.longitud },
        pois: poisVisibles,
        incident: incidente,
        routeCoords,
        userCoords,
        liveTelemetry,
        hazmatRings: (spatialAnalysis?.riesgos_hazmat || []).map((h) => ({
          lat: h.latitud,
          lng: h.longitud,
          nombre: h.nombre,
          radius: 150,
        })),
      }
    : null;

  // Sincronización Leaflet en Web y manejo del evento MAP_READY
  useEffect(() => {
    if (Platform.OS !== 'web') return;

    const handleIframeMessage = (e) => {
      if (e.data && e.data.type === 'MAP_READY') {
        setMapaListo(true);
        setWebMapError(null);
        if (iframeRef.current && iframeRef.current.contentWindow && latestWebStateRef.current) {
          iframeRef.current.contentWindow.postMessage(latestWebStateRef.current, '*');
        }
      } else if (e.data && e.data.type === 'MAP_ERROR') {
        console.warn('[MapScreen/WebLeaflet]', e.data.message);
        setWebMapError(e.data.message || 'No se pudo inicializar el mapa web.');
      }
    };

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('message', handleIframeMessage);
      return () => {
        if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
          window.removeEventListener('message', handleIframeMessage);
        }
      };
    }
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web' || !coords) return;

    const sendStateUpdate = () => {
      if (iframeRef.current && iframeRef.current.contentWindow && latestWebStateRef.current) {
        iframeRef.current.contentWindow.postMessage(latestWebStateRef.current, '*');
      }
    };

    const timeout = setTimeout(sendStateUpdate, 150);
    return () => clearTimeout(timeout);
  }, [coords, poisVisibles, incidente, routeCoords, userCoords, liveTelemetry, spatialAnalysis, mapaListo]);

  useFocusEffect(
    React.useCallback(() => {
      cargarPOIs();
      cargarAlertasActivas();
    const interval = setInterval(() => {
        cargarAlertasActivas();
      }, 10000);
      return () => clearInterval(interval);
    }, [token, activeCuartelId, cargarPOIs])
  );

  // Cargar incidente si cambian los parámetros de ruta
  useEffect(() => {
    const paramId = route?.params?.incidenteId || route?.params?.alertaId;
    if (paramId) cargarIncidente(paramId);
  }, [route?.params?.incidenteId, route?.params?.alertaId]);

  // Auto-carga de incidente desde alertas activas
  useEffect(() => {
    const paramId = route?.params?.incidenteId || route?.params?.alertaId;
    if (!paramId && alertasData.length > 0) {
      const primeraAlerta = alertasData[0];
      const id = primeraAlerta.id || primeraAlerta.id_alerta;
      const idIncidenteActual = incidente?.id || incidente?.id_alerta;
      if (id && idIncidenteActual !== id) cargarIncidente(id);
    } else if (!paramId && alertasData.length === 0 && incidente) {
      setIncidente(null);
      setRouteCoords([]);
      setResponders([]);
      lastFittedRouteKeyRef.current = null;
    }
  }, [alertasData, route?.params?.incidenteId, route?.params?.alertaId, incidente?.id, incidente?.id_alerta]);

  // Dibujar ruta cuando hay incidente + coordenadas
  useEffect(() => {
    async function updateRoute() {
      if (!incidente) {
        setRouteCoords([]);
        return;
      }

      let originLat, originLng;

      if (routeOrigin === 'USER' && locationGranted) {
        try {
          const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
          originLat = loc.coords.latitude;
          originLng = loc.coords.longitude;
          setUserCoords({ lat: originLat, lng: originLng });
        } catch (e) {
          showFeedback('Error', 'No se pudo obtener tu ubicación actual.');
          setRouteOrigin('STATION');
          return;
        }
      } else if (coords) {
        originLat = coords.latitud;
        originLng = coords.longitud;
      } else {
        return;
      }

      const incId = incidente.id || incidente.id_alerta || `${incidente.latitud},${incidente.longitud}`;
      fetchRoute(originLat, originLng, incidente.latitud, incidente.longitud, `${incId}:${routeOrigin}`);
    }

    updateRoute();
  }, [incidente, coords, routeOrigin, locationGranted]);

  const pinnedParamId = route?.params?.incidenteId || route?.params?.alertaId;
  const isInAdminTabs = Boolean(navigation.getState()?.routeNames?.includes('Asistencia'));

  // ─── Valores derivados ──────────────────────────────────────────────────────
  const lat = coords?.latitud ?? FALLBACK_LAT;
  const lng = coords?.longitud ?? FALLBACK_LNG;

  const initialRegion = {
    latitude: lat,
    longitude: lng,
    latitudeDelta: DEFAULT_DELTA,
    longitudeDelta: DEFAULT_DELTA,
  };

  const webMapHtml = useMemo(() => `
              <!DOCTYPE html>
              <html>
              <head>
                <meta charset="utf-8">
                <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
                <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css" />
                <style>
                  body, html, #map { margin: 0; padding: 0; width: 100%; height: 100%; background: #16181d; }
                  .leaflet-tile-pane {
                    filter: grayscale(0.2) sepia(0.5) hue-rotate(80deg) saturate(0.65) brightness(0.82);
                  }
                  .station-marker {
                    background-color: #3b82f6;
                    width: 14px;
                    height: 14px;
                    border-radius: 50%;
                    border: 2px solid #fff;
                    box-shadow: 0 0 10px rgba(59, 130, 246, 0.8);
                  }
                  .user-marker {
                    background-color: #22c55e;
                    width: 14px;
                    height: 14px;
                    border-radius: 50%;
                    border: 2.5px solid #fff;
                    box-shadow: 0 0 12px rgba(34, 197, 94, 0.9);
                  }
                  .poi-marker-wrap {
                    background: transparent;
                    border: none;
                  }
                  .poi-marker-badge {
                    width: 26px;
                    height: 26px;
                    border-radius: 50%;
                    border: 2px solid #fff;
                    box-shadow: 0 2px 6px rgba(0,0,0,0.55);
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    font-size: 13px;
                    line-height: 1;
                  }
                  .incident-marker {
                    font-size: 24px;
                    text-align: center;
                    animation: pulse 1.5s infinite;
                  }
                  @keyframes pulse {
                    0% { transform: scale(1); opacity: 1; }
                    50% { transform: scale(1.3); opacity: 0.7; }
                    100% { transform: scale(1); opacity: 1; }
                  }
                  .leaflet-popup-content-wrapper {
                    background: #1b1d24;
                    color: #f8fafc;
                    border: 1px solid #26282f;
                    border-radius: 8px;
                    font-family: sans-serif;
                  }
                  .leaflet-popup-tip {
                    background: #1b1d24;
                    border: 1px solid #26282f;
                  }
                </style>
                <script src="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js"></script>
              </head>
              <body>
                <div id="map"></div>
                <script>
                  var map = null;
                  var stationMarker = null;
                  var userMarker = null;
                  var incidentMarker = null;
                  var routePolyline = null;
                  var poiMarkersGroup = null;
                  var telemetryGroup = null;
                  var hazmatGroup = null;
                  var pendingData = null;
                  var hasFittedInitialBounds = false;
                  var lastIncidentKey = null;

                  function escapeHtml(value) {
                    return String(value == null ? '' : value)
                      .replace(/&/g, '&amp;')
                      .replace(/</g, '&lt;')
                      .replace(/>/g, '&gt;')
                      .replace(/"/g, '&quot;')
                      .replace(/'/g, '&#39;');
                  }

                  function updateUserMarker(lat, lng) {
                    if (!map) return;
                    var ulat = parseFloat(lat);
                    var ulng = parseFloat(lng);
                    if (isNaN(ulat) || isNaN(ulng)) return;
                    if (!userMarker) {
                      userMarker = L.marker([ulat, ulng], {
                        zIndexOffset: 900,
                        icon: L.divIcon({
                          className: 'user-marker',
                          iconSize: [14, 14],
                          iconAnchor: [7, 7]
                        })
                      }).addTo(map).bindPopup('<b>Tu ubicación</b>');
                    } else {
                      userMarker.setLatLng([ulat, ulng]);
                    }
                  }

                  var POI_COLORS = {
                    HIDRANTE: '#1565c0',
                    SALUD: '#2e7d32',
                    MATERIAL_PELIGROSO: '#c2410c',
                    CUARTEL_APOYO: '#475569'
                  };

                  var POI_EMOJIS = {
                    HIDRANTE: '💧',
                    SALUD: '🏥',
                    MATERIAL_PELIGROSO: '⚠️',
                    CUARTEL_APOYO: '🏢'
                  };

                  function notifyError(message) {
                    window.parent.postMessage({ type: 'MAP_ERROR', message: message }, '*');
                  }

                  function initMap() {
                    if (map) return;
                    if (!window.L) {
                      notifyError('Leaflet no se pudo cargar.');
                      return;
                    }

                    map = L.map('map', { zoomControl: false }).setView([${FALLBACK_LAT}, ${FALLBACK_LNG}], 15);
                    
                    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
                      maxZoom: 20,
                      attribution: '&copy; OpenStreetMap'
                    }).addTo(map);

                    poiMarkersGroup = L.layerGroup().addTo(map);
                    telemetryGroup = L.layerGroup().addTo(map);
                    hazmatGroup = L.layerGroup().addTo(map);

                    setTimeout(function() {
                      map.invalidateSize();
                    }, 0);
                    window.addEventListener('resize', function() {
                      if (map) map.invalidateSize();
                    });

                    // Signal ready to parent
                    window.parent.postMessage({ type: 'MAP_READY' }, '*');

                    // If we have any buffered state, update now
                    if (pendingData) {
                      updateState(pendingData);
                      pendingData = null;
                    }
                  }

                  function updateState(data) {
                    if (!map) return;

                    // 1. Station
                    if (data.stationCoords) {
                      var slat = parseFloat(data.stationCoords.lat);
                      var slng = parseFloat(data.stationCoords.lng);
                      if (!isNaN(slat) && !isNaN(slng)) {
                        if (!stationMarker) {
                          stationMarker = L.marker([slat, slng], {
                            icon: L.divIcon({
                              className: 'station-marker',
                              iconSize: [14, 14],
                              iconAnchor: [7, 7]
                            })
                          }).addTo(map).bindPopup('<b>Tu cuartel</b>');
                        } else {
                          stationMarker.setLatLng([slat, slng]);
                        }
                      }
                    }

                    // 2. POIs
                    var visiblePoiPoints = [];
                    if (poiMarkersGroup) {
                      poiMarkersGroup.clearLayers();
                      if (data.pois && Array.isArray(data.pois)) {
                        data.pois.forEach(function(poi) {
                          var plat = parseFloat(poi.latitud);
                          var plng = parseFloat(poi.longitud);
                          if (!isNaN(plat) && !isNaN(plng) && !(plat === 0 && plng === 0)) {
                            visiblePoiPoints.push([plat, plng]);
                            var cat = String(poi.categoria || '').toUpperCase();
                            var color = POI_COLORS[cat] || '#475569';
                            var emoji = POI_EMOJIS[cat] || '📍';
                            L.marker([plat, plng], {
                              icon: L.divIcon({
                                className: 'poi-marker-wrap',
                                html: '<div class="poi-marker-badge" style="background-color: ' + color + ';">' + emoji + '</div>',
                                iconSize: [26, 26],
                                iconAnchor: [13, 13]
                              })
                            }).addTo(poiMarkersGroup)
                              .bindPopup('<b>' + escapeHtml(poi.nombre || cat) + '</b><br><span style="color:#94a3b8;font-size:11px;">' + escapeHtml(cat.replace(/_/g, ' ')) + '</span>' + (poi.descripcion ? '<br>' + escapeHtml(poi.descripcion) : ''));
                          }
                        });
                      }
                    }

                    // 2b. User location marker
                    if (data.userCoords) {
                      updateUserMarker(data.userCoords.lat, data.userCoords.lng);
                    }

                    // 3. Incident
                    if (data.incident) {
                      var ilat = parseFloat(data.incident.latitud);
                      var ilng = parseFloat(data.incident.longitud);
                      if (!isNaN(ilat) && !isNaN(ilng)) {
                        if (!incidentMarker) {
                          incidentMarker = L.marker([ilat, ilng], {
                            icon: L.divIcon({
                              className: 'incident-marker',
                              html: '🔥',
                              iconSize: [30, 30],
                              iconAnchor: [15, 15]
                            })
                          }).addTo(map);
                        } else {
                          incidentMarker.setLatLng([ilat, ilng]);
                        }
                        incidentMarker.bindPopup('<b>🔥 ' + escapeHtml(data.incident.tipo_emergencia || 'Incidente') + '</b><br>' + escapeHtml(data.incident.direccion_exacta || ''));
                      } else if (incidentMarker) {
                        map.removeLayer(incidentMarker);
                        incidentMarker = null;
                      }
                    } else if (incidentMarker) {
                      map.removeLayer(incidentMarker);
                      incidentMarker = null;
                    }

                    // 4. Route & smart viewport framing (only re-fit on new route/incident or first load)
                    // 3b. Live Socket.IO Telemetry Markers (Unidades / Efectivos)
                    if (telemetryGroup) {
                      telemetryGroup.clearLayers();
                      if (data.liveTelemetry && Array.isArray(data.liveTelemetry)) {
                        data.liveTelemetry.forEach(function(pt) {
                          var tlat = parseFloat(pt.latitud);
                          var tlng = parseFloat(pt.longitud);
                          if (!isNaN(tlat) && !isNaN(tlng)) {
                            L.marker([tlat, tlng], {
                              zIndexOffset: 850,
                              icon: L.divIcon({
                                className: 'poi-marker-wrap',
                                html: '<div class="poi-marker-badge" style="background:#0284c7;">🚒</div>',
                                iconSize: [26, 26],
                                iconAnchor: [13, 13]
                              })
                            }).addTo(telemetryGroup).bindPopup('<b>🚒 ' + escapeHtml(pt.nombre || 'Unidad en Vivo') + '</b><br>Velocidad: ' + escapeHtml(pt.velocidad_kmh || 0) + ' km/h');
                          }
                        });
                      }
                    }

                    // 3c. Anillos de exclusión HAZMAT (150m y 300m)
                    if (hazmatGroup) {
                      hazmatGroup.clearLayers();
                      if (data.hazmatRings && Array.isArray(data.hazmatRings)) {
                        data.hazmatRings.forEach(function(hz) {
                          var hlat = parseFloat(hz.lat);
                          var hlng = parseFloat(hz.lng);
                          if (!isNaN(hlat) && !isNaN(hlng)) {
                            L.circle([hlat, hlng], {
                              radius: hz.radius || 150,
                              color: '#ef4444',
                              fillColor: '#ef4444',
                              fillOpacity: 0.16,
                              weight: 2,
                              dashArray: '6, 4'
                            }).addTo(hazmatGroup).bindPopup('<b>⚠️ ZONA EXCLUSIÓN HAZMAT (150m)</b><br>' + escapeHtml(hz.nombre || 'Riesgo Químico'));
                          }
                        });
                      }
                    }

                    if (routePolyline) {
                      map.removeLayer(routePolyline);
                      routePolyline = null;
                    }
                    var currentIncidentKey = data.incident ? (String(data.incident.id || '') + ':' + String(data.incident.latitud) + ',' + String(data.incident.longitud) + ':' + (data.routeCoords ? data.routeCoords.length : 0)) : null;
                    if (data.routeCoords && Array.isArray(data.routeCoords) && data.routeCoords.length > 1) {
                      var points = data.routeCoords.map(function(c) { return [c.latitude, c.longitude]; });
                      routePolyline = L.polyline(points, { color: '#dc2626', weight: 4 }).addTo(map);
                      if (lastIncidentKey !== currentIncidentKey) {
                        lastIncidentKey = currentIncidentKey;
                        map.fitBounds(routePolyline.getBounds(), { padding: [50, 50] });
                      }
                    } else if (data.stationCoords && !data.incident && !hasFittedInitialBounds) {
                      lastIncidentKey = null;
                      var stationPoint = [parseFloat(data.stationCoords.lat), parseFloat(data.stationCoords.lng)];
                      if (visiblePoiPoints.length > 0 && !isNaN(stationPoint[0]) && !isNaN(stationPoint[1])) {
                        hasFittedInitialBounds = true;
                        map.fitBounds(L.latLngBounds([stationPoint].concat(visiblePoiPoints)), { padding: [70, 70], maxZoom: 15 });
                      } else if (!isNaN(stationPoint[0]) && !isNaN(stationPoint[1])) {
                        hasFittedInitialBounds = true;
                        map.setView(stationPoint, 15);
                      }
                    }
                  }

                  window.addEventListener('message', function(event) {
                    var data = event.data;
                    if (!data) return;

                    if (data.type === 'UPDATE_STATE') {
                      if (!map) {
                        pendingData = data;
                      } else {
                        updateState(data);
                      }
                    } else if (data.type === 'ZOOM_IN') {
                      if (map) map.zoomIn();
                    } else if (data.type === 'ZOOM_OUT') {
                      if (map) map.zoomOut();
                    } else if (data.type === 'CENTER_STATION') {
                      if (map && data.stationCoords) {
                        map.setView([parseFloat(data.stationCoords.lat), parseFloat(data.stationCoords.lng)], 15);
                      }
                    } else if (data.type === 'CENTER_USER') {
                      if (map && data.userCoords) {
                        updateUserMarker(data.userCoords.lat, data.userCoords.lng);
                        map.setView([parseFloat(data.userCoords.lat), parseFloat(data.userCoords.lng)], 15);
                      }
                    }
                  });

                  function bootstrapMap() {
                    if (document.readyState === 'loading') {
                      document.addEventListener('DOMContentLoaded', bootstrapMap, { once: true });
                      return;
                    }

                    var attempts = 0;
                    var timer = setInterval(function() {
                      attempts += 1;
                      if (window.L) {
                        clearInterval(timer);
                        initMap();
                      } else if (attempts >= 80) {
                        clearInterval(timer);
                        notifyError('Leaflet no esta disponible despues de esperar la carga.');
                      }
                    }, 50);
                  }

                  window.addEventListener('error', function(event) {
                    notifyError(event.message || 'Error inesperado en el mapa.');
                  });

                  bootstrapMap();
                </script>
              </body>
              </html>
            `, []);

  // ─── Render ─────────────────────────────────────────────────────────────────
  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />

      {/* ── F1: Mapa nativo / Web Leaflet Map ──────────────────────────────────────── */}
      {Platform.OS === 'web' ? (
        <View style={StyleSheet.absoluteFill}>
          <iframe
            key={`web-map-${webMapKey}`}
            ref={iframeRef}
            srcDoc={webMapHtml}
            style={{ border: 0, width: '100%', height: '100%' }}
          />
        </View>
      ) : (
          coords && (
            <MapView
              ref={mapRef}
            style={StyleSheet.absoluteFill}
            initialRegion={initialRegion}
            customMapStyle={Platform.OS === 'android' ? tacticalMapStyle : undefined}
            showsUserLocation={locationGranted}
            showsMyLocationButton={false}
            showsCompass={false}
            showsScale={false}
            scrollEnabled={true}
            zoomEnabled={true}
            rotateEnabled={false}
            showsBuildings={Platform.OS !== 'android'}
            showsTraffic={false}
            showsIndoors={Platform.OS !== 'android'}
            onMapReady={() => setMapaListo(true)}
            onRegionChangeComplete={region => setCurrentRegion(region)}
          >
            {/* Marcador del cuartel */}
            <Marker
              coordinate={{ latitude: lat, longitude: lng }}
              anchor={{ x: 0.5, y: 0.5 }}
              tracksViewChanges={false}
            >
              <View style={styles.stationMarker} />
              <Callout>
                <View style={styles.calloutBox}>
                  <Text style={styles.calloutTitle}>Tu cuartel</Text>
                </View>
              </Callout>
            </Marker>

            {/* F3: POI markers (filtrados por capas activas) */}
            {poisVisibles.map((poi, idx) => {
              const color = POI_COLORS[poi.categoria] || '#37474f';
              const icon = POI_ICONS[poi.categoria] || 'map-marker';

              return (
                <Marker
                  key={poi.id || `poi-${idx}`}
                  coordinate={{
                    latitude: parseFloat(poi.latitud),
                    longitude: parseFloat(poi.longitud),
                  }}
                  anchor={{ x: 0.5, y: 0.5 }}
                  tracksViewChanges={Platform.OS === 'android'}
                >
                  <View style={[styles.poiMarker, { backgroundColor: color }]}>
                    <MaterialCommunityIcons name={icon} size={14} color="#fff" />
                  </View>
                  <Callout>
                    <View style={styles.calloutBox}>
                      <Text style={styles.calloutTitle}>{poi.nombre || poi.categoria}</Text>
                      {poi.descripcion ? (
                        <Text style={styles.calloutDesc}>{poi.descripcion}</Text>
                      ) : null}
                    </View>
                  </Callout>
                </Marker>
              );
            })}

            {/* F2: Marcador de incidente con pulso */}
            {incidente && (
              <Marker
                coordinate={{ latitude: incidente.latitud, longitude: incidente.longitud }}
                anchor={{ x: 0.5, y: 0.5 }}
                tracksViewChanges={true}
                onPress={() => setModalBomberosVisible(true)}
              >
                <View style={styles.incidentMarkerContainer}>
                  <Animated.View
                    style={[
                      styles.incidentPulseRing,
                      {
                        opacity: incidentPulseOpacity,
                        transform: [{ scale: incidentPulseScale }],
                      },
                    ]}
                  />
                  <View style={styles.incidentPin}>
                    <Text style={{ fontSize: 16 }}>🔥</Text>
                  </View>
                </View>
              </Marker>
            )}

            {/* F2: Ruta cuartel → incidente */}
            {routeCoords.length > 1 && (
              <Polyline
                coordinates={routeCoords}
                strokeColor="#dc2626"
                strokeWidth={4}
                lineDashPattern={null}
                lineJoin="round"
                lineCap="round"
              />
            )}

            {/* Telemetría en vivo por WebSocket (móviles y efectivos) */}
            {liveTelemetry.map((pt, idx) => (
              <Marker
                key={`live-${pt.movil_id || pt.usuario_id || idx}`}
                coordinate={{ latitude: Number(pt.latitud), longitude: Number(pt.longitud) }}
                anchor={{ x: 0.5, y: 0.5 }}
              >
                <View style={[styles.poiMarker, { backgroundColor: '#0284c7' }]}>
                  <MaterialCommunityIcons name="fire-truck" size={14} color="#fff" />
                </View>
                <Callout>
                  <View style={styles.calloutBox}>
                    <Text style={styles.calloutTitle}>{pt.nombre || 'Móvil en Vivo'}</Text>
                    <Text style={styles.calloutDesc}>
                      {pt.velocidad_kmh != null ? `${pt.velocidad_kmh} km/h` : 'GPS Activo'}
                    </Text>
                  </View>
                </Callout>
              </Marker>
            ))}
          </MapView>
        )
      )}

      {/* ── Header + Mission card ────────────────────────────────────────── */}
      <View style={[styles.topOverlay, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
        <View style={styles.headerBar} pointerEvents="box-none">
          <View style={styles.headerLeft}>
            <View style={styles.avatar}>
              <MaterialCommunityIcons name="fire-extinguisher" size={16} color={Colors.primary} />
            </View>
            <Text style={styles.headerTitle}>AXON FIRE</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <TouchableOpacity style={styles.emergencyIcon} onPress={handleLogout}>
              <MaterialCommunityIcons name="logout" size={16} color={Colors.primary} />
            </TouchableOpacity>
          </View>
        </View>

        {/* ── F1: Banner alertas activas ────────────────────────────────────── */}
        {mapaListo && alertasActivas > 0 && (
          <TouchableOpacity 
            style={styles.bannerAlertas}
            onPress={() => navigation.navigate(isInAdminTabs ? 'Asistencia' : 'Emergencia')}
            activeOpacity={0.8}
          >
            <Animated.View style={[styles.puntoPulso, { opacity: bannerPulseAnim }]} />
            <Text style={styles.bannerTexto}>
              {alertasActivas} {alertasActivas === 1 ? 'alerta activa' : 'alertas activas'}
            </Text>
          </TouchableOpacity>
        )}

        {/* Inteligencia Geoespacial / Radar Offline (Hidrantes, Paños 25m y HAZMAT) */}
        {spatialAnalysis && (
          <TouchableOpacity
            onPress={() => setSpatialModalVisible(true)}
            activeOpacity={0.85}
            style={{
              backgroundColor: spatialAnalysis.riesgos_hazmat?.length > 0 ? 'rgba(185, 28, 28, 0.92)' : 'rgba(15, 23, 42, 0.92)',
              borderWidth: 1,
              borderColor: spatialAnalysis.riesgos_hazmat?.length > 0 ? '#f87171' : '#0284c7',
              borderRadius: 10,
              paddingHorizontal: 10,
              paddingVertical: 7,
              marginBottom: 8,
            }}
          >
            <Text style={{ color: '#fff', fontSize: 11, fontWeight: '900' }} numberOfLines={1}>
              {!isOnline || spatialAnalysis.offline_computed ? '📡 RADAR OFFLINE: ' : '🛰️ INTELIGENCIA TÁCTICA: '}
              {spatialAnalysis.hidrantes_cercanos?.[0]
                ? `Hidrante ${spatialAnalysis.hidrantes_cercanos[0].distancia_metros}m (${spatialAnalysis.hidrantes_cercanos[0].panos_25m} paños 25m)`
                : 'Tocar para ver análisis de zona'}
              {spatialAnalysis.riesgos_hazmat?.length > 0 ? ` · ⚠️ ${spatialAnalysis.riesgos_hazmat.length} HAZMAT` : ''}
            </Text>
          </TouchableOpacity>
        )}

        {incidente && (
          <View style={styles.missionCard}>
            <View style={styles.missionLeft}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 }}>
                <Text style={styles.missionLabel}>ESTADO DE MISIÓN</Text>
                {pinnedParamId ? (
                  <TouchableOpacity
                    onPress={() => navigation.setParams({ alertaId: undefined, incidenteId: undefined })}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                      backgroundColor: 'rgba(56, 189, 248, 0.16)',
                      paddingHorizontal: 6,
                      paddingVertical: 2,
                      borderRadius: 6,
                    }}
                  >
                    <Text style={{ color: '#38bdf8', fontSize: 9, fontWeight: '800' }}>EN VIVO</Text>
                    <MaterialCommunityIcons name="close" size={11} color="#38bdf8" />
                  </TouchableOpacity>
                ) : null}
              </View>
              <View style={styles.missionStatusRow}>
                <View style={styles.statusDotRed} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.missionStatus} numberOfLines={1}>{incidente.tipo_emergencia || 'INCIDENTE EN PROGRESO'}</Text>
                  <Text style={styles.missionLocation} numberOfLines={1}>{incidente.direccion_exacta || 'Ubicación no especificada'}</Text>
                </View>
              </View>
            </View>
            <View style={styles.missionDivider} />
            <TouchableOpacity
              style={styles.missionRightContainer}
              activeOpacity={0.7}
              onPress={() => setModalBomberosVisible(true)}
            >
              <View style={styles.missionRight}>
                <Text style={styles.missionLabel}>RESPONDIENDO</Text>
                <Text style={styles.respondersCount}>{responders.length} UNIDADES</Text>
                <Text style={styles.respondersStatus}>ACTIVAS</Text>
              </View>
              <View style={styles.avatarStack}>
                {responders.slice(0, 2).map((r, i) => (
                  <View key={r.id} style={[styles.miniAvatar, { marginLeft: i > 0 ? -8 : 0, backgroundColor: i === 0 ? Colors.warningOrange : Colors.secondary }]}>
                    <MaterialCommunityIcons name="account" size={12} color="#fff" />
                  </View>
                ))}
                {responders.length > 2 && (
                  <View style={[styles.miniAvatar, { marginLeft: -8, backgroundColor: Colors.primary }]}>
                    <Text style={styles.avatarCount}>+{responders.length - 2}</Text>
                  </View>
                )}
                {responders.length === 0 && (
                  <View style={[styles.miniAvatar, { backgroundColor: '#475569' }]}>
                    <MaterialCommunityIcons name="account-off" size={12} color="#fff" />
                  </View>
                )}
              </View>
            </TouchableOpacity>
          </View>
        )}
      </View>

      {/* ── Controles del mapa ───────────────────────────────────────────── */}
      <View style={[styles.mapControls, { bottom: 120 }]}>
        {/* Capas */}
        <TouchableOpacity style={styles.controlBtn} onPress={() => setPanelCapasVisible(!panelCapasVisible)}>
          <MaterialCommunityIcons name="layers-outline" size={20} color={Colors.onSurface} />
        </TouchableOpacity>

        {/* Origen de Ruta */}
        {incidente && locationGranted && (
          <TouchableOpacity
            style={[styles.controlBtn, routeOrigin === 'USER' && { backgroundColor: '#fef2f2' }]}
            onPress={() => setRouteOrigin(routeOrigin === 'STATION' ? 'USER' : 'STATION')}
          >
            <MaterialCommunityIcons
              name={routeOrigin === 'STATION' ? 'fire-truck' : 'account-map'}
              size={20}
              color={routeOrigin === 'USER' ? Colors.primary : Colors.onSurface}
            />
          </TouchableOpacity>
        )}

        {/* Centrar en mi ubicación */}
        {locationGranted && (
          <TouchableOpacity style={styles.controlBtn} onPress={centerOnUser}>
            <MaterialCommunityIcons name="crosshairs-gps" size={20} color={Colors.onSurface} />
          </TouchableOpacity>
        )}

        {/* Centrar en cuartel */}
        <TouchableOpacity style={styles.controlBtn} onPress={centerOnStation}>
          <MaterialIcons name="my-location" size={20} color={Colors.onSurface} />
        </TouchableOpacity>

        {/* Zoom in */}
        <TouchableOpacity style={styles.controlBtn} onPress={zoomIn}>
          <MaterialCommunityIcons name="plus" size={20} color={Colors.onSurface} />
        </TouchableOpacity>

        {/* Zoom out */}
        <TouchableOpacity style={styles.controlBtn} onPress={zoomOut}>
          <MaterialCommunityIcons name="minus" size={20} color={Colors.onSurface} />
        </TouchableOpacity>
      </View>

      {/* ── F3: Panel de capas ───────────────────────────────────────────── */}
      {panelCapasVisible && mapaListo && (
        <View style={[styles.panelCapas, { bottom: 180 }]}>
          <Text style={styles.panelCapasTitulo}>CAPAS</Text>
          {CAPAS_CONFIG.map(capa => {
            const activa = capasActivas[capa.value];
            return (
              <TouchableOpacity
                key={capa.value}
                style={[styles.filaToggle, activa && { borderLeftColor: capa.color }]}
                onPress={() => handleToggleCapa(capa.value)}
                activeOpacity={0.8}
              >
                <MaterialCommunityIcons
                  name={capa.icono}
                  size={15}
                  color={activa ? capa.color : '#475569'}
                />
                <Text style={[styles.filaToggleTexto, !activa && styles.filaToggleTextoInactivo]}>
                  {capa.label}
                </Text>
                <View style={[styles.toggleDot, activa && { backgroundColor: capa.color }]} />
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {/* ── Botón de navegación GPS ──────────────────────────────────────── */}
      {incidente && (
        <TouchableOpacity
          style={[
            styles.floatingMapFab,
            { left: Spacing.lg },
          ]}
          onPress={abrirNavegacionGPS}
          activeOpacity={0.8}
        >
          <MaterialCommunityIcons name="google-maps" size={24} color="#fff" />
        </TouchableOpacity>
      )}



      {/* ── F1: Pantalla de Carga y Error fatal de motor de mapa ───────────────── */}
      {(cargando || !mapaListo || Boolean(webMapError)) && (
        <View style={styles.overlayLoading}>
          {webMapError ? (
            <View style={{ alignItems: 'center', paddingHorizontal: 32 }}>
              <MaterialCommunityIcons name="map-marker-alert-outline" size={48} color="#fca5a5" />
              <Text style={[styles.overlayTitulo, { color: '#fca5a5', marginTop: 12 }]}>
                Error al cargar el mapa
              </Text>
              <Text style={[styles.overlaySubtitulo, { marginTop: 8 }]}>
                {webMapError}
              </Text>

              <TouchableOpacity
                style={styles.errorBotonReintentar}
                onPress={() => {
                  setWebMapError(null);
                  setMapaListo(false);
                  setWebMapKey(prev => prev + 1);
                }}
                activeOpacity={0.8}
              >
                <MaterialCommunityIcons name="refresh" size={20} color="#fff" />
                <Text style={styles.errorBotonTexto}>REINTENTAR</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={{ alignItems: 'center' }}>
              <ActivityIndicator size="large" color="#dc2626" />
              <Text style={styles.overlayTitulo}>Cargando mapa...</Text>
              <Text style={styles.overlaySubtitulo}>
                {cargando ? 'Obteniendo ubicación del cuartel' : 'Inicializando mapa'}
              </Text>
            </View>
          )}
        </View>
      )}

      {/* ── F1: Error no bloqueante ──────────────────────────────────────── */}
      {error && mapaListo && !webMapError && (
        <View style={[styles.bannerError, { top: insets.top + 54 }]}>
          <MaterialCommunityIcons name="alert-circle-outline" size={13} color="#fca5a5" />
          <Text style={styles.bannerErrorTexto} numberOfLines={1}>
            Fallback activo — {error}
          </Text>
          <TouchableOpacity
            onPress={cargarConfig}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <MaterialCommunityIcons name="refresh" size={14} color="#fca5a5" />
          </TouchableOpacity>
        </View>
      )}

      {/* ── Modal: Detalles de Misión + Bomberos respondiendo ────────────── */}
      <Modal visible={modalBomberosVisible} animationType="slide" transparent={true} onRequestClose={() => setModalBomberosVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Detalles de Misión</Text>
              <TouchableOpacity onPress={() => setModalBomberosVisible(false)}>
                <MaterialCommunityIcons name="close" size={24} color="#94a3b8" />
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.modalScroll} showsVerticalScrollIndicator={false}>

              {/* Mission Details Section */}
              <View style={styles.missionDetailsSection}>
                <View style={styles.missionDetailRow}>
                  <MaterialCommunityIcons name="alert-decagram" size={20} color="#e11d48" />
                  <View style={styles.missionDetailTextContainer}>
                    <Text style={styles.missionDetailLabel}>TIPO DE EMERGENCIA</Text>
                    <Text style={styles.missionDetailValue}>{incidente?.tipo_emergencia || 'No especificado'}</Text>
                  </View>
                </View>
                <View style={styles.missionDetailRow}>
                  <MaterialCommunityIcons name="map-marker" size={20} color="#38bdf8" />
                  <View style={styles.missionDetailTextContainer}>
                    <Text style={styles.missionDetailLabel}>UBICACIÓN</Text>
                    <Text style={styles.missionDetailValue}>{incidente?.direccion_exacta || 'Ubicación no especificada'}</Text>
                  </View>
                </View>
                {incidente?.observaciones ? (
                  <View style={styles.missionDetailRow}>
                    <MaterialCommunityIcons name="text-box-outline" size={20} color="#94a3b8" />
                    <View style={styles.missionDetailTextContainer}>
                      <Text style={styles.missionDetailLabel}>DESCRIPCIÓN</Text>
                      <Text style={styles.missionDetailValue}>{incidente.observaciones}</Text>
                    </View>
                  </View>
                ) : null}
              </View>

              <View style={styles.modalDivider} />

              <Text style={styles.sectionSubtitle}>ASISTENCIA DE BOMBEROS</Text>
              {responders.length === 0 ? (
                <Text style={styles.modalEmpty}>Aún no hay bomberos respondiendo a esta alerta.</Text>
              ) : (
                responders.map((r) => (
                  <View key={r.id} style={styles.responderItem}>
                    <View style={styles.responderAvatar}>
                      <MaterialCommunityIcons name="account" size={20} color="#fff" />
                    </View>
                    <View style={styles.responderInfo}>
                      <Text style={styles.responderName}>{r.name}</Text>
                      <Text style={styles.responderRole}>{r.role}</Text>
                    </View>
                    <View style={styles.responderStatusBadge}>
                      <Text style={styles.responderStatusText}>EN CAMINO</Text>
                    </View>
                  </View>
                ))
              )}
            </ScrollView>
            <TouchableOpacity style={styles.returnButton} onPress={() => setModalBomberosVisible(false)}>
              <Text style={styles.returnButtonText}>VOLVER AL MAPA</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* ── Modal: Análisis Geoespacial Táctico & Radar Offline ────────────── */}
      <Modal
        visible={spatialModalVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setSpatialModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {spatialAnalysis?.offline_computed ? 'Radar Táctico Offline' : 'Inteligencia Geoespacial'}
              </Text>
              <TouchableOpacity onPress={() => setSpatialModalVisible(false)}>
                <MaterialCommunityIcons name="close" size={24} color="#94a3b8" />
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.modalScroll} showsVerticalScrollIndicator={false}>
              {(spatialAnalysis?.advertencias_tacticas || []).map((adv, idx) => (
                <View key={idx} style={{ backgroundColor: '#13161c', padding: 10, borderRadius: 8, marginBottom: 8, borderLeftWidth: 3, borderLeftColor: '#f59e0b' }}>
                  <Text style={{ color: '#f8fafc', fontSize: 12 }}>{adv}</Text>
                </View>
              ))}

              <Text style={styles.sectionSubtitle}>HIDRANTES CERCANOS (TENDIDO 25m)</Text>
              {(spatialAnalysis?.hidrantes_cercanos || []).length === 0 ? (
                <Text style={styles.modalEmpty}>No hay hidrantes cargados cerca de este punto.</Text>
              ) : (
                spatialAnalysis.hidrantes_cercanos.map((h, i) => (
                  <View key={h.id || i} style={styles.responderItem}>
                    <View style={[styles.responderAvatar, { backgroundColor: '#1565c0' }]}>
                      <MaterialCommunityIcons name="water" size={18} color="#fff" />
                    </View>
                    <View style={styles.responderInfo}>
                      <Text style={styles.responderName}>{h.nombre}</Text>
                      <Text style={styles.responderRole}>
                        {h.distancia_metros}m ({h.rumbo_cardinal}) · ~{h.panos_25m} paños de 25m
                      </Text>
                    </View>
                  </View>
                ))
              )}

              {(spatialAnalysis?.cuarteles_cercanos || []).length > 0 && (
                <>
                  <Text style={[styles.sectionSubtitle, { marginTop: 12 }]}>ESTACIONES EN RED (DISTANCIA / ETA)</Text>
                  {spatialAnalysis.cuarteles_cercanos.map((c) => (
                    <View key={c.id} style={styles.responderItem}>
                      <View style={[styles.responderAvatar, { backgroundColor: '#37474f' }]}>
                        <MaterialCommunityIcons name="shield" size={16} color="#fff" />
                      </View>
                      <View style={styles.responderInfo}>
                        <Text style={styles.responderName}>{c.codigo} · {c.nombre}</Text>
                        <Text style={styles.responderRole}>
                          {c.distancia_km} km · ETA {c.eta_min} min · {c.estado_operativo}
                        </Text>
                      </View>
                    </View>
                  ))}
                </>
              )}
            </ScrollView>
            <TouchableOpacity style={styles.returnButton} onPress={() => setSpatialModalVisible(false)}>
              <Text style={styles.returnButtonText}>CERRAR ANÁLISIS</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};
