import { apiClient } from './apiClient';

export interface TrustedDevice {
  device_id: string;
  device_name: string;
  ip_address: string | null;
  last_active_at: string | null;
}

export async function listTrustedDevices(): Promise<TrustedDevice[]> {
  const response = await apiClient.get<{ devices: TrustedDevice[] }>(
    '/api/devices',
    { headers: { 'Content-Type': 'application/json' } }
  );
  if (response.status !== 200 || !Array.isArray(response.data?.devices)) {
    throw new Error('Unexpected trusted-devices response.');
  }
  return response.data.devices;
}

export async function revokeTrustedDevice(deviceId: string): Promise<void> {
  const response = await apiClient.delete<void>(
    `/api/devices/${encodeURIComponent(deviceId)}`,
    { headers: { 'Content-Type': 'application/json' } }
  );
  if (response.status !== 204) {
    throw new Error('The device could not be revoked.');
  }
}
