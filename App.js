import React, { useEffect, useRef, useState, useCallback } from 'react';
import 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Platform, View, ActivityIndicator, StyleSheet, Alert, Text, TouchableOpacity, ScrollView, useWindowDimensions } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Location from 'expo-location';
import { Audio } from 'expo-av';
import { API_BASE_URL } from './src/config/api';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import AppNavigator from './src/navigation/AppNavigator';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { SyncProvider, useSync } from './src/context/SyncContext';
import { NotificationProvider, useNotifications } from './src/context/NotificationContext';
import { subscribeSocketEvent, emitLiveGps } from './src/services/socketClient';
import { haversineMeters } from './src/utils/geoHelper';

export const navigationRef = createNavigationContainerRef();

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  });
}

const sirenSound = require('./assets/siren.mp3');

let appSirenSound = null;

async function playSiren() {
  try {
    if (appSirenSound) {
      await appSirenSound.stopAsync().catch(() => {});
      await appSirenSound.unloadAsync().catch(() => {});
      appSirenSound = null;
    }

    await Audio.setAudioModeAsync({
      allowsRecordingIOS: false,
      staysActiveInBackground: true,
      playsInSilentModeIOS: true,
      shouldDuckAndroid: false,
      playThroughEarpieceAndroid: false,
    });

    const { sound } = await Audio.Sound.createAsync(sirenSound, {
      shouldPlay: true,
      volume: 1.0,
      isLooping: false,
    });

    appSirenSound = sound;

    sound.setOnPlaybackStatusUpdate((status) => {
      if (status.isLoaded && status.didJustFinish) {
        sound.unloadAsync().catch(() => {});
        if (appSirenSound === sound) {
          appSirenSound = null;
        }
      }
    });
  } catch (error) {
    console.warn('Error reproduciendo sirena:', error);
  }
}

global.stopAppSiren = async function() {
  if (appSirenSound) {
    try {
      await appSirenSound.stopAsync();
      await appSirenSound.unloadAsync();
    } catch (e) {
      console.warn('Error stopping app siren:', e);
    }
    appSirenSound = null;
  }
};

