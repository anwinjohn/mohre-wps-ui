import { useCallback, useEffect, useState } from 'react';
import { Laptop, MapPin, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { useSession } from '../context/useSession';
import {
  listTrustedDevices,
  revokeTrustedDevice,
  type TrustedDevice,
} from '../services/trustedDevicesApi';
import {
  deleteStoredDeviceKey,
  deleteStoredDeviceKeyById,
  readStoredDeviceKey,
} from '../services/deviceKeyStore';

function formatLastActive(value: string | null): string {
  if (!value) return 'Not available';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export default function TrustedDevices() {
  const { user, signOut } = useSession();
  const [devices, setDevices] = useState<TrustedDevice[]>([]);
  const [currentDeviceId, setCurrentDeviceId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [nextDevices, localKey] = await Promise.all([
        listTrustedDevices(),
        user?.email ? readStoredDeviceKey(user.email) : Promise.resolve(undefined),
      ]);
      setDevices(nextDevices);
      setCurrentDeviceId(localKey?.deviceId ?? null);
    } catch {
      setError('Trusted devices could not be loaded. Try again.');
    } finally {
      setLoading(false);
    }
  }, [user?.email]);

  useEffect(() => {
    void load();
  }, [load]);

  const revoke = async (device: TrustedDevice) => {
    setBusyId(device.device_id);
    setError('');
    try {
      await revokeTrustedDevice(device.device_id);
      const isCurrent = device.device_id === currentDeviceId;
      if (isCurrent) {
        try {
          if (user?.email) await deleteStoredDeviceKey(user.email);
          else await deleteStoredDeviceKeyById(device.device_id);
        } catch {
          // Backend revocation remains authoritative if local storage is blocked.
        }
      }
      setDevices((current) =>
        current.filter((item) => item.device_id !== device.device_id)
      );
      if (isCurrent) await signOut();
    } catch {
      setError('This device could not be revoked. Try again.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="mx-auto w-full max-w-5xl p-5 sm:p-8">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Trusted devices</h1>
          <p className="mt-1 text-sm text-slate-600">
            Review devices associated with your account and revoke access when needed.
          </p>
        </div>
        <button
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          type="button"
          disabled={loading}
          onClick={() => void load()}
        >
          <RefreshCw aria-hidden="true" size={16} /> Refresh
        </button>
      </header>

      {error && (
        <p className="mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700" role="alert">
          {error}
        </p>
      )}

      {loading ? (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600" role="status">
          Loading trusted devices…
        </p>
      ) : devices.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
          <ShieldCheck className="mx-auto mb-3 text-teal-700" aria-hidden="true" />
          <p className="font-medium text-slate-900">No trusted devices found</p>
        </div>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {devices.map((device) => (
            <li
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              key={device.device_id}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="rounded-lg bg-teal-50 p-2 text-teal-800">
                    <Laptop aria-hidden="true" size={20} />
                  </span>
                  <div className="min-w-0">
                    <h2 className="truncate font-semibold text-slate-900">
                      {device.device_name || 'Unnamed device'}
                    </h2>
                    {device.device_id === currentDeviceId && (
                      <span className="text-xs font-medium text-teal-700">This device</span>
                    )}
                  </div>
                </div>
                <button
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => void revoke(device)}
                >
                  <Trash2 aria-hidden="true" size={15} />
                  {busyId === device.device_id ? 'Revoking…' : 'Revoke'}
                </button>
              </div>
              <dl className="mt-4 space-y-2 text-sm text-slate-600">
                <div className="flex items-start gap-2">
                  <MapPin className="mt-0.5 shrink-0" aria-hidden="true" size={15} />
                  <div>
                    <dt className="sr-only">Approximate location or IP</dt>
                    <dd>{device.ip_address || 'Location/IP unavailable'}</dd>
                  </div>
                </div>
                <div>
                  <dt className="inline font-medium text-slate-700">Last active: </dt>
                  <dd className="inline">{formatLastActive(device.last_active_at)}</dd>
                </div>
              </dl>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
