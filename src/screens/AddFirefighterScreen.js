import React, { useState, useCallback, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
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
  FlatList,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { API_BASE_URL } from '../config/api';
import TacticalHeaderBar from '../components/TacticalHeaderBar';
import { styles } from '../styles/AddFirefighterScreenStyles';
import {
  DEFAULT_RANGOS,
  getRangoColor,
  loadPersonnel,
  loadRangos,
} from '../utils/personnelHelpers';

const InputField = ({
  label,
  placeholder,
  value,
  onChangeText,
  keyboardType = 'default',
  secureTextEntry,
  autoCapitalize = 'words',
}) => (
  <View style={styles.inputGroup}>
    <Text style={styles.label}>{label}</Text>
    <View style={styles.inputWrapper}>
      <TextInput
        style={styles.input}
        placeholder={placeholder}
        placeholderTextColor="#52525b"
        value={value}
        onChangeText={onChangeText}
        keyboardType={keyboardType}
        autoCapitalize={autoCapitalize}
        secureTextEntry={secureTextEntry}
      />
    </View>
  </View>
);

const DropdownField = ({ label, value, onSelect }) => (
  <View style={styles.inputGroup}>
    <Text style={styles.label}>{label}</Text>
    <TouchableOpacity style={styles.dropdownWrapper} onPress={() => onSelect()}>
      <Text style={value ? styles.dropdownValue : styles.dropdownPlaceholder}>
        {value || 'SELECCIONAR RANGO'}
      </Text>
      <MaterialCommunityIcons name="chevron-down" size={20} color="#a1a1aa" />
    </TouchableOpacity>
  </View>
);

export default function AddFirefighterScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { token, logout, isSuperAdmin, user, activeCuartelId, cuarteles, getAuthHeaders } = useAuth();
  const cuartelesActivos = (cuarteles || []).filter((c) => c.activo !== false);
  const resolvedDefaultCuartelId =
    activeCuartelId && activeCuartelId !== 'ALL'
      ? activeCuartelId
      : user?.cuartel_id || cuartelesActivos[0]?.id || 'cuartel_yb';

  const [formData, setFormData] = useState({
    nombre_usuario: '',
    password: '',
    rol: 'USER',
    cuartel_id: resolvedDefaultCuartelId,
    bombero: {
      nombre: '',
      apellido: '',
      rango: '',
    },
  });
  const [rangosDisponibles, setRangosDisponibles] = useState(DEFAULT_RANGOS);
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [showRangoPicker, setShowRangoPicker] = useState(false);
  const [showCuartelPicker, setShowCuartelPicker] = useState(false);
  const [firefighters, setFirefighters] = useState([]);
  const [isFetchingList, setIsFetchingList] = useState(true);
  const [fetchError, setFetchError] = useState(null);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    if (activeCuartelId && activeCuartelId !== 'ALL') {
      setFormData((prev) => ({ ...prev, cuartel_id: activeCuartelId }));
    } else if (!formData.cuartel_id && cuartelesActivos[0]?.id) {
      setFormData((prev) => ({ ...prev, cuartel_id: cuartelesActivos[0].id }));
    }
  }, [activeCuartelId, cuartelesActivos.length]);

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

  const fetchFirefighters = useCallback(async () => {
    setIsFetchingList(true);
    setFetchError(null);
    try {
      const authHeaders = getAuthHeaders();
      const [data, rangos] = await Promise.all([
        loadPersonnel(token, authHeaders),
        loadRangos(token, authHeaders),
      ]);
      setFirefighters(data);
      setRangosDisponibles(rangos);
    } catch (error) {
      setFetchError(error.message);
    } finally {
      setIsFetchingList(false);
    }
  }, [token, activeCuartelId, getAuthHeaders]);

  useFocusEffect(
    useCallback(() => {
      fetchFirefighters();
    }, [fetchFirefighters])
  );

  const updateForm = (key, value) => {
    if (key in formData.bombero) {
      setFormData((prev) => ({ ...prev, bombero: { ...prev.bombero, [key]: value } }));
    } else {
      setFormData((prev) => ({ ...prev, [key]: value }));
    }
  };

  const notifyFeedback = (type, message) => {
    setFeedback({ type, message });
    if (Platform.OS !== 'web') {
      Alert.alert(type === 'success' ? 'Éxito' : 'Error', message);
    }
  };

  const submitFirefighterData = async () => {
    const { nombre_usuario, password, rol, cuartel_id, bombero } = formData;
    const trimmedUser = nombre_usuario.trim();
    const trimmedNombre = bombero.nombre.trim();
    const trimmedApellido = bombero.apellido.trim();
    const targetCuartelId =
      cuartel_id ||
      (activeCuartelId && activeCuartelId !== 'ALL' ? activeCuartelId : user?.cuartel_id) ||
      cuartelesActivos[0]?.id;

    if (!trimmedUser || !password || !trimmedNombre || !trimmedApellido || !bombero.rango) {
      notifyFeedback('error', 'Por favor completa todos los campos operativos.');
      return;
    }
    if (isSuperAdmin && !targetCuartelId) {
      notifyFeedback('error', 'Seleccioná el cuartel asignado.');
      return;
    }

    setFeedback(null);
    setIsLoading(true);

    try {
      let savedInBackend = false;

      try {
        const response = await fetch(`${API_BASE_URL}/usuarios/crear`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders(),
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            nombre_usuario: trimmedUser,
            password,
            rol: rol || 'USER',
            ...(isSuperAdmin && targetCuartelId ? { cuartel_id: targetCuartelId } : {}),
            bombero: {
              nombre: trimmedNombre,
              apellido: trimmedApellido,
              rango: bombero.rango,
            },
          }),
        });

        const resData = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(resData.error || resData.message || 'No se pudo registrar el personal.');
        }
        savedInBackend = true;
      } catch (err) {
        const isNetworkError =
          err instanceof TypeError ||
          String(err?.message || '').includes('Network') ||
          String(err?.message || '').includes('Failed to fetch');

        if (!isNetworkError) {
          throw err;
        }

        // Offline-only fallback when backend is unreachable
        const localStr = await AsyncStorage.getItem('local_firefighters');
        const localList = localStr ? JSON.parse(localStr) : [];
        const selectedRankObj = rangosDisponibles.find((r) => r.id === bombero.rango);

        const newFirefighter = {
          id: `local_b_${Date.now()}`,
          nombre: trimmedNombre.toUpperCase(),
          apellido: trimmedApellido.toUpperCase(),
          usuarioId: {
            nombre_usuario: trimmedUser,
            rol: rol || 'USER',
            cuartel_id: targetCuartelId || user?.cuartel_id,
          },
          rangoBombero: {
            nombre_rol: selectedRankObj?.nombre_rol || bombero.rango,
          },
        };

        localList.push(newFirefighter);
        await AsyncStorage.setItem('local_firefighters', JSON.stringify(localList));
      }

      notifyFeedback(
        'success',
        savedInBackend
          ? 'Personal registrado correctamente.'
          : 'Guardado localmente (sin conexión al servidor).'
      );
      setFormData({
        nombre_usuario: '',
        password: '',
        rol: 'USER',
        cuartel_id: resolvedDefaultCuartelId,
        bombero: { nombre: '', apellido: '', rango: '' },
      });
      setShowCuartelPicker(false);
      await fetchFirefighters();
    } catch (error) {
      notifyFeedback('error', error.message || 'No se pudo registrar el personal.');
    } finally {
      setIsLoading(false);
    }
  };

  const renderFirefighterItem = ({ item }) => {
    const personCuartelCodigo =
      item.usuarioId?.cuartel?.codigo ||
      cuarteles.find((c) => c.id === (item.usuarioId?.cuartel_id || item.cuartel_id))?.codigo;
    return (
      <View style={styles.firefighterCard}>
        <View style={[styles.cardLeftBorder, { backgroundColor: getRangoColor(item.rangoBombero?.nombre_rol) }]} />
        <View style={styles.avatarPlaceholder}>
          <MaterialCommunityIcons name="account" size={24} color="#94a3b8" />
        </View>
        <View style={styles.firefighterDetails}>
          <View style={styles.nameRow}>
            <Text style={styles.firefighterName}>
              {item.nombre} {item.apellido}
            </Text>
          </View>
          <View style={styles.infoRow}>
            <View style={[styles.rankBadge, { backgroundColor: getRangoColor(item.rangoBombero?.nombre_rol) + '30' }]}>
              <Text style={[styles.rankText, { color: getRangoColor(item.rangoBombero?.nombre_rol) }]}>
                {item.rangoBombero?.nombre_rol || 'SIN RANGO'}
              </Text>
            </View>
            {personCuartelCodigo ? (
              <View style={[styles.rankBadge, { backgroundColor: 'rgba(56, 189, 248, 0.16)' }]}>
                <Text style={[styles.rankText, { color: '#38bdf8' }]}>{personCuartelCodigo}</Text>
              </View>
            ) : null}
            {item.usuarioId?.nombre_usuario ? (
              <Text style={styles.usernameText}>@{item.usuarioId.nombre_usuario}</Text>
            ) : null}
          </View>
        </View>
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar style="light" backgroundColor="#1a1c23" />

      <View style={[styles.topBar, { paddingTop: insets.top + (Platform.OS === 'android' ? 20 : 10) }]}>
        <View style={styles.topBarLeft}>
          <TouchableOpacity onPress={() => navigation?.goBack()} style={styles.topBarBackBtn}>
            <MaterialCommunityIcons name="arrow-left" size={20} color="#fff" />
          </TouchableOpacity>
          <Text style={styles.topBarTitle}>INDUCCIÓN DE PERSONAL</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <TouchableOpacity onPress={fetchFirefighters} activeOpacity={0.7}>
            <MaterialCommunityIcons name="refresh" size={24} color="#94a3b8" />
          </TouchableOpacity>
          <TouchableOpacity onPress={handleLogout} activeOpacity={0.7}>
            <MaterialCommunityIcons name="logout" size={20} color="#e11d48" />
          </TouchableOpacity>
        </View>
      </View>

      <TacticalHeaderBar onPressCuarteles={() => navigation?.navigate?.('CuartelesRed')} />

      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={{ flex: 1 }}
        >
          <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
            <View style={styles.headerTitleBox}>
              <View style={styles.redBorder} />
              <View>
                <Text style={styles.mainTitle}>ALTA DE BOMBERO</Text>
                <Text style={styles.subtitle}>DEPARTAMENTO DE SERVICIOS DE EMERGENCIA</Text>
              </View>
            </View>

            <View style={styles.formContainer}>
              <InputField
                label="NOMBRE DE USUARIO"
                placeholder="IDENTIFICADOR ÚNICO"
                value={formData.nombre_usuario}
                onChangeText={(text) => updateForm('nombre_usuario', text)}
                autoCapitalize="none"
              />

              <View style={styles.passwordField}>
                <Text style={styles.label}>CONTRASEÑA</Text>
                <View style={styles.inputWrapper}>
                  <TextInput
                    style={styles.input}
                    placeholder="••••••••••••"
                    placeholderTextColor="#52525b"
                    value={formData.password}
                    onChangeText={(text) => updateForm('password', text)}
                    autoCapitalize="none"
                    secureTextEntry={!showPassword}
                  />
                  <TouchableOpacity onPress={() => setShowPassword(!showPassword)}>
                    <MaterialCommunityIcons name={showPassword ? 'eye-off' : 'eye'} size={20} color="#a1a1aa" />
                  </TouchableOpacity>
                </View>
              </View>

              <InputField
                label="NOMBRE"
                placeholder="NOMBRE DEL BOMBERO"
                value={formData.bombero.nombre}
                onChangeText={(text) => updateForm('nombre', text)}
              />

              <InputField
                label="APELLIDO"
                placeholder="APELLIDO DEL BOMBERO"
                value={formData.bombero.apellido}
                onChangeText={(text) => updateForm('apellido', text)}
              />

              <DropdownField
                label="RANGO / JERARQUÍA"
                value={rangosDisponibles.find((r) => r.id === formData.bombero.rango)?.nombre_rol || ''}
                onSelect={() => setShowRangoPicker(!showRangoPicker)}
              />

              {showRangoPicker && (
                <View style={styles.pickerContainer}>
                  {rangosDisponibles.map((rangoObj) => (
                    <TouchableOpacity
                      key={rangoObj.id}
                      style={styles.pickerOption}
                      onPress={() => {
                        updateForm('rango', rangoObj.id);
                        setShowRangoPicker(false);
                      }}
                    >
                      <Text style={styles.pickerOptionText}>{rangoObj.nombre_rol}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              {isSuperAdmin && (
                <>
                  <DropdownField
                    label="CUARTEL ASIGNADO"
                    value={(() => {
                      const c = cuartelesActivos.find((item) => item.id === formData.cuartel_id);
                      return c ? `${c.codigo} · ${c.ciudad}` : '';
                    })()}
                    onSelect={() => setShowCuartelPicker(!showCuartelPicker)}
                  />

                  {showCuartelPicker && (
                    <View style={styles.pickerContainer}>
                      {cuartelesActivos.map((c) => (
                        <TouchableOpacity
                          key={c.id}
                          style={styles.pickerOption}
                          onPress={() => {
                            updateForm('cuartel_id', c.id);
                            setShowCuartelPicker(false);
                          }}
                        >
                          <Text style={styles.pickerOptionText}>
                            {c.codigo} — {c.ciudad} ({c.nombre})
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}
                </>
              )}

              <Text style={styles.label}>ROL EN EL SISTEMA</Text>
              <View style={styles.rolRow}>
                {(isSuperAdmin
                  ? [
                      { id: 'USER', label: 'BOMBERO' },
                      { id: 'ADMIN', label: 'ADMIN' },
                      { id: 'SUPERADMIN', label: 'SUPERADMIN' },
                    ]
                  : [
                      { id: 'USER', label: 'BOMBERO' },
                      { id: 'ADMIN', label: 'ADMINISTRADOR' },
                    ]
                ).map((rolItem) => {
                  const selected = formData.rol === rolItem.id;
                  return (
                    <TouchableOpacity
                      key={rolItem.id}
                      style={[styles.rolChip, selected && styles.rolChipSelected]}
                      onPress={() => updateForm('rol', rolItem.id)}
                    >
                      <Text style={[styles.rolChipText, selected && styles.rolChipTextSelected]}>
                        {rolItem.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {feedback && (
                <View
                  style={[
                    styles.feedbackBanner,
                    feedback.type === 'success'
                      ? styles.feedbackBannerSuccess
                      : styles.feedbackBannerError,
                  ]}
                >
                  <MaterialCommunityIcons
                    name={feedback.type === 'success' ? 'check-circle' : 'alert-circle'}
                    size={16}
                    color={feedback.type === 'success' ? '#34d399' : '#fca5a5'}
                  />
                  <Text style={styles.feedbackText}>{feedback.message}</Text>
                </View>
              )}

              <TouchableOpacity
                style={styles.primaryButton}
                onPress={submitFirefighterData}
                disabled={isLoading}
              >
                {isLoading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <>
                    <MaterialCommunityIcons name="account-plus" size={20} color="#fff" />
                    <Text style={styles.buttonText}>REGISTRAR PERSONAL</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>

            <View style={styles.listSection}>
              <View style={styles.listHeader}>
                <Text style={styles.listTitle}>PERSONAL REGISTRADO</Text>
                <Text style={styles.listCount}>{firefighters.length} bomberos</Text>
              </View>

              {isFetchingList ? (
                <View style={styles.centerContent}>
                  <ActivityIndicator color="#dc2626" size="large" />
                  <Text style={styles.loadingText}>Cargando listado...</Text>
                </View>
              ) : fetchError ? (
                <View style={styles.centerContent}>
                  <MaterialCommunityIcons name="alert-circle" size={48} color="#ef4444" />
                  <Text style={styles.errorText}>{fetchError}</Text>
                  <TouchableOpacity style={styles.retryButton} onPress={fetchFirefighters}>
                    <Text style={styles.retryButtonText}>REINTENTAR</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <FlatList
                  data={firefighters}
                  renderItem={renderFirefighterItem}
                  keyExtractor={(item) => String(item.id)}
                  scrollEnabled={false}
                  ListEmptyComponent={
                    <View style={styles.emptyContainer}>
                      <MaterialCommunityIcons name="account-off" size={48} color="#64748b" />
                      <Text style={styles.emptyText}>No hay bomberos registrados</Text>
                    </View>
                  }
                />
              )}
            </View>

            <View style={{ height: 100 }} />
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}
