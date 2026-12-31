/**
 * Petit cache de lecture, en mémoire du serveur, qui n'est JAMAIS prolongé au-delà de sa durée.
 *
 * Pourquoi pas `next: { revalidate }` : Next garde la dernière réponse 200 tant qu'il n'en reçoit pas une nouvelle.
 * Quand l'API répond ensuite 401 (événement devenu privé) ou 404 (masqué par la modération, archivé), l'ancienne page
 * publique restait donc servie sans limite de temps. Ici, seules les réponses 200 sont gardées, et une réponse
 * expirée n'est jamais servie.
 */
export interface Reply { status: number; ok: boolean; json<T = unknown>(): T }

const MAX_ENTRIES = 500;
const entries = new Map<string, { until: number; reply: Promise<Reply> }>();

const read = async (url: string): Promise<Reply> => {
  const res = await fetch(url, { cache: 'no-store' });
  const text = await res.text();
  return { status: res.status, ok: res.ok, json: <T>() => JSON.parse(text) as T };   // relu à chaque fois : aucun objet partagé
};

export function freshGet(url: string, ttlMs: number, now = Date.now()): Promise<Reply> {
  const hit = entries.get(url);
  if (hit && now < hit.until) return hit.reply;
  if (entries.size >= MAX_ENTRIES) {
    for (const [k, v] of entries) if (now >= v.until) entries.delete(k);
    if (entries.size >= MAX_ENTRIES) entries.clear();
  }
  const entry = { until: now + ttlMs, reply: read(url) };
  entries.set(url, entry);
  const forget = () => { if (entries.get(url) === entry) entries.delete(url); };
  entry.reply.then((r) => { if (!r.ok) forget(); }, forget);
  return entry.reply;
}
