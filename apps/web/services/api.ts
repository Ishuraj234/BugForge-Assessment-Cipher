const baseUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';
type ApiResponse<T> = { success: boolean; message: string; data: T };

// BUG (fixed below): this function never used the refresh token.
//
// Original code:
//   export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
//     const token = typeof window !== 'undefined' ? localStorage.getItem('accessToken') : null;
//     const response = await fetch(`${baseUrl}${path}`, {
//       ...init,
//       headers: {
//         'Content-Type': 'application/json',
//         ...(token ? { Authorization: `Bearer ${token}` } : {}),
//         ...init.headers,
//       },
//     });
//     const body = (await response.json()) as ApiResponse<T>;
//     if (!response.ok) throw new Error(body.message);
//     return body.data;
//   }
//
// Error seen in the app:
//   "Unhandled Runtime Error: Error: Authentication required"
//   thrown from `if (!response.ok) throw new Error(body.message);`
//
// Why it happened: the backend issues two tokens on login/register —
// an accessToken (valid only 15 minutes) and a refreshToken (valid 7 days),
// both stored in localStorage. This function only ever sent the accessToken.
// Once 15 minutes passed, every request got back a 401 "Authentication
// required" from the backend's requireAuth middleware, and this code just
// threw that as an uncaught error instead of trying to refresh the session —
// so the user got kicked out (or saw a crash) every 15 minutes, even though
// a perfectly valid 7-day refresh token was sitting unused in localStorage.
//
// Fix: on a 401, exchange the stored refreshToken for a new accessToken via
// POST /auth/refresh, store it, and retry the original request once. If the
// refresh itself fails (refresh token also expired/invalid), clear both
// tokens and let the request fail through as before — that's a genuine
// "you need to log in again" case.

// Dedupes concurrent 401s into a single in-flight refresh call, instead of
// firing one /auth/refresh request per failed request.
let refreshPromise: Promise<string | null> | null = null;

async function refreshAccessToken(): Promise<string | null> {
  const refreshToken = typeof window !== 'undefined' ? localStorage.getItem('refreshToken') : null;
  if (!refreshToken) return null;

  if (!refreshPromise) {
    refreshPromise = fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    })
      .then(async (response) => {
        if (!response.ok) return null;
        const body = (await response.json()) as ApiResponse<{ accessToken: string }>;
        return body.data.accessToken;
      })
      .catch(() => null)
      .finally(() => {
        refreshPromise = null;
      });
  }

  const accessToken = await refreshPromise;
  if (accessToken) {
    localStorage.setItem('accessToken', accessToken);
  } else {
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
  }
  return accessToken;
}

export async function api<T>(path: string, init: RequestInit = {}, isRetry = false): Promise<T> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('accessToken') : null;
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });

  if (
    response.status === 401 &&
    !isRetry &&
    path !== '/auth/refresh' &&
    typeof window !== 'undefined'
  ) {
    const newToken = await refreshAccessToken();
    if (newToken) return api<T>(path, init, true);
  }

  const body = (await response.json()) as ApiResponse<T>;
  if (!response.ok) throw new Error(body.message);
  return body.data;
}
