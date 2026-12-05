'use client';
import { useEffect, useState } from 'react';
import { api } from './client';
import type { CategoryOption, EventTypeOption } from './creator';

/** Référentiels actifs gérés dans l'administration (types d'événements, catégories). */
export function useCatalog() {
  const [eventTypes, setEventTypes] = useState<EventTypeOption[] | null>(null);
  const [categories, setCategories] = useState<CategoryOption[] | null>(null);
  useEffect(() => {
    let alive = true;
    api<{ eventTypes: EventTypeOption[] }>('/catalog/event-types').then((r) => alive && setEventTypes(r.eventTypes)).catch(() => alive && setEventTypes([]));
    api<{ categories: CategoryOption[] }>('/catalog/categories').then((r) => alive && setCategories(r.categories)).catch(() => alive && setCategories([]));
    return () => { alive = false; };
  }, []);
  return { eventTypes, categories };
}

export const MODULE_LABEL: Record<string, string> = {
  participants: 'Participants', categories: 'Catégories internes', voting: 'Votes', results: 'Résultats', ticketing: 'Billetterie',
};
