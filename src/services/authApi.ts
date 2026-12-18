import { apiClient } from '../services/apiClient';
import type { LoginResponse } from '../types/login';

/**
 * POST /v1/user/auth — email + password sign-in.
 * Sent through apiClient so the request inherits the encrypted envelope,
 * bearer-token refresh handling and timeout/retry behaviour used app-wide.
 */
export async function authenticateUser(
  email: string,
  password: string
): Promise<LoginResponse> {
  const response = await apiClient.post<LoginResponse>('/v1/user/auth', {
    email,
    password,
  });
  return response.data;
}
