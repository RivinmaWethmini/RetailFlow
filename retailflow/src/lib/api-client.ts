/**
 * Secure Velnora API client.
 * - Stores JWT access tokens strictly in memory (NEVER localStorage, sessionStorage, or IndexedDB).
 * - Sends HttpOnly refresh & CSRF cookies via `credentials: "include"`.
 * - Attaches double-submit `X-CSRF-Token` header on cookie-authenticated mutations.
 * - Coalesces concurrent 401 refresh calls into a single in-flight promise and retries at most once.
 */

export const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api/v1").replace(/\/+$/, "");

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
}

export interface AuthTenant {
  id: string;
  slug: string;
  name: string;
  category: string;
  country: string;
  currency: string;
  timezone: string;
}

export interface AuthRole {
  id: string;
  code: string;
  name: string;
}

export interface AuthMembership {
  membershipId: string;
  tenantId: string;
  tenantSlug: string;
  tenantName: string;
  roleCode: string;
  roleName: string;
}

export interface AuthSessionData {
  accessToken?: string;
  expiresInSeconds?: number;
  csrfToken?: string;
  user: AuthUser;
  activeTenant: AuthTenant;
  role: AuthRole;
  permissions: string[];
  memberships: AuthMembership[];
  sessionId: string;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

// Strictly in-memory token state — never persisted to Web Storage or IndexedDB
let inMemoryAccessToken: string | null = null;
let inMemoryCsrfToken: string | null = null;
let inflightRefresh: Promise<AuthSessionData | null> | null = null;

export function setInMemoryTokens(accessToken: string | null, csrfToken?: string | null) {
  inMemoryAccessToken = accessToken;
  if (csrfToken !== undefined) inMemoryCsrfToken = csrfToken;
}

export function getInMemoryAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function clearInMemoryTokens() {
  inMemoryAccessToken = null;
  inMemoryCsrfToken = null;
}

export function readCsrfToken(): string | null {
  if (typeof document !== "undefined") {
    const match = document.cookie.match(/(?:^|;\s*)velnora_csrf=([^;]+)/);
    if (match?.[1]) return decodeURIComponent(match[1]);
  }
  return inMemoryCsrfToken;
}

export function hasCsrfCookie(): boolean {
  if (typeof document === "undefined") return false;
  return /(?:^|;\s*)velnora_csrf=/.test(document.cookie);
}

/** Validates redirect destinations to prevent open redirects. */
export function safeRedirectPath(raw: string | null | undefined, fallback = "/app"): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return fallback;
  }
  if (/^\/[a-zA-Z]+:/.test(trimmed)) return fallback;
  return trimmed;
}

interface Envelope<T> {
  success: boolean;
  data?: T;
  error?: { code?: string; message?: string; details?: unknown };
}

async function parseResponse<T>(res: Response): Promise<T> {
  let body: Envelope<T> | null = null;
  try {
    body = (await res.json()) as Envelope<T>;
  } catch {
    body = null;
  }
  if (!res.ok || !body?.success) {
    throw new ApiError(
      res.status,
      body?.error?.code ?? "REQUEST_FAILED",
      body?.error?.message ?? `Request failed (${res.status})`,
      body?.error?.details,
    );
  }
  return body.data as T;
}

