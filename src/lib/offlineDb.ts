import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  AwardRecord,
  CourseTopic,
  FlashcardItem,
  OfflineCbtResult,
  OfflineGameResult,
} from '../types';

export interface LocalCollection {
  id: string;
  name: string;
  description: string;
  cardIds: number[];
  updatedAt: number;
}

export interface GuestSessionInfo {
  id: 'current';
  displayName: string;
  email: string;
  guestToken: string;
  updatedAt: number;
}

export interface PendingSyncRecord {
  id: string;
  kind: 'cbt_submit' | 'flashcard_progress';
  payload: Record<string, unknown>;
  createdAt: number;
}

interface CardProgressRecord {
  questionId: number;
  status: 'known' | 'needs_revision';
  saved: boolean;
  updatedAt: number;
}

interface Csc103OfflineSchema extends DBSchema {
  topics: { key: number; value: CourseTopic };
  cards: { key: number; value: FlashcardItem; indexes: { 'by-topic': number } };
  cardProgress: {
    key: number;
    value: CardProgressRecord;
  };
  collections: { key: string; value: LocalCollection };
  cbtResults: { key: string; value: OfflineCbtResult };
  gameHistory: { key: string; value: OfflineGameResult };
  awards: { key: string; value: AwardRecord & { localKey: string } };
  guestProfile: { key: string; value: GuestSessionInfo };
  pendingSync: { key: string; value: PendingSyncRecord };
}

// Graceful in-memory fallback when IndexedDB is unavailable or blocked (private browsing, Opera Mini, WebViews)
const memoryStore = {
  topics: new Map<number, CourseTopic>(),
  cards: new Map<number, FlashcardItem>(),
  cardProgress: new Map<number, CardProgressRecord>(),
  collections: new Map<string, LocalCollection>(),
  cbtResults: new Map<string, OfflineCbtResult>(),
  gameHistory: new Map<string, OfflineGameResult>(),
  awards: new Map<string, AwardRecord & { localKey: string }>(),
  guestProfile: null as GuestSessionInfo | null,
  pendingSync: new Map<string, PendingSyncRecord>(),
};

let dbPromise: Promise<IDBPDatabase<Csc103OfflineSchema> | null> | null = null;

