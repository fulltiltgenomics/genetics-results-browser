import type { AxiosInstance } from "axios";

// The gateway answers a background request whose sign-in has lapsed with 401 and this header
// rather than the login redirect: only a page load can complete a login, and several fetches
// each following the redirect start competing logins that invalidate one another.
export const LOGIN_REQUIRED_HEADER = "x-login-required";

const RELOADED_AT_KEY = "loginRequiredReloadedAt";
// a reload that did not restore the session must not be followed by another straight away
const MIN_RELOAD_GAP_MS = 5 * 60 * 1000;

// Only a read reloads the page. A write that hit the lapsed session has already lost its
// body, and reloading under it would also discard what the caller shows about the failure.
const isRead = (method: string | undefined) => ["GET", "HEAD"].includes((method ?? "GET").toUpperCase());

export function isLoginRequired(status: number, header: string | null | undefined): boolean {
  return status === 401 && header != null;
}

export function reloadForLogin(): void {
  const now = Date.now();
  const last = Number(window.sessionStorage.getItem(RELOADED_AT_KEY) ?? 0);
  if (now - last < MIN_RELOAD_GAP_MS) return;
  window.sessionStorage.setItem(RELOADED_AT_KEY, String(now));
  window.location.reload();
}

export function installLoginRequiredReload(): void {
  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const response = await originalFetch(input, init);
    if (isLoginRequired(response.status, response.headers.get(LOGIN_REQUIRED_HEADER))) {
      const method = init?.method ?? (input instanceof Request ? input.method : undefined);
      if (isRead(method)) reloadForLogin();
    }
    return response;
  };
}

export function reloadOnLoginRequired(instance: AxiosInstance): void {
  instance.interceptors.response.use(undefined, (error) => {
    const response = error?.response;
    if (
      response &&
      isLoginRequired(response.status, response.headers?.[LOGIN_REQUIRED_HEADER]) &&
      isRead(error.config?.method)
    ) {
      reloadForLogin();
    }
    return Promise.reject(error);
  });
}
