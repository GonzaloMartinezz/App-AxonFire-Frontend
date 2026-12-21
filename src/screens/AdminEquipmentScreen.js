import React, { useState, useEffect } from "react";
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
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { API_BASE_URL } from "../config/api";
import { useAuth } from "../context/AuthContext";
import TacticalHeaderBar from "../components/TacticalHeaderBar";
import { styles } from "../styles/AdminEquipmentScreenStyles";

export default function AdminEquipmentScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const {
    user,
    token,
    logout,
    isSuperAdmin,
    isAllProvincial,
    activeCuartelId,
    activeCuartel,
    cuarteles,
    getAuthHeaders,
  } = useAuth();
  const cuartelesActivos = (cuarteles || []).filter((c) => c.activo !== false);

  const [herramientas, setHerramientas] = useState([]);
  const [loadingBase, setLoadingBase] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);

  // Form states for creating/editing equipment
  const [formVisible, setFormVisible] = useState(false);
  const [editingTool, setEditingTool] = useState(null);
  const [formNombre, setFormNombre] = useState('');
  const [formCantidad, setFormCantidad] = useState('');
  const [formCuartelId, setFormCuartelId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const isAdmin = user?.rol === 'ADMIN' || user?.rol === 'SUPERADMIN';

  const resolveDefaultCuartelId = () =>
    (activeCuartelId && activeCuartelId !== 'ALL' ? activeCuartelId : null) ||
    user?.cuartel_id ||
    cuartelesActivos[0]?.id ||
    'cuartel_yb';

  const handleAddEquipmentPress = () => {
    if (isAdmin) {
      setEditingTool(null);
      setFormNombre('');
      setFormCantidad('');
      setFormCuartelId(resolveDefaultCuartelId());
      setFormVisible(true);
    } else {
      Alert.alert(
        "Información",
        "Para agregar equipos contactá al administrador del cuartel."
      );
    }
  };

  const handleEditEquipmentPress = (tool) => {
    setEditingTool(tool);
    setFormNombre(tool.nombre_herramienta || '');
    setFormCantidad(String(tool.cantidad_disponible ?? 0));
    setFormVisible(true);
  };

  const handleDeleteEquipment = (tool) => {
    Alert.alert(
      "Eliminar Equipo",
      `¿Estás seguro que deseas eliminar "${tool.nombre_herramienta}"? Esta acción no se puede deshacer.`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Eliminar",
          style: "destructive",
          onPress: async () => {
            try {
              const res = await fetch(`${API_BASE_URL}/herramientas/${tool.id}`, {
                method: 'DELETE',
                headers: {
                  'Content-Type': 'application/json',
                  ...getAuthHeaders(),
                  ...(token ? { Authorization: `Bearer ${token}` } : {}),
                },
              });
              if (res.status === 204 || res.ok) {
                Alert.alert("Éxito", "Equipo eliminado correctamente.");
                fetchHerramientas();
              } else {
                const errData = await res.json().catch(() => ({}));
                Alert.alert(
                  "No se pudo eliminar",
                  errData.error || "Este equipo no puede eliminarse porque está en uso o tiene controles registrados."
                );
              }
            } catch (err) {
              console.error("Error deleting equipment:", err);
              Alert.alert("Error", "No se pudo conectar al servidor.");
            }
          },
        },
      ]
    );
  };

  const handleSubmitForm = async () => {
    if (!formNombre.trim()) {
      Alert.alert("Error", "Por favor ingresa el nombre del equipo.");
      return;
    }
    const qty = parseInt(formCantidad, 10);
    if (isNaN(qty) || qty < 0) {
      Alert.alert("Error", "Por favor ingresa una cantidad válida.");
      return;
    }

    const isEditing = Boolean(editingTool?.id);
    const targetCuartelId = formCuartelId || resolveDefaultCuartelId();
    if (!isEditing && isSuperAdmin && isAllProvincial && !targetCuartelId) {
      Alert.alert("Error", "Seleccioná el cuartel de destino.");
      return;
    }

    setSubmitting(true);
    try {
      const url = isEditing
        ? `${API_BASE_URL}/herramientas/${editingTool.id}`
        : `${API_BASE_URL}/herramientas/`;
      const headers = {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      };
      if (!isEditing && isSuperAdmin && targetCuartelId) {
        headers['x-cuartel-id'] = targetCuartelId;
      }

      const res = await fetch(url, {
        method: isEditing ? 'PATCH' : 'POST',
        headers,
        body: JSON.stringify({
          nombre_herramienta: formNombre.trim(),
          cantidad_disponible: qty,
          ...(!isEditing && isSuperAdmin && targetCuartelId ? { cuartel_id: targetCuartelId } : {}),
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Error ${res.status}`);
      }

      Alert.alert(
        "Éxito",
        isEditing ? "Equipo actualizado correctamente." : "Equipo registrado correctamente."
      );
      setFormVisible(false);
      setEditingTool(null);
      fetchHerramientas();
    } catch (err) {
      console.error("Error saving equipment:", err);
      Alert.alert("Error", err.message || "Error al guardar el equipo.");
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    fetchHerramientas();
  }, [activeCuartelId]);

  const fetchHerramientas = async () => {
    setLoadingBase(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`${API_BASE_URL}/herramientas/?t=${Date.now()}`, {
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeaders(),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      if (!res.ok) {
        throw new Error(`Error ${res.status}`);
      }
      const data = await res.json();
      setHerramientas(Array.isArray(data) ? data : []);
    } catch (e) {
      console.warn("Error fetching herramientas:", e);
      setErrorMsg("No se pudo cargar el inventario desde el servidor.");
      setHerramientas([]);
    } finally {
      setLoadingBase(false);
    }
  };

  const getStockColor = (qty) =>
    qty > 5 ? "#22c55e" : qty > 0 ? "#eab308" : "#dc2626";
  const getStockLabel = (qty) =>
    qty > 5 ? "ÓPTIMO" : qty > 0 ? "BAJO" : "SIN STOCK";

  const confirmLogout = () => {
    if (Platform.OS === 'web') {
      logout();
      return;
    }
    Alert.alert("Cerrar Sesión", "¿Estás seguro que deseas cerrar sesión?", [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Confirmar",
        onPress: () => logout(),
        style: "destructive",
      },
    ]);
  };

  return (
    <View style={styles.container}>
      <StatusBar style="light" backgroundColor="#16181d" />

      {/* Top Bar */}
      <View
        style={[
          styles.topBar,
          { paddingTop: insets.top + (Platform.OS === "android" ? 20 : 10) },
        ]}
      >
        <View style={styles.topBarLeft}>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => navigation.goBack()}
          >
            <MaterialCommunityIcons
              name="arrow-left"
              size={20}
              color="#94a3b8"
            />
          </TouchableOpacity>
          <Text style={styles.topBarTitle}>AXON FIRE</Text>
        </View>
        <View style={styles.topBarRight}>
          <TouchableOpacity style={styles.iconBtn} onPress={confirmLogout}>
            <MaterialCommunityIcons name="logout" size={20} color="#e11d48" />
          </TouchableOpacity>
        </View>
      </View>

      <TacticalHeaderBar onPressCuarteles={() => navigation?.navigate?.('CuartelesRed')} />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Header Section */}
        <Text style={styles.subtitle}>MANDO Y CONTROL</Text>
        <Text style={styles.mainTitle}>GESTIÓN DE{"\n"}EQUIPOS</Text>
        <Text style={styles.descText}>
          {isAllProvincial
            ? "Supervisión consolidada de activos críticos en todos los cuarteles de la provincia."
            : `Supervisión en tiempo real de los activos críticos${activeCuartel?.nombre ? ` de ${activeCuartel.nombre} (${activeCuartel.codigo})` : ''}.`}
        </Text>

        <TouchableOpacity
          style={styles.actionBtn}
          onPress={handleAddEquipmentPress}
        >
          <MaterialCommunityIcons name="plus-circle" size={20} color="#fff" />
          <Text style={styles.actionBtnText}>AGREGAR EQUIPO</Text>
        </TouchableOpacity>

        <View style={styles.baseHeader}>
          <MaterialCommunityIcons name="warehouse" size={20} color="#93c5fd" />
          <Text style={styles.baseHeaderText}>
            {isAllProvincial
              ? "STOCK PROVINCIAL (TODOS LOS CUARTELES)"
              : activeCuartel?.codigo
                ? `STOCK · ${activeCuartel.codigo}`
                : "STOCK DEL CUARTEL"}
          </Text>
        </View>

        {loadingBase ? (
          <View style={{ alignItems: "center", paddingVertical: 40 }}>
            <ActivityIndicator size="large" color="#dc2626" />
            <Text
              style={{
                color: "#94a3b8",
                marginTop: 12,
                fontSize: 12,
                fontWeight: "600",
              }}
            >
              Cargando inventario...
            </Text>
          </View>
        ) : errorMsg ? (
          <View style={{ alignItems: "center", paddingVertical: 40 }}>
            <MaterialCommunityIcons name="wifi-off" size={44} color="#ef4444" />
            <Text style={{ color: "#f87171", marginTop: 12, fontSize: 13, fontWeight: "600", textAlign: "center" }}>
              {errorMsg}
            </Text>
            <TouchableOpacity
              style={[styles.actionBtn, { marginTop: 16, paddingHorizontal: 20, marginBottom: 0 }]}
              onPress={fetchHerramientas}
            >
              <Text style={styles.actionBtnText}>REINTENTAR</Text>
            </TouchableOpacity>
          </View>
        ) : herramientas.length === 0 ? (
          <View style={{ alignItems: "center", paddingVertical: 40 }}>
            <MaterialCommunityIcons
              name="package-variant"
              size={48}
              color="#334155"
            />
            <Text
              style={{
                color: "#94a3b8",
                marginTop: 12,
                fontSize: 13,
                fontWeight: "600",
              }}
            >
              No hay herramientas registradas
            </Text>
          </View>
        ) : (
          herramientas.map((h) => {
            const stockColor = getStockColor(h.cantidad_disponible);
            const stockLabel = getStockLabel(h.cantidad_disponible);
            const maxQty = Math.max(
              ...herramientas.map((x) => x.cantidad_disponible || 1),
              1,
            );
            const barWidth = `${Math.round(((h.cantidad_disponible || 0) / maxQty) * 100)}%`;
            return (
              <View key={h.id} style={styles.toolCard}>
                <View style={styles.toolHeader}>
                  <View
                    style={[
                      styles.toolIconBox,
                      { backgroundColor: `${stockColor}20` },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name="package-variant-closed"
                      size={20}
                      color={stockColor}
                    />
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    {(h.cuartel?.codigo || h.cuartel_id) && (
                      <View style={[styles.toolBadge, { backgroundColor: 'rgba(56, 189, 248, 0.16)' }]}>
                        <Text style={[styles.toolBadgeText, { color: '#38bdf8' }]}>
                          {h.cuartel?.codigo ||
                            cuarteles.find((c) => c.id === h.cuartel_id)?.codigo ||
                            h.cuartel_id}
                        </Text>
                      </View>
                    )}
                    <View
                      style={[
                        styles.toolBadge,
                        { backgroundColor: `${stockColor}20` },
                      ]}
                    >
                      <Text style={[styles.toolBadgeText, { color: stockColor }]}>
                        {h.cantidad_disponible} UDS
                      </Text>
                    </View>
                  </View>
                </View>
                <Text style={styles.toolName}>{h.nombre_herramienta}</Text>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    marginTop: 12,
                  }}
                >
                  <View
                    style={[styles.dotSmall, { backgroundColor: stockColor }]}
                  />
                  <Text
                    style={[styles.toolStatusTextWhite, { color: stockColor }]}
                  >
                    {stockLabel}
                  </Text>
                </View>
                <View style={[styles.barBgRed, { marginTop: 8 }]}>
                  <View
                    style={[
                      styles.barFill,
                      { width: barWidth, backgroundColor: stockColor },
                    ]}
                  />
                </View>
                {isAdmin && (
                  <View style={styles.toolCardActions}>
                    <TouchableOpacity
                      style={[styles.toolActionBtn, styles.toolActionBtnEdit]}
                      onPress={() => handleEditEquipmentPress(h)}
                    >
                      <MaterialCommunityIcons name="pencil-outline" size={14} color="#93c5fd" />
                      <Text style={[styles.toolActionBtnText, { color: "#93c5fd" }]}>EDITAR</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.toolActionBtn, styles.toolActionBtnDelete]}
                      onPress={() => handleDeleteEquipment(h)}
                    >
                      <MaterialCommunityIcons name="trash-can-outline" size={14} color="#f87171" />
                      <Text style={[styles.toolActionBtnText, { color: "#f87171" }]}>ELIMINAR</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            );
          })
        )}

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* Creation / Edition Modal for ADMINs */}
      <Modal
        animationType="fade"
        transparent={true}
        visible={formVisible}
        onRequestClose={() => setFormVisible(false)}
      >
        <View style={styles.modalCenteredView}>
          <View style={styles.modalView}>
            <View style={styles.modalHeader}>
              <MaterialCommunityIcons
                name={editingTool ? "pencil-circle" : "plus-circle"}
                size={24}
                color="#e11d48"
              />
              <Text style={styles.modalTitle}>
                {editingTool ? "EDITAR EQUIPO" : "NUEVO EQUIPO"}
              </Text>
            </View>
            <Text style={styles.modalDesc}>
              {editingTool
                ? "Modificá el nombre o la cantidad disponible en el stock del cuartel."
                : "Completa los campos para registrar un nuevo equipo de respuesta táctica en el cuartel."}
            </Text>

            {!editingTool && isSuperAdmin && isAllProvincial && (
              <View style={{ marginBottom: 14 }}>
                <Text style={{ color: '#94a3b8', fontSize: 10, fontWeight: '800', marginBottom: 6, letterSpacing: 1 }}>
                  CUARTEL DE DESTINO
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {cuartelesActivos.map((c) => {
                    const selected = formCuartelId === c.id;
                    return (
                      <TouchableOpacity
                        key={c.id}
                        onPress={() => setFormCuartelId(c.id)}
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

            <Text style={{ color: '#94a3b8', fontSize: 10, fontWeight: '800', marginBottom: 6, letterSpacing: 1 }}>NOMBRE DEL EQUIPO</Text>
            <TextInput
              style={styles.modalInput}
              placeholder="Ej. Extintor Co2 5kg"
              placeholderTextColor="#64748b"
              value={formNombre}
              onChangeText={setFormNombre}
            />

            <Text style={{ color: '#94a3b8', fontSize: 10, fontWeight: '800', marginBottom: 6, letterSpacing: 1 }}>CANTIDAD DISPONIBLE</Text>
            <TextInput
              style={styles.modalInput}
              placeholder="Ej. 10"
              placeholderTextColor="#64748b"
              value={formCantidad}
              onChangeText={text => setFormCantidad(text.replace(/[^0-9]/g, ''))}
              keyboardType="numeric"
            />

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnCancel]}
                onPress={() => {
                  setFormVisible(false);
                  setEditingTool(null);
                }}
                disabled={submitting}
              >
                <Text style={styles.modalBtnTextCancel}>CANCELAR</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnConfirm, submitting && { opacity: 0.6 }]}
                onPress={handleSubmitForm}
                disabled={submitting}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.modalBtnTextConfirm}>
                    {editingTool ? "GUARDAR CAMBIOS" : "REGISTRAR"}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
