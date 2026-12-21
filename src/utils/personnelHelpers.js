import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL } from '../config/api';

export const DEFAULT_RANGOS = [
  { id: 'CAD', nombre_rol: 'CADETE' },
  { id: 'BOM', nombre_rol: 'BOMBERO' },
  { id: 'OFI', nombre_rol: 'OFICIAL' },
];

export const MOCK_PERSONNEL = [
  { id: 'b1', nombre: 'ROBERTO', apellido: 'MENDOZA', rangoBombero: { nombre_rol: 'CAPITÁN' } },
  { id: 'b2', nombre: 'JORGE', apellido: 'ESPINOZA', rangoBombero: { nombre_rol: 'SARGENTO' } },
  { id: 'b3', nombre: 'LAURA', apellido: 'TORRES', rangoBombero: { nombre_rol: 'TENIENTE' } },
  { id: 'b4', nombre: 'FERNANDO', apellido: 'GOMEZ', rangoBombero: { nombre_rol: 'BOMBERO' } },
];

export function getRangoColor(rango) {
  const rangoNombre = String(rango || '').toUpperCase();
  if (['CAPITÁN', 'MAYOR', 'JEFE DE CUARTEL'].includes(rangoNombre)) return '#fca5a5';
  if (['TENIENTE', 'SARGENTO', 'OFICIAL'].includes(rangoNombre)) return '#fbbf24';
  return '#6ee7b7';
}

export async function loadPersonnel(token, customHeaders = {}) {
  let remote = [];
  let serverReached = false;

  try {
    const response = await fetch(`${API_BASE_URL}/usuarios/bomberos`, {
      headers: {
        ...customHeaders,
        Authorization: `Bearer ${token}`,
      },
    });
    if (response.ok) {
      const data = await response.json();
      remote = Array.isArray(data) ? data : [];
      serverReached = true;
    } else {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData.error || errData.message || `Error ${response.status}`);
    }
  } catch (err) {
    console.log('Error loading personnel from server:', err);
    const msg = String(err?.message || '');
    const isNetworkErr =
      err instanceof TypeError ||
      msg.includes('Network') ||
      msg.includes('Failed to fetch');
    if (!isNetworkErr) {
      throw err;
    }
  }

  let local = [];
  try {
    const stored = await AsyncStorage.getItem('local_firefighters');
    if (stored) local = JSON.parse(stored);
  } catch (e) {
    console.log('Error reading local firefighters:', e);
  }

  if (!serverReached && remote.length === 0 && local.length === 0) {
    return MOCK_PERSONNEL;
  }

  const all = [...remote];
  local.forEach((l) => {
    const matchesRemote = all.some(
      (r) =>
        r.id === l.id ||
        (l.usuarioId?.nombre_usuario &&
          r.usuarioId?.nombre_usuario?.toLowerCase() === l.usuarioId.nombre_usuario.toLowerCase()) ||
        (r.nombre?.toLowerCase() === l.nombre?.toLowerCase() &&
          r.apellido?.toLowerCase() === l.apellido?.toLowerCase())
    );
    if (!matchesRemote) {
      all.push(l);
    }
  });

  return all;
}

export async function loadRangos(token, customHeaders = {}) {
  try {
    const response = await fetch(`${API_BASE_URL}/usuarios/rangos`, {
      headers: {
        ...customHeaders,
        Authorization: `Bearer ${token}`,
      },
    });
    if (response.ok) {
      const data = await response.json();
      if (Array.isArray(data) && data.length > 0) {
        return data.map((r) => ({
          id: r.id,
          nombre_rol: r.nombre_rol || r.nombre,
        }));
      }
    }
  } catch (err) {
    console.log('Error loading rangos from server:', err);
  }
  return DEFAULT_RANGOS;
}

export async function removeLocalFirefighterMatch(person) {
  try {
    const stored = await AsyncStorage.getItem('local_firefighters');
    if (!stored) return;
    const list = JSON.parse(stored);
    if (!Array.isArray(list)) return;

    const targetUsername = person?.usuarioId?.nombre_usuario?.toLowerCase();
    const targetName = person?.nombre?.toLowerCase();
    const targetLastName = person?.apellido?.toLowerCase();

    const filtered = list.filter((item) => {
      if (item.id === person?.id) return false;
      if (targetUsername && item.usuarioId?.nombre_usuario?.toLowerCase() === targetUsername) {
        return false;
      }
      if (
        targetName &&
        targetLastName &&
        item.nombre?.toLowerCase() === targetName &&
        item.apellido?.toLowerCase() === targetLastName
      ) {
        return false;
      }
      return true;
    });

    await AsyncStorage.setItem('local_firefighters', JSON.stringify(filtered));
  } catch (e) {
    console.log('Error cleaning local firefighter:', e);
  }
}
