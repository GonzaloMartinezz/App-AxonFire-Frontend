import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';

/**
 * Shared stock-tool picker and quantity input used when assigning or updating
 * equipment in trucks (moviles) and emergency bags (bolsos).
 */
export default function ToolStockPicker({
  tools = [],
  selectedToolId,
  onSelectTool,
  quantity,
  onChangeQuantity,
  loading = false,
  showSelector = true,
  editingToolName = '',
}) {
  const [search, setSearch] = useState('');

  const filteredTools = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tools;
    return tools.filter((t) =>
      (t.nombre_herramienta || '').toLowerCase().includes(q)
    );
  }, [tools, search]);

  return (
    <View>
      {showSelector ? (
        <>
          <Text style={localStyles.label}>SELECCIONAR EQUIPO DEL STOCK</Text>
          <View style={localStyles.searchRow}>
            <MaterialCommunityIcons name="magnify" size={16} color="#64748b" />
            <TextInput
              style={localStyles.searchInput}
              placeholder="Buscar herramienta..."
              placeholderTextColor="#64748b"
              value={search}
              onChangeText={setSearch}
              autoCapitalize="none"
            />
          </View>

          {loading ? (
            <ActivityIndicator size="small" color="#e11d48" style={{ marginVertical: 14 }} />
          ) : filteredTools.length === 0 ? (
            <Text style={localStyles.emptyText}>
              No hay herramientas disponibles en el stock del cuartel.
            </Text>
          ) : (
            <ScrollView style={localStyles.listBox} nestedScrollEnabled>
              {filteredTools.map((tool) => {
                const isSelected = selectedToolId === tool.id;
                const sinStock = (tool.cantidad_disponible ?? 0) <= 0;
                return (
                  <TouchableOpacity
                    key={tool.id}
                    style={[
                      localStyles.toolOption,
                      isSelected && localStyles.toolOptionSelected,
                      sinStock && localStyles.toolOptionDisabled,
                    ]}
                    onPress={() => onSelectTool(tool.id)}
                    activeOpacity={0.75}
                  >
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[
                          localStyles.toolOptionName,
                          isSelected && { color: '#fff' },
                        ]}
                        numberOfLines={1}
                      >
                        {tool.nombre_herramienta}
                      </Text>
                    </View>
                    <View
                      style={[
                        localStyles.stockBadge,
                        sinStock
                          ? localStyles.stockBadgeEmpty
                          : localStyles.stockBadgeOk,
                      ]}
                    >
                      <Text
                        style={[
                          localStyles.stockBadgeText,
                          { color: sinStock ? '#fca5a5' : '#4ade80' },
                        ]}
                      >
                        {tool.cantidad_disponible} DISP.
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}
        </>
      ) : (
        <View style={localStyles.editingBanner}>
          <MaterialCommunityIcons name="wrench" size={16} color="#93c5fd" />
          <Text style={localStyles.editingBannerText} numberOfLines={1}>
            {editingToolName}
          </Text>
        </View>
      )}

      <Text style={[localStyles.label, { marginTop: 12 }]}>CANTIDAD</Text>
      <TextInput
        style={localStyles.qtyInput}
        placeholder="Ej: 1"
        placeholderTextColor="#64748b"
        value={quantity}
        onChangeText={(txt) => onChangeQuantity(txt.replace(/[^0-9]/g, ''))}
        keyboardType="numeric"
      />
    </View>
  );
}

const localStyles = StyleSheet.create({
  label: {
    color: '#94a3b8',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 6,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#16181d',
    borderColor: '#334155',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 10,
    marginBottom: 8,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    color: '#fff',
    fontSize: 13,
    paddingVertical: 8,
  },
  listBox: {
    maxHeight: 180,
    borderWidth: 1,
    borderColor: '#26282f',
    borderRadius: 6,
    backgroundColor: '#13151a',
    padding: 6,
  },
  toolOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 5,
    marginBottom: 4,
    backgroundColor: '#1a1c23',
    borderWidth: 1,
    borderColor: '#26282f',
    gap: 8,
  },
  toolOptionSelected: {
    borderColor: '#e11d48',
    backgroundColor: 'rgba(225, 29, 72, 0.18)',
  },
  toolOptionDisabled: {
    opacity: 0.55,
  },
  toolOptionName: {
    color: '#cbd5e1',
    fontSize: 12,
    fontWeight: '700',
  },
  stockBadge: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 4,
  },
  stockBadgeOk: {
    backgroundColor: 'rgba(34, 197, 94, 0.15)',
  },
  stockBadgeEmpty: {
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
  },
  stockBadgeText: {
    fontSize: 9,
    fontWeight: '800',
  },
  emptyText: {
    color: '#64748b',
    fontSize: 12,
    textAlign: 'center',
    paddingVertical: 14,
  },
  editingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#16181d',
    borderColor: '#334155',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  editingBannerText: {
    color: '#f8fafc',
    fontSize: 13,
    fontWeight: '800',
    flex: 1,
  },
  qtyInput: {
    backgroundColor: '#16181d',
    borderColor: '#334155',
    borderWidth: 1,
    borderRadius: 6,
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginBottom: 20,
  },
});
