export type SyncStatus = 'local_only' | 'pending' | 'synced' | 'conflict';

export interface SermonRecord {
  id: string;
  title: string;
  content: unknown; // Esboço, notas, ordem dos slides ou dados do seu app
  updatedAt: number; // Timestamp em milissegundos
  deleted: boolean; // Soft delete (nunca apaga na hora)
  syncStatus: SyncStatus;
  driveFileId?: string;
}

const DB_NAME = 'yeshua_pregador_local_db';
const DB_VERSION = 1;
const STORE_SERMONS = 'sermoes';
const STORE_META = 'sync_meta';

function openLocalDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_SERMONS)) {
        db.createObjectStore(STORE_SERMONS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function getAllSermons(includeDeleted = false): Promise<SermonRecord[]> {
  const db = await openLocalDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SERMONS, 'readonly');
    const store = tx.objectStore(STORE_SERMONS);
    const req = store.getAll();

    req.onsuccess = () => {
      const items = (req.result as SermonRecord[]) || [];
      const filtered = includeDeleted ? items : items.filter((item) => !item.deleted);
      filtered.sort((a, b) => b.updatedAt - a.updatedAt);
      resolve(filtered);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function getSermonById(id: string): Promise<SermonRecord | undefined> {
  const db = await openLocalDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SERMONS, 'readonly');
    const req = tx.objectStore(STORE_SERMONS).get(id);
    req.onsuccess = () => resolve(req.result as SermonRecord | undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function saveSermonLocal(
  sermon: Omit<SermonRecord, 'updatedAt' | 'syncStatus' | 'deleted'> &
    Partial<Pick<SermonRecord, 'updatedAt' | 'syncStatus' | 'deleted'>>
): Promise<SermonRecord> {
  const db = await openLocalDb();
  const record: SermonRecord = {
    ...sermon,
    updatedAt: sermon.updatedAt ?? Date.now(),
    deleted: sermon.deleted ?? false,
    syncStatus: sermon.syncStatus ?? 'pending',
  };

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SERMONS, 'readwrite');
    tx.objectStore(STORE_SERMONS).put(record);
    tx.oncomplete = () => resolve(record);
    tx.onerror = () => reject(tx.error);
  });
}

export async function softDeleteSermonLocal(id: string): Promise<SermonRecord | undefined> {
  const existing = await getSermonById(id);
  if (!existing) return undefined;
  return saveSermonLocal({
    ...existing,
    deleted: true,
    updatedAt: Date.now(),
    syncStatus: 'pending',
  });
}

export async function getPendingSermons(): Promise<SermonRecord[]> {
  const all = await getAllSermons(true);
  return all.filter((s) => s.syncStatus === 'pending' || s.syncStatus === 'local_only');
}

export async function getSyncMeta(key: string): Promise<string | null> {
  const db = await openLocalDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_META, 'readonly');
    const req = tx.objectStore(STORE_META).get(key);
    req.onsuccess = () => resolve(req.result?.value ?? null);
    req.onerror = () => reject(req.error);
  });
}

export async function setSyncMeta(key: string, value: string): Promise<void> {
  const db = await openLocalDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_META, 'readwrite');
    tx.objectStore(STORE_META).put({ key, value });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
