import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { API_BASE_URL } from '../config/api';
import { connectSocket, disconnectSocket } from '../services/socketClient';

const AuthContext = createContext(null);
const ACTIVE_CUARTEL_KEY = '@axonfire_active_cuartel_id';
const CUARTELES_CATALOG_KEY = '@axonfire_cuarteles_catalog';

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [activeCuartelId, setActiveCuartelIdState] = useState(null);
  const [cuarteles, setCuarteles] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  const applyCuartelHeader = useCallback((cuartelIdValue) => {
    if (cuartelIdValue) {
      axios.defaults.headers.common['x-cuartel-id'] = cuartelIdValue;
    } else {
      delete axios.defaults.headers.common['x-cuartel-id'];
    }
  }, []);

  const refreshCuarteles = useCallback(
    async (overrideToken = null, overrideScope = null) => {
      const effectiveToken = overrideToken || token;
      const effectiveScope = overrideScope || activeCuartelId;

      try {
        let list = null;
        if (effectiveToken) {
          try {
            const res = await fetch(`${API_BASE_URL}/api/cuarteles`, {
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${effectiveToken}`,
                ...(effectiveScope ? { 'x-cuartel-id': effectiveScope } : {}),
              },
            });
            if (res.ok) {
              const data = await res.json();
              if (Array.isArray(data)) list = data;
            }
          } catch (_err) {}
        }

        if (!list) {
          const pubRes = await fetch(`${API_BASE_URL}/auth/cuarteles`, {
            headers: { 'Content-Type': 'application/json' },
          });
          if (pubRes.ok) {
            const data = await pubRes.json();
            if (Array.isArray(data)) list = data;
          }
        }

        if (Array.isArray(list)) {
          setCuarteles(list);
          await AsyncStorage.setItem(CUARTELES_CATALOG_KEY, JSON.stringify(list)).catch(() => {});
          return list;
        }
      } catch (_err) {}

      try {
        const cached = await AsyncStorage.getItem(CUARTELES_CATALOG_KEY);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed)) {
            setCuarteles(parsed);
            return parsed;
          }
        }
      } catch (_err) {}

      return [];
    },
    [token, activeCuartelId]
  );

  const logout = useCallback(async () => {
    try {
      await AsyncStorage.removeItem('user');
      await AsyncStorage.removeItem('token');
      await AsyncStorage.removeItem(ACTIVE_CUARTEL_KEY);
      disconnectSocket();
      delete axios.defaults.headers.common['x-cuartel-id'];
      setUser(null);
      setToken(null);
      setActiveCuartelIdState(null);
    } catch (error) {
      console.error('Error clearing auth from storage:', error);
    }
  }, []);

  useEffect(() => {
    const loadStoredAuth = async () => {
      try {
        const [storedUser, storedToken, storedCuartelScope, cachedCatalog] = await Promise.all([
          AsyncStorage.getItem('user'),
          AsyncStorage.getItem('token'),
          AsyncStorage.getItem(ACTIVE_CUARTEL_KEY),
          AsyncStorage.getItem(CUARTELES_CATALOG_KEY),
        ]);

        if (cachedCatalog) {
          try {
            const parsedCatalog = JSON.parse(cachedCatalog);
            if (Array.isArray(parsedCatalog)) setCuarteles(parsedCatalog);
          } catch (_e) {}
        }

        if (storedUser && storedToken) {
          const parsedUser = JSON.parse(storedUser);
          const effectiveCuartel =
            parsedUser?.rol === 'SUPERADMIN'
              ? storedCuartelScope || parsedUser?.selected_cuartel_id || parsedUser?.cuartel_id || 'ALL'
              : parsedUser?.cuartel_id || 'cuartel_yb';
          setUser(parsedUser);
          setToken(storedToken);
          setActiveCuartelIdState(effectiveCuartel);
          applyCuartelHeader(effectiveCuartel);
          connectSocket(storedToken);
          refreshCuarteles(storedToken, effectiveCuartel).catch(() => {});
        } else {
          refreshCuarteles(null, null).catch(() => {});
        }
      } catch (error) {
        console.error('Error loading auth from storage:', error);
      } finally {
        setIsLoading(false);
      }
    };
    loadStoredAuth();
  }, [applyCuartelHeader]);

  useEffect(() => {
    const interceptor = axios.interceptors.response.use(
      (response) => response,
      async (error) => {
        if (error?.response?.status === 401) {
          console.warn('[AuthContext] 401 Unauthorized detectado. Cerrando sesión...');
          await logout();
        }
        return Promise.reject(error);
      }
    );

    return () => {
      axios.interceptors.response.eject(interceptor);
    };
  }, [logout]);

  const setActiveCuartelId = useCallback(
    async (nextCuartelId) => {
      const effectiveNext =
        user?.rol === 'SUPERADMIN'
          ? nextCuartelId || 'ALL'
          : user?.cuartel_id || nextCuartelId || 'cuartel_yb';

      setActiveCuartelIdState(effectiveNext);
      applyCuartelHeader(effectiveNext);
      try {
        if (effectiveNext) {
          await AsyncStorage.setItem(ACTIVE_CUARTEL_KEY, effectiveNext);
        } else {
          await AsyncStorage.removeItem(ACTIVE_CUARTEL_KEY);
        }
      } catch (err) {
        console.warn('No se pudo persistir activeCuartelId:', err);
      }
    },
    [applyCuartelHeader, user]
  );

  const login = async (userData, authToken, selectedScopeOverride = null) => {
    try {
      const normalizedUser = {
        ...userData,
        cuartel_id: userData?.cuartel_id || 'cuartel_yb',
      };
      const defaultScope =
        normalizedUser.rol === 'SUPERADMIN'
          ? selectedScopeOverride || userData?.selected_cuartel_id || 'ALL'
          : normalizedUser.cuartel_id;

      await AsyncStorage.setItem('user', JSON.stringify(normalizedUser));
      await AsyncStorage.setItem('token', authToken);
      await AsyncStorage.setItem(ACTIVE_CUARTEL_KEY, defaultScope);

      setUser(normalizedUser);
      setToken(authToken);
      setActiveCuartelIdState(defaultScope);
      applyCuartelHeader(defaultScope);
      connectSocket(authToken);
      refreshCuarteles(authToken, defaultScope).catch(() => {});
    } catch (error) {
      console.error('Error saving auth to storage:', error);
      throw error;
    }
  };

  const getAuthHeaders = useCallback(
    (extra = {}) => ({
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(activeCuartelId ? { 'x-cuartel-id': activeCuartelId } : {}),
      ...extra,
    }),
    [token, activeCuartelId]
  );

  const isSuperAdmin = user?.rol === 'SUPERADMIN';
  const isAdminOrSuper = user?.rol === 'ADMIN' || user?.rol === 'SUPERADMIN';

  const activeCuartel = useMemo(() => {
    if (!activeCuartelId || activeCuartelId === 'ALL') return null;
    const found = cuarteles.find((c) => c.id === activeCuartelId);
    if (found) return found;
    if (user?.selected_cuartel?.id === activeCuartelId) return user.selected_cuartel;
    if (user?.cuartel?.id === activeCuartelId) return user.cuartel;
    return null;
  }, [activeCuartelId, cuarteles, user]);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        activeCuartelId,
        activeCuartel,
        cuarteles,
        refreshCuarteles,
        setActiveCuartelId,
        isSuperAdmin,
        isAdminOrSuper,
        getAuthHeaders,
        isLoading,
        login,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
