import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Platform,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  Modal,
  KeyboardAvoidingView,
  Animated,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { API_BASE_URL } from '../config/api';
import TacticalHeaderBar from '../components/TacticalHeaderBar';
import { styles } from '../styles/AdminPersonnelScreenStyles';
import {
  DEFAULT_RANGOS,
  getRangoColor,
  loadPersonnel,
  loadRangos,
  removeLocalFirefighterMatch,
} from '../utils/personnelHelpers';

const ITEMS_PER_PAGE = 5;

function Toast({ visible, message, type, onHide }) {
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(-24)).current;

  useEffect(() => {
    if (!visible) return undefined;
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 220, useNativeDriver: true }),
      Animated.timing(translateY, { toValue: 0, duration: 220, useNativeDriver: true }),
    ]).start();

    const timer = setTimeout(() => {
      Animated.parallel([
        Animated.timing(fadeAnim, { toValue: 0, duration: 220, useNativeDriver: true }),
        Animated.timing(translateY, { toValue: -24, duration: 220, useNativeDriver: true }),
      ]).start(() => onHide?.());
    }, 3200);

    return () => clearTimeout(timer);
  }, [visible, message, type]);

  if (!visible) return null;

  const isError = type === 'error';
  return (
    <Animated.View
      style={[
        toastStyles.container,
        {
          backgroundColor: isError ? 'rgba(220, 38, 38, 0.96)' : 'rgba(16, 185, 129, 0.96)',
          opacity: fadeAnim,
          transform: [{ translateY }],
        },
      ]}
    >
      <MaterialCommunityIcons
        name={isError ? 'alert-circle' : 'check-circle'}
        size={20}
        color="#fff"
      />
      <Text style={toastStyles.text}>{message}</Text>
    </Animated.View>
  );
}

const toastStyles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 56 : 36,
    left: 20,
    right: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderRadius: 8,
    zIndex: 9999,
    ...Platform.select({
      ios: { shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 8 },
      android: { elevation: 12 },
      web: { boxShadow: '0px 4px 16px rgba(0, 0, 0, 0.45)' },
    }),
  },
  text: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
    lineHeight: 18,
  },
});

