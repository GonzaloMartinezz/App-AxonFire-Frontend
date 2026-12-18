import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { connectSocket, disconnectSocket } from '../services/socketClient';

const AuthContext = createContext(null);
const ACTIVE_CUARTEL_KEY = '@axonfire_active_cuartel_id';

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
  const [isLoading, setIsLoading] = useState(true);

  const applyCuartelHeader = useCallback((cuartelIdValue) => {
    if (cuartelIdValue) {
      axios.defaults.headers.common['x-cuartel-id'] = cuartelIdValue;
    } else {
      delete axios.defaults.headers.common['x-cuartel-id'];
    }
  }, []);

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
        const storedUser = await AsyncStorage.getItem('user');
        const storedToken = await AsyncStorage.getItem('token');
        const storedCuartelScope = await AsyncStorage.getItem(ACTIVE_CUARTEL_KEY);
        if (storedUser && storedToken) {
          const parsedUser = JSON.parse(storedUser);
          const effectiveCuartel =
            parsedUser?.rol === 'SUPERADMIN'
              ? storedCuartelScope || parsedUser?.cuartel_id || 'ALL'
              : parsedUser?.cuartel_id || 'cuartel_yb';
          setUser(parsedUser);
          setToken(storedToken);
          setActiveCuartelIdState(effectiveCuartel);
          applyCuartelHeader(effectiveCuartel);
          connectSocket(storedToken);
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
      setActiveCuartelIdState(nextCuartelId);
      applyCuartelHeader(nextCuartelId);
      try {
        if (nextCuartelId) {
          await AsyncStorage.setItem(ACTIVE_CUARTEL_KEY, nextCuartelId);
        } else {
          await AsyncStorage.removeItem(ACTIVE_CUARTEL_KEY);
        }
      } catch (err) {
        console.warn('No se pudo persistir activeCuartelId:', err);
      }
    },
    [applyCuartelHeader]
  );

  const login = async (userData, authToken) => {
    try {
      const normalizedUser = {
        ...userData,
        cuartel_id: userData?.cuartel_id || 'cuartel_yb',
      };
      const defaultScope =
        normalizedUser.rol === 'SUPERADMIN' ? 'ALL' : normalizedUser.cuartel_id;

      await AsyncStorage.setItem('user', JSON.stringify(normalizedUser));
      await AsyncStorage.setItem('token', authToken);
      await AsyncStorage.setItem(ACTIVE_CUARTEL_KEY, defaultScope);

      setUser(normalizedUser);
      setToken(authToken);
      setActiveCuartelIdState(defaultScope);
      applyCuartelHeader(defaultScope);
      connectSocket(authToken);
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

  const isAdminOrSuper = user?.rol === 'ADMIN' || user?.rol === 'SUPERADMIN';

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        activeCuartelId,
        setActiveCuartelId,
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
