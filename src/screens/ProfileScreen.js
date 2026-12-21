import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  Platform,
  Alert,
  ActivityIndicator,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  RefreshControl,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { API_BASE_URL } from '../config/api';
import TacticalHeaderBar from '../components/TacticalHeaderBar';
import { styles, dataStyles, actionStyles } from '../styles/ProfileScreenStyles';

// ── Rank mappings ────────────────────────────────────────────────
const RANGO_MAP = {
  CAD: { label: 'CADETE', color: '#94a3b8', bg: '#1e293b' },
  BOM: { label: 'BOMBERO', color: '#fca5a5', bg: '#2d1515' },
  OFI: { label: 'OFICIAL', color: '#fbbf24', bg: '#271e05' },
  CADETE: { label: 'CADETE', color: '#94a3b8', bg: '#1e293b' },
  BOMBERO: { label: 'BOMBERO', color: '#fca5a5', bg: '#2d1515' },
  OFICIAL: { label: 'OFICIAL', color: '#fbbf24', bg: '#271e05' },
  'CAPITÁN': { label: 'CAPITÁN', color: '#fbbf24', bg: '#271e05' },
  TENIENTE: { label: 'TENIENTE', color: '#60a5fa', bg: '#0f1e3a' },
  SARGENTO: { label: 'SARGENTO', color: '#34d399', bg: '#0a2518' },
};

function getRangoInfo(rango) {
  if (!rango) return { label: 'BOMBERO', color: '#fca5a5', bg: '#2d1515' };
  return RANGO_MAP[rango.toUpperCase()] || RANGO_MAP[rango] || { label: rango.toUpperCase(), color: '#fca5a5', bg: '#2d1515' };
}

