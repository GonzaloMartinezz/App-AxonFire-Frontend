import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Platform,
  Alert,
  ActivityIndicator,
  Modal,
  TextInput,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { API_BASE_URL } from '../config/api';
import { useAuth } from '../context/AuthContext';
import TacticalHeaderBar from '../components/TacticalHeaderBar';
import { styles } from '../styles/GestionMovilesScreenStyles';
import ToolStockPicker from '../components/ToolStockPicker';

export default function GestionMovilesScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const {
    user,
    token,
    logout,
    isSuperAdmin,
    isAllProvincial,
    activeCuartelId,
    cuarteles,
    getAuthHeaders,
  } = useAuth();
  const cuartelesActivos = (cuarteles || []).filter((c) => c.activo !== false);

  const authHeaders = {
    'Content-Type': 'application/json',
    ...getAuthHeaders(),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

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

  const [moviles, setMoviles] = useState([]);
  const [loading, setLoading] = useState(false);
  const [expandedId, setExpandedId] = useState(null);

  // Modals: 'NUEVO_MOVIL' | 'EDITAR_MOVIL' | 'NUEVO_COMPARTIMENTO' | 'EDITAR_COMPARTIMENTO' | 'NUEVA_HERRAMIENTA' | 'EDITAR_CANTIDAD_HERRAMIENTA' | 'CHECKLIST'
  const [modalType, setModalType] = useState(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [inputValue, setInputValue] = useState('');
  const [quantityValue, setQuantityValue] = useState('1');
  const [selectedMovilId, setSelectedMovilId] = useState(null);
  const [selectedSectorId, setSelectedSectorId] = useState(null);
  const [selectedInventarioId, setSelectedInventarioId] = useState(null);
  const [selectedToolId, setSelectedToolId] = useState(null);
  const [selectedCuartelId, setSelectedCuartelId] = useState('');
  const [editingToolName, setEditingToolName] = useState('');

  // Stock del cuartel para asignar herramientas reales
  const [herramientasStock, setHerramientasStock] = useState([]);
  const [loadingStock, setLoadingStock] = useState(false);

  // Format: { [camionId]: [ { id, nombre_sector, herramientas: [...] } ] }
  const [movilesInventory, setMovilesInventory] = useState({});

  const resolveDefaultCuartelId = () =>
    (activeCuartelId && activeCuartelId !== 'ALL' ? activeCuartelId : null) ||
    user?.cuartel_id ||
    cuartelesActivos[0]?.id ||
    'cuartel_yb';

  useEffect(() => {
    setExpandedId(null);
    setMovilesInventory({});
    fetchMoviles();
    fetchHerramientasStock();
  }, [activeCuartelId]);

  useFocusEffect(
    useCallback(() => {
      fetchHerramientasStock();
    }, [token, activeCuartelId])
  );

  const fetchMoviles = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/camiones?t=${Date.now()}`, {
        headers: authHeaders,
      });
      if (res.ok) {
        const data = await res.json();
        setMoviles(Array.isArray(data) ? data : []);
      } else {
        console.warn('Error fetching móviles:', res.status);
      }
    } catch (e) {
      console.warn('Error fetching móviles:', e);
    } finally {
      setLoading(false);
    }
  };

  const fetchHerramientasStock = async () => {
    setLoadingStock(true);
    try {
      const res = await fetch(`${API_BASE_URL}/herramientas/?t=${Date.now()}`, {
        headers: authHeaders,
      });
      if (res.ok) {
        const data = await res.json();
        setHerramientasStock(Array.isArray(data) ? data : []);
      }
    } catch (e) {
      console.warn('Error fetching herramientas stock:', e);
    } finally {
      setLoadingStock(false);
    }
  };

  const fetchInventory = async (idCamion) => {
    try {
      const [sectoresRes, inventarioRes] = await Promise.all([
        fetch(`${API_BASE_URL}/sectores/camion/${idCamion}?t=${Date.now()}`, {
          headers: authHeaders,
        }),
        fetch(`${API_BASE_URL}/camiones_inventario/camion/${idCamion}?t=${Date.now()}`, {
          headers: authHeaders,
        }),
      ]);

      const sectoresData = sectoresRes.ok ? await sectoresRes.json() : [];
      const inventarioData = inventarioRes.ok ? await inventarioRes.json() : [];

      const sectoresList = Array.isArray(sectoresData) ? sectoresData : [];
      const inventarioList = Array.isArray(inventarioData) ? inventarioData : [];

      const mapBySector = new Map();
      sectoresList.forEach((sec) => {
        mapBySector.set(sec.id, {
          id: sec.id,
          nombre_sector: sec.nombre_sector,
          herramientas: [],
        });
      });

      inventarioList.forEach((item) => {
        const secId = item.sector_id || item.sectorId?.id;
        if (!mapBySector.has(secId)) {
          mapBySector.set(secId, {
            id: secId,
            nombre_sector: item.sectorId?.nombre_sector || 'COMPARTIMENTO',
            herramientas: [],
          });
        }
        mapBySector.get(secId).herramientas.push({
          id: item.id,
          sector_id: secId,
          herramienta_id: item.herramienta_id,
          nombre_herramienta:
            item.herramientaId?.nombre_herramienta ||
            item.herramienta?.nombre_herramienta ||
            'Herramienta',
          cantidad_herramienta: item.cantidad_herramienta ?? 1,
        });
      });

      setMovilesInventory((prev) => ({
        ...prev,
        [idCamion]: Array.from(mapBySector.values()),
      }));
    } catch (e) {
      console.warn('Error fetching inventory:', e);
    }
  };

  const toggleExpand = async (idCamion) => {
    if (expandedId === idCamion) {
      setExpandedId(null);
    } else {
      setExpandedId(idCamion);
      await fetchInventory(idCamion);
    }
  };

  const handleToggleMovilEstado = async (movil) => {
    const nuevoEstado = movil.estado === 'ACTIVO' ? 'INACTIVO' : 'ACTIVO';
    try {
      const res = await fetch(`${API_BASE_URL}/camiones/${movil.id}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ estado: nuevoEstado }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        Alert.alert('Error', errData.error || 'No se pudo actualizar el estado del móvil.');
        return;
      }
      await fetchMoviles();
    } catch (e) {
      console.error(e);
      Alert.alert('Error', 'Error de conexión.');
    }
  };

  const handleDeleteMovil = (movil) => {
    Alert.alert(
      'Eliminar Móvil',
      `¿Estás seguro que deseas eliminar "${movil.nombre_camion?.toUpperCase()}"? Los equipos asignados volverán al stock.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await fetch(`${API_BASE_URL}/camiones/${movil.id}`, {
                method: 'DELETE',
                headers: authHeaders,
              });
              if (res.status === 204 || res.ok) {
                Alert.alert('✅ Eliminado', 'El móvil fue eliminado correctamente.');
                if (expandedId === movil.id) setExpandedId(null);
                await Promise.all([fetchMoviles(), fetchHerramientasStock()]);
              } else {
                const errData = await res.json().catch(() => ({}));
                Alert.alert(
                  '⚠️ No se pudo eliminar',
                  errData.error || 'Este móvil tiene controles históricos. Desactivalo en su lugar.'
                );
              }
            } catch (e) {
              console.error(e);
              Alert.alert('Error', 'Error de conexión.');
            }
          },
        },
      ]
    );
  };

  const handleDeleteCompartment = (movilId, compartment) => {
    Alert.alert(
      'Eliminar Compartimento',
      `¿Eliminar "${compartment.nombre_sector}"? Las herramientas asignadas volverán al stock.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await fetch(`${API_BASE_URL}/sectores/${compartment.id}`, {
                method: 'DELETE',
                headers: authHeaders,
              });
              if (res.status === 204 || res.ok) {
                await Promise.all([fetchInventory(movilId), fetchHerramientasStock()]);
              } else {
                const errData = await res.json().catch(() => ({}));
                Alert.alert(
                  '⚠️ No se pudo eliminar',
                  errData.error || 'No se pudo eliminar el compartimento.'
                );
              }
            } catch (e) {
              console.error(e);
              Alert.alert('Error', 'Error de conexión.');
            }
          },
        },
      ]
    );
  };

  const handleDeleteTool = (movilId, item) => {
    Alert.alert(
      'Quitar Herramienta',
      `¿Quitar "${item.nombre_herramienta}" (${item.cantidad_herramienta} uds) de este compartimento y devolverla al stock?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Quitar',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await fetch(`${API_BASE_URL}/camiones_inventario/${item.id}`, {
                method: 'DELETE',
                headers: authHeaders,
              });
              if (res.status === 204 || res.ok) {
                await Promise.all([fetchInventory(movilId), fetchHerramientasStock()]);
              } else {
                const errData = await res.json().catch(() => ({}));
                Alert.alert(
                  '⚠️ No se pudo quitar',
                  errData.error || 'No se pudo quitar la herramienta.'
                );
              }
            } catch (e) {
              console.error(e);
              Alert.alert('Error', 'Error de conexión.');
            }
          },
        },
      ]
    );
  };

  const handleSaveModal = async () => {
    const isToolAssign = modalType === 'NUEVA_HERRAMIENTA';
    const isToolEditQty = modalType === 'EDITAR_CANTIDAD_HERRAMIENTA';

    if (!isToolAssign && !isToolEditQty && !inputValue.trim()) {
      Alert.alert('Error', 'El nombre no puede estar vacío.');
      return;
    }

    if (isToolAssign) {
      if (!selectedToolId) {
        Alert.alert('Error', 'Seleccioná una herramienta del stock.');
        return;
      }
      const qty = parseInt(quantityValue, 10);
      if (isNaN(qty) || qty < 1) {
        Alert.alert('Error', 'Ingresá una cantidad válida (mínimo 1).');
        return;
      }
    }

    if (isToolEditQty) {
      const qty = parseInt(quantityValue, 10);
      if (isNaN(qty) || qty < 1) {
        Alert.alert('Error', 'Ingresá una cantidad válida (mínimo 1).');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (modalType === 'NUEVO_MOVIL') {
        const targetCuartelId = selectedCuartelId || resolveDefaultCuartelId();
        if (isSuperAdmin && isAllProvincial && !targetCuartelId) {
          Alert.alert('Error', 'Seleccioná el cuartel de destino.');
          return;
        }
        const headersPost = { ...authHeaders };
        if (isSuperAdmin && targetCuartelId) {
          headersPost['x-cuartel-id'] = targetCuartelId;
        }
        const res = await fetch(`${API_BASE_URL}/camiones`, {
          method: 'POST',
          headers: headersPost,
          body: JSON.stringify({
            nombre_camion: inputValue.trim(),
            ...(isSuperAdmin && targetCuartelId ? { cuartel_id: targetCuartelId } : {}),
          }),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          Alert.alert('Error', errData.error || 'No se pudo agregar el móvil.');
          return;
        }
        Alert.alert('✅ Éxito', 'El móvil se ha agregado correctamente.');
        await fetchMoviles();
      } else if (modalType === 'EDITAR_MOVIL') {
        const res = await fetch(`${API_BASE_URL}/camiones/${selectedMovilId}`, {
          method: 'PATCH',
          headers: authHeaders,
          body: JSON.stringify({ nombre_camion: inputValue.trim() }),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          Alert.alert('Error', errData.error || 'No se pudo actualizar el móvil.');
          return;
        }
        Alert.alert('✅ Éxito', 'Móvil actualizado correctamente.');
        await fetchMoviles();
      } else if (modalType === 'NUEVO_COMPARTIMENTO') {
        const res = await fetch(`${API_BASE_URL}/sectores`, {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            camionId: selectedMovilId,
            nombre_sector: inputValue.trim(),
          }),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          Alert.alert('Error', errData.error || 'No se pudo crear el compartimento.');
          return;
        }
        Alert.alert('✅ Éxito', 'El compartimento se ha guardado correctamente.');
        await fetchInventory(selectedMovilId);
      } else if (modalType === 'EDITAR_COMPARTIMENTO') {
        const res = await fetch(`${API_BASE_URL}/sectores/${selectedSectorId}`, {
          method: 'PATCH',
          headers: authHeaders,
          body: JSON.stringify({ nombre_sector: inputValue.trim() }),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          Alert.alert('Error', errData.error || 'No se pudo actualizar el compartimento.');
          return;
        }
        Alert.alert('✅ Éxito', 'Compartimento actualizado.');
        await fetchInventory(selectedMovilId);
      } else if (modalType === 'NUEVA_HERRAMIENTA') {
        const qty = parseInt(quantityValue, 10);
        const res = await fetch(`${API_BASE_URL}/camiones_inventario`, {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            camionId: selectedMovilId,
            sectorId: selectedSectorId,
            herramientaId: selectedToolId,
            cantidad: qty,
          }),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          Alert.alert('Error', errData.error || 'No se pudo asignar la herramienta.');
          return;
        }
        Alert.alert('✅ Éxito', 'La herramienta se ha asignado al compartimento.');
        await Promise.all([fetchInventory(selectedMovilId), fetchHerramientasStock()]);
      } else if (modalType === 'EDITAR_CANTIDAD_HERRAMIENTA') {
        const qty = parseInt(quantityValue, 10);
        const res = await fetch(`${API_BASE_URL}/camiones_inventario/${selectedInventarioId}`, {
          method: 'PATCH',
          headers: authHeaders,
          body: JSON.stringify({ cantidad: qty }),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          Alert.alert('Error', errData.error || 'No se pudo actualizar la cantidad.');
          return;
        }
        Alert.alert('✅ Éxito', 'Cantidad actualizada correctamente.');
        await Promise.all([fetchInventory(selectedMovilId), fetchHerramientasStock()]);
      }

      closeModal();
    } catch (e) {
      console.error(e);
      Alert.alert('Error', 'Error de conexión.');
    } finally {
      setSubmitting(false);
    }
  };

  const openModal = (type, options = {}) => {
    setModalType(type);
    setSelectedMovilId(options.movilId || null);
    setSelectedSectorId(options.sectorId || null);
    setSelectedInventarioId(options.inventarioId || null);
    setSelectedToolId(options.herramientaId || null);
    setSelectedCuartelId(options.cuartelId || resolveDefaultCuartelId());
    setEditingToolName(options.toolName || '');
    setInputValue(options.initialName || '');
    setQuantityValue(options.initialQty !== undefined ? String(options.initialQty) : '1');
    if (type === 'NUEVA_HERRAMIENTA') {
      fetchHerramientasStock();
    }
    setModalVisible(true);
  };

  const closeModal = () => {
    setModalVisible(false);
    setModalType(null);
    setInputValue('');
    setQuantityValue('1');
    setSelectedToolId(null);
    setSelectedSectorId(null);
    setSelectedInventarioId(null);
    setEditingToolName('');
  };

  const renderModalContent = () => {
    if (modalType === 'CHECKLIST') {
      return (
        <View style={styles.checklistModalContainer}>
          <View style={styles.checklistModalHeader}>
            <Text style={styles.checklistModalTitle}>CHECKLIST DE CONTROL</Text>
            <TouchableOpacity onPress={closeModal}>
              <MaterialCommunityIcons name="close" size={24} color="#94a3b8" />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={styles.checklistContent}>
            <View style={styles.emptyState}>
              <MaterialCommunityIcons name="check-all" size={48} color="#10b981" />
              <Text style={styles.emptyStateText}>
                Accedé al checklist diario de este móvil para registrar el control de inventario.
              </Text>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnConfirm, { marginTop: 24, width: '100%' }]}
                onPress={() => {
                  const movilId = selectedMovilId;
                  closeModal();
                  navigation.navigate('WeeklyChecklist', { camionId: movilId, initialTab: 'diario' });
                }}
              >
                <Text style={styles.modalBtnTextConfirm}>IR AL CHECKLIST COMPLETO</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      );
    }

    const modalMeta = {
      NUEVO_MOVIL: { title: 'NUEVO MÓVIL', placeholder: 'Ej. MÓVIL 03', icon: 'plus-circle' },
      EDITAR_MOVIL: { title: 'EDITAR MÓVIL', placeholder: 'Nombre del móvil', icon: 'pencil-circle' },
      NUEVO_COMPARTIMENTO: {
        title: 'NUEVO COMPARTIMENTO',
        placeholder: 'Ej. COMPARTIMENTO LATERAL IZQUIERDO',
        icon: 'plus-circle',
      },
      EDITAR_COMPARTIMENTO: {
        title: 'EDITAR COMPARTIMENTO',
        placeholder: 'Nombre del compartimento',
        icon: 'pencil-circle',
      },
      NUEVA_HERRAMIENTA: { title: 'ASIGNAR HERRAMIENTA', icon: 'wrench' },
      EDITAR_CANTIDAD_HERRAMIENTA: { title: 'EDITAR CANTIDAD', icon: 'pencil-circle' },
    }[modalType] || { title: '', placeholder: '', icon: 'plus-circle' };

    const isPickerModal =
      modalType === 'NUEVA_HERRAMIENTA' || modalType === 'EDITAR_CANTIDAD_HERRAMIENTA';
    const activeMovil = moviles.find((m) => m.id === selectedMovilId);
    const availableToolsForMovil =
      activeMovil?.cuartel_id
        ? herramientasStock.filter((t) => !t.cuartel_id || t.cuartel_id === activeMovil.cuartel_id)
        : herramientasStock;

    return (
      <View style={styles.modalCenteredView}>
        <View style={styles.modalView}>
          <View style={styles.modalHeader}>
            <MaterialCommunityIcons name={modalMeta.icon} size={24} color="#e11d48" />
            <Text style={styles.modalTitle}>{modalMeta.title}</Text>
          </View>

          {modalType === 'NUEVO_MOVIL' && isSuperAdmin && isAllProvincial && (
            <View style={{ marginBottom: 12 }}>
              <Text style={{ color: '#94a3b8', fontSize: 10, fontWeight: '800', marginBottom: 6, letterSpacing: 1 }}>
                CUARTEL DE DESTINO
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {cuartelesActivos.map((c) => {
                  const selected = selectedCuartelId === c.id;
                  return (
                    <TouchableOpacity
                      key={c.id}
                      onPress={() => setSelectedCuartelId(c.id)}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 7,
                        borderRadius: 6,
                        borderWidth: 1,
                        borderColor: selected ? '#38bdf8' : '#334155',
                        backgroundColor: selected ? 'rgba(56, 189, 248, 0.16)' : '#1e293b',
                      }}
                    >
                      <Text style={{ color: selected ? '#f8fafc' : '#94a3b8', fontSize: 11, fontWeight: '700' }}>
                        {c.codigo} · {c.ciudad}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          )}

          {isPickerModal ? (
            <ToolStockPicker
              tools={availableToolsForMovil}
              selectedToolId={selectedToolId}
              onSelectTool={setSelectedToolId}
              quantity={quantityValue}
              onChangeQuantity={setQuantityValue}
              loading={loadingStock}
              showSelector={modalType === 'NUEVA_HERRAMIENTA'}
              editingToolName={editingToolName}
            />
          ) : (
            <TextInput
              style={styles.modalInput}
              placeholder={modalMeta.placeholder}
              placeholderTextColor="#64748b"
              value={inputValue}
              onChangeText={setInputValue}
              autoCapitalize="characters"
            />
          )}

          <View style={styles.modalActions}>
            <TouchableOpacity
              style={[styles.modalBtn, styles.modalBtnCancel]}
              onPress={closeModal}
              disabled={submitting}
            >
              <Text style={styles.modalBtnTextCancel}>CANCELAR</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.modalBtn, styles.modalBtnConfirm, submitting && { opacity: 0.6 }]}
              onPress={handleSaveModal}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text style={styles.modalBtnTextConfirm}>GUARDAR</Text>
              )}
            </TouchableOpacity>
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
          <TouchableOpacity style={styles.iconBtn} onPress={() => navigation.goBack()}>
            <MaterialCommunityIcons name="arrow-left" size={20} color="#94a3b8" />
          </TouchableOpacity>
          <Text style={styles.topBarTitle}>AXON FIRE</Text>
        </View>
        <TouchableOpacity style={styles.iconBtn} onPress={handleLogout}>
          <MaterialCommunityIcons name="logout" size={20} color="#e11d48" />
        </TouchableOpacity>
      </View>

      <TacticalHeaderBar onPressCuarteles={() => navigation?.navigate?.('CuartelesRed')} />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <Text style={styles.subtitle}>SISTEMA INTEGRAL</Text>
        <Text style={styles.mainTitle}>CONTROL DE{'\n'}MÓVILES</Text>
        <Text style={styles.descText}>
          Gestioná la flota de móviles tácticos, sus compartimentos y el inventario de herramientas asignadas a cada uno.
        </Text>

        <TouchableOpacity style={styles.actionBtn} onPress={() => openModal('NUEVO_MOVIL')}>
          <MaterialCommunityIcons name="truck-plus" size={20} color="#fff" />
          <Text style={styles.actionBtnText}>AGREGAR NUEVO MÓVIL</Text>
        </TouchableOpacity>

        {loading ? (
          <ActivityIndicator size="large" color="#dc2626" style={{ marginTop: 40 }} />
        ) : moviles.length === 0 ? (
          <View style={styles.emptyState}>
            <MaterialCommunityIcons name="truck-remove-outline" size={48} color="#334155" />
            <Text style={styles.emptyStateText}>No hay móviles registrados</Text>
          </View>
        ) : (
          moviles.map((movil) => {
            const isExpanded = expandedId === movil.id;
            const isActivo = (movil.estado || 'ACTIVO') === 'ACTIVO';
            const inventory = movilesInventory[movil.id] || [];

            return (
              <View key={movil.id} style={[styles.vehicleCard, isExpanded && styles.vehicleCardActive]}>
                <TouchableOpacity
                  style={styles.vehicleHeader}
                  activeOpacity={0.8}
                  onPress={() => toggleExpand(movil.id)}
                >
                  <View style={[styles.vehicleHeaderLeft, { flex: 1 }]}>
                    <MaterialCommunityIcons
                      name="fire-truck"
                      size={24}
                      color={!isActivo ? '#475569' : isExpanded ? '#e11d48' : '#94a3b8'}
                    />
                    <Text
                      style={[styles.vehicleName, !isActivo && { color: '#64748b' }]}
                      numberOfLines={1}
                    >
                      {movil.nombre_camion?.toUpperCase()}
                    </Text>
                    {(movil.cuartel?.codigo || movil.cuartel_id) && (
                      <View style={[styles.statusBadge, { backgroundColor: 'rgba(56,189,248,0.14)' }]}>
                        <Text style={[styles.statusBadgeText, { color: '#38bdf8' }]}>
                          {movil.cuartel?.codigo ||
                            cuarteles.find((c) => c.id === movil.cuartel_id)?.codigo ||
                            movil.cuartel_id}
                        </Text>
                      </View>
                    )}
                    <View
                      style={[
                        styles.statusBadge,
                        { backgroundColor: isActivo ? 'rgba(34,197,94,0.15)' : 'rgba(100,116,139,0.2)' },
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusBadgeText,
                          { color: isActivo ? '#4ade80' : '#94a3b8' },
                        ]}
                      >
                        {isActivo ? 'ACTIVO' : 'INACTIVO'}
                      </Text>
                    </View>
                  </View>
                  <MaterialCommunityIcons
                    name={isExpanded ? 'chevron-up' : 'chevron-down'}
                    size={24}
                    color="#64748b"
                  />
                </TouchableOpacity>

                {isExpanded && (
                  <View style={styles.vehicleDetails}>
                    <View style={styles.crudActionsBar}>
                      <TouchableOpacity
                        style={[styles.crudBtn, styles.crudBtnBlue]}
                        onPress={() =>
                          openModal('EDITAR_MOVIL', {
                            movilId: movil.id,
                            initialName: movil.nombre_camion,
                          })
                        }
                      >
                        <MaterialCommunityIcons name="pencil-outline" size={14} color="#93c5fd" />
                        <Text style={[styles.crudBtnText, { color: '#93c5fd' }]}>RENOMBRAR</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[
                          styles.crudBtn,
                          isActivo ? styles.crudBtnAmber : styles.crudBtnGreen,
                        ]}
                        onPress={() => handleToggleMovilEstado(movil)}
                      >
                        <MaterialCommunityIcons
                          name={isActivo ? 'pause-circle-outline' : 'play-circle-outline'}
                          size={14}
                          color={isActivo ? '#fbbf24' : '#34d399'}
                        />
                        <Text
                          style={[
                            styles.crudBtnText,
                            { color: isActivo ? '#fbbf24' : '#34d399' },
                          ]}
                        >
                          {isActivo ? 'DESACTIVAR' : 'ACTIVAR'}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.crudBtn, styles.crudBtnRed]}
                        onPress={() => handleDeleteMovil(movil)}
                      >
                        <MaterialCommunityIcons name="trash-can-outline" size={14} color="#f87171" />
                        <Text style={[styles.crudBtnText, { color: '#f87171' }]}>ELIMINAR</Text>
                      </TouchableOpacity>
                    </View>

                    <Text style={styles.sectionTitle}>COMPARTIMENTOS Y HERRAMIENTAS</Text>

                    {inventory.length === 0 ? (
                      <Text style={[styles.descText, { marginBottom: 12 }]}>
                        No hay compartimentos asignados.
                      </Text>
                    ) : (
                      inventory.map((compartment) => (
                        <View key={compartment.id} style={styles.compartmentCard}>
                          <View style={styles.compartmentHeader}>
                            <Text style={[styles.compartmentName, { flex: 1 }]}>
                              {compartment.nombre_sector}
                            </Text>
                            <View style={styles.inlineIconActions}>
                              <TouchableOpacity
                                style={styles.smallIconBtn}
                                onPress={() =>
                                  openModal('EDITAR_COMPARTIMENTO', {
                                    movilId: movil.id,
                                    sectorId: compartment.id,
                                    initialName: compartment.nombre_sector,
                                  })
                                }
                              >
                                <MaterialCommunityIcons name="pencil-outline" size={15} color="#93c5fd" />
                              </TouchableOpacity>
                              <TouchableOpacity
                                style={styles.smallIconBtn}
                                onPress={() => handleDeleteCompartment(movil.id, compartment)}
                              >
                                <MaterialCommunityIcons name="trash-can-outline" size={15} color="#f87171" />
                              </TouchableOpacity>
                            </View>
                          </View>

                          {compartment.herramientas.length === 0 ? (
                            <Text style={{ color: '#475569', fontSize: 11, marginBottom: 8 }}>
                              Sin herramientas en este compartimento.
                            </Text>
                          ) : (
                            compartment.herramientas.map((herramienta) => (
                              <View key={herramienta.id} style={styles.toolItem}>
                                <MaterialCommunityIcons name="wrench" size={14} color="#64748b" />
                                <Text style={styles.toolName}>{herramienta.nombre_herramienta}</Text>
                                <Text style={styles.qtyBadge}>{herramienta.cantidad_herramienta} uds</Text>
                                <TouchableOpacity
                                  style={styles.smallIconBtn}
                                  onPress={() =>
                                    openModal('EDITAR_CANTIDAD_HERRAMIENTA', {
                                      movilId: movil.id,
                                      inventarioId: herramienta.id,
                                      toolName: herramienta.nombre_herramienta,
                                      initialQty: herramienta.cantidad_herramienta,
                                    })
                                  }
                                >
                                  <MaterialCommunityIcons name="pencil-outline" size={14} color="#93c5fd" />
                                </TouchableOpacity>
                                <TouchableOpacity
                                  style={styles.smallIconBtn}
                                  onPress={() => handleDeleteTool(movil.id, herramienta)}
                                >
                                  <MaterialCommunityIcons name="close-circle-outline" size={15} color="#f87171" />
                                </TouchableOpacity>
                              </View>
                            ))
                          )}

                          <TouchableOpacity
                            style={styles.addToolBtn}
                            onPress={() =>
                              openModal('NUEVA_HERRAMIENTA', {
                                movilId: movil.id,
                                sectorId: compartment.id,
                              })
                            }
                          >
                            <MaterialCommunityIcons name="plus-box-outline" size={16} color="#93c5fd" />
                            <Text style={[styles.addToolText, { color: '#93c5fd' }]}>
                              AGREGAR HERRAMIENTA
                            </Text>
                          </TouchableOpacity>
                        </View>
                      ))
                    )}

                    <TouchableOpacity
                      style={styles.addCompartmentBtn}
                      onPress={() =>
                        openModal('NUEVO_COMPARTIMENTO', {
                          movilId: movil.id,
                        })
                      }
                    >
                      <MaterialCommunityIcons name="layers-plus" size={18} color="#fff" />
                      <Text style={styles.addCompartmentText}>NUEVO COMPARTIMENTO</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.executeChecklistBtn}
                      onPress={() => openModal('CHECKLIST', { movilId: movil.id })}
                    >
                      <MaterialCommunityIcons name="clipboard-check-outline" size={20} color="#fff" />
                      <Text style={styles.executeChecklistText}>EJECUTAR CHECKLIST DE CONTROL</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            );
          })
        )}
      </ScrollView>

      <Modal
        animationType="fade"
        transparent={true}
        visible={modalVisible}
        onRequestClose={closeModal}
      >
        {renderModalContent()}
      </Modal>
    </View>
  );
}
