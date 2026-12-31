export class ApiError extends Error {
  /** retryAfter : secondes à attendre avant de réessayer (limite de débit ou renvoi d'un code), si le serveur l'indique. */
  constructor(message: string, public code: string, public status: number, public details?: string, public retryAfter?: number) {
    super(message); this.name = 'ApiError';
  }
}

let refreshInFlight: Promise<boolean> | null = null;
async function renewSession(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = fetch('/api/auth/refresh', { method: 'POST', cache: 'no-store' })
      .then((r) => r.ok).catch(() => false).finally(() => { refreshInFlight = null; });
  }
  return refreshInFlight;
}

/** Appels navigateur -> /api/... ; renouvelle une session expirée une seule fois avant de réessayer. */
export async function api<T>(path: string, init: {
  method?: string; body?: unknown; headers?: Record<string, string>;
} = {}): Promise<T> {
  const method = init.method ?? (init.body ? 'POST' : 'GET');
  const send = () => fetch('/api' + path, {
    method,
    headers: { ...(init.body ? { 'content-type': 'application/json' } : {}), ...init.headers },
    body: init.body ? JSON.stringify(init.body) : undefined,
    cache: 'no-store',
  });
  let res: Response;
  try {
    res = await send();
    const excluded = ['/auth/login', '/auth/register', '/auth/verify', '/auth/refresh', '/auth/logout'];
    const isAuthFlow = excluded.some((prefix) => path === prefix || path.startsWith(prefix + '/'));
    if (res.status === 401 && !isAuthFlow && await renewSession()) res = await send();
  } catch (error) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new ApiError('Pas de connexion Internet. Vérifie ton réseau, puis réessaie.', 'network_error', 0);
    const message = error instanceof Error ? error.message : 'Erreur réseau inconnue';
    throw new ApiError(`Impossible de joindre le serveur VOTALLY : ${message}`, 'network_error', 0);
  }
  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try { json = JSON.parse(text); }
    catch { throw new ApiError(`Le serveur a renvoyé une réponse invalide (HTTP ${res.status}).`, 'invalid_response', res.status); }
  }
  if (!res.ok) {
    const data = json as { error?: { message?: string; code?: string; retryAfter?: number; details?: { path: string; message: string }[] } } | null;
    const details = data?.error?.details?.map((item) => item.message).join(' · ');
    const header = Number(res.headers.get('retry-after'));
    const retryAfter = data?.error?.retryAfter ?? (res.status === 429 && header > 0 ? header : undefined);
    throw new ApiError(data?.error?.message ?? `Erreur HTTP ${res.status}`, data?.error?.code ?? 'error', res.status, details, retryAfter);
  }
  if (json === null) throw new ApiError(`Le serveur a renvoyé une réponse vide (HTTP ${res.status}).`, 'empty_response', res.status);
  return json as T;
}