function AppContent() {
  const { isLoading, user, token, getAuthHeaders } = useAuth();
  const { socketConnected, executeOfflineSafe, setOfflineCache } = useSync();
  const { addNotification } = useNotifications();
  const lastNotificationResponse = Platform.OS === 'web' ? null : Notifications.useLastNotificationResponse();
  const lastRedirectedAlertRef = useRef(null);
  const [maydayBanner, setMaydayBanner] = useState(null);
  const activeAlertGeoRef = useRef(null);

  useEffect(() => {
    if (user && token) {
      registrarTokenPush(user, token);
    }
  }, [user, token]);

  // WebSockets en tiempo real: nueva alerta, MAYDAY crítico, apoyo inter-cuartel y alertas ERA
  useEffect(() => {
    if (!user || !token) return;

    const unsubAlert = subscribeSocketEvent('alerta:nueva', (alerta) => {
      playSiren();
      addNotification({
        id: `ws_alert_${alerta?.id || Date.now()}`,
        title: alerta?.apoyo_mutuo ? 'APOYO MUTUO REQUERIDO' : 'NUEVA EMERGENCIA ACTIVA',
        message: `${alerta?.subCategoriaAlerta?.nombre_sub_categoria || 'Emergencia'} en ${alerta?.ubicacion || 'Zona operativa'}`,
        type: 'emergencia',
        alertaId: alerta?.id,
      });

      if (alerta?.id && navigationRef.isReady() && user.rol === 'USER') {
        lastRedirectedAlertRef.current = alerta.id;
        navigationRef.navigate('MainApp', {
          screen: 'Emergencia',
          params: { alerta_id: alerta.id },
        });
      }
    });

    const unsubMayday = subscribeSocketEvent('mayday:critico', (md) => {
      playSiren();
      setMaydayBanner(md);
      const nom = md?.usuario_afectado?.bombero
        ? `${md.usuario_afectado.bombero.nombre} ${md.usuario_afectado.bombero.apellido}`
        : md?.usuario_afectado?.nombre_usuario || 'Bombero';
      addNotification({
        id: `ws_mayday_${md?.id || Date.now()}`,
        title: `🚨 MAYDAY - ${nom}`,
        message: `${md?.motivo || 'Emergencia de bombero en escena'}`,
        type: 'emergencia',
        alertaId: md?.alerta_id,
      });
    });

    const unsubApoyo = subscribeSocketEvent('apoyo:solicitado', (apoyo) => {
      addNotification({
        id: `ws_apoyo_${apoyo?.id || Date.now()}`,
        title: `🤝 Apoyo solicitado por ${apoyo?.cuartel_solicitante?.codigo || 'Cuartel'}`,
        message: apoyo?.recurso_solicitado || 'Unidad de apoyo requerida',
        type: 'aviso',
        alertaId: apoyo?.alerta_id,
      });
    });

    const unsubReserva = subscribeSocketEvent('era:alerta_reserva', (ev) => {
      addNotification({
        id: `ws_era_${ev?.registro_id || Date.now()}`,
        title: '⏳ ALERTA RESERVA DE AIRE ERA',
        message: `${ev?.nombre || 'Efectivo'} ingresó en reserva de cilindro. Preparar relevo.`,
        type: 'aviso',
        alertaId: ev?.alerta_id,
      });
    });

    return () => {
      unsubAlert();
      unsubMayday();
      unsubApoyo();
      unsubReserva();
    };
  }, [user, token, addNotification]);

  // Geofencing automático (AX-14) + telemetría GPS por Socket cuando hay alerta activa
  useEffect(() => {
    if (!user || !token || Platform.OS === 'web') return;
    let subscription = null;

    const startGeo = async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') return;

        subscription = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.Balanced,
            timeInterval: 10000,
            distanceInterval: 30,
          },
          async (pos) => {
            const { latitude, longitude, heading, speed } = pos.coords;
            const current = activeAlertGeoRef.current;

            emitLiveGps({
              alerta_id: current?.id || null,
              latitud: latitude,
              longitud: longitude,
              rumbo: heading,
              velocidad_kmh: speed != null && speed >= 0 ? Math.round(speed * 3.6) : null,
              nombre: user?.nombre_usuario,
            });

            if (!current || current.estado === 'FINALIZADO') return;

            if (current.latitud != null && current.longitud != null && !current.hora_arribo_escena) {
              const distEscena = haversineMeters(latitude, longitude, current.latitud, current.longitud);
              if (distEscena !== null && distEscena <= 110) {
                current.hora_arribo_escena = new Date().toISOString();
                await executeOfflineSafe({
                  method: 'POST',
                  path: `/alerta/${current.id}/geofence`,
                  data: { evento: 'ARRIBO_ESCENA', origen: 'GEOFENCE' },
                  description: `Arribo geofence incidente ${current.id.slice(0, 6)}`,
                }).catch(() => {});
              }
            } else if (
              current.hora_arribo_escena &&
              !current.hora_regreso_base &&
              current.cuartelLat != null &&
              current.cuartelLng != null
            ) {
              const distBase = haversineMeters(latitude, longitude, current.cuartelLat, current.cuartelLng);
              if (distBase !== null && distBase <= (current.cuartelRadio || 120)) {
                current.hora_regreso_base = new Date().toISOString();
                await executeOfflineSafe({
                  method: 'POST',
                  path: `/alerta/${current.id}/geofence`,
                  data: { evento: 'REGRESO_BASE', origen: 'GEOFENCE' },
                  description: `Regreso base geofence ${current.id.slice(0, 6)}`,
                }).catch(() => {});
              }
            }
          }
        );
      } catch (_err) {
        // Silencioso si el navegador/emulador no soporta GPS continuo
      }
    };

    startGeo();
    return () => {
      if (subscription) subscription.remove();
    };
  }, [user, token, executeOfflineSafe]);

  useEffect(() => {
    if (lastNotificationResponse && navigationRef.isReady()) {
      const data = lastNotificationResponse.notification?.request?.content?.data;
      const targetAlertaId = data?.alertaId ?? data?.alerta_id;
      if (targetAlertaId) {
        navigationRef.navigate('Emergency', {
          alerta_id: targetAlertaId,
        });
      }
    }
  }, [lastNotificationResponse]);

  // ── Poller de alertas activas (más rápido si WebSocket desconectado) + caché offline ──────
  useEffect(() => {
    if (!user || !token) return;

    let isMounted = true;

    const checkForActiveAlerts = async () => {
      if (!navigationRef.isReady() || !isMounted) return;

      try {
        const headers = getAuthHeaders();

        const desde = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
        const hasta = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

        const res = await fetch(
          `${API_BASE_URL}/alerta/rango?fecha_desde=${encodeURIComponent(desde)}&fecha_hasta=${encodeURIComponent(hasta)}`,
          { headers, signal: AbortSignal.timeout?.(5000) }
        );

        if (!res.ok || !isMounted) return;

        const data = await res.json();
        const alertas = Array.isArray(data?.alertas) ? data.alertas : Array.isArray(data) ? data : [];
        await setOfflineCache('alertas_recientes', alertas.slice(0, 20)).catch(() => {});

        const primeraActiva = alertas.find((a) => (a.estadoAlerta?.nombre_estado || '') !== 'FINALIZADO');
        if (primeraActiva) {
          activeAlertGeoRef.current = {
            id: primeraActiva.id,
            estado: primeraActiva.estadoAlerta?.nombre_estado,
            latitud: primeraActiva.latitud,
            longitud: primeraActiva.longitud,
            hora_arribo_escena: primeraActiva.hora_arribo_escena,
            hora_regreso_base: primeraActiva.hora_regreso_base,
            cuartelLat: primeraActiva.cuartel?.latitud,
            cuartelLng: primeraActiva.cuartel?.longitud,
            cuartelRadio: 120,
          };
        } else {
          activeAlertGeoRef.current = null;
        }

        if (user.rol !== 'USER') return;

        if (lastRedirectedAlertRef.current) {
          const prevAlert = alertas.find((a) => a.id === lastRedirectedAlertRef.current);
          if (prevAlert) {
            const prevEstado = prevAlert.estadoAlerta?.nombre_estado || '';
            const prevLocalFinalized = await AsyncStorage.getItem(`finalized_alert_${prevAlert.id}`);
            if (prevEstado === 'FINALIZADO' || prevLocalFinalized === 'true') {
              lastRedirectedAlertRef.current = null;
            }
          }
        }

        for (const alerta of alertas) {
          if (!isMounted) return;

          const estado = alerta.estadoAlerta?.nombre_estado || '';
          if (estado === 'FINALIZADO') continue;

          const isLocallyFinalized = await AsyncStorage.getItem(`finalized_alert_${alerta.id}`);
          if (isLocallyFinalized === 'true') continue;

          const localResponse = await AsyncStorage.getItem(`local_response_${alerta.id}`);
          if (localResponse && localResponse !== 'PENDIENTE') continue;

          if (lastRedirectedAlertRef.current === alerta.id) continue;

          lastRedirectedAlertRef.current = alerta.id;

          try {
            navigationRef.navigate('MainApp', {
              screen: 'Emergencia',
              params: { alerta_id: alerta.id },
            });
          } catch (navErr) {
            console.log('[BUG01] Navigation error:', navErr);
          }
          break;
        }
      } catch (err) {
        if (err.name !== 'AbortError') {
          console.log('[AlertPoll] error:', err?.message);
        }
      }
    };

    const initialTimeout = setTimeout(checkForActiveAlerts, 1800);
    const pollMs = socketConnected ? 15000 : 5000;
    const intervalId = setInterval(checkForActiveAlerts, pollMs);

    return () => {
      isMounted = false;
      clearTimeout(initialTimeout);
      clearInterval(intervalId);
    };
  }, [user, token, socketConnected, getAuthHeaders, setOfflineCache]);

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#af101a" />
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <NavigationContainer ref={navigationRef}>
        <AppNavigator />
      </NavigationContainer>

      {maydayBanner && (
        <View style={styles.maydayFloatingBanner}>
          <View style={{ flex: 1 }}>
            <Text style={styles.maydayBannerTitle}>🚨 ALERTA CRÍTICA MAYDAY</Text>
            <Text style={styles.maydayBannerText}>
              {(maydayBanner.usuario_afectado?.bombero
                ? `${maydayBanner.usuario_afectado.bombero.nombre} ${maydayBanner.usuario_afectado.bombero.apellido}`
                : maydayBanner.usuario_afectado?.nombre_usuario || 'Efectivo')}{' '}
              — {maydayBanner.motivo}
            </Text>
          </View>
          <TouchableOpacity
            style={styles.maydayBannerBtn}
            onPress={() => {
              const targetAlerta = maydayBanner.alerta_id;
              setMaydayBanner(null);
              if (targetAlerta && navigationRef.isReady()) {
                navigationRef.navigate('EscenaTactica', { alertaId: targetAlerta });
              }
            }}
          >
            <Text style={styles.maydayBannerBtnTxt}>IR A ESCENA</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setMaydayBanner(null)} style={{ padding: 6 }}>
            <Text style={{ color: '#fecaca', fontWeight: '800' }}>✕</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

export default function App() {
  const notificationListener = useRef();
  const responseListener = useRef();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();

  // Web custom alert and desktop layout states
  const [customAlert, setCustomAlert] = useState(null);
  const [globalError, setGlobalError] = useState(null);
  const isWeb = Platform.OS === 'web';
  const [useDesktopLayout, setUseDesktopLayout] = useState(
    isWeb && typeof window !== 'undefined' && window.innerWidth > 768
  );

  useEffect(() => {
    if (!isWeb) return;

    try {
      const style = document.createElement('style');
      style.innerHTML = `
        input::-ms-reveal, input::-ms-clear {
          display: none !important;
        }
        input::-webkit-credentials-auto-fill-button {
          visibility: hidden !important;
          display: none !important;
          pointer-events: none !important;
        }
        input:-webkit-autofill,
        input:-webkit-autofill:hover, 
        input:-webkit-autofill:focus, 
        input:-webkit-autofill:active {
          -webkit-box-shadow: 0 0 0 1000px #161a23 inset !important;
          -webkit-text-fill-color: #ffffff !important;
          transition: background-color 5000s ease-in-out 0s;
        }
      `;
      document.head.appendChild(style);
    } catch (e) {
      console.warn('Failed to inject global web styles:', e);
    }

    const handleError = (message, source, lineno, colno, error) => {
      setGlobalError({
        message: String(message),
        source: String(source),
        lineno,
        colno,
        stack: error ? String(error.stack) : 'No stack available'
      });
      return false;
    };
    const handleRejection = (event) => {
      setGlobalError({
        message: 'Unhandled Rejection: ' + String(event.reason),
        stack: event.reason && event.reason.stack ? String(event.reason.stack) : 'No stack available'
      });
    };
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('error', handleError);
      window.addEventListener('unhandledrejection', handleRejection);
    }
    return () => {
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('error', handleError);
        window.removeEventListener('unhandledrejection', handleRejection);
      }
    };
  }, []);

  useEffect(() => {
    if (!isWeb) return;
    const handleResize = () => {
      if (typeof window !== 'undefined') {
        setUseDesktopLayout(window.innerWidth > 768);
      }
    };
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', handleResize);
    }
    return () => {
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('resize', handleResize);
      }
    };
  }, []);

  useEffect(() => {
    if (isWeb) {
      global.showCustomAlert = (title, message, buttons) => {
        setCustomAlert({ title, message, buttons });
      };

      Alert.alert = (title, message, buttons) => {
        if (global.showCustomAlert) {
          global.showCustomAlert(title, message, buttons);
        } else {
          window.alert(`${title}\n\n${message}`);
        }
      };
    }
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') return;

    registerForPushNotifications();

    notificationListener.current = Notifications.addNotificationReceivedListener((notification) => {
      // Solo reproducir sirena si NO es una notificación silenciosa
      const isSilent = notification.request.content.data?.silent;
      if (!isSilent) {
        playSiren();
      }
    });

    responseListener.current = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data;
      const targetAlertaId = data?.alertaId ?? data?.alerta_id;
      if (targetAlertaId && navigationRef.isReady()) {
        navigationRef.navigate('Emergency', { alerta_id: targetAlertaId });
      }
    });

    return () => {
      if (notificationListener.current) {
        notificationListener.current.remove();
      }
      if (responseListener.current) {
        responseListener.current.remove();
      }
    };
  }, []);

  const renderCustomAlert = () => {
    if (!isWeb || !customAlert) return null;
    return (
      <View style={styles.webModalOverlay}>
        <View style={styles.modalContent}>
          <Text style={styles.modalTitle}>{customAlert.title}</Text>
          {customAlert.message ? (
            <Text style={styles.modalMessage}>{customAlert.message}</Text>
          ) : null}
          <View style={styles.modalActions}>
            {(!customAlert.buttons || customAlert.buttons.length === 0) ? (
              <TouchableOpacity
                style={[styles.modalButton, styles.confirmButton]}
                onPress={() => setCustomAlert(null)}
              >
                <Text style={styles.buttonText}>Aceptar</Text>
              </TouchableOpacity>
            ) : (
              customAlert.buttons.map((btn, idx) => {
                const isCancel = btn.style === 'cancel';
                const isDestructive = btn.style === 'destructive';
                return (
                  <TouchableOpacity
                    key={idx}
                    style={[
                      styles.modalButton,
                      isCancel ? styles.cancelButton : (isDestructive ? styles.destructiveButton : styles.confirmButton),
                    ]}
                    onPress={() => {
                      setCustomAlert(null);
                      if (btn.onPress) btn.onPress();
                    }}
                  >
                    <Text style={[styles.buttonText, isCancel && styles.cancelButtonText]}>
                      {btn.text}
                    </Text>
                  </TouchableOpacity>
                );
              })
            )}
          </View>
        </View>
      </View>
    );
  };

  if (globalError) {
    return (
      <View style={{ flex: 1, backgroundColor: '#1e1e24', padding: 24, justifyContent: 'center' }}>
        <Text style={{ color: '#ef4444', fontSize: 20, fontWeight: 'bold', marginBottom: 12 }}>Unhandled Runtime Error</Text>
        <Text style={{ color: '#fca5a5', fontSize: 14, fontWeight: '600', marginBottom: 8 }}>{globalError.message}</Text>
        {globalError.source ? <Text style={{ color: '#94a3b8', fontSize: 12 }}>Source: {globalError.source}:{globalError.lineno}:{globalError.colno}</Text> : null}
        <ScrollView style={{ marginTop: 16, backgroundColor: '#111216', padding: 12, borderRadius: 8 }}>
          <Text style={{ color: '#cbd5e1', fontSize: 11, fontFamily: 'monospace' }}>{globalError.stack}</Text>
        </ScrollView>
        <TouchableOpacity onPress={() => setGlobalError(null)} style={{ marginTop: 24, backgroundColor: '#ef4444', padding: 12, borderRadius: 8, alignItems: 'center' }}>
          <Text style={{ color: '#fff', fontWeight: 'bold' }}>Dismiss</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (useDesktopLayout) {
    const isWideDesktop = windowWidth >= 1280;
    const isUltraWide = windowWidth >= 1600;
    const desktopFrameStyle = {
      width: '99%',
      maxWidth: isUltraWide ? 1800 : (isWideDesktop ? 1580 : 1380),
      height: '99%',
      maxHeight: isUltraWide ? 1100 : 980,
      borderWidth: 4,
      borderRadius: 12,
    };

    return (
      <View style={styles.webOuterContainer}>
        <View style={[styles.webPhoneContainer, desktopFrameStyle]}>
          <SafeAreaProvider>
            <AuthProvider>
              <SyncProvider>
                <NotificationProvider>
                  <AppContent />
                  {renderCustomAlert()}
                </NotificationProvider>
              </SyncProvider>
            </AuthProvider>
          </SafeAreaProvider>
        </View>
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <SyncProvider>
          <NotificationProvider>
            <AppContent />
            {renderCustomAlert()}
          </NotificationProvider>
        </SyncProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}

async function registerForPushNotifications() {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('emergency', {
      name: 'Emergencias',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 1000, 500, 1000],
      sound: 'siren.mp3',
    });
  }
}

async function registrarTokenPush(user, authToken) {
  if (Platform.OS === 'web') return;
  try {
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus === 'granted') {
      const pushTokenString = (await Notifications.getExpoPushTokenAsync({
        projectId: 'ea3e82f6-533d-454d-8f71-1a7e2720dd3b',
      })).data;

      await fetch(`${API_BASE_URL}/notificaciones/registrar-token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`
        },
        body: JSON.stringify({
          usuario_id: user.id,
          token: pushTokenString,
          plataforma: Platform.OS
        })
      });
    }
  } catch (e) {
    console.warn('Error registrando token push:', e);
  }
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#0a0f12',
  },
  webOuterContainer: {
    flex: 1,
    backgroundColor: '#0a0b0d',
    justifyContent: 'center',
    alignItems: 'center',
    width: '100%',
    height: '100%',
    paddingHorizontal: 24,
    paddingVertical: 18,
  },
  webPhoneContainer: {
    width: '96%',
    maxWidth: 1320,
    height: '92%',
    maxHeight: 860,
    backgroundColor: '#16181d',
    borderRadius: 22,
    borderWidth: 8,
    borderColor: '#2d3139',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 18 },
    shadowOpacity: 0.5,
    shadowRadius: 24,
  },
  webModalOverlay: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10000,
    padding: 20,
  },
  modalContent: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#1b1d24',
    borderWidth: 1,
    borderColor: '#26282f',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
  },
  modalTitle: {
    color: '#f8fafc',
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 12,
    textAlign: 'center',
  },
  modalMessage: {
    color: '#94a3b8',
    fontSize: 13,
    marginBottom: 20,
    textAlign: 'center',
    lineHeight: 18,
  },
  modalActions: {
    flexDirection: 'row',
    width: '100%',
    gap: 12,
    justifyContent: 'center',
  },
  modalButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmButton: {
    backgroundColor: '#e11d48',
  },
  cancelButton: {
    backgroundColor: '#26282f',
    borderWidth: 1,
    borderColor: '#334155',
  },
  destructiveButton: {
    backgroundColor: '#dc2626',
  },
  buttonText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },
  cancelButtonText: {
    color: '#cbd5e1',
  },
  maydayFloatingBanner: {
    position: 'absolute',
    top: 44,
    left: 12,
    right: 12,
    backgroundColor: '#991b1b',
    borderWidth: 2,
    borderColor: '#f87171',
    borderRadius: 14,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    zIndex: 9999,
    elevation: 16,
  },
  maydayBannerTitle: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '900',
  },
  maydayBannerText: {
    color: '#fee2e2',
    fontSize: 12,
    marginTop: 2,
  },
  maydayBannerBtn: {
    backgroundColor: '#fff',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  maydayBannerBtnTxt: {
    color: '#991b1b',
    fontSize: 11,
    fontWeight: '900',
  },
});
