import { apiClient } from './apiClient';
import { getCurrentClientSessionId } from './clientSession';
import { readStoredDeviceKey, writeStoredDeviceKey } from './deviceKeyStore';
import { collectPassiveDeviceSignals } from './deviceSecurityPayloads';

const REGISTER_ENDPOINT = '/api/register';

function encodeBase64Url(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  let binary = '';
  for (const byte of view) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

async function createDeviceKeyId(spki: ArrayBuffer): Promise<string> {
  const digest = await window.crypto.subtle.digest('SHA-256', spki);
  return encodeBase64Url(digest);
}

function deviceNameFromBrowser(): string {
  const nav = navigator as Navigator & {
    userAgentData?: { platform?: string; brands?: Array<{ brand: string }> };
  };
  const ua = nav.userAgent || '';
  const browser =
    nav.userAgentData?.brands?.find(({ brand }) => !/not.?brand/i.test(brand))
      ?.brand ??
    (/Edg\//.test(ua)
      ? 'Edge'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : 'Browser');
  const platform =
    nav.userAgentData?.platform || nav.platform || 'Unknown platform';
  return `${browser} on ${platform}`;
}

/** Creates and enrolls the current browser key without affecting auth flows. */
export async function enrollCurrentDevice(
  email: string,
  userId: string,
  deviceEnrollmentToken: string
): Promise<void> {
  try {
    if (!deviceEnrollmentToken || !email.trim() || !userId) return;

    const previous = await readStoredDeviceKey(email).catch(() => undefined);
    let privateKey: CryptoKey;
    let publicKeySpki: string;
    let deviceKeyId: string;
    if (previous?.deviceKeyId && previous.publicKeySpki) {
      // Re-enrollment/retry for this account uses its existing key identity.
      privateKey = previous.privateKey;
      publicKeySpki = previous.publicKeySpki;
      deviceKeyId = previous.deviceKeyId;
    } else {
      const pair = await window.crypto.subtle.generateKey(
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['sign', 'verify']
      );
      const publicKeyDer = await window.crypto.subtle.exportKey(
        'spki',
        pair.publicKey
      );
      privateKey = pair.privateKey;
      publicKeySpki = encodeBase64Url(publicKeyDer);
      deviceKeyId = await createDeviceKeyId(publicKeyDer);
    }

    const signals = await collectPassiveDeviceSignals();
    const clientSessionId = getCurrentClientSessionId();
    console.log('..', {
      deviceKeyId,
      public_key_spki: publicKeySpki,
      device_name: deviceNameFromBrowser(),
      signals,
    });

    const response = await apiClient.post<{ device_id: string }>(
      REGISTER_ENDPOINT,
      {
        deviceKeyId,
        public_key_spki: publicKeySpki,
        device_name: deviceNameFromBrowser(),
        signals,
      },
      {
        headers: { 'X-Client-Session-Id': clientSessionId },
        authTokenOverride: deviceEnrollmentToken,
        skipSessionContextBody: true,
        reportErrors: false,
        suppressAuthFailure: true,
      }
    );
    if (response.status !== 200 || !response.data?.device_id) return;

    await writeStoredDeviceKey(email, {
      deviceId: response.data.device_id,
      deviceKeyId,
      publicKeySpki,
      userId,
      privateKey,
      createdAt: new Date().toISOString(),
    });
  } catch {
    // Browser crypto, IndexedDB, and service failures are best effort.
  }
}