export default function AdminPersonnelScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const {
    token,
    user,
    logout,
    isSuperAdmin,
    activeCuartelId,
    cuarteles,
    getAuthHeaders,
  } = useAuth();
  const cuartelesActivos = (cuarteles || []).filter((c) => c.activo !== false);

  const [personnel, setPersonnel] = useState([]);
  const [rangosCatalog, setRangosCatalog] = useState(DEFAULT_RANGOS);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Filter dropdown & pagination
  const [selectedRango, setSelectedRango] = useState('TODOS LOS RANGOS');
  const [rangoDropdownOpen, setRangoDropdownOpen] = useState(false);
  const [rangoOptions, setRangoOptions] = useState(['TODOS LOS RANGOS']);
  const [currentPage, setCurrentPage] = useState(1);

  // Toast
  const [toast, setToast] = useState({ visible: false, message: '', type: 'success' });

  // Toggle active/inactive confirmation modal
  const [togglingId, setTogglingId] = useState(null);
  const [toggleModalVisible, setToggleModalVisible] = useState(false);
  const [toggleTarget, setToggleTarget] = useState(null);

  // Edit modal state
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [editingPerson, setEditingPerson] = useState(null);
  const [editRango, setEditRango] = useState('');
  const [editRol, setEditRol] = useState('USER');
  const [editCuartelId, setEditCuartelId] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editConfirmPassword, setEditConfirmPassword] = useState('');
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [showEditConfirmPassword, setShowEditConfirmPassword] = useState(false);
  const [editError, setEditError] = useState(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Delete modal state
  const [deleteModalVisible, setDeleteModalVisible] = useState(false);
  const [deletingPerson, setDeletingPerson] = useState(null);
  const [deleteError, setDeleteError] = useState(null);
  const [deleteSuggestDeactivate, setDeleteSuggestDeactivate] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Logout confirmation modal
  const [logoutModalVisible, setLogoutModalVisible] = useState(false);

  const showToast = useCallback((message, type = 'success') => {
    setToast({ visible: true, message, type });
  }, []);

  const hideToast = useCallback(() => {
    setToast((prev) => ({ ...prev, visible: false }));
  }, []);

  const fetchPersonnel = useCallback(async (isManualRefresh = false) => {
    try {
      if (isManualRefresh) setRefreshing(true);
      setError(null);
      const authHeaders = getAuthHeaders();
      const [data, rangosData] = await Promise.all([
        loadPersonnel(token, authHeaders),
        loadRangos(token, authHeaders),
      ]);
      setPersonnel(data);
      setRangosCatalog(rangosData);
    } catch (err) {
      setError(err.message || 'No se pudo cargar el personal');
    } finally {
      setIsLoading(false);
      setRefreshing(false);
    }
  }, [token, activeCuartelId, getAuthHeaders]);

  // Refresh automatically on initial mount and whenever returning from AddFirefighterScreen
  useFocusEffect(
    useCallback(() => {
      fetchPersonnel();
    }, [fetchPersonnel])
  );

  useEffect(() => {
    const rankNamesFromCatalog = rangosCatalog.map((r) => r.nombre_rol?.toUpperCase()).filter(Boolean);
    const rankNamesFromPersonnel = personnel.map((p) => p.rangoBombero?.nombre_rol?.toUpperCase()).filter(Boolean);
    const uniqueRanks = [...new Set([...rankNamesFromPersonnel, ...rankNamesFromCatalog])];
    setRangoOptions(['TODOS LOS RANGOS', ...uniqueRanks]);
  }, [personnel, rangosCatalog]);

  const onRefresh = () => {
    fetchPersonnel(true);
  };

  const resolvePersonRangoId = (person) => {
    if (person?.rango) return person.rango;
    if (person?.rangoBombero?.id) return person.rangoBombero.id;
    const roleName = person?.rangoBombero?.nombre_rol?.toUpperCase();
    const match = rangosCatalog.find((r) => r.nombre_rol?.toUpperCase() === roleName);
    return match?.id || '';
  };


  // ── Toggle active/inactive ──────────────────────────────────────────────────
  const openToggleModal = (person) => {
    const usuarioId = person.usuarioId?.id || person.usuario_id;
    if (!usuarioId) {
      showToast('No se pudo identificar al usuario en el servidor.', 'error');
      return;
    }
    if (String(usuarioId) === String(user?.id)) {
      showToast('No podés desactivar tu propio usuario activo.', 'error');
      return;
    }
    if ((person.usuarioId?.rol === 'ADMIN' || person.usuarioId?.rol === 'SUPERADMIN') && person.usuarioId?.activo !== false) {
      showToast('No se puede desactivar a un administrador. Cambiá primero su rol si necesitás desactivarlo.', 'error');
      return;
    }
    setToggleTarget(person);
    setToggleModalVisible(true);
  };

  const executeToggleStatus = async (person) => {
    const usuarioId = person?.usuarioId?.id || person?.usuario_id;
    if (!usuarioId) return;

    setTogglingId(person.id);
    try {
      const res = await fetch(`${API_BASE_URL}/usuarios/${usuarioId}/toggle-activo`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || data.message || 'Error al actualizar estado');
      setToggleModalVisible(false);
      setToggleTarget(null);
      showToast(data.msj || 'Estado actualizado correctamente.');
      await fetchPersonnel();
    } catch (err) {
      setToggleModalVisible(false);
      setToggleTarget(null);
      showToast(err.message || 'No se pudo actualizar el estado.', 'error');
    } finally {
      setTogglingId(null);
    }
  };

  // ── Edit user modal ─────────────────────────────────────────────────────────
  const openEditModal = (person) => {
    const usuarioId = person.usuarioId?.id || person.usuario_id;
    if (!usuarioId) {
      showToast('Este registro local no tiene usuario asociado en el servidor.', 'error');
      return;
    }
    setEditingPerson(person);
    setEditRango(resolvePersonRangoId(person));
    setEditRol(person.usuarioId?.rol || 'USER');
    setEditCuartelId(
      person.usuarioId?.cuartel?.id ||
      person.usuarioId?.cuartel_id ||
      person.cuartel_id ||
      (activeCuartelId && activeCuartelId !== 'ALL' ? activeCuartelId : user?.cuartel_id) ||
      cuartelesActivos[0]?.id ||
      ''
    );
    setEditPassword('');
    setEditConfirmPassword('');
    setShowEditPassword(false);
    setShowEditConfirmPassword(false);
    setEditError(null);
    setEditModalVisible(true);
  };

  const closeEditModal = () => {
    if (isSavingEdit) return;
    setEditModalVisible(false);
    setEditingPerson(null);
    setEditError(null);
  };

  const handleSaveEdit = async () => {
    if (!editingPerson) return;
    const usuarioId = editingPerson.usuarioId?.id || editingPerson.usuario_id;
    if (!usuarioId) {
      setEditError('No se pudo identificar el usuario.');
      return;
    }

    if (editPassword.length > 0) {
      if (editPassword.length < 6) {
        setEditError('La nueva contraseña debe tener al menos 6 caracteres.');
        return;
      }
      if (editPassword !== editConfirmPassword) {
        setEditError('Las contraseñas no coinciden.');
        return;
      }
    }

    const currentRangoId = resolvePersonRangoId(editingPerson);
    const currentRol = editingPerson.usuarioId?.rol || 'USER';
    const currentCuartelId =
      editingPerson.usuarioId?.cuartel?.id ||
      editingPerson.usuarioId?.cuartel_id ||
      editingPerson.cuartel_id ||
      '';
    const rangoChanged = Boolean(editRango) && editRango !== currentRangoId;
    const rolChanged = editRol !== currentRol;
    const cuartelChanged = Boolean(isSuperAdmin && editCuartelId && editCuartelId !== currentCuartelId);
    const passwordChanged = editPassword.length > 0;

    if (!rangoChanged && !rolChanged && !cuartelChanged && !passwordChanged) {
      setEditError('Realizá al menos un cambio en rango, rol, cuartel o contraseña.');
      return;
    }

    setEditError(null);
    setIsSavingEdit(true);

    try {
      const body = {};
      if (rangoChanged) body.rango = editRango;
      if (rolChanged) body.rol = editRol;
      if (cuartelChanged) body.cuartel_id = editCuartelId;
      if (passwordChanged) body.password = editPassword;

      const res = await fetch(`${API_BASE_URL}/usuarios/${usuarioId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });

      const rawText = await res.text().catch(() => '');
      let data = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        data = {};
      }
      if (!res.ok) {
        if (res.status === 404 && !data.error && !data.message) {
          throw new Error('El servidor respondió 404 (ruta de edición no disponible). Reiniciá el backend.');
        }
        throw new Error(data.error || data.message || `No se pudieron guardar los cambios (HTTP ${res.status}).`);
      }

      await removeLocalFirefighterMatch(editingPerson);
      setEditModalVisible(false);
      setEditingPerson(null);
      showToast(data.msj || 'Usuario actualizado correctamente.');
      await fetchPersonnel();
    } catch (err) {
      setEditError(err.message || 'Error al actualizar el usuario.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  // ── Delete user modal ───────────────────────────────────────────────────────
  const openDeleteModal = (person) => {
    const usuarioId = person.usuarioId?.id || person.usuario_id;
    if (usuarioId && String(usuarioId) === String(user?.id)) {
      showToast('No podés eliminar tu propio usuario activo.', 'error');
      return;
    }
    setDeletingPerson(person);
    setDeleteError(null);
    setDeleteSuggestDeactivate(false);
    setDeleteModalVisible(true);
  };

  const closeDeleteModal = () => {
    if (isDeleting) return;
    setDeleteModalVisible(false);
    setDeletingPerson(null);
    setDeleteError(null);
    setDeleteSuggestDeactivate(false);
  };

  const handleDeleteUser = async () => {
    if (!deletingPerson) return;
    const usuarioId = deletingPerson.usuarioId?.id || deletingPerson.usuario_id;

    setDeleteError(null);
    setDeleteSuggestDeactivate(false);
    setIsDeleting(true);

    try {
      if (usuarioId) {
        const res = await fetch(`${API_BASE_URL}/usuarios/${usuarioId}`, {
          method: 'DELETE',
          headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders(),
            Authorization: `Bearer ${token}`,
          },
        });
        const rawText = await res.text().catch(() => '');
        let data = {};
        try {
          data = rawText ? JSON.parse(rawText) : {};
        } catch {
          data = {};
        }
        if (!res.ok) {
          if (
            res.status === 409 &&
            deletingPerson.usuarioId?.activo !== false &&
            deletingPerson.usuarioId?.rol !== 'ADMIN' &&
            deletingPerson.usuarioId?.rol !== 'SUPERADMIN'
          ) {
            setDeleteSuggestDeactivate(true);
          }
          if (res.status === 404 && !data.error && !data.message) {
            throw new Error('El servidor respondió 404 (ruta de borrado no disponible). Reiniciá el backend.');
          }
          throw new Error(data.error || data.message || `No se pudo eliminar el usuario (HTTP ${res.status}).`);
        }
      }

      await removeLocalFirefighterMatch(deletingPerson);
      setDeleteModalVisible(false);
      setDeletingPerson(null);
      showToast('Usuario eliminado correctamente.');
      await fetchPersonnel();
    } catch (err) {
      setDeleteError(err.message || 'No se pudo eliminar el usuario.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleDeactivateFromDelete = async () => {
    if (!deletingPerson) return;
    const person = deletingPerson;
    setDeleteModalVisible(false);
    setDeletingPerson(null);
    setDeleteError(null);
    setDeleteSuggestDeactivate(false);
    await executeToggleStatus(person);
  };

  // ── Filtering and Pagination ────────────────────────────────────────────────
  const filteredPersonnel = personnel.filter((person) => {
    const nombre = person.nombre || '';
    const apellido = person.apellido || '';
    const fullName = `${nombre} ${apellido}`.toLowerCase();
    const username = person.usuarioId?.nombre_usuario?.toLowerCase() || '';
    const rango = person.rangoBombero?.nombre_rol?.toLowerCase() || '';
    const cuartelText = [
      person.usuarioId?.cuartel?.codigo,
      person.usuarioId?.cuartel?.ciudad,
      person.usuarioId?.cuartel?.nombre,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    const query = searchQuery.toLowerCase();

    const matchesSearch =
      fullName.includes(query) ||
      username.includes(query) ||
      rango.includes(query) ||
      cuartelText.includes(query);
    const matchesRango = selectedRango === 'TODOS LOS RANGOS' || rango === selectedRango.toLowerCase();

    return matchesSearch && matchesRango;
  });

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedRango]);

  const totalPages = Math.max(1, Math.ceil(filteredPersonnel.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const startIndex = (safePage - 1) * ITEMS_PER_PAGE;
  const paginatedPersonnel = filteredPersonnel.slice(startIndex, startIndex + ITEMS_PER_PAGE);
  const showingFrom = filteredPersonnel.length === 0 ? 0 : startIndex + 1;
  const showingTo = Math.min(startIndex + ITEMS_PER_PAGE, filteredPersonnel.length);

  // Merge catalog with current editing person's rank in case they hold a custom rank
  const editRankOptions = [...rangosCatalog];
  if (editingPerson?.rangoBombero?.nombre_rol) {
    const currentId = resolvePersonRangoId(editingPerson);
    const alreadyInList = editRankOptions.some(
      (r) =>
        r.id === currentId ||
        r.nombre_rol?.toUpperCase() === editingPerson.rangoBombero.nombre_rol?.toUpperCase()
    );
    if (!alreadyInList) {
      editRankOptions.push({
        id: currentId,
        nombre_rol: editingPerson.rangoBombero.nombre_rol.toUpperCase(),
      });
    }
  }

  return (
    <View style={styles.container}>
      <StatusBar style="light" backgroundColor="#16181d" />

      <Toast
        visible={toast.visible}
        message={toast.message}
        type={toast.type}
        onHide={hideToast}
      />

      <View style={[styles.topBar, { paddingTop: insets.top + (Platform.OS === 'android' ? 20 : 10) }]}>
        <View style={styles.topBarLeft}>
          <TouchableOpacity onPress={() => navigation?.goBack()} style={styles.iconBtn}>
            <MaterialCommunityIcons name="arrow-left" size={20} color="#fff" />
          </TouchableOpacity>
          <Text style={styles.topBarTitle}>AXON FIRE</Text>
        </View>
        <View style={styles.topBarRight}>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={onRefresh}
            disabled={refreshing || isLoading}
          >
            {refreshing ? (
              <ActivityIndicator size="small" color="#38bdf8" />
            ) : (
              <MaterialCommunityIcons name="refresh" size={20} color="#94a3b8" />
            )}
          </TouchableOpacity>
          <TouchableOpacity style={styles.iconBtn} onPress={() => navigation.navigate('MainApp')}>
            <MaterialCommunityIcons name="monitor-dashboard" size={20} color="#94a3b8" />
          </TouchableOpacity>
          <TouchableOpacity style={styles.iconBtn} onPress={() => setLogoutModalVisible(true)}>
            <MaterialCommunityIcons name="logout" size={20} color="#e11d48" />
          </TouchableOpacity>
        </View>
      </View>

      <TacticalHeaderBar onPressCuarteles={() => navigation?.navigate?.('CuartelesRed')} />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#dc2626" />}
      >
        <Text style={styles.mainTitle}>GESTIÓN DE{'\n'}PERSONAL</Text>

        <TouchableOpacity
          style={styles.actionBtn}
          onPress={() => navigation.navigate('AddFirefighter')}
        >
          <MaterialCommunityIcons name="account-plus" size={20} color="#fff" />
          <Text style={styles.actionBtnText}>ALTA DE PERSONAL</Text>
        </TouchableOpacity>

        <View style={styles.filtersBox}>
          <View style={styles.searchRow}>
            <MaterialCommunityIcons name="magnify" size={20} color="#94a3b8" style={styles.searchIcon} />
            <TextInput
              style={styles.searchInput}
              placeholder="BUSCAR BOMBERO, USUARIO O RANGO"
              placeholderTextColor="#64748b"
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery('')}>
                <MaterialCommunityIcons name="close-circle" size={18} color="#64748b" />
              </TouchableOpacity>
            )}
          </View>

          <TouchableOpacity
            style={styles.dropdownRow}
            onPress={() => setRangoDropdownOpen(!rangoDropdownOpen)}
          >
            <Text style={styles.dropdownText}>{selectedRango}</Text>
            <MaterialCommunityIcons name={rangoDropdownOpen ? 'chevron-up' : 'chevron-down'} size={20} color="#64748b" />
          </TouchableOpacity>

          {rangoDropdownOpen && (
            <View style={styles.dropdownMenu}>
              {rangoOptions.map((rango) => (
                <TouchableOpacity
                  key={rango}
                  style={styles.dropdownItem}
                  onPress={() => {
                    setSelectedRango(rango);
                    setRangoDropdownOpen(false);
                  }}
                >
                  <Text
                    style={[
                      styles.dropdownItemText,
                      selectedRango === rango && styles.dropdownItemTextSelected,
                    ]}
                  >
                    {rango}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>

        {isLoading ? (
          <View style={styles.centerContent}>
            <ActivityIndicator color="#dc2626" size="large" />
            <Text style={styles.loadingText}>Cargando personal...</Text>
          </View>
        ) : error ? (
          <View style={styles.centerContent}>
            <MaterialCommunityIcons name="alert-circle" size={48} color="#ef4444" />
            <Text style={styles.errorText}>{error}</Text>
            <TouchableOpacity style={styles.retryButton} onPress={() => fetchPersonnel(true)}>
              <Text style={styles.retryButtonText}>REINTENTAR</Text>
            </TouchableOpacity>
          </View>
        ) : filteredPersonnel.length === 0 ? (
          <View style={styles.centerContent}>
            <MaterialCommunityIcons name="account-off" size={48} color="#64748b" />
            <Text style={styles.emptyText}>
              {searchQuery || selectedRango !== 'TODOS LOS RANGOS'
                ? 'No se encontraron resultados'
                : 'No hay bomberos registrados'}
            </Text>
          </View>
        ) : (
          <>
            {paginatedPersonnel.map((person) => {
              const estaActivo = person.usuarioId?.activo !== false;
              const isToggling = togglingId === person.id;
              const usuarioId = person.usuarioId?.id || person.usuario_id;
              const isSelf = Boolean(usuarioId && user?.id && String(usuarioId) === String(user.id));
              const userRol = person.usuarioId?.rol || 'USER';
              const isSuperUser = userRol === 'SUPERADMIN';
              const isAdminUser = userRol === 'ADMIN';
              const personCuartelCodigo =
                person.usuarioId?.cuartel?.codigo ||
                cuarteles.find((c) => c.id === (person.usuarioId?.cuartel_id || person.cuartel_id))?.codigo;
              const rankColor = getRangoColor(person.rangoBombero?.nombre_rol);
              return (
                <View key={person.id} style={styles.personCard}>
                  <View style={[styles.cardLeftBorder, { backgroundColor: rankColor }]} />
                  <View style={styles.cardBody}>
                    <View style={styles.cardHeaderRow}>
                      <View style={styles.avatarContainer}>
                        <MaterialCommunityIcons
                          name={isSuperUser ? 'shield-star' : isAdminUser ? 'shield-account' : 'account'}
                          size={26}
                          color={isSuperUser ? '#f59e0b' : isAdminUser ? '#c084fc' : '#94a3b8'}
                        />
                      </View>

                      <View style={styles.personDetails}>
                        <View style={styles.rankUnitRow}>
                          <View style={[styles.rankBadge, { backgroundColor: rankColor + '25' }]}>
                            <Text style={[styles.rankText, { color: rankColor }]}>
                              {person.rangoBombero?.nombre_rol || 'SIN RANGO'}
                            </Text>
                          </View>
                          <View
                            style={[
                              styles.roleBadge,
                              {
                                backgroundColor: isSuperUser
                                  ? 'rgba(245, 158, 11, 0.16)'
                                  : isAdminUser
                                    ? 'rgba(192, 132, 252, 0.16)'
                                    : 'rgba(56, 189, 248, 0.14)',
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.roleText,
                                { color: isSuperUser ? '#fbbf24' : isAdminUser ? '#c084fc' : '#38bdf8' },
                              ]}
                            >
                              {isSuperUser ? 'CMD. PROV.' : isAdminUser ? 'ADMIN' : 'BOMBERO'}
                            </Text>
                          </View>
                          {personCuartelCodigo ? (
                            <View style={[styles.roleBadge, { backgroundColor: 'rgba(59, 130, 246, 0.14)' }]}>
                              <Text style={[styles.roleText, { color: '#60a5fa' }]}>{personCuartelCodigo}</Text>
                            </View>
                          ) : null}
                          {isSelf && (
                            <View style={[styles.roleBadge, { backgroundColor: 'rgba(16, 185, 129, 0.16)' }]}>
                              <Text style={[styles.roleText, { color: '#34d399' }]}>VOS</Text>
                            </View>
                          )}
                        </View>

                        <Text style={styles.personName}>
                          {person.nombre} {person.apellido}
                        </Text>
                        {person.usuarioId?.nombre_usuario ? (
                          <Text style={styles.usernameSubtext}>@{person.usuarioId.nombre_usuario}</Text>
                        ) : null}
                      </View>
                    </View>

                    <View style={styles.cardFooterRow}>
                      <View style={styles.statusRow}>
                        <MaterialCommunityIcons
                          name={estaActivo ? 'check-circle' : 'close-circle'}
                          size={13}
                          color={estaActivo ? '#38bdf8' : '#fca5a5'}
                        />
                        <Text style={[styles.statusText, { color: estaActivo ? '#38bdf8' : '#fca5a5' }]}>
                          {estaActivo ? 'ACTIVO' : 'INACTIVO'}
                        </Text>
                        {isToggling ? (
                          <ActivityIndicator size="small" color="#94a3b8" style={{ marginLeft: 10 }} />
                        ) : (
                          <>
                            <MaterialCommunityIcons name="clock-outline" size={12} color="#64748b" style={{ marginLeft: 10 }} />
                            <Text style={styles.timeText}>{estaActivo ? 'EN SERVICIO' : 'SUSPENDIDO'}</Text>
                          </>
                        )}
                      </View>

                      <View style={styles.cardActionsRow}>
                        <TouchableOpacity
                          style={[styles.cardActionBtn, styles.editBtn]}
                          onPress={() => openEditModal(person)}
                          disabled={isToggling}
                        >
                          <MaterialCommunityIcons name="pencil" size={16} color="#60a5fa" />
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[
                            styles.cardActionBtn,
                            estaActivo ? styles.deactivateBtn : styles.activateBtn,
                            isSelf && styles.actionBtnDisabled,
                          ]}
                          onPress={() => openToggleModal(person)}
                          disabled={isToggling}
                        >
                          <MaterialCommunityIcons
                            name={estaActivo ? 'account-off' : 'account-check'}
                            size={16}
                            color={estaActivo ? '#fbbf24' : '#38bdf8'}
                          />
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[
                            styles.cardActionBtn,
                            styles.deleteBtn,
                            isSelf && styles.actionBtnDisabled,
                          ]}
                          onPress={() => openDeleteModal(person)}
                          disabled={isToggling}
                        >
                          <MaterialCommunityIcons name="trash-can-outline" size={16} color="#ef4444" />
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                </View>
              );
            })}

            <View style={styles.paginationRow}>
              <Text style={styles.paginationText}>
                MOSTRANDO {showingFrom}-{showingTo} DE {filteredPersonnel.length}{'\n'}
                EFECTIVOS ({personnel.length} TOTAL)
              </Text>
              <View style={styles.paginationControls}>
                <TouchableOpacity
                  style={[styles.pageBtn, safePage <= 1 && styles.pageBtnDisabled]}
                  onPress={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={safePage <= 1}
                  activeOpacity={0.7}
                >
                  <MaterialCommunityIcons
                    name="chevron-left"
                    size={14}
                    color={safePage <= 1 ? '#64748b' : '#f8fafc'}
                  />
                  <Text style={[styles.pageBtnText, safePage <= 1 && styles.pageBtnTextDisabled]}>
                    ANTERIOR
                  </Text>
                </TouchableOpacity>

                <View style={styles.pageCurrentBadge}>
                  <Text style={styles.pageCurrentText}>
                    {String(safePage).padStart(2, '0')} / {String(totalPages).padStart(2, '0')}
                  </Text>
                </View>

                <TouchableOpacity
                  style={[styles.pageBtn, safePage >= totalPages && styles.pageBtnDisabled]}
                  onPress={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={safePage >= totalPages}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.pageBtnText, safePage >= totalPages && styles.pageBtnTextDisabled]}>
                    SIGUIENTE
                  </Text>
                  <MaterialCommunityIcons
                    name="chevron-right"
                    size={14}
                    color={safePage >= totalPages ? '#64748b' : '#f8fafc'}
                  />
                </TouchableOpacity>
              </View>
            </View>
          </>
        )}

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* ── Edit User Modal (Contraseña, Rango, Rol) ────────────────────────── */}
      <Modal
        animationType="fade"
        transparent
        visible={editModalVisible}
        onRequestClose={closeEditModal}
      >
        <View style={styles.modalOverlay}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={styles.modalKeyboardWrap}
          >
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <View style={styles.modalCard}>
                <View style={styles.modalHeader}>
                  <View style={[styles.modalIconBox, { backgroundColor: 'rgba(59, 130, 246, 0.16)' }]}>
                    <MaterialCommunityIcons name="account-edit" size={20} color="#60a5fa" />
                  </View>
                  <Text style={styles.modalTitle}>MODIFICAR USUARIO</Text>
                  <TouchableOpacity style={styles.modalCloseBtn} onPress={closeEditModal} disabled={isSavingEdit}>
                    <MaterialCommunityIcons name="close" size={18} color="#94a3b8" />
                  </TouchableOpacity>
                </View>

                <View style={styles.modalDivider} />

                {editingPerson && (
                  <View style={styles.modalUserBanner}>
                    <Text style={styles.modalUserName}>
                      {editingPerson.nombre} {editingPerson.apellido}
                    </Text>
                    {editingPerson.usuarioId?.nombre_usuario ? (
                      <Text style={styles.modalUsername}>@{editingPerson.usuarioId.nombre_usuario}</Text>
                    ) : null}
                  </View>
                )}

                <Text style={styles.modalLabel}>RANGO / JERARQUÍA</Text>
                <View style={styles.modalChipsRow}>
                  {editRankOptions.map((rangoObj) => {
                    const isSelected = editRango === rangoObj.id;
                    return (
                      <TouchableOpacity
                        key={rangoObj.id}
                        style={[styles.modalChip, isSelected && styles.modalChipSelected]}
                        onPress={() => setEditRango(rangoObj.id)}
                        disabled={isSavingEdit}
                      >
                        {isSelected && <MaterialCommunityIcons name="check" size={13} color="#fff" />}
                        <Text style={[styles.modalChipText, isSelected && styles.modalChipTextSelected]}>
                          {rangoObj.nombre_rol}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {isSuperAdmin && (
                  <>
                    <Text style={styles.modalLabel}>CUARTEL ASIGNADO</Text>
                    <View style={styles.modalChipsRow}>
                      {cuartelesActivos.map((c) => {
                        const isSelected = editCuartelId === c.id;
                        return (
                          <TouchableOpacity
                            key={c.id}
                            style={[styles.modalChip, isSelected && styles.modalChipSelectedBlue]}
                            onPress={() => setEditCuartelId(c.id)}
                            disabled={isSavingEdit}
                          >
                            <MaterialCommunityIcons
                              name="office-building-marker"
                              size={14}
                              color={isSelected ? '#fff' : '#94a3b8'}
                            />
                            <Text style={[styles.modalChipText, isSelected && styles.modalChipTextSelected]}>
                              {c.codigo} · {c.ciudad}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </>
                )}

                <Text style={styles.modalLabel}>ROL EN EL SISTEMA</Text>
                <View style={styles.modalChipsRow}>
                  {(isSuperAdmin
                    ? [
                        { id: 'USER', label: 'BOMBERO (USER)', icon: 'shield-account' },
                        { id: 'ADMIN', label: 'ADMIN CUARTEL', icon: 'shield-crown' },
                        { id: 'SUPERADMIN', label: 'CMD. PROVINCIAL (SUPERADMIN)', icon: 'shield-star' },
                      ]
                    : [
                        { id: 'USER', label: 'BOMBERO (USER)', icon: 'shield-account' },
                        { id: 'ADMIN', label: 'ADMINISTRADOR (ADMIN)', icon: 'shield-crown' },
                      ]
                  ).map((rolOption) => {
                    const isSelected = editRol === rolOption.id;
                    const editingSelf = Boolean(
                      editingPerson?.usuarioId?.id &&
                        user?.id &&
                        String(editingPerson.usuarioId.id) === String(user.id)
                    );
                    const currentUserRol = user?.rol || 'ADMIN';
                    const disabledSelfDemote = editingSelf && rolOption.id !== currentUserRol;
                    return (
                      <TouchableOpacity
                        key={rolOption.id}
                        style={[
                          styles.modalChip,
                          isSelected && styles.modalChipSelectedBlue,
                          disabledSelfDemote && styles.actionBtnDisabled,
                        ]}
                        onPress={() => {
                          if (!disabledSelfDemote) setEditRol(rolOption.id);
                        }}
                        disabled={isSavingEdit || disabledSelfDemote}
                      >
                        <MaterialCommunityIcons
                          name={rolOption.icon}
                          size={14}
                          color={isSelected ? '#fff' : '#94a3b8'}
                        />
                        <Text style={[styles.modalChipText, isSelected && styles.modalChipTextSelected]}>
                          {rolOption.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={styles.modalLabel}>NUEVA CONTRASEÑA (OPCIONAL)</Text>
                <View style={styles.modalInputWrap}>
                  <TextInput
                    style={styles.modalInput}
                    placeholder="Dejar vacío para mantener la actual"
                    placeholderTextColor="#64748b"
                    value={editPassword}
                    onChangeText={setEditPassword}
                    secureTextEntry={!showEditPassword}
                    autoCapitalize="none"
                    editable={!isSavingEdit}
                  />
                  <TouchableOpacity
                    style={styles.modalPwBtn}
                    onPress={() => setShowEditPassword((v) => !v)}
                  >
                    <MaterialCommunityIcons
                      name={showEditPassword ? 'eye-off' : 'eye'}
                      size={18}
                      color="#94a3b8"
                    />
                  </TouchableOpacity>
                </View>

                {editPassword.length > 0 && (
                  <>
                    <Text style={styles.modalLabel}>CONFIRMAR NUEVA CONTRASEÑA</Text>
                    <View style={styles.modalInputWrap}>
                      <TextInput
                        style={styles.modalInput}
                        placeholder="Repetir contraseña (mín. 6 caracteres)"
                        placeholderTextColor="#64748b"
                        value={editConfirmPassword}
                        onChangeText={setEditConfirmPassword}
                        secureTextEntry={!showEditConfirmPassword}
                        autoCapitalize="none"
                        editable={!isSavingEdit}
                      />
                      <TouchableOpacity
                        style={styles.modalPwBtn}
                        onPress={() => setShowEditConfirmPassword((v) => !v)}
                      >
                        <MaterialCommunityIcons
                          name={showEditConfirmPassword ? 'eye-off' : 'eye'}
                          size={18}
                          color="#94a3b8"
                        />
                      </TouchableOpacity>
                    </View>
                  </>
                )}

                {editError && (
                  <View style={styles.modalErrorBox}>
                    <MaterialCommunityIcons name="alert-circle" size={16} color="#ef4444" />
                    <Text style={styles.modalErrorText}>{editError}</Text>
                  </View>
                )}

                <View style={styles.modalActions}>
                  <TouchableOpacity
                    style={[styles.modalBtn, styles.modalBtnCancel]}
                    onPress={closeEditModal}
                    disabled={isSavingEdit}
                  >
                    <Text style={styles.modalBtnTextCancel}>CANCELAR</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.modalBtn, styles.modalBtnConfirm, isSavingEdit && styles.actionBtnDisabled]}
                    onPress={handleSaveEdit}
                    disabled={isSavingEdit}
                  >
                    {isSavingEdit ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <Text style={styles.modalBtnTextConfirm}>GUARDAR CAMBIOS</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            </ScrollView>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      {/* ── Toggle Active / Inactive Confirmation Modal ─────────────────────── */}
      <Modal
        animationType="fade"
        transparent
        visible={toggleModalVisible}
        onRequestClose={() => !togglingId && setToggleModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View
              style={[
                styles.confirmIconCircle,
                {
                  backgroundColor:
                    toggleTarget?.usuarioId?.activo !== false
                      ? 'rgba(245, 158, 11, 0.14)'
                      : 'rgba(56, 189, 248, 0.14)',
                },
              ]}
            >
              <MaterialCommunityIcons
                name={toggleTarget?.usuarioId?.activo !== false ? 'account-off' : 'account-check'}
                size={30}
                color={toggleTarget?.usuarioId?.activo !== false ? '#fbbf24' : '#38bdf8'}
              />
            </View>
            <Text style={styles.confirmTitle}>
              {toggleTarget?.usuarioId?.activo !== false ? 'DESACTIVAR USUARIO' : 'ACTIVAR USUARIO'}
            </Text>
            <Text style={styles.confirmDesc}>
              ¿Confirmás{' '}
              {toggleTarget?.usuarioId?.activo !== false ? 'desactivar' : 'activar'} a{' '}
              <Text style={{ color: '#f8fafc', fontWeight: '800' }}>
                {toggleTarget?.nombre} {toggleTarget?.apellido}
              </Text>
              ?
            </Text>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnCancel]}
                onPress={() => {
                  setToggleModalVisible(false);
                  setToggleTarget(null);
                }}
                disabled={Boolean(togglingId)}
              >
                <Text style={styles.modalBtnTextCancel}>CANCELAR</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modalBtn,
                  toggleTarget?.usuarioId?.activo !== false ? styles.modalBtnDeactivate : styles.modalBtnConfirm,
                  Boolean(togglingId) && styles.actionBtnDisabled,
                ]}
                onPress={() => executeToggleStatus(toggleTarget)}
                disabled={Boolean(togglingId)}
              >
                {togglingId ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.modalBtnTextConfirm}>CONFIRMAR</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── Delete Confirmation Modal ───────────────────────────────────────── */}
      <Modal
        animationType="fade"
        transparent
        visible={deleteModalVisible}
        onRequestClose={closeDeleteModal}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={[styles.confirmIconCircle, { backgroundColor: 'rgba(239, 68, 68, 0.14)' }]}>
              <MaterialCommunityIcons name="trash-can-outline" size={30} color="#ef4444" />
            </View>
            <Text style={styles.confirmTitle}>ELIMINAR USUARIO</Text>
            <Text style={styles.confirmDesc}>
              ¿Estás seguro que deseas eliminar permanentemente a{' '}
              <Text style={{ color: '#f8fafc', fontWeight: '800' }}>
                {deletingPerson?.nombre} {deletingPerson?.apellido}
              </Text>
              {deletingPerson?.usuarioId?.nombre_usuario
                ? ` (@${deletingPerson.usuarioId.nombre_usuario})`
                : ''}
              ? Esta acción no se puede deshacer.
            </Text>

            {deleteError && (
              <View style={styles.modalErrorBox}>
                <MaterialCommunityIcons name="alert-circle" size={16} color="#ef4444" />
                <Text style={styles.modalErrorText}>{deleteError}</Text>
              </View>
            )}

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnCancel]}
                onPress={closeDeleteModal}
                disabled={isDeleting}
              >
                <Text style={styles.modalBtnTextCancel}>
                  {deleteSuggestDeactivate ? 'CERRAR' : 'CANCELAR'}
                </Text>
              </TouchableOpacity>

              {deleteSuggestDeactivate ? (
                <TouchableOpacity
                  style={[styles.modalBtn, styles.modalBtnDeactivate]}
                  onPress={handleDeactivateFromDelete}
                >
                  <Text style={styles.modalBtnTextConfirm}>DESACTIVAR</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={[styles.modalBtn, styles.modalBtnDelete, isDeleting && styles.actionBtnDisabled]}
                  onPress={handleDeleteUser}
                  disabled={isDeleting}
                >
                  {isDeleting ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <Text style={styles.modalBtnTextConfirm}>ELIMINAR</Text>
                  )}
                </TouchableOpacity>
              )}
            </View>
          </View>
        </View>
      </Modal>

      {/* ── Logout Confirmation Modal ───────────────────────────────────────── */}
      <Modal
        animationType="fade"
        transparent
        visible={logoutModalVisible}
        onRequestClose={() => setLogoutModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={[styles.confirmIconCircle, { backgroundColor: 'rgba(225, 29, 72, 0.14)' }]}>
              <MaterialCommunityIcons name="logout" size={28} color="#e11d48" />
            </View>
            <Text style={styles.confirmTitle}>CERRAR SESIÓN</Text>
            <Text style={styles.confirmDesc}>¿Estás seguro que deseas cerrar sesión?</Text>
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnCancel]}
                onPress={() => setLogoutModalVisible(false)}
              >
                <Text style={styles.modalBtnTextCancel}>CANCELAR</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnConfirm]}
                onPress={() => {
                  setLogoutModalVisible(false);
                  logout().then(() => navigation.reset({ index: 0, routes: [{ name: 'Login' }] }));
                }}
              >
                <Text style={styles.modalBtnTextConfirm}>CONFIRMAR</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
