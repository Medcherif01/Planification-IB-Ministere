import type { ServiceActionPlan } from '../types';
import type { InterdisciplinaryUnit } from './geminiService';

const API_BASE = '/api/planifications';

const INTER_STORAGE_KEY = 'interdisciplinary_units';
const SEA_STORAGE_KEY = 'sea_plans';
const PENDING_INTER_SYNC_KEY = 'ib_pending_inter_sync_v1';
const PENDING_SEA_SYNC_KEY = 'ib_pending_sea_sync_v1';
const DELETED_INTER_IDS_KEY = 'ib_deleted_inter_ids_v1';
const DELETED_SEA_IDS_KEY = 'ib_deleted_sea_ids_v1';

function emitUpdateEvent(): void {
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('inter_sea_updated'));
    }
  } catch {}
}

function safeReadJsonArray<T>(key: string): T[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function safeWriteJsonArray<T>(key: string, items: T[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const serialized = JSON.stringify(items);
    try {
      localStorage.setItem(key, serialized);
    } catch {
      // Si le quota localStorage est saturé (ex: grosses images base64 en cache), libérer d'abord les caches secondaires non critiques
      try {
        localStorage.removeItem('ib_online_evaluations_cache');
        localStorage.setItem(key, serialized);
      } catch {
        console.warn(`[InterSeaService] Quota localStorage plein pour ${key} — les données restent sauvegardées sur MongoDB.`);
      }
    }
  } catch {}
}

function getTombstoneSet(key: string): Set<string> {
  const arr = safeReadJsonArray<{ id: string; at: number } | string>(key);
  const cutoff = Date.now() - 1000 * 60 * 60 * 24 * 30; // 30 jours
  const validIds: string[] = [];
  for (const entry of arr) {
    if (typeof entry === 'string') {
      validIds.push(entry);
    } else if (entry && entry.id && (!entry.at || entry.at > cutoff)) {
      validIds.push(entry.id);
    }
  }
  return new Set(validIds);
}

function addTombstone(key: string, id: string): void {
  if (!id) return;
  const arr = safeReadJsonArray<{ id: string; at: number }>(key).filter(e => e && e.id !== id);
  arr.unshift({ id, at: Date.now() });
  safeWriteJsonArray(key, arr.slice(0, 300));
}

function removeTombstones(key: string, ids: string[]): void {
  if (!ids.length) return;
  const idSet = new Set(ids);
  const arr = safeReadJsonArray<{ id: string; at: number }>(key).filter(e => e && !idSet.has(e.id));
  safeWriteJsonArray(key, arr);
}

function normalizeInterId(u: InterdisciplinaryUnit, idx = 0): InterdisciplinaryUnit {
  const id =
    String(u.id || '').trim() ||
    `inter_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 8)}`;
  return {
    ...u,
    id,
    grade: String(u.grade || '').trim(),
    createdAt: u.createdAt || new Date().toISOString(),
  };
}

function normalizeSeaId(s: ServiceActionPlan, idx = 0): ServiceActionPlan {
  const id =
    String(s.id || '').trim() ||
    `sea_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 8)}`;
  return {
    ...s,
    id,
    grade: String(s.grade || '').trim(),
    createdAt: s.createdAt || new Date().toISOString(),
  };
}

function mergeById<T extends { id: string }>(base: T[], incoming: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of base) {
    if (item && item.id) map.set(item.id, item);
  }
  for (const item of incoming) {
    if (item && item.id) map.set(item.id, item);
  }
  return Array.from(map.values());
}

