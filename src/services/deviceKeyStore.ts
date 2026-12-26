export interface StoredDeviceKey {
  deviceId: string;
  /** SHA-256 thumbprint of the SPKI DER public key, Base64URL encoded. */
  deviceKeyId?: string;
  /** Public key material only; retained to reuse the same thumbprint on re-enrollment. */
  publicKeySpki?: string;
  userId: string;
  privateKey: CryptoKey;
  createdAt: string;
}

const DATABASE_NAME = 'mohre-device-security';
const DATABASE_VERSION = 1;
const STORE_NAME = 'device-keys';

function encodeHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function sha256Email(email: string): Promise<string> {
  const normalizedEmail = email.trim().toLowerCase();
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(normalizedEmail)
  );
  return encodeHex(new Uint8Array(digest));
}

export async function deviceStorageKey(email: string): Promise<string> {
  return `device_key_${await sha256Email(email)}`;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('indexeddb_unavailable'));
      return;
    }
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('indexeddb_open_failed'));
    request.onblocked = () => reject(new Error('indexeddb_open_blocked'));
  });
}

async function runTransaction<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const database = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, mode);
      const request = operation(transaction.objectStore(STORE_NAME));
      let result!: T;
      request.onsuccess = () => {
        result = request.result;
      };
      request.onerror = () => reject(request.error ?? new Error('indexeddb_request_failed'));
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(transaction.error ?? new Error('indexeddb_transaction_aborted'));
      transaction.onerror = () => reject(transaction.error ?? new Error('indexeddb_transaction_failed'));
    });
  } finally {
    database.close();
  }
}

export async function readStoredDeviceKey(
  email: string
): Promise<StoredDeviceKey | undefined> {
  const key = await deviceStorageKey(email);
  return runTransaction('readonly', (store) => store.get(key));
}

export async function writeStoredDeviceKey(
  email: string,
  device: StoredDeviceKey
): Promise<void> {
  const key = await deviceStorageKey(email);
  await runTransaction('readwrite', (store) => store.put(device, key));
}

export async function deleteStoredDeviceKey(email: string): Promise<void> {
  const key = await deviceStorageKey(email);
  await runTransaction('readwrite', (store) => store.delete(key));
}

export async function deleteStoredDeviceKeyById(
  deviceId: string
): Promise<void> {
  const database = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        if ((cursor.value as StoredDeviceKey | undefined)?.deviceId === deviceId) {
          cursor.delete();
        }
        cursor.continue();
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('indexeddb_transaction_failed'));
      transaction.onabort = () => reject(transaction.error ?? new Error('indexeddb_transaction_aborted'));
    });
  } finally {
    database.close();
  }
}