export default function ProfileScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { logout, user, token, isSuperAdmin, activeCuartel, isAllProvincial, getAuthHeaders } = useAuth();

  const [profile, setProfile] = useState(null);
  const [isLoadingProfile, setIsLoadingProfile] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Edit modal
  const [editVisible, setEditVisible] = useState(false);
  const [editField, setEditField] = useState(null);
  const [editValue, setEditValue] = useState('');
  const [editConfirm, setEditConfirm] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [showEditPw, setShowEditPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);

  // ── Fetch profile ──────────────────────────────────────────────
  const fetchProfile = useCallback(async (isRefresh = false) => {
    if (!user?.id || !token) {
      setIsLoadingProfile(false);
      return;
    }
    try {
      if (isRefresh) setRefreshing(true);
      else setIsLoadingProfile(true);

      const res = await fetch(`${API_BASE_URL}/auth/perfil`, {
        headers: {
          ...getAuthHeaders(),
          Authorization: `Bearer ${token}`,
        },
      });
      if (res.ok) {
        const data = await res.json();
        setProfile(data || null);
      }
    } catch (e) {
      console.warn('Error fetching profile:', e);
    } finally {
      setIsLoadingProfile(false);
      setRefreshing(false);
    }
  }, [user?.id, token, getAuthHeaders]);

  useEffect(() => { fetchProfile(); }, [fetchProfile]);

  // ── Derived values ─────────────────────────────────────────────
  const bomberoData = profile?.bombero || (profile?.nombre ? profile : user?.bombero) || null;
  const nombre = bomberoData?.nombre || '';
  const apellido = bomberoData?.apellido || '';
  const fullName = nombre && apellido
    ? `${nombre} ${apellido}`
    : nombre || apellido || user?.nombre_usuario || 'USUARIO';
  const rango = bomberoData?.rangoBombero?.nombre_rol || bomberoData?.rango || '';
  const rangoInfo = getRangoInfo(rango);
  const username = profile?.nombre_usuario || bomberoData?.usuarioId?.nombre_usuario || user?.nombre_usuario || '';
  const isAdmin = user?.rol === 'ADMIN' || user?.rol === 'SUPERADMIN';
  const roleLabel =
    user?.rol === 'SUPERADMIN'
      ? 'COMANDO PROVINCIAL'
      : user?.rol === 'ADMIN'
        ? 'ADMINISTRADOR'
        : 'BOMBERO';
  const homeCuartel = profile?.cuartel || user?.cuartel;
  const activeScopeLabel = isAllProvincial
    ? 'Vista Provincial (Todos)'
    : activeCuartel?.codigo
      ? `${activeCuartel.codigo} — ${activeCuartel.ciudad || activeCuartel.nombre}`
      : homeCuartel
        ? `${homeCuartel.codigo} — ${homeCuartel.ciudad || homeCuartel.nombre}`
        : '—';

  // ── Logout ─────────────────────────────────────────────────────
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

  // ── Edit modal ─────────────────────────────────────────────────
  const openEdit = (field) => {
    setEditField(field);
    setEditValue('');
    setEditConfirm('');
    setShowEditPw(false);
    setShowConfirmPw(false);
    setEditVisible(true);
  };

  const handleSaveEdit = async () => {
    if (!editValue.trim()) {
      Alert.alert('Error', 'El campo no puede estar vacío.');
      return;
    }
    if (editValue !== editConfirm) {
      Alert.alert('Error', 'Las contraseñas no coinciden.');
      return;
    }
    if (editValue.length < 6) {
      Alert.alert('Error', 'La contraseña debe tener al menos 6 caracteres.');
      return;
    }
    setIsSaving(true);
    try {
      const res = await fetch(`${API_BASE_URL}/usuarios/${user.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders(), Authorization: `Bearer ${token}` },
        body: JSON.stringify({ password: editValue }),
      });

      if (res.ok) {
        Alert.alert('✅ Guardado', 'Tu contraseña fue actualizada.');
        setEditVisible(false);
        fetchProfile(true);
      } else {
        const err = await res.json().catch(() => ({}));
        Alert.alert('Error', err.message || 'No se pudo actualizar la contraseña.');
        setEditVisible(false);
      }
    } catch {
      Alert.alert('Sin conexión', 'No se pudo conectar al servidor.');
      setEditVisible(false);
    } finally {
      setIsSaving(false);
    }
  };

  const editConfig = {
    password: { title: 'CAMBIAR CONTRASEÑA', icon: 'lock-reset', isPassword: true },
  };
  const cfg = editConfig[editField] || editConfig.password;

  return (
    <View style={styles.container}>
      <StatusBar style="light" backgroundColor="#16181d" />

      {/* ── Top Bar ─────────────────────────────────────── */}
      <View style={[styles.topBar, { paddingTop: insets.top + (Platform.OS === 'android' ? 20 : 10) }]}>
        <View style={styles.topBarLeft}>
          <View style={styles.topBarLogo}>
            <MaterialCommunityIcons name="fire" size={16} color="#0284c7" />
          </View>
          <Text style={styles.topBarTitle}>AXON FIRE</Text>
        </View>
        <View style={styles.topBarRight}>
          {isAdmin && (
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={() => (navigation.getParent?.() || navigation).navigate('AdminApp', { screen: 'Panel' })}
            >
              <MaterialCommunityIcons name="monitor-dashboard" size={20} color="#94a3b8" />
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.iconBtn} onPress={handleLogout}>
            <MaterialCommunityIcons name="logout" size={20} color="#e11d48" />
          </TouchableOpacity>
        </View>
      </View>

      {isSuperAdmin && <TacticalHeaderBar showSync={false} />}



      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 100 }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => fetchProfile(true)}
            tintColor="#dc2626"
            colors={['#dc2626']}
          />
        }
      >
        {/* ── Hero ─────────────────────────────────────── */}
        <Text style={styles.pageLabel}>MI PERFIL</Text>
        <Text style={styles.pageTitle}>INFORMACIÓN{'\n'}OPERATIVA</Text>

        {/* ── Profile Card ─────────────────────────────── */}
        <View style={styles.profileCard}>
          <View style={styles.profileCardLeft}>
            <View style={styles.avatarBox}>
              <MaterialCommunityIcons name="shield-account" size={32} color="#e11d48" />
            </View>
            <View style={styles.onlineDot} />
          </View>
          <View style={styles.profileCardInfo}>
            {isLoadingProfile ? (
              <ActivityIndicator size="small" color="#dc2626" />
            ) : (
              <>
                <Text style={styles.profileName} numberOfLines={1}>
                  {fullName.toUpperCase()}
                </Text>
                {username ? <Text style={styles.profileUsername}>@{username}</Text> : null}
              </>
            )}
            <View style={styles.badgesRow}>
              <View style={[styles.badge, { backgroundColor: rangoInfo.bg }]}>
                <Text style={[styles.badgeText, { color: rangoInfo.color }]}>{rangoInfo.label}</Text>
              </View>
              <View style={[styles.badge, { backgroundColor: isSuperAdmin ? 'rgba(245, 158, 11, 0.16)' : isAdmin ? '#1a0a2e' : '#0f1e3a' }]}>
                <Text style={[styles.badgeText, { color: isSuperAdmin ? '#fbbf24' : isAdmin ? '#c084fc' : '#38bdf8' }]}>
                  {roleLabel}
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* ── Admin Banner ─────────────────────────────── */}
        {isAdmin && (
          <TouchableOpacity
            style={styles.adminBanner}
            onPress={() => (navigation.getParent?.() || navigation).navigate('AdminApp', { screen: 'Panel' })}
            activeOpacity={0.8}
          >
            <View style={styles.adminBannerLeft}>
              <MaterialCommunityIcons name="shield-crown" size={18} color="#dc2626" />
              <View>
                <Text style={styles.adminBannerTitle}>MODO VISTA BOMBERO</Text>
                <Text style={styles.adminBannerSub}>Toca para volver al Panel de Control</Text>
              </View>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={20} color="#334155" />
          </TouchableOpacity>
        )}

        {/* ── Datos personales ─────────────────────────── */}
        <Text style={styles.sectionTitle}>DATOS PERSONALES</Text>

        <View style={styles.card}>
          <DataRow icon="account" label="NOMBRE" value={nombre || '—'} />
          <DataRow icon="account" label="APELLIDO" value={apellido || '—'} />
          <DataRow icon="at" label="USUARIO" value={username || '—'} />
          <DataRow icon="star-circle" label="RANGO" value={rangoInfo.label} valueColor={rangoInfo.color} />
          <DataRow
            icon="office-building-marker"
            label="CUARTEL DE ORIGEN"
            value={homeCuartel ? `${homeCuartel.codigo} — ${homeCuartel.ciudad || homeCuartel.nombre}` : '—'}
          />
          {isSuperAdmin && (
            <DataRow
              icon="radar"
              label="ALCANCE TÁCTICO"
              value={activeScopeLabel}
              valueColor="#38bdf8"
            />
          )}
          <DataRow
            icon={isSuperAdmin ? 'shield-star' : isAdmin ? 'shield-crown' : 'shield-account'}
            label="ROL EN EL SISTEMA"
            value={isSuperAdmin ? 'Comando Provincial' : isAdmin ? 'Admin' : 'Bombero'}
            valueColor={isSuperAdmin ? '#fbbf24' : isAdmin ? '#c084fc' : '#38bdf8'}
            noBorder
          />
        </View>

        {/* ── Acciones ─────────────────────────────────── */}
        <Text style={styles.sectionTitle}>ACCIONES DE CUENTA</Text>

        <View style={styles.card}>
          <ActionRow
            icon="lock-reset"
            iconBg="#0a2518"
            iconColor="#34d399"
            title="Cambiar Contraseña"
            sub="Actualizar credenciales de acceso"
            onPress={() => openEdit('password')}
            noBorder
          />
        </View>

        {/* ── Gestión Admin (solo ADMIN) ────────────────── */}
        {isAdmin && (
          <>
            <Text style={styles.sectionTitle}>GESTIÓN ADMINISTRATIVA</Text>
            <View style={styles.card}>
              <ActionRow
                icon="account-cog"
                iconBg="#1a1240"
                iconColor="#818cf8"
                title="Gestión de Usuarios"
                sub="Agregar o gestionar bomberos"
                onPress={() => navigation.navigate('AddFirefighter')}
                noBorder
              />
            </View>
          </>
        )}

        {/* ── Logout ───────────────────────────────────── */}
        <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout} activeOpacity={0.8}>
          <MaterialCommunityIcons name="logout" size={18} color="#e11d48" />
          <Text style={styles.logoutText}>CERRAR SESIÓN</Text>
        </TouchableOpacity>

        <Text style={styles.versionText}>AXON FIRE · SISTEMA TÁCTICO v1.0</Text>
      </ScrollView>

      {/* ── Edit Modal ───────────────────────────────────── */}
      <Modal
        visible={editVisible}
        transparent
        animationType="slide"
        onRequestClose={() => !isSaving && setEditVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalOverlay}
        >
          <View style={styles.modalSheet}>
            <View style={styles.modalHandle} />

            <View style={styles.modalHeader}>
              <View style={styles.modalIconBox}>
                <MaterialCommunityIcons name={cfg.icon || 'lock-reset'} size={20} color="#e11d48" />
              </View>
              <Text style={styles.modalTitle}>{cfg.title}</Text>
              <TouchableOpacity
                style={styles.modalClose}
                onPress={() => !isSaving && setEditVisible(false)}
              >
                <MaterialCommunityIcons name="close" size={18} color="#64748b" />
              </TouchableOpacity>
            </View>

            <View style={styles.modalDivider} />

            <Text style={styles.modalLabel}>NUEVA CONTRASEÑA</Text>
            <View style={styles.modalInputWrap}>
              <TextInput
                style={styles.modalInput}
                placeholder="Mínimo 6 caracteres..."
                placeholderTextColor="#334155"
                value={editValue}
                onChangeText={setEditValue}
                secureTextEntry={!showEditPw}
                autoCapitalize="none"
                editable={!isSaving}
              />
              <TouchableOpacity onPress={() => setShowEditPw(v => !v)} style={styles.pwToggle}>
                <MaterialCommunityIcons name={showEditPw ? 'eye-off' : 'eye'} size={18} color="#475569" />
              </TouchableOpacity>
            </View>
            <Text style={[styles.modalLabel, { marginTop: 14 }]}>CONFIRMAR CONTRASEÑA</Text>
            <View style={styles.modalInputWrap}>
              <TextInput
                style={styles.modalInput}
                placeholder="Repetir contraseña..."
                placeholderTextColor="#334155"
                value={editConfirm}
                onChangeText={setEditConfirm}
                secureTextEntry={!showConfirmPw}
                autoCapitalize="none"
                editable={!isSaving}
              />
              <TouchableOpacity onPress={() => setShowConfirmPw(v => !v)} style={styles.pwToggle}>
                <MaterialCommunityIcons name={showConfirmPw ? 'eye-off' : 'eye'} size={18} color="#475569" />
              </TouchableOpacity>
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => !isSaving && setEditVisible(false)}
                disabled={isSaving}
              >
                <Text style={styles.modalCancelText}>CANCELAR</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalSaveBtn, isSaving && { opacity: 0.6 }]}
                onPress={handleSaveEdit}
                disabled={isSaving}
              >
                {isSaving
                  ? <ActivityIndicator size="small" color="#fff" />
                  : <Text style={styles.modalSaveText}>GUARDAR</Text>
                }
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

// ── Sub-components ───────────────────────────────────────────────

function DataRow({ icon, label, value, valueColor, noBorder }) {
  return (
    <View style={[dataStyles.row, noBorder && { borderBottomWidth: 0 }]}>
      <View style={dataStyles.iconBox}>
        <MaterialCommunityIcons name={icon} size={16} color="#64748b" />
      </View>
      <View style={dataStyles.textCol}>
        <Text style={dataStyles.label}>{label}</Text>
        <Text style={[dataStyles.value, valueColor && { color: valueColor }]}>{value}</Text>
      </View>
    </View>
  );
}

function ActionRow({ icon, iconBg, iconColor, title, sub, onPress, noBorder }) {
  return (
    <TouchableOpacity
      style={[actionStyles.row, noBorder && { borderBottomWidth: 0 }]}
      onPress={onPress}
      activeOpacity={0.75}
    >
      <View style={[actionStyles.iconBox, { backgroundColor: iconBg }]}>
        <MaterialCommunityIcons name={icon} size={20} color={iconColor} />
      </View>
      <View style={actionStyles.textCol}>
        <Text style={actionStyles.title}>{title}</Text>
        <Text style={actionStyles.sub}>{sub}</Text>
      </View>
      <MaterialCommunityIcons name="chevron-right" size={18} color="#334155" />
    </TouchableOpacity>
  );
};