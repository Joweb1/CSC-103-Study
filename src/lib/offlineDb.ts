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

interface Csc103OfflineSchema extends DBSchema {
  topics: { key: number; value: CourseTopic };
  cards: { key: number; value: FlashcardItem; indexes: { 'by-topic': number } };
  cardProgress: {
    key: number;
    value: { questionId: number; status: 'known' | 'needs_revision'; saved: boolean; updatedAt: number };
  };
  collections: { key: string; value: LocalCollection };
  cbtResults: { key: string; value: OfflineCbtResult };
  gameHistory: { key: string; value: OfflineGameResult };
  awards: { key: string; value: AwardRecord & { localKey: string } };
  guestProfile: { key: string; value: GuestSessionInfo };
  pendingSync: { key: string; value: PendingSyncRecord };
}

let dbPromise: Promise<IDBPDatabase<Csc103OfflineSchema>> | null = null;

function getDb() {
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
    });
  }
  return dbPromise;
}

export async function saveOfflineBundle(topics: CourseTopic[], cards: FlashcardItem[]) {
  const db = await getDb();
  const tx = db.transaction(['topics', 'cards'], 'readwrite');
  for (const t of topics) {
    await tx.objectStore('topics').put(t);
  }
  for (const c of cards) {
    await tx.objectStore('cards').put(c);
  }
  await tx.done;
}

export async function getOfflineTopics(): Promise<CourseTopic[]> {
  const db = await getDb();
  return db.getAll('topics');
}

export async function getOfflineCards(topicId?: number): Promise<FlashcardItem[]> {
  const db = await getDb();
  if (topicId) {
    return db.getAllFromIndex('cards', 'by-topic', topicId);
  }
  return db.getAll('cards');
}

export async function saveLocalCardProgress(
  questionId: number,
  status: 'known' | 'needs_revision',
  saved: boolean
) {
  const db = await getDb();
  await db.put('cardProgress', { questionId, status, saved, updatedAt: Date.now() });
}

export async function getAllLocalCardProgress() {
  const db = await getDb();
  return db.getAll('cardProgress');
}

export async function saveLocalCollection(col: LocalCollection) {
  const db = await getDb();
  await db.put('collections', col);
}

export async function getLocalCollections(): Promise<LocalCollection[]> {
  const db = await getDb();
  return db.getAll('collections');
}

export async function deleteLocalCollection(id: string) {
  const db = await getDb();
  await db.delete('collections', id);
}

export async function saveOfflineCbtResult(result: OfflineCbtResult) {
  const db = await getDb();
  await db.put('cbtResults', result);
}

export async function getOfflineCbtResults(): Promise<OfflineCbtResult[]> {
  const db = await getDb();
  const rows = await db.getAll('cbtResults');
  return rows.sort((a, b) => b.completedAt - a.completedAt);
}

export async function saveOfflineGameResult(result: OfflineGameResult) {
  const db = await getDb();
  await db.put('gameHistory', result);
}

export async function getOfflineGameHistory(): Promise<OfflineGameResult[]> {
  const db = await getDb();
  const rows = await db.getAll('gameHistory');
  return rows.sort((a, b) => b.completedAt - a.completedAt);
}

export async function saveOfflineAwards(items: AwardRecord[]) {
  const db = await getDb();
  const tx = db.transaction('awards', 'readwrite');
  for (const a of items) {
    const localKey = `${a.awardCode}_${a.sourceId ?? 'local'}`;
    await tx.store.put({ ...a, localKey });
  }
  await tx.done;
}

export async function getOfflineAwards(): Promise<AwardRecord[]> {
  const db = await getDb();
  return db.getAll('awards');
}

export async function saveGuestSession(info: Omit<GuestSessionInfo, 'id' | 'updatedAt'>) {
  const db = await getDb();
  await db.put('guestProfile', { id: 'current', ...info, updatedAt: Date.now() });
}

export async function getGuestSession(): Promise<GuestSessionInfo | null> {
  const db = await getDb();
  return (await db.get('guestProfile', 'current')) ?? null;
}

export async function queuePendingSync(record: PendingSyncRecord) {
  const db = await getDb();
  await db.put('pendingSync', record);
}

export async function getPendingSyncRecords(): Promise<PendingSyncRecord[]> {
  const db = await getDb();
  return db.getAll('pendingSync');
}

export async function removePendingSyncRecord(id: string) {
  const db = await getDb();
  await db.delete('pendingSync', id);
}

export async function getOfflineStorageStats() {
  const db = await getDb();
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
}

export async function clearDownloadedStudyMaterials() {
  const db = await getDb();
  const tx = db.transaction(['topics', 'cards'], 'readwrite');
  await tx.objectStore('topics').clear();
  await tx.objectStore('cards').clear();
  await tx.done;
}
