"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  apiRequest,
  clearInMemoryTokens,
  hasCsrfCookie,
  refreshAuthSession,
  setInMemoryTokens,
  type AuthSessionData,
} from "@/lib/api-client";
import { clearTenantImageCache } from "@/lib/tenant-image-cache";

export type AuthStatus = "loading" | "authenticated" | "unauthenticated";

export interface RegisterPayload {
  businessName: string;
  fullName: string;
  email: string;
  password: string;
  passwordConfirm: string;
  category: string;
  country: string;
  currency: string;
  timezone: string;
  acceptTerms: true;
}

interface AuthContextValue {
  status: AuthStatus;
  session: AuthSessionData | null;
  login: (email: string, password: string, tenantSlug?: string) => Promise<AuthSessionData>;
  register: (payload: RegisterPayload) => Promise<AuthSessionData>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
  switchTenant: (tenantId: string) => Promise<AuthSessionData>;
  reloadSession: () => Promise<AuthSessionData | null>;
  hasPermission: (code: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [session, setSession] = useState<AuthSessionData | null>(null);
  const initialized = useRef(false);

  const applySession = useCallback((data: AuthSessionData) => {
    setInMemoryTokens(data.accessToken ?? null, data.csrfToken ?? null);
    setSession(data);
    setStatus("authenticated");
  }, []);

  const clearSession = useCallback(() => {
    clearInMemoryTokens();
    clearTenantImageCache();
    setSession(null);
    setStatus("unauthenticated");
  }, []);

  const reloadSession = useCallback(async () => {
    const restored = await refreshAuthSession();
    if (restored) {
      setSession(restored);
      setStatus("authenticated");
      return restored;
    }
    clearSession();
    return null;
  }, [clearSession]);

  // Restore session on initial mount if CSRF cookie exists or user navigated directly into /app
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;

    const shouldAttemptRestore = hasCsrfCookie() || pathname.startsWith("/app");
    if (!shouldAttemptRestore) {
      setStatus("unauthenticated");
      return;
    }
    void reloadSession();
  }, [pathname, reloadSession]);

  const login = useCallback(
    async (email: string, password: string, tenantSlug?: string) => {
      const data = await apiRequest<AuthSessionData>("/auth/login", {
        method: "POST",
        auth: false,
        body: { email, password, ...(tenantSlug ? { tenantSlug } : {}) },
      });
      applySession(data);
      return data;
    },
    [applySession],
  );

  const register = useCallback(
    async (payload: RegisterPayload) => {
      const data = await apiRequest<AuthSessionData>("/auth/register", {
        method: "POST",
        auth: false,
        body: payload,
      });
      applySession(data);
      return data;
    },
    [applySession],
  );

  const logout = useCallback(async () => {
    try {
      await apiRequest("/auth/logout", { method: "POST", auth: false, csrf: true });
    } catch {
      // Clear local in-memory session regardless of network outcome
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const logoutAll = useCallback(async () => {
    try {
      await apiRequest("/auth/logout-all", { method: "POST", auth: true });
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const switchTenant = useCallback(
    async (tenantId: string) => {
      const data = await apiRequest<AuthSessionData>("/auth/switch-tenant", {
        method: "POST",
        auth: true,
        body: { tenantId },
      });
      clearTenantImageCache();
      applySession(data);
      return data;
    },
    [applySession],
  );

  const hasPermission = useCallback(
    (code: string) => Boolean(session?.permissions.includes(code)),
    [session],
  );

  return (
    <AuthContext.Provider
      value={{
        status,
        session,
        login,
        register,
        logout,
        logoutAll,
        switchTenant,
        reloadSession,
        hasPermission,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
