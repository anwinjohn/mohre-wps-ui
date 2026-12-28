const DB_NAME = 'wps-connect-secure-storage';
const STORE_NAME = 'crypto-keys';
const KEY_ID = 'local-storage-aes-gcm-v1';
const VALUE_PREFIX = 'enc:v1:';

function openKeyDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Unable to open secure storage.'));
  });
}

async function getEncryptionKey(): Promise<CryptoKey> {
  const candidateKey = await crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  const db = await openKeyDatabase();
  try {
    return await new Promise<CryptoKey>((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(KEY_ID);
      let resolvedKey: CryptoKey | undefined;
      request.onsuccess = () => {
        resolvedKey = (request.result as CryptoKey | undefined) ?? candidateKey;
        if (!request.result) store.put(candidateKey, KEY_ID);
      };
      transaction.oncomplete = () => {
        if (resolvedKey) resolve(resolvedKey);
        else reject(new Error('Unable to load secure storage key.'));
      };
      transaction.onerror = () =>
        reject(
          transaction.error ?? new Error('Unable to access secure storage key.')
        );
      transaction.onabort = () =>
        reject(
          transaction.error ??
            new Error('Secure storage key transaction was aborted.')
        );
    });
  } finally {
    db.close();
  }
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function asBufferSource(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(new ArrayBuffer(bytes.byteLength));
  copy.set(bytes);
  return copy;
}

/** Encrypts a string before placing it in localStorage. */
export async function secureLocalStorageSet(
  key: string,
  value: string
): Promise<void> {
  if (!globalThis.crypto?.subtle || typeof indexedDB === 'undefined') {
    throw new Error(
      'Encrypted local storage is not supported in this browser context.'
    );
  }
  const encryptionKey = await getEncryptionKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    encryptionKey,
    new TextEncoder().encode(value)
  );
  localStorage.setItem(
    key,
    `${VALUE_PREFIX}${toBase64(iv)}:${toBase64(new Uint8Array(ciphertext))}`
  );
}

/** Reads and decrypts a value written by secureLocalStorageSet. */
export async function secureLocalStorageGet(
  key: string
): Promise<string | null> {
  const stored = localStorage.getItem(key);
  if (stored === null) return null;
  if (!stored.startsWith(VALUE_PREFIX)) return stored; // Allows one-time migration of older plaintext values.
  if (!globalThis.crypto?.subtle || typeof indexedDB === 'undefined') {
    throw new Error(
      'Encrypted local storage is not supported in this browser context.'
    );
  }
  const [ivPart, ciphertextPart] = stored.slice(VALUE_PREFIX.length).split(':');
  if (!ivPart || !ciphertextPart)
    throw new Error(`Stored value for "${key}" is malformed.`);
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: asBufferSource(fromBase64(ivPart)) },
    await getEncryptionKey(),
    asBufferSource(fromBase64(ciphertextPart))
  );
  return new TextDecoder().decode(plaintext);
}

/** Removes a value from localStorage. */
export function secureLocalStorageRemove(key: string): void {
  localStorage.removeItem(key);
}

/** All managed keys with the given prefix, for scoped cache eviction. */
export function secureLocalStorageKeys(prefix: string): string[] {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (key && key.startsWith(prefix)) keys.push(key);
  }
  return keys;
}

