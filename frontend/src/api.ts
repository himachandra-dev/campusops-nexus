const TOKEN_KEY = "campusops-token";

/** Base URL of the API. Defaults to the same-origin /api path (proxied by Vite in dev). */
export const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) || "/api";

export const getToken = (): string | null => localStorage.getItem(TOKEN_KEY);
export const setToken = (token: string | null): void => {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
};

export class ApiError extends Error {
  status: number;
  detail: any;

  constructor(status: number, detail: any) {
    super(summarise(detail));
    this.status = status;
    this.detail = detail;
  }
}

function summarise(detail: any): string {
  if (typeof detail === "string") return detail;
  if (detail && typeof detail === "object") {
    if (typeof detail.message === "string") {
      const missing = Array.isArray(detail.missing) && detail.missing.length ? ` (${detail.missing.join("; ")})` : "";
      return detail.message + missing;
    }
    return JSON.stringify(detail);
  }
  return "Request failed";
}

export function describeError(err: any): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return "Unexpected error";
}

export async function api<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((options.headers as Record<string, string> | undefined) || {}),
  };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, { ...options, headers });
  } catch {
    throw new ApiError(0, "Cannot reach the API server. Check that the backend is running on port 8000.");
  }
  const data = await response.json().catch(() => ({ detail: `Unexpected server response (HTTP ${response.status})` }));
  if (!response.ok) {
    const detail = (data as any)?.detail ?? (data as any) ?? `Request failed (HTTP ${response.status})`;
    throw new ApiError(response.status, detail);
  }
  return data as T;
}

export const post = <T = any>(path: string, body: any): Promise<T> =>
  api<T>(path, { method: "POST", body: JSON.stringify(body) });
export const patch = <T = any>(path: string, body: any): Promise<T> =>
  api<T>(path, { method: "PATCH", body: JSON.stringify(body) });
export const put = <T = any>(path: string, body: any): Promise<T> =>
  api<T>(path, { method: "PUT", body: JSON.stringify(body) });