async function getDb(): Promise<IDBPDatabase<Csc103OfflineSchema> | null> {
  if (typeof indexedDB === 'undefined') {
    return null;
  }
  if (!dbPromise) {
    dbPromise = openDB<Csc103OfflineSchema>('csc103-study-offline-v1', 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('topics')) {
          db.createObjectStore('topics', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('cards')) {
          const cardStore = db.createObjectStore('cards', { keyPath: 'id' });
          cardStore.createIndex('by-topic', 'topicId');
        }
        if (!db.objectStoreNames.contains('cardProgress')) {
          db.createObjectStore('cardProgress', { keyPath: 'questionId' });
        }
        if (!db.objectStoreNames.contains('collections')) {
          db.createObjectStore('collections', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('cbtResults')) {
          db.createObjectStore('cbtResults', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('gameHistory')) {
          db.createObjectStore('gameHistory', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('awards')) {
          db.createObjectStore('awards', { keyPath: 'localKey' });
        }
        if (!db.objectStoreNames.contains('guestProfile')) {
          db.createObjectStore('guestProfile', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('pendingSync')) {
          db.createObjectStore('pendingSync', { keyPath: 'id' });
        }
      },
    }).catch(() => null);
  }
  try {
    return await dbPromise;
  } catch {
    return null;
  }
}

export async function saveOfflineBundle(topics: CourseTopic[], cards: FlashcardItem[]) {
  for (const t of topics) memoryStore.topics.set(t.id, t);
  for (const c of cards) memoryStore.cards.set(c.id, c);

  const db = await getDb();
  if (!db) return;
  try {
    const tx = db.transaction(['topics', 'cards'], 'readwrite');
    for (const t of topics) {
      await tx.objectStore('topics').put(t);
    }
    for (const c of cards) {
      await tx.objectStore('cards').put(c);
    }
    await tx.done;
  } catch {
    // fallback already populated in memoryStore
  }
}

export async function getOfflineTopics(): Promise<CourseTopic[]> {
  const db = await getDb();
  if (!db) return Array.from(memoryStore.topics.values());
  try {
    return await db.getAll('topics');
  } catch {
    return Array.from(memoryStore.topics.values());
  }
}

export async function getOfflineCards(topicId?: number): Promise<FlashcardItem[]> {
  const db = await getDb();
  if (!db) {
    const all = Array.from(memoryStore.cards.values());
    return topicId ? all.filter((c) => c.topicId === topicId) : all;
  }
  try {
    if (topicId) {
      return await db.getAllFromIndex('cards', 'by-topic', topicId);
    }
    return await db.getAll('cards');
  } catch {
    const all = Array.from(memoryStore.cards.values());
    return topicId ? all.filter((c) => c.topicId === topicId) : all;
  }
}

export async function saveLocalCardProgress(
  questionId: number,
  status: 'known' | 'needs_revision',
  saved: boolean
) {
  const record: CardProgressRecord = { questionId, status, saved, updatedAt: Date.now() };
  memoryStore.cardProgress.set(questionId, record);

  const db = await getDb();
  if (!db) return;
  try {
    await db.put('cardProgress', record);
  } catch {
    // ignore
  }
}

export async function getAllLocalCardProgress(): Promise<CardProgressRecord[]> {
  const db = await getDb();
  if (!db) return Array.from(memoryStore.cardProgress.values());
  try {
    return await db.getAll('cardProgress');
  } catch {
    return Array.from(memoryStore.cardProgress.values());
  }
}

export async function saveLocalCollection(col: LocalCollection) {
  memoryStore.collections.set(col.id, col);

  const db = await getDb();
  if (!db) return;
  try {
    await db.put('collections', col);
  } catch {
    // ignore
  }
}

export async function getLocalCollections(): Promise<LocalCollection[]> {
  const db = await getDb();
  if (!db) return Array.from(memoryStore.collections.values());
  try {
    return await db.getAll('collections');
  } catch {
    return Array.from(memoryStore.collections.values());
  }
}

export async function deleteLocalCollection(id: string) {
  memoryStore.collections.delete(id);

  const db = await getDb();
  if (!db) return;
  try {
    await db.delete('collections', id);
  } catch {
    // ignore
  }
}

export async function saveOfflineCbtResult(result: OfflineCbtResult) {
  memoryStore.cbtResults.set(result.id, result);

  const db = await getDb();
  if (!db) return;
  try {
    await db.put('cbtResults', result);
  } catch {
    // ignore
  }
}

export async function getOfflineCbtResults(): Promise<OfflineCbtResult[]> {
  const db = await getDb();
  if (!db) {
    return Array.from(memoryStore.cbtResults.values()).sort((a, b) => b.completedAt - a.completedAt);
  }
  try {
    const rows = await db.getAll('cbtResults');
    return rows.sort((a, b) => b.completedAt - a.completedAt);
  } catch {
    return Array.from(memoryStore.cbtResults.values()).sort((a, b) => b.completedAt - a.completedAt);
  }
}

export async function saveOfflineGameResult(result: OfflineGameResult) {
  memoryStore.gameHistory.set(result.id, result);

  const db = await getDb();
  if (!db) return;
  try {
    await db.put('gameHistory', result);
  } catch {
    // ignore
  }
}

export async function getOfflineGameHistory(): Promise<OfflineGameResult[]> {
  const db = await getDb();
  if (!db) {
    return Array.from(memoryStore.gameHistory.values()).sort((a, b) => b.completedAt - a.completedAt);
  }
  try {
    const rows = await db.getAll('gameHistory');
    return rows.sort((a, b) => b.completedAt - a.completedAt);
  } catch {
    return Array.from(memoryStore.gameHistory.values()).sort((a, b) => b.completedAt - a.completedAt);
  }
}

export async function saveOfflineAwards(items: AwardRecord[]) {
  for (const a of items) {
    const localKey = `${a.awardCode}_${a.sourceId ?? 'local'}`;
    memoryStore.awards.set(localKey, { ...a, localKey });
  }

  const db = await getDb();
  if (!db) return;
  try {
    const tx = db.transaction('awards', 'readwrite');
    for (const a of items) {
      const localKey = `${a.awardCode}_${a.sourceId ?? 'local'}`;
      await tx.store.put({ ...a, localKey });
    }
    await tx.done;
  } catch {
    // ignore
  }
}

export async function getOfflineAwards(): Promise<AwardRecord[]> {
  const db = await getDb();
  if (!db) return Array.from(memoryStore.awards.values());
  try {
    return await db.getAll('awards');
  } catch {
    return Array.from(memoryStore.awards.values());
  }
}

export async function saveGuestSession(info: Omit<GuestSessionInfo, 'id' | 'updatedAt'>) {
  const rec: GuestSessionInfo = { id: 'current', ...info, updatedAt: Date.now() };
  memoryStore.guestProfile = rec;

  const db = await getDb();
  if (!db) return;
  try {
    await db.put('guestProfile', rec);
  } catch {
    // ignore
  }
}

export async function getGuestSession(): Promise<GuestSessionInfo | null> {
  const db = await getDb();
  if (!db) return memoryStore.guestProfile;
  try {
    return (await db.get('guestProfile', 'current')) ?? memoryStore.guestProfile;
  } catch {
    return memoryStore.guestProfile;
  }
}

export async function queuePendingSync(record: PendingSyncRecord) {
  memoryStore.pendingSync.set(record.id, record);

  const db = await getDb();
  if (!db) return;
  try {
    await db.put('pendingSync', record);
  } catch {
    // ignore
  }
}

export async function getPendingSyncRecords(): Promise<PendingSyncRecord[]> {
  const db = await getDb();
  if (!db) return Array.from(memoryStore.pendingSync.values());
  try {
    return await db.getAll('pendingSync');
  } catch {
    return Array.from(memoryStore.pendingSync.values());
  }
}

export async function removePendingSyncRecord(id: string) {
  memoryStore.pendingSync.delete(id);

  const db = await getDb();
  if (!db) return;
  try {
    await db.delete('pendingSync', id);
  } catch {
    // ignore
  }
}

export async function getOfflineStorageStats() {
  const db = await getDb();
  if (!db) {
    return {
      topicsCount: memoryStore.topics.size,
      cardsCount: memoryStore.cards.size,
      cbtCount: memoryStore.cbtResults.size,
      gamesCount: memoryStore.gameHistory.size,
      awardsCount: memoryStore.awards.size,
      collectionsCount: memoryStore.collections.size,
      pendingCount: memoryStore.pendingSync.size,
    };
  }
  try {
    const [topicsCount, cardsCount, cbtCount, gamesCount, awardsCount, collectionsCount, pendingCount] =
      await Promise.all([
        db.count('topics'),
        db.count('cards'),
        db.count('cbtResults'),
        db.count('gameHistory'),
        db.count('awards'),
        db.count('collections'),
        db.count('pendingSync'),
      ]);
    return {
      topicsCount,
      cardsCount,
      cbtCount,
      gamesCount,
      awardsCount,
      collectionsCount,
      pendingCount,
    };
  } catch {
    return {
      topicsCount: memoryStore.topics.size,
      cardsCount: memoryStore.cards.size,
      cbtCount: memoryStore.cbtResults.size,
      gamesCount: memoryStore.gameHistory.size,
      awardsCount: memoryStore.awards.size,
      collectionsCount: memoryStore.collections.size,
      pendingCount: memoryStore.pendingSync.size,
    };
  }
}

export async function clearDownloadedStudyMaterials() {
  memoryStore.topics.clear();
  memoryStore.cards.clear();

  const db = await getDb();
  if (!db) return;
  try {
    const tx = db.transaction(['topics', 'cards'], 'readwrite');
    await tx.objectStore('topics').clear();
    await tx.objectStore('cards').clear();
    await tx.done;
  } catch {
    // ignore
  }
}
