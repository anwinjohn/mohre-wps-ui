import type {
  NotificationTemplate,
  RenderedNotificationTemplate,
  TemplateChannel,
  TemplateInput,
} from '../types/notificationBuilder';
import { apiClient, type ApiResponse } from './apiClient';

const BASE = '/notifications/templates';

export class NotificationBuilderApiError extends Error {
  readonly status: number;
  readonly body?: unknown;

  constructor(message: string, status: number, body?: unknown) {
    super(message);
    this.name = 'NotificationBuilderApiError';
    this.status = status;
    this.body = body;
  }
}

async function unwrap<T>(responsePromise: Promise<ApiResponse<T>>): Promise<T> {
  const response = await responsePromise;
  if (response.status < 200 || response.status >= 300) {
    const body = response.data;
    const detail =
      body && typeof body === 'object' && 'message' in body
        ? String((body as { message: unknown }).message)
        : response.statusMessage;
    throw new NotificationBuilderApiError(
      detail || `Notification API returned HTTP ${response.status}`,
      response.status,
      body
    );
  }
  return response.data;
}

function tenantOptions(tenantId: string) {
  return { headers: { 'X-Tenant-Id': tenantId } };
}

export const notificationApi = {
  listTemplates(tenantId: string): Promise<NotificationTemplate[]> {
    return unwrap(
      apiClient.get<NotificationTemplate[]>(BASE, {
        query: { tenantId },
        ...tenantOptions(tenantId),
      })
    );
  },

  getTemplate(id: string, tenantId: string): Promise<NotificationTemplate> {
    return unwrap(
      apiClient.get<NotificationTemplate>(
        `${BASE}/${encodeURIComponent(id)}`,
        tenantOptions(tenantId)
      )
    );
  },

  createTemplate(input: TemplateInput): Promise<NotificationTemplate> {
    return unwrap(
      apiClient.post<NotificationTemplate>(BASE, input, tenantOptions(input.tenantId))
    );
  },

  updateTemplate(
    id: string,
    input: TemplateInput
  ): Promise<NotificationTemplate> {
    return unwrap(
      apiClient.put<NotificationTemplate>(
        `${BASE}/${encodeURIComponent(id)}`,
        input,
        tenantOptions(input.tenantId)
      )
    );
  },

  async deleteTemplate(id: string, tenantId: string): Promise<void> {
    await unwrap(
      apiClient.delete<void>(
        `${BASE}/${encodeURIComponent(id)}`,
        tenantOptions(tenantId)
      )
    );
  },

  renderTemplate(
    id: string,
    tenantId: string,
    parameters: Record<string, unknown>
  ): Promise<RenderedNotificationTemplate> {
    return unwrap(
      apiClient.post<RenderedNotificationTemplate>(
        `${BASE}/${encodeURIComponent(id)}/render`,
        { parameters },
        tenantOptions(tenantId)
      )
    );
  },
};

/** Preview interpolation escapes values for HTML and leaves unknown keys visible. */
export function renderTemplate(
  text: string,
  values: Record<string, unknown>,
  escapeHtml = false
): string {
  return text.replace(
    /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g,
    (_placeholder, key: string) => {
      if (!(key in values) || values[key] === null || values[key] === undefined)
        return '';
      const value = String(values[key]);
      return escapeHtml
        ? value
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;')
        : value;
    }
  );
}

/** GSM-7 accounting, including two-septet extension characters and multipart limits. */
export function smsSegmentInfo(text: string): {
  chars: number;
  segments: number;
  units: number;
  unicode: boolean;
} {
  const gsmExtension = new Set(['^', '{', '}', '\\', '[', ']', '~', '|', '€', '\f']);
  const gsmBasic = new Set(
    Array.from(
      `@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà`
    )
  );
  const unicode = [...text].some(
    (char) => !gsmBasic.has(char) && !gsmExtension.has(char)
  );
  const units = unicode
    ? [...text].reduce((sum, char) => sum + (char.codePointAt(0)! > 0xffff ? 2 : 1), 0)
    : [...text].reduce((sum, char) => sum + (gsmExtension.has(char) ? 2 : 1), 0);
  const singleLimit = unicode ? 70 : 160;
  const multiLimit = unicode ? 67 : 153;
  return {
    chars: [...text].length,
    units,
    segments: units === 0 ? 0 : units <= singleLimit ? 1 : Math.ceil(units / multiLimit),
    unicode,
  };
}

export function channelLabel(channel: TemplateChannel): string {
  return channel === 'EMAIL' ? 'Email' : 'SMS';
}