async function postItemsWithRetry<T extends { id: string }>(
  type: 'interdisciplinary' | 'sea',
  items: T[],
  maxAttempts = 4
): Promise<boolean> {
  if (!items || items.length === 0) return true;
  const delays = [0, 400, 1000, 2200];

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (attempt > 1) {
      await new Promise(resolve => setTimeout(resolve, delays[attempt - 1] || 1500));
    }
    try {
      const res = await fetch(`${API_BASE}?type=${type}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data?.success) {
          return true;
        }
      }
    } catch (err) {
      console.warn(`[InterSeaService] Tentative ${attempt}/${maxAttempts} (${type}) échouée:`, err);
    }
  }
  return false;
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. UNITÉS / THÈMES INTERDISCIPLINAIRES (MongoDB + cache local + auto-rescue)
// ═════════════════════════════════════════════════════════════════════════════

export function getLocalInterdisciplinaryUnits(grade?: string): InterdisciplinaryUnit[] {
  const all = safeReadJsonArray<InterdisciplinaryUnit>(INTER_STORAGE_KEY).filter(u => u && u.id);
  if (!grade) return all;
  const clean = grade.trim();
  return all.filter(u => String(u.grade || '').trim() === clean);
}

export async function loadInterdisciplinaryUnits(grade?: string): Promise<InterdisciplinaryUnit[]> {
  const cleanGrade = grade ? grade.trim() : '';
  const localAll = safeReadJsonArray<InterdisciplinaryUnit>(INTER_STORAGE_KEY).map((u, i) => normalizeInterId(u, i));
  const pendingAll = safeReadJsonArray<InterdisciplinaryUnit>(PENDING_INTER_SYNC_KEY).map((u, i) => normalizeInterId(u, i));
  const deletedIds = getTombstoneSet(DELETED_INTER_IDS_KEY);

  try {
    const query = cleanGrade
      ? `${API_BASE}?type=interdisciplinary&grade=${encodeURIComponent(cleanGrade)}`
      : `${API_BASE}?type=interdisciplinary`;
    const res = await fetch(query);

    if (res.ok) {
      const data = await res.json();
      const serverItems: InterdisciplinaryUnit[] = Array.isArray(data?.items)
        ? data.items.map((u: InterdisciplinaryUnit, i: number) => normalizeInterId(u, i))
        : [];
      const serverIds = new Set(serverItems.map(u => u.id));

      // Identifier toute unité locale ou en attente non encore enregistrée sur MongoDB (et non supprimée volontairement)
      // afin de la sauvegarder automatiquement vers MongoDB (zéro perte de données historiques !)
      const relevantLocal = cleanGrade
        ? [...localAll, ...pendingAll].filter(u => String(u.grade || '').trim() === cleanGrade)
        : [...localAll, ...pendingAll];

      const unsyncedLocals = mergeById<InterdisciplinaryUnit>([], relevantLocal).filter(
        u => u.id && !serverIds.has(u.id) && !deletedIds.has(u.id)
      );

      if (unsyncedLocals.length > 0) {
        const synced = await postItemsWithRetry('interdisciplinary', unsyncedLocals, 3);
        if (synced) {
          const syncedIds = new Set(unsyncedLocals.map(u => u.id));
          const remainingPending = pendingAll.filter(p => !syncedIds.has(p.id));
          safeWriteJsonArray(PENDING_INTER_SYNC_KEY, remainingPending);
        }
      }

      const mergedForScope = mergeById(serverItems, unsyncedLocals);

      // Mettre à jour le cache localStorage global sans écraser les autres classes
      if (cleanGrade) {
        const otherGrades = localAll.filter(u => String(u.grade || '').trim() !== cleanGrade);
        safeWriteJsonArray(INTER_STORAGE_KEY, mergeById(otherGrades, mergedForScope));
      } else {
        safeWriteJsonArray(INTER_STORAGE_KEY, mergedForScope);
      }

      return mergedForScope;
    }
  } catch (err) {
    console.warn('[InterSeaService] Lecture MongoDB interdisciplinaire hors-ligne, repli local:', err);
  }

  const fallbackAll = mergeById(localAll, pendingAll).filter(u => !deletedIds.has(u.id));
  return cleanGrade
    ? fallbackAll.filter(u => String(u.grade || '').trim() === cleanGrade)
    : fallbackAll;
}

export async function saveInterdisciplinaryUnits(
  unitsToSave: InterdisciplinaryUnit[]
): Promise<{ allUnits: InterdisciplinaryUnit[]; syncedToServer: boolean }> {
  const normalized = (unitsToSave || []).map((u, i) => normalizeInterId(u, i));
  if (normalized.length === 0) {
    return { allUnits: getLocalInterdisciplinaryUnits(), syncedToServer: true };
  }

  // Retirer des tombstones si recréé avec le même ID
  removeTombstones(DELETED_INTER_IDS_KEY, normalized.map(u => u.id));

  // 1. Persister immédiatement en localStorage + file d'attente de sécurité avant appel réseau
  const existingLocal = safeReadJsonArray<InterdisciplinaryUnit>(INTER_STORAGE_KEY).map((u, i) => normalizeInterId(u, i));
  const mergedAll = mergeById(existingLocal, normalized);
  safeWriteJsonArray(INTER_STORAGE_KEY, mergedAll);

  const existingPending = safeReadJsonArray<InterdisciplinaryUnit>(PENDING_INTER_SYNC_KEY);
  safeWriteJsonArray(PENDING_INTER_SYNC_KEY, mergeById(existingPending, normalized));

  // 2. Sauvegarder de manière atomique et durable dans MongoDB
  const syncedToServer = await postItemsWithRetry('interdisciplinary', normalized, 4);
  if (syncedToServer) {
    const savedIds = new Set(normalized.map(u => u.id));
    const remainingPending = safeReadJsonArray<InterdisciplinaryUnit>(PENDING_INTER_SYNC_KEY).filter(
      p => !savedIds.has(p.id)
    );
    safeWriteJsonArray(PENDING_INTER_SYNC_KEY, remainingPending);
  }

  emitUpdateEvent();
  return { allUnits: mergedAll, syncedToServer };
}

export async function deleteInterdisciplinaryUnit(id: string): Promise<InterdisciplinaryUnit[]> {
  const cleanId = String(id || '').trim();
  if (!cleanId) return getLocalInterdisciplinaryUnits();

  addTombstone(DELETED_INTER_IDS_KEY, cleanId);

  const remainingLocal = safeReadJsonArray<InterdisciplinaryUnit>(INTER_STORAGE_KEY).filter(u => u && u.id !== cleanId);
  safeWriteJsonArray(INTER_STORAGE_KEY, remainingLocal);

  const remainingPending = safeReadJsonArray<InterdisciplinaryUnit>(PENDING_INTER_SYNC_KEY).filter(u => u && u.id !== cleanId);
  safeWriteJsonArray(PENDING_INTER_SYNC_KEY, remainingPending);

  try {
    await fetch(`${API_BASE}?type=interdisciplinary&id=${encodeURIComponent(cleanId)}`, {
      method: 'DELETE',
    });
  } catch (err) {
    console.warn('[InterSeaService] Erreur suppression MongoDB interdisciplinaire:', err);
  }

  emitUpdateEvent();
  return remainingLocal;
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. SERVICE EN TANT QU'ACTION — SEA (MongoDB + cache local + auto-rescue)
// ═════════════════════════════════════════════════════════════════════════════

export function getLocalSEAPlans(grade?: string): ServiceActionPlan[] {
  const all = safeReadJsonArray<ServiceActionPlan>(SEA_STORAGE_KEY).filter(s => s && s.id);
  if (!grade) return all;
  const clean = grade.trim();
  return all.filter(s => String(s.grade || '').trim() === clean);
}

export async function loadSEAPlans(grade?: string): Promise<ServiceActionPlan[]> {
  const cleanGrade = grade ? grade.trim() : '';
  const localAll = safeReadJsonArray<ServiceActionPlan>(SEA_STORAGE_KEY).map((s, i) => normalizeSeaId(s, i));
  const pendingAll = safeReadJsonArray<ServiceActionPlan>(PENDING_SEA_SYNC_KEY).map((s, i) => normalizeSeaId(s, i));
  const deletedIds = getTombstoneSet(DELETED_SEA_IDS_KEY);

  try {
    const query = cleanGrade
      ? `${API_BASE}?type=sea&grade=${encodeURIComponent(cleanGrade)}`
      : `${API_BASE}?type=sea`;
    const res = await fetch(query);

    if (res.ok) {
      const data = await res.json();
      const serverItems: ServiceActionPlan[] = Array.isArray(data?.items)
        ? data.items.map((s: ServiceActionPlan, i: number) => normalizeSeaId(s, i))
        : [];
      const serverIds = new Set(serverItems.map(s => s.id));

      // Auto-migration vers MongoDB de tous les projets SEA existants en localStorage (zéro perte !)
      const relevantLocal = cleanGrade
        ? [...localAll, ...pendingAll].filter(s => String(s.grade || '').trim() === cleanGrade)
        : [...localAll, ...pendingAll];

      const unsyncedLocals = mergeById<ServiceActionPlan>([], relevantLocal).filter(
        s => s.id && !serverIds.has(s.id) && !deletedIds.has(s.id)
      );

      if (unsyncedLocals.length > 0) {
        const synced = await postItemsWithRetry('sea', unsyncedLocals, 3);
        if (synced) {
          const syncedIds = new Set(unsyncedLocals.map(s => s.id));
          const remainingPending = pendingAll.filter(p => !syncedIds.has(p.id));
          safeWriteJsonArray(PENDING_SEA_SYNC_KEY, remainingPending);
        }
      }

      const mergedForScope = mergeById(serverItems, unsyncedLocals);

      if (cleanGrade) {
        const otherGrades = localAll.filter(s => String(s.grade || '').trim() !== cleanGrade);
        safeWriteJsonArray(SEA_STORAGE_KEY, mergeById(otherGrades, mergedForScope));
      } else {
        safeWriteJsonArray(SEA_STORAGE_KEY, mergedForScope);
      }

      return mergedForScope;
    }
  } catch (err) {
    console.warn('[InterSeaService] Lecture MongoDB SEA hors-ligne, repli local:', err);
  }

  const fallbackAll = mergeById(localAll, pendingAll).filter(s => !deletedIds.has(s.id));
  return cleanGrade
    ? fallbackAll.filter(s => String(s.grade || '').trim() === cleanGrade)
    : fallbackAll;
}

export async function saveSEAPlans(
  plansToSave: ServiceActionPlan[]
): Promise<{ allPlans: ServiceActionPlan[]; syncedToServer: boolean }> {
  const normalized = (plansToSave || []).map((s, i) => normalizeSeaId(s, i));
  if (normalized.length === 0) {
    return { allPlans: getLocalSEAPlans(), syncedToServer: true };
  }

  removeTombstones(DELETED_SEA_IDS_KEY, normalized.map(s => s.id));

  // 1. Sauvegarde locale immédiate + file d'attente de sécurité
  const existingLocal = safeReadJsonArray<ServiceActionPlan>(SEA_STORAGE_KEY).map((s, i) => normalizeSeaId(s, i));
  const mergedAll = mergeById(existingLocal, normalized);
  safeWriteJsonArray(SEA_STORAGE_KEY, mergedAll);

  const existingPending = safeReadJsonArray<ServiceActionPlan>(PENDING_SEA_SYNC_KEY);
  safeWriteJsonArray(PENDING_SEA_SYNC_KEY, mergeById(existingPending, normalized));

  // 2. Sauvegarde atomique durable sur MongoDB
  const syncedToServer = await postItemsWithRetry('sea', normalized, 4);
  if (syncedToServer) {
    const savedIds = new Set(normalized.map(s => s.id));
    const remainingPending = safeReadJsonArray<ServiceActionPlan>(PENDING_SEA_SYNC_KEY).filter(
      p => !savedIds.has(p.id)
    );
    safeWriteJsonArray(PENDING_SEA_SYNC_KEY, remainingPending);
  }

  emitUpdateEvent();
  return { allPlans: mergedAll, syncedToServer };
}

export async function deleteSEAPlan(id: string): Promise<ServiceActionPlan[]> {
  const cleanId = String(id || '').trim();
  if (!cleanId) return getLocalSEAPlans();

  addTombstone(DELETED_SEA_IDS_KEY, cleanId);

  const remainingLocal = safeReadJsonArray<ServiceActionPlan>(SEA_STORAGE_KEY).filter(s => s && s.id !== cleanId);
  safeWriteJsonArray(SEA_STORAGE_KEY, remainingLocal);

  const remainingPending = safeReadJsonArray<ServiceActionPlan>(PENDING_SEA_SYNC_KEY).filter(s => s && s.id !== cleanId);
  safeWriteJsonArray(PENDING_SEA_SYNC_KEY, remainingPending);

  try {
    await fetch(`${API_BASE}?type=sea&id=${encodeURIComponent(cleanId)}`, {
      method: 'DELETE',
    });
  } catch (err) {
    console.warn('[InterSeaService] Erreur suppression MongoDB SEA:', err);
  }

  emitUpdateEvent();
  return remainingLocal;
}

// ═════════════════════════════════════════════════════════════════════════════
// 3. SYNCHRONISATION AUTOMATIQUE EN ARRIÈRE-PLAN (reprise réseau & démarrage)
// ═════════════════════════════════════════════════════════════════════════════

export async function flushPendingInterAndSEASync(): Promise<{ interSynced: number; seaSynced: number }> {
  let interSynced = 0;
  let seaSynced = 0;

  const pendingInter = safeReadJsonArray<InterdisciplinaryUnit>(PENDING_INTER_SYNC_KEY);
  if (pendingInter.length > 0) {
    const ok = await postItemsWithRetry('interdisciplinary', pendingInter, 2);
    if (ok) {
      interSynced = pendingInter.length;
      safeWriteJsonArray(PENDING_INTER_SYNC_KEY, []);
    }
  }

  const pendingSea = safeReadJsonArray<ServiceActionPlan>(PENDING_SEA_SYNC_KEY);
  if (pendingSea.length > 0) {
    const ok = await postItemsWithRetry('sea', pendingSea, 2);
    if (ok) {
      seaSynced = pendingSea.length;
      safeWriteJsonArray(PENDING_SEA_SYNC_KEY, []);
    }
  }

  // Migrer automatiquement les anciennes données localStorage vers MongoDB si besoin
  if (interSynced === 0 && seaSynced === 0) {
    const localInter = safeReadJsonArray<InterdisciplinaryUnit>(INTER_STORAGE_KEY);
    const localSea = safeReadJsonArray<ServiceActionPlan>(SEA_STORAGE_KEY);
    if (localInter.length > 0) {
      await loadInterdisciplinaryUnits().catch(() => {});
    }
    if (localSea.length > 0) {
      await loadSEAPlans().catch(() => {});
    }
  }

  if (interSynced > 0 || seaSynced > 0) {
    emitUpdateEvent();
  }

  return { interSynced, seaSynced };
}
