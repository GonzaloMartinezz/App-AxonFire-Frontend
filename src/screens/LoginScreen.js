import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  SafeAreaView,
  Modal,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useAuth } from '../context/AuthContext';
import { API_BASE_URL } from '../config/api';
import { styles } from '../styles/LoginScreenStyles';

const ESTADO_COLORS = {
  OPERATIVO: { color: '#34d399', bg: 'rgba(16, 185, 129, 0.15)', border: 'rgba(16, 185, 129, 0.35)', label: 'OPERATIVO' },
  APOYO_LIMITADO: { color: '#fbbf24', bg: 'rgba(245, 158, 11, 0.15)', border: 'rgba(245, 158, 11, 0.35)', label: 'LIMITADO' },
  FUERA_DE_SERVICIO: { color: '#f87171', bg: 'rgba(239, 68, 68, 0.15)', border: 'rgba(239, 68, 68, 0.35)', label: 'FUERA SERV.' },
};

export default function LoginScreen() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [selectedCuartelId, setSelectedCuartelId] = useState('AUTO');
  const [cuartelesLista, setCuartelesLista] = useState([]);
  const [loadingCuarteles, setLoadingCuarteles] = useState(false);
  const [cuartelModalVisible, setCuartelModalVisible] = useState(false);
  const [loginError, setLoginError] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const { login, cuarteles, refreshCuarteles } = useAuth();

  const cargarCuartelesPublicos = useCallback(async () => {
    setLoadingCuarteles(true);
    try {
      const list = await refreshCuarteles(null, null);
      if (Array.isArray(list) && list.length > 0) {
        setCuartelesLista(list);
      }
    } catch (_e) {
      // Mantiene cache previo si existiera
    } finally {
      setLoadingCuarteles(false);
    }
  }, [refreshCuarteles]);

  useEffect(() => {
    if (Array.isArray(cuarteles) && cuarteles.length > 0) {
      setCuartelesLista(cuarteles);
    }
  }, [cuarteles]);

  useEffect(() => {
    cargarCuartelesPublicos();
  }, []);

  const selectedCuartelObj = cuartelesLista.find((c) => c.id === selectedCuartelId);

  const selectedLabel =
    selectedCuartelId === 'AUTO'
      ? 'Automático (Mi cuartel asignado)'
      : selectedCuartelId === 'ALL'
        ? 'Vista Provincial (Todos los cuarteles)'
        : selectedCuartelObj
          ? `${selectedCuartelObj.codigo} · ${selectedCuartelObj.ciudad}`
          : selectedCuartelId;

  const selectedSublabel =
    selectedCuartelId === 'AUTO'
      ? 'Ingresa automáticamente según tu usuario'
      : selectedCuartelId === 'ALL'
        ? 'Solo autorizado para Comando Provincial (SUPERADMIN)'
        : selectedCuartelObj?.nombre || 'Cuartel seleccionado';

  const handleLogin = async () => {
    setLoginError(null);
    if (!username.trim() || !password) {
      const msg = 'Por favor completa usuario y contraseña.';
      setLoginError(msg);
      if (Platform.OS !== 'web') Alert.alert('Error', msg);
      return;
    }

    setIsLoading(true);

    try {
      const payload = {
        nombre_usuario: username.trim(),
        password,
        ...(selectedCuartelId !== 'AUTO' ? { cuartel_id: selectedCuartelId } : {}),
      };

      const response = await fetch(`${API_BASE_URL}/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || data.message || 'Error en el inicio de sesión');
      }

      const activeScope = data.selected_cuartel_id || (data.rol === 'SUPERADMIN' ? 'ALL' : data.cuartel_id);

      await login(
        {
          id: data.id,
          rol: data.rol,
          nombre_usuario: data.nombre_usuario || username.trim(),
          cuartel_id: data.cuartel_id,
          cuartel: data.cuartel || null,
          selected_cuartel_id: activeScope,
          selected_cuartel: data.selected_cuartel || null,
          bombero: data.bombero || null,
        },
        data.token,
        activeScope
      );

      if (Platform.OS !== 'web') {
        if (data.rol === 'SUPERADMIN') {
          const destino = data.selected_cuartel
            ? `${data.selected_cuartel.codigo} · ${data.selected_cuartel.nombre}`
            : 'Red Multi-Cuartel (Vista Provincial)';
          Alert.alert('Comando Provincial', `Acceso autorizado: ${destino}`);
        } else if (data.rol === 'ADMIN') {
          Alert.alert('Acceso Administrador', `Bienvenido a ${data.cuartel?.nombre || 'Axon Fire'}`);
        } else {
          Alert.alert('Acceso Autorizado', `Bienvenido a ${data.cuartel?.nombre || 'Axon Fire'}`);
        }
      }
    } catch (error) {
      const msg = error.message || 'Credenciales no reconocidas por el sistema.';
      setLoginError(msg);
      if (Platform.OS !== 'web') {
        Alert.alert('Error de Acceso', msg);
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar style="light" />

      <View style={[StyleSheet.absoluteFill, { backgroundColor: '#0a0f12' }]} />
      <View style={[styles.glow, styles.redGlow]} />
      <View style={[styles.glow, styles.blueGlow]} />

      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={{ flex: 1 }}
        >
          <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
            <View style={styles.header}>
              <View style={styles.logoContainer}>
                <View style={styles.logoBox}>
                  <MaterialCommunityIcons name="fire" size={32} color="#fff" />
                </View>
                <Text style={styles.logoText}>
                  <Text style={styles.logoAxon}>AXON </Text>
                  <Text style={styles.logoFire}>FIRE</Text>
                </Text>
              </View>
              <Text style={styles.versionText}>RED MULTI-CUARTEL PROVINCIAL</Text>
            </View>

            <View style={styles.card}>
              <View style={styles.inputGroup}>
                <View style={styles.labelRow}>
                  <Text style={styles.label}>USUARIO</Text>
                </View>
                <View style={styles.inputWrapper}>
                  <MaterialCommunityIcons name="account-outline" size={20} color="#90a4ae" style={styles.inputIcon} />
                  <TextInput
                    style={styles.input}
                    placeholder="nombre de usuario"
                    placeholderTextColor="#455a64"
                    autoCapitalize="none"
                    value={username}
                    onChangeText={(txt) => {
                      setUsername(txt);
                      if (loginError) setLoginError(null);
                    }}
                  />
                </View>
              </View>

              <View style={styles.inputGroup}>
                <View style={styles.labelRow}>
                  <Text style={styles.label}>CONTRASEÑA</Text>
                </View>
                <View style={styles.inputWrapper}>
                  <MaterialCommunityIcons name="lock-outline" size={20} color="#90a4ae" style={styles.inputIcon} />
                  <TextInput
                    style={styles.input}
                    placeholder="••••••••••••"
                    placeholderTextColor="#455a64"
                    secureTextEntry={!showPassword}
                    value={password}
                    onChangeText={(txt) => {
                      setPassword(txt);
                      if (loginError) setLoginError(null);
                    }}
                  />
                  <TouchableOpacity onPress={() => setShowPassword(!showPassword)}>
                    <MaterialCommunityIcons name={showPassword ? 'eye-off' : 'eye'} size={20} color="#90a4ae" />
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.inputGroup}>
                <View style={styles.labelRow}>
                  <Text style={styles.label}>CUARTEL DE ACCESO</Text>
                  <TouchableOpacity onPress={cargarCuartelesPublicos} disabled={loadingCuarteles}>
                    <Text style={styles.forgotText}>
                      {loadingCuarteles ? 'CARGANDO...' : `${cuartelesLista.length} CUARTELES`}
                    </Text>
                  </TouchableOpacity>
                </View>
                <TouchableOpacity
                  style={styles.selectorWrapper}
                  onPress={() => {
                    if (cuartelesLista.length === 0) cargarCuartelesPublicos();
                    setCuartelModalVisible(true);
                  }}
                  activeOpacity={0.8}
                >
                  <MaterialCommunityIcons name="office-building-marker" size={20} color="#38bdf8" style={styles.inputIcon} />
                  <View style={styles.selectorTextCol}>
                    <Text style={styles.selectorTitle} numberOfLines={1}>
                      {selectedLabel}
                    </Text>
                    <Text style={styles.selectorSub} numberOfLines={1}>
                      {selectedSublabel}
                    </Text>
                  </View>
                  <MaterialCommunityIcons name="chevron-down" size={20} color="#94a3b8" />
                </TouchableOpacity>
              </View>

              {loginError ? (
                <View style={styles.errorBanner}>
                  <MaterialCommunityIcons name="shield-alert-outline" size={18} color="#fca5a5" />
                  <Text style={styles.errorBannerText}>{loginError}</Text>
                </View>
              ) : null}

              <TouchableOpacity
                style={styles.primaryButton}
                onPress={handleLogin}
                disabled={isLoading}
              >
                <LinearGradient
                  colors={['#dc2626', '#991b1b']}
                  style={styles.buttonGradient}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                >
                  {isLoading ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <>
                      <Text style={styles.buttonText}>INICIAR SESIÓN</Text>
                      <MaterialCommunityIcons name="arrow-right" size={20} color="#fff" />
                    </>
                  )}
                </LinearGradient>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>

      <Modal
        visible={cuartelModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setCuartelModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <MaterialCommunityIcons name="office-building-marker" size={20} color="#38bdf8" />
                <Text style={styles.modalTitle}>SELECCIONAR CUARTEL</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <TouchableOpacity onPress={cargarCuartelesPublicos} disabled={loadingCuarteles}>
                  {loadingCuarteles ? (
                    <ActivityIndicator size="small" color="#38bdf8" />
                  ) : (
                    <MaterialCommunityIcons name="refresh" size={20} color="#94a3b8" />
                  )}
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setCuartelModalVisible(false)}>
                  <MaterialCommunityIcons name="close" size={22} color="#94a3b8" />
                </TouchableOpacity>
              </View>
            </View>

            <ScrollView style={{ maxHeight: 420 }} showsVerticalScrollIndicator={false}>
              <TouchableOpacity
                style={[styles.modalOption, selectedCuartelId === 'AUTO' && styles.modalOptionSelected]}
                onPress={() => {
                  setSelectedCuartelId('AUTO');
                  setLoginError(null);
                  setCuartelModalVisible(false);
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalOptionTitle}>AUTOMÁTICO (MI CUARTEL ASIGNADO)</Text>
                  <Text style={styles.modalOptionSub}>
                    Accedé directamente al cuartel asignado a tu cuenta (o Vista Provincial si sos SUPERADMIN).
                  </Text>
                </View>
                {selectedCuartelId === 'AUTO' && (
                  <MaterialCommunityIcons name="check-circle" size={20} color="#38bdf8" />
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.modalOption, selectedCuartelId === 'ALL' && styles.modalOptionSelected]}
                onPress={() => {
                  setSelectedCuartelId('ALL');
                  setLoginError(null);
                  setCuartelModalVisible(false);
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.modalOptionTitle, { color: '#38bdf8' }]}>
                    VISTA PROVINCIAL (TODOS LOS CUARTELES)
                  </Text>
                  <Text style={styles.modalOptionSub}>
                    Supervisión global multi-cuartel (exclusivo rol SUPERADMIN / Comando Provincial).
                  </Text>
                </View>
                {selectedCuartelId === 'ALL' && (
                  <MaterialCommunityIcons name="check-circle" size={20} color="#38bdf8" />
                )}
              </TouchableOpacity>

              {cuartelesLista.map((c) => {
                const isSelected = selectedCuartelId === c.id;
                const est = ESTADO_COLORS[c.estado_operativo] || ESTADO_COLORS.OPERATIVO;
                return (
                  <TouchableOpacity
                    key={c.id}
                    style={[styles.modalOption, isSelected && styles.modalOptionSelected]}
                    onPress={() => {
                      setSelectedCuartelId(c.id);
                      setLoginError(null);
                      setCuartelModalVisible(false);
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <Text style={styles.modalOptionTitle}>
                          {c.codigo} · {c.ciudad}
                        </Text>
                        <View style={[styles.statusChip, { backgroundColor: est.bg, borderColor: est.border }]}>
                          <Text style={[styles.statusChipText, { color: est.color }]}>{est.label}</Text>
                        </View>
                      </View>
                      <Text style={styles.modalOptionSub} numberOfLines={2}>
                        {c.nombre}
                      </Text>
                    </View>
                    {isSelected && (
                      <MaterialCommunityIcons name="check-circle" size={20} color="#38bdf8" />
                    )}
                  </TouchableOpacity>
                );
              })}

              {cuartelesLista.length === 0 && !loadingCuarteles && (
                <Text style={{ color: '#94a3b8', fontSize: 12, textAlign: 'center', paddingVertical: 14 }}>
                  No se pudieron listar los cuarteles del servidor. Podés ingresar en modo Automático.
                </Text>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}