/** Single-flight refresh call; coalesces parallel 401 retries into one rotation request. */
export async function refreshAuthSession(): Promise<AuthSessionData | null> {
  if (inflightRefresh) return inflightRefresh;

  inflightRefresh = (async () => {
    const csrf = readCsrfToken();
    const headers: Record<string, string> = {};
    if (csrf) headers["X-CSRF-Token"] = csrf;

    try {
      const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: "POST",
        credentials: "include",
        headers,
      });
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          clearInMemoryTokens();
        }
        return null;
      }
      const data = await parseResponse<AuthSessionData>(res);
      setInMemoryTokens(data.accessToken ?? null, data.csrfToken ?? null);
      return data;
    } catch {
      return null;
    } finally {
      inflightRefresh = null;
    }
  })();

  return inflightRefresh;
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
    body?: unknown;
    auth?: boolean;
    csrf?: boolean;
    _retried?: boolean;
  } = {},
): Promise<T> {
  const { method = "GET", body, auth = true, csrf = false, _retried = false } = options;
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (auth && inMemoryAccessToken) headers["Authorization"] = `Bearer ${inMemoryAccessToken}`;
  if (csrf) {
    const token = readCsrfToken();
    if (token) headers["X-CSRF-Token"] = token;
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      method,
      credentials: "include",
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "Cannot reach the Velnora API server. Ensure velnora-api is running.");
  }

  // Attempt at most ONE refresh on 401 for authenticated endpoints — never infinite loop
  if (res.status === 401 && auth && !_retried && !path.startsWith("/auth/refresh") && !path.startsWith("/auth/login")) {
    const refreshed = await refreshAuthSession();
    if (refreshed?.accessToken) {
      return apiRequest<T>(path, { ...options, _retried: true });
    }
  }

  return parseResponse<T>(res);
}

/** Downloads an authenticated text/CSV response using in-memory Bearer auth with single 401 refresh retry. */
export async function apiDownloadText(path: string, _retried = false): Promise<string> {
  const headers: Record<string, string> = {};
  if (inMemoryAccessToken) headers["Authorization"] = `Bearer ${inMemoryAccessToken}`;

  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: "GET",
    credentials: "include",
    headers,
  });

  if (res.status === 401 && !_retried) {
    const refreshed = await refreshAuthSession();
    if (refreshed?.accessToken) {
      return apiDownloadText(path, true);
    }
  }

  if (!res.ok) {
    throw new ApiError(res.status, "DOWNLOAD_FAILED", `Export failed (${res.status})`);
  }
  return res.text();
}

/** Uploads multipart FormData (e.g., product photographs) with Bearer auth and single 401 refresh retry. */
export async function apiUploadForm<T>(path: string, formData: FormData, _retried = false): Promise<T> {
  const headers: Record<string, string> = {};
  if (inMemoryAccessToken) headers["Authorization"] = `Bearer ${inMemoryAccessToken}`;

  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      method: "POST",
      credentials: "include",
      headers,
      body: formData,
    });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "Connection lost. Please try again.");
  }

  if (res.status === 401 && !_retried) {
    const refreshed = await refreshAuthSession();
    if (refreshed?.accessToken) {
      return apiUploadForm<T>(path, formData, true);
    }
  }

  return parseResponse<T>(res);
}

/** Fetches a private tenant-authorized image blob and returns its object URL plus byte size. */
export async function apiFetchAuthorizedBlob(
  apiPath: string,
  _retried = false,
): Promise<{ url: string; sizeBytes: number } | null> {
  const fullUrl = apiPath.startsWith("http")
    ? apiPath
    : apiPath.startsWith("/api/v1")
      ? `${API_BASE_URL.replace(/\/api\/v1$/, "")}${apiPath}`
      : `${API_BASE_URL}${apiPath}`;
  const headers: Record<string, string> = {};
  if (inMemoryAccessToken) headers["Authorization"] = `Bearer ${inMemoryAccessToken}`;

  try {
    const res = await fetch(fullUrl, { method: "GET", credentials: "include", headers });
    if (res.status === 401 && !_retried) {
      const refreshed = await refreshAuthSession();
      if (refreshed?.accessToken) {
        return apiFetchAuthorizedBlob(apiPath, true);
      }
    }
    if (!res.ok) return null;
    const blob = await res.blob();
    return { url: URL.createObjectURL(blob), sizeBytes: blob.size };
  } catch {
    return null;
  }
}

/** Fetches a private tenant-authorized image blob and returns an object URL for rendering. */
export async function apiFetchAuthorizedBlobUrl(apiPath: string, _retried = false): Promise<string | null> {
  const result = await apiFetchAuthorizedBlob(apiPath, _retried);
  return result?.url ?? null;
}
