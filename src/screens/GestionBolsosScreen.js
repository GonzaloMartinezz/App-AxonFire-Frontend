import React, { useState, useEffect, useCallback } from "react";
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
import { useFocusEffect } from "@react-navigation/native";
import { API_BASE_URL } from "../config/api";
import { useAuth } from "../context/AuthContext";
import TacticalHeaderBar from "../components/TacticalHeaderBar";
import { styles } from "../styles/GestionBolsosScreenStyles";
import ToolStockPicker from "../components/ToolStockPicker";

export default function GestionBolsosScreen({ navigation }) {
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
    "Content-Type": "application/json",
    ...getAuthHeaders(),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  const handleLogout = () => {
    if (Platform.OS === "web") {
      logout();
      return;
    }
    Alert.alert(
      "Cerrar Sesión",
      "¿Estás seguro que deseas cerrar sesión?",
      [
        { text: "Cancelar", style: "cancel" },
        { text: "Confirmar", onPress: () => logout(), style: "destructive" },
      ]
    );
  };

  const [bolsos, setBolsos] = useState([]);
  const [loading, setLoading] = useState(false);
  const [expandedId, setExpandedId] = useState(null);

  // 'NUEVO_BOLSO' | 'EDITAR_BOLSO' | 'NUEVA_HERRAMIENTA' | 'EDITAR_CANTIDAD_HERRAMIENTA'
  const [modalType, setModalType] = useState(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [inputValue, setInputValue] = useState("");
  const [quantityValue, setQuantityValue] = useState("1");
  const [selectedBolsoId, setSelectedBolsoId] = useState(null);
  const [selectedInventarioId, setSelectedInventarioId] = useState(null);
  const [selectedToolId, setSelectedToolId] = useState(null);
  const [selectedCuartelId, setSelectedCuartelId] = useState("");
  const [editingToolName, setEditingToolName] = useState("");

  const [herramientasStock, setHerramientasStock] = useState([]);
  const [loadingStock, setLoadingStock] = useState(false);

  const [bolsosInventory, setBolsosInventory] = useState({});

  const resolveDefaultCuartelId = () =>
    (activeCuartelId && activeCuartelId !== "ALL" ? activeCuartelId : null) ||
    user?.cuartel_id ||
    cuartelesActivos[0]?.id ||
    "cuartel_yb";

  useEffect(() => {
    setExpandedId(null);
    setBolsosInventory({});
    fetchBolsos();
    fetchHerramientasStock();
  }, [activeCuartelId]);

  useFocusEffect(
    useCallback(() => {
      fetchHerramientasStock();
    }, [token, activeCuartelId])
  );

  const fetchBolsos = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/bolsos?t=${Date.now()}`, {
        headers: authHeaders,
      });
      if (res.ok) {
        const data = await res.json();
        setBolsos(Array.isArray(data) ? data : []);
      }
    } catch (e) {
      console.warn("Error fetching bolsos:", e);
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
      console.warn("Error fetching herramientas stock:", e);
    } finally {
      setLoadingStock(false);
    }
  };

  const fetchInventory = async (idBolso) => {
    try {
      const res = await fetch(
        `${API_BASE_URL}/bolsos_inventario/bolso/${idBolso}?t=${Date.now()}`,
        { headers: authHeaders }
      );
      if (res.ok) {
        const data = await res.json();
        setBolsosInventory((prev) => ({
          ...prev,
          [idBolso]: Array.isArray(data) ? data : [],
        }));
      }
    } catch (e) {
      console.warn("Error fetching inventory:", e);
    }
  };

  const toggleExpand = async (idBolso) => {
    if (expandedId === idBolso) {
      setExpandedId(null);
    } else {
      setExpandedId(idBolso);
      await fetchInventory(idBolso);
    }
  };

  const handleToggleBolsoEstado = async (bolso) => {
    const nuevoEstado = (bolso.estado || "ACTIVO") === "ACTIVO" ? "INACTIVO" : "ACTIVO";
    try {
      const res = await fetch(`${API_BASE_URL}/bolsos/${bolso.id}`, {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ estado: nuevoEstado }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        Alert.alert("Error", errData.error || "No se pudo actualizar el estado del bolso.");
        return;
      }
      await fetchBolsos();
    } catch (e) {
      console.error(e);
      Alert.alert("Error", "No se pudo conectar con el servidor.");
    }
  };

  const handleDeleteBolso = (bolso) => {
    Alert.alert(
      "Eliminar Bolso",
      `¿Estás seguro de eliminar "${bolso.nombre_bolso?.toUpperCase()}"? Los materiales asignados volverán al stock.`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Eliminar",
          style: "destructive",
          onPress: async () => {
            try {
              const res = await fetch(`${API_BASE_URL}/bolsos/${bolso.id}`, {
                method: "DELETE",
                headers: authHeaders,
              });
              if (res.status === 204 || res.ok) {
                Alert.alert("✅ Eliminado", "El bolso fue eliminado correctamente.");
                if (expandedId === bolso.id) setExpandedId(null);
                await Promise.all([fetchBolsos(), fetchHerramientasStock()]);
              } else {
                const errData = await res.json().catch(() => ({}));
                Alert.alert(
                  "⚠️ No se pudo eliminar",
                  errData.error || "Este bolso tiene controles históricos. Desactivalo en su lugar."
                );
              }
            } catch (e) {
              console.error(e);
              Alert.alert("Error", "No se pudo conectar al servidor.");
            }
          },
        },
      ]
    );
  };

  const removeTool = (bolsoId, item) => {
    const toolName =
      item.herramientaId?.nombre_herramienta ||
      item.herramienta?.nombre_herramienta ||
      "este material";
    Alert.alert(
      "Quitar Material",
      `¿Quitar "${toolName}" (${item.cantidad_herramienta || 1} uds) del bolso y devolverlo al stock?`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Quitar",
          style: "destructive",
          onPress: async () => {
            try {
              const res = await fetch(`${API_BASE_URL}/bolsos_inventario/${item.id}`, {
                method: "DELETE",
                headers: authHeaders,
              });
              if (res.status === 204 || res.ok) {
                await Promise.all([fetchInventory(bolsoId), fetchHerramientasStock()]);
              } else {
                const errData = await res.json().catch(() => ({}));
                Alert.alert(
                  "⚠️ No se pudo quitar",
                  errData.error || "No se pudo quitar el material del bolso."
                );
              }
            } catch (e) {
              console.error(e);
              Alert.alert("Error", "No se pudo conectar con el servidor.");
            }
          },
        },
      ]
    );
  };

  const handleSaveModal = async () => {
    const isToolAssign = modalType === "NUEVA_HERRAMIENTA";
    const isToolEditQty = modalType === "EDITAR_CANTIDAD_HERRAMIENTA";

    if (!isToolAssign && !isToolEditQty && !inputValue.trim()) {
      Alert.alert("Error", "El nombre del bolso no puede estar vacío.");
      return;
    }

    if (isToolAssign) {
      if (!selectedToolId) {
        Alert.alert("Error", "Seleccioná un material del stock.");
        return;
      }
      const qty = parseInt(quantityValue, 10);
      if (isNaN(qty) || qty < 1) {
        Alert.alert("Error", "Ingresá una cantidad válida (mínimo 1).");
        return;
      }
    }

    if (isToolEditQty) {
      const qty = parseInt(quantityValue, 10);
      if (isNaN(qty) || qty < 1) {
        Alert.alert("Error", "Ingresá una cantidad válida (mínimo 1).");
        return;
      }
    }

    setSubmitting(true);
    try {
      if (modalType === "NUEVO_BOLSO") {
        const targetCuartelId = selectedCuartelId || resolveDefaultCuartelId();
        if (isSuperAdmin && isAllProvincial && !targetCuartelId) {
          Alert.alert("Error", "Seleccioná el cuartel de destino.");
          return;
        }
        const headersPost = { ...authHeaders };
        if (isSuperAdmin && targetCuartelId) {
          headersPost["x-cuartel-id"] = targetCuartelId;
        }
        const res = await fetch(`${API_BASE_URL}/bolsos`, {
          method: "POST",
          headers: headersPost,
          body: JSON.stringify({
            nombre_bolso: inputValue.trim(),
            estado: "ACTIVO",
            ...(isSuperAdmin && targetCuartelId ? { cuartel_id: targetCuartelId } : {}),
          }),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          Alert.alert("Error", errData.error || "No se pudo agregar el bolso.");
          return;
        }
        Alert.alert("✅ Éxito", "El bolso se ha agregado correctamente.");
        await fetchBolsos();
      } else if (modalType === "EDITAR_BOLSO") {
        const res = await fetch(`${API_BASE_URL}/bolsos/${selectedBolsoId}`, {
          method: "PATCH",
          headers: authHeaders,
          body: JSON.stringify({ nombre_bolso: inputValue.trim() }),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          Alert.alert("Error", errData.error || "No se pudo actualizar el bolso.");
          return;
        }
        Alert.alert("✅ Éxito", "Bolso actualizado correctamente.");
        await fetchBolsos();
      } else if (modalType === "NUEVA_HERRAMIENTA") {
        const qty = parseInt(quantityValue, 10);
        const res = await fetch(`${API_BASE_URL}/bolsos_inventario`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({
            bolsoId: selectedBolsoId,
            herramientaId: selectedToolId,
            cantidad: qty,
          }),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          Alert.alert("Error", errData.error || "No se pudo asignar el material.");
          return;
        }
        Alert.alert("✅ Éxito", "El material se ha asignado correctamente al bolso.");
        await Promise.all([fetchInventory(selectedBolsoId), fetchHerramientasStock()]);
      } else if (modalType === "EDITAR_CANTIDAD_HERRAMIENTA") {
        const qty = parseInt(quantityValue, 10);
        const res = await fetch(`${API_BASE_URL}/bolsos_inventario/${selectedInventarioId}`, {
          method: "PATCH",
          headers: authHeaders,
          body: JSON.stringify({ cantidad: qty }),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          Alert.alert("Error", errData.error || "No se pudo actualizar la cantidad.");
          return;
        }
        Alert.alert("✅ Éxito", "Cantidad actualizada correctamente.");
        await Promise.all([fetchInventory(selectedBolsoId), fetchHerramientasStock()]);
      }

      closeModal();
    } catch (e) {
      console.error(e);
      Alert.alert("Error", "No se pudo procesar la solicitud.");
    } finally {
      setSubmitting(false);
    }
  };

  const openModal = (type, options = {}) => {
    if (type === "CHECKLIST") {
      navigation.navigate("ChecklistBolsos", {
        bolsoId: options.bolsoId,
      });
      return;
    }

    setModalType(type);
    setSelectedBolsoId(options.bolsoId || null);
    setSelectedInventarioId(options.inventarioId || null);
    setSelectedToolId(options.herramientaId || null);
    setSelectedCuartelId(options.cuartelId || resolveDefaultCuartelId());
    setEditingToolName(options.toolName || "");
    setInputValue(options.initialName || "");
    setQuantityValue(options.initialQty !== undefined ? String(options.initialQty) : "1");
    if (type === "NUEVA_HERRAMIENTA") {
      fetchHerramientasStock();
    }
    setModalVisible(true);
  };

  const closeModal = () => {
    setModalVisible(false);
    setModalType(null);
    setInputValue("");
    setQuantityValue("1");
    setSelectedToolId(null);
    setSelectedInventarioId(null);
    setEditingToolName("");
  };

  const renderModalContent = () => {
    const modalMeta = {
      NUEVO_BOLSO: { title: "NUEVO BOLSO / KIT", placeholder: "Ej. BOLSO TRAUMA A", icon: "bag-personal" },
      EDITAR_BOLSO: { title: "EDITAR BOLSO", placeholder: "Nombre del bolso", icon: "pencil-circle" },
      NUEVA_HERRAMIENTA: { title: "ASIGNAR MATERIAL", icon: "wrench" },
      EDITAR_CANTIDAD_HERRAMIENTA: { title: "EDITAR CANTIDAD", icon: "pencil-circle" },
    }[modalType] || { title: "", placeholder: "", icon: "bag-personal" };

    const isPickerModal =
      modalType === "NUEVA_HERRAMIENTA" || modalType === "EDITAR_CANTIDAD_HERRAMIENTA";
    const activeBolso = bolsos.find((b) => b.id === selectedBolsoId);
    const availableToolsForBolso =
      activeBolso?.cuartel_id
        ? herramientasStock.filter((t) => !t.cuartel_id || t.cuartel_id === activeBolso.cuartel_id)
        : herramientasStock;

    return (
      <View style={styles.modalView}>
        <View style={styles.modalHeader}>
          <MaterialCommunityIcons name={modalMeta.icon} size={24} color="#e11d48" />
          <Text style={styles.modalTitle}>{modalMeta.title}</Text>
        </View>

        {modalType === "NUEVO_BOLSO" && isSuperAdmin && isAllProvincial && (
          <View style={{ marginBottom: 12 }}>
            <Text style={{ color: "#94a3b8", fontSize: 10, fontWeight: "800", marginBottom: 6, letterSpacing: 1 }}>
              CUARTEL DE DESTINO
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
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
                      borderColor: selected ? "#38bdf8" : "#334155",
                      backgroundColor: selected ? "rgba(56, 189, 248, 0.16)" : "#1e293b",
                    }}
                  >
                    <Text style={{ color: selected ? "#f8fafc" : "#94a3b8", fontSize: 11, fontWeight: "700" }}>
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
            tools={availableToolsForBolso}
            selectedToolId={selectedToolId}
            onSelectTool={setSelectedToolId}
            quantity={quantityValue}
            onChangeQuantity={setQuantityValue}
            loading={loadingStock}
            showSelector={modalType === "NUEVA_HERRAMIENTA"}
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
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar style="light" backgroundColor="#16181d" />

      <View
        style={[
          styles.topBar,
          { paddingTop: insets.top + (Platform.OS === "android" ? 20 : 10) },
        ]}
      >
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

      <TacticalHeaderBar onPressCuarteles={() => navigation?.navigate?.("CuartelesRed")} />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <Text style={styles.subtitle}>LOGÍSTICA</Text>
        <Text style={styles.mainTitle}>CONTROL DE{"\n"}BOLSOS</Text>
        <Text style={styles.descText}>
          Gestioná los bolsos y kits tácticos post-emergencia y sus herramientas asignadas.
        </Text>

        <TouchableOpacity
          style={styles.actionBtn}
          onPress={() => openModal("NUEVO_BOLSO")}
        >
          <MaterialCommunityIcons name="bag-personal-plus" size={20} color="#fff" />
          <Text style={styles.actionBtnText}>CREAR BOLSO NUEVO</Text>
        </TouchableOpacity>

        <View style={styles.sectionHeader}>
          <View style={styles.sectionLine} />
          <Text style={styles.sectionTitle}>BOLSOS REGISTRADOS</Text>
        </View>

        {loading ? (
          <View style={{ alignItems: "center", paddingVertical: 40 }}>
            <ActivityIndicator size="large" color="#dc2626" />
            <Text style={{ color: "#94a3b8", marginTop: 12, fontSize: 12, fontWeight: "600" }}>
              Cargando bolsos...
            </Text>
          </View>
        ) : bolsos.length === 0 ? (
          <View style={{ alignItems: "center", paddingVertical: 40 }}>
            <MaterialCommunityIcons name="bag-remove-outline" size={48} color="#334155" />
            <Text style={{ color: "#94a3b8", marginTop: 12, fontSize: 13, fontWeight: "600" }}>
              No hay bolsos registrados.
            </Text>
          </View>
        ) : (
          bolsos.map((bolso) => {
            const isExpanded = expandedId === bolso.id;
            const isActivo = (bolso.estado || "ACTIVO") === "ACTIVO";
            const inventory = bolsosInventory[bolso.id];

            return (
              <View key={bolso.id} style={styles.vehicleCard}>
                <TouchableOpacity
                  style={styles.vehicleHeaderRow}
                  activeOpacity={0.8}
                  onPress={() => toggleExpand(bolso.id)}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 12, flex: 1 }}>
                    <View
                      style={[
                        styles.vehicleIconBg,
                        !isActivo && { backgroundColor: "rgba(100,116,139,0.18)" },
                      ]}
                    >
                      <MaterialCommunityIcons
                        name="bag-personal"
                        size={24}
                        color={isActivo ? "#e11d48" : "#64748b"}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[styles.vehicleName, !isActivo && { color: "#94a3b8" }]}
                        numberOfLines={1}
                      >
                        {bolso.nombre_bolso?.toUpperCase()}
                      </Text>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        {(bolso.cuartel?.codigo || bolso.cuartel_id) && (
                          <View style={[styles.statusBadge, { backgroundColor: "rgba(56, 189, 248, 0.14)" }]}>
                            <Text style={[styles.statusBadgeText, { color: "#38bdf8" }]}>
                              {bolso.cuartel?.codigo ||
                                cuarteles.find((c) => c.id === bolso.cuartel_id)?.codigo ||
                                bolso.cuartel_id}
                            </Text>
                          </View>
                        )}
                        <View
                          style={[
                            styles.statusBadge,
                            {
                              backgroundColor: isActivo
                                ? "rgba(34, 197, 94, 0.15)"
                                : "rgba(100, 116, 139, 0.2)",
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.statusBadgeText,
                              { color: isActivo ? "#4ade80" : "#94a3b8" },
                            ]}
                          >
                            {isActivo ? "ACTIVO" : "INACTIVO"}
                          </Text>
                        </View>
                      </View>
                    </View>
                  </View>
                  <MaterialCommunityIcons
                    name={isExpanded ? "chevron-up" : "chevron-down"}
                    size={24}
                    color="#94a3b8"
                  />
                </TouchableOpacity>

                {isExpanded && (
                  <View style={styles.vehicleExpandedContent}>
                    <View style={styles.crudActionsBar}>
                      <TouchableOpacity
                        style={[styles.crudBtn, styles.crudBtnBlue]}
                        onPress={() =>
                          openModal("EDITAR_BOLSO", {
                            bolsoId: bolso.id,
                            initialName: bolso.nombre_bolso,
                          })
                        }
                      >
                        <MaterialCommunityIcons name="pencil-outline" size={14} color="#93c5fd" />
                        <Text style={[styles.crudBtnText, { color: "#93c5fd" }]}>RENOMBRAR</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[
                          styles.crudBtn,
                          isActivo ? styles.crudBtnAmber : styles.crudBtnGreen,
                        ]}
                        onPress={() => handleToggleBolsoEstado(bolso)}
                      >
                        <MaterialCommunityIcons
                          name={isActivo ? "pause-circle-outline" : "play-circle-outline"}
                          size={14}
                          color={isActivo ? "#fbbf24" : "#34d399"}
                        />
                        <Text
                          style={[
                            styles.crudBtnText,
                            { color: isActivo ? "#fbbf24" : "#34d399" },
                          ]}
                        >
                          {isActivo ? "DESACTIVAR" : "ACTIVAR"}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.crudBtn, styles.crudBtnRed]}
                        onPress={() => handleDeleteBolso(bolso)}
                      >
                        <MaterialCommunityIcons name="trash-can-outline" size={14} color="#f87171" />
                        <Text style={[styles.crudBtnText, { color: "#f87171" }]}>ELIMINAR</Text>
                      </TouchableOpacity>
                    </View>

                    <Text style={styles.sectionTitle}>MATERIALES Y HERRAMIENTAS</Text>

                    {!inventory ? (
                      <ActivityIndicator size="small" color="#e11d48" style={{ marginVertical: 12 }} />
                    ) : inventory.length === 0 ? (
                      <Text style={[styles.descText, { marginBottom: 12 }]}>
                        No hay materiales asignados a este bolso.
                      </Text>
                    ) : (
                      <View style={styles.compartmentCard}>
                        {inventory.map((item, idx) => {
                          const toolName =
                            item.herramientaId?.nombre_herramienta?.toUpperCase() ||
                            item.herramienta?.nombre_herramienta?.toUpperCase() ||
                            (typeof item.herramienta === "string"
                              ? item.herramienta.toUpperCase()
                              : "HERRAMIENTA");
                          const qty = item.cantidad_herramienta || item.cantidad || 1;
                          return (
                            <View key={item.id || idx} style={styles.toolItem}>
                              <MaterialCommunityIcons
                                name="check-circle-outline"
                                size={14}
                                color="#10b981"
                              />
                              <Text style={styles.toolName}>{toolName}</Text>
                              <Text
                                style={{
                                  color: "#94a3b8",
                                  fontSize: 12,
                                  fontWeight: "700",
                                  marginRight: 4,
                                }}
                              >
                                {qty} uds
                              </Text>
                              <TouchableOpacity
                                style={styles.smallIconBtn}
                                onPress={() =>
                                  openModal("EDITAR_CANTIDAD_HERRAMIENTA", {
                                    bolsoId: bolso.id,
                                    inventarioId: item.id,
                                    toolName,
                                    initialQty: qty,
                                  })
                                }
                              >
                                <MaterialCommunityIcons name="pencil-outline" size={14} color="#93c5fd" />
                              </TouchableOpacity>
                              <TouchableOpacity
                                onPress={() => removeTool(bolso.id, item)}
                                style={styles.smallIconBtn}
                              >
                                <MaterialCommunityIcons
                                  name="close-circle-outline"
                                  size={16}
                                  color="#ef4444"
                                />
                              </TouchableOpacity>
                            </View>
                          );
                        })}
                      </View>
                    )}

                    <TouchableOpacity
                      style={styles.addToolBtn}
                      onPress={() => openModal("NUEVA_HERRAMIENTA", { bolsoId: bolso.id })}
                    >
                      <MaterialCommunityIcons name="plus-box-multiple" size={16} color="#fff" />
                      <Text style={styles.addToolText}>AGREGAR MATERIAL</Text>
                    </TouchableOpacity>

                    {isActivo && (
                      <TouchableOpacity
                        style={styles.executeChecklistBtn}
                        onPress={() => openModal("CHECKLIST", { bolsoId: bolso.id })}
                      >
                        <MaterialCommunityIcons
                          name="clipboard-check-outline"
                          size={20}
                          color="#fff"
                        />
                        <Text style={styles.executeChecklistText}>
                          EJECUTAR CHECKLIST DE CONTROL
                        </Text>
                      </TouchableOpacity>
                    )}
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
        <View style={styles.modalCenteredView}>{renderModalContent()}</View>
      </Modal>
    </View>
  );
}
