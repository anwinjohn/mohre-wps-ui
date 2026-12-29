import type {
  NotificationTemplate,
  RenderedNotificationTemplate,
  TemplateChannel,
  TemplateInput,
} from '../types/notificationBuilder';
import { apiClient, type ApiResponse } from './apiClient';

const BASE = '/v1/notifications/templates';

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

type RawRenderedTemplate = Record<string, unknown>;

/** Accept the documented shape plus common alias spellings; SMS may omit subject. */
function normalizeRendered(
  raw: RawRenderedTemplate
): RenderedNotificationTemplate {
  const read = (...keys: string[]): string | undefined => {
    for (const key of keys) {
      const value = raw[key];
      if (typeof value === 'string' && value.length > 0) return value;
    }
    return undefined;
  };
  return {
    templateId: read('templateId', 'template_id', 'id') ?? '',
    channel: (read('channel') as TemplateChannel | undefined) ?? 'EMAIL',
    subject: read('subject') ?? '',
    htmlBody: read('htmlBody', 'body', 'Body') ?? '',
    textBody: read('textBody', 'smsBody', 'text') ?? '',
  };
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
    console.log(input);
    return unwrap(
      apiClient.post<NotificationTemplate>(
        BASE,
        input,
        tenantOptions(input.tenantId)
      )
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

  async renderTemplate(
    id: string,
    tenantId: string,
    parameters: Record<string, unknown>,
    channel?: TemplateChannel
  ): Promise<RenderedNotificationTemplate> {
    console.log({ id, ...(channel ? { channel } : {}), parameters });
    const response = await unwrap<RawRenderedTemplate>(
      apiClient.post<RawRenderedTemplate>(
        `${BASE}/${encodeURIComponent(id)}/render`,
        // Contract: echo id/channel with the parameters so the backend can
        // validate the whole request payload, not just the body fragment.
        { id, ...(channel ? { channel } : {}), parameters },
        tenantOptions(tenantId)
      )
    );
    if (response && typeof response === 'object') {
      console.log('render response : ', response);
      return normalizeRendered(response);
    }
    throw new NotificationBuilderApiError(
      'Render response was not a template object.',
      200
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
  const gsmExtension = new Set([
    '^',
    '{',
    '}',
    '\\',
    '[',
    ']',
    '~',
    '|',
    '€',
    '\f',
  ]);
  const gsmBasic = new Set(
    Array.from(
      `@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà`
    )
  );
  const unicode = [...text].some(
    (char) => !gsmBasic.has(char) && !gsmExtension.has(char)
  );
  const units = unicode
    ? [...text].reduce(
        (sum, char) => sum + (char.codePointAt(0)! > 0xffff ? 2 : 1),
        0
      )
    : [...text].reduce(
        (sum, char) => sum + (gsmExtension.has(char) ? 2 : 1),
        0
      );
  const singleLimit = unicode ? 70 : 160;
  const multiLimit = unicode ? 67 : 153;
  return {
    chars: [...text].length,
    units,
    segments:
      units === 0
        ? 0
        : units <= singleLimit
          ? 1
          : Math.ceil(units / multiLimit),
    unicode,
  };
}

export function channelLabel(channel: TemplateChannel): string {
  return channel === 'EMAIL' ? 'Email' : 'SMS';
}
