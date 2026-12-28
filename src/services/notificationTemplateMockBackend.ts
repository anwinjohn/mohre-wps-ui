import type {
  NotificationTemplate,
  RenderedNotificationTemplate,
  TemplateChannel,
} from '../types/notificationBuilder';
import { renderTemplate } from './notificationBuilderApi';

/** Request body exactly as documented for POST /{id}/render. */
export interface RenderRequest {
  id: string;
  channel: TemplateChannel;
  parameters: Record<string, unknown>;
}

export type RenderResponse =
  | { status: 200; body: RenderedNotificationTemplate }
  | { status: 404 | 409 | 422; body: { message: string; code: string } };

function fail(
  status: 404 | 409 | 422,
  code: string,
  message: string
): RenderResponse {
  return { status, body: { message, code } };
}

/**
 * Pure replica of POST /notifications/templates/{id}/render as specified in
 * docs/notification-templates-api.md — same status codes, `{message, code}`
 * error bodies, validation order and HTML-escaping rules, evaluated in the
 * browser so the API & test tab behaves exactly like the real endpoint.
 */
export function renderWithMockBackend(
  template: NotificationTemplate | undefined,
  request: RenderRequest
): RenderResponse {
  if (!template || template.id !== request.id) {
    return fail(404, 'TEMPLATE_NOT_FOUND', 'Template not found.');
  }
  if (template.status !== 'active') {
    return fail(409, 'TEMPLATE_INACTIVE', 'Template is not active.');
  }
  if (template.channel !== request.channel) {
    return fail(
      409,
      'CHANNEL_MISMATCH',
      'Channel does not match the stored template.'
    );
  }
  const unknown = Object.keys(request.parameters).filter(
    (key) => !template.parameters.some((parameter) => parameter.key === key)
  );
  if (unknown.length) {
    return fail(
      422,
      'UNKNOWN_PARAMETER',
      `Unknown parameter keys: ${unknown.join(', ')}`
    );
  }
  const missing = template.parameters
    .filter((parameter) => parameter.required)
    .filter((parameter) => {
      const value = request.parameters[parameter.key];
      return (
        value === undefined || value === null || String(value).trim() === ''
      );
    })
    .map((parameter) => parameter.key);
  if (missing.length) {
    return fail(
      422,
      'MISSING_PARAMETER',
      `Missing required parameters: ${missing.join(', ')}`
    );
  }
  const isEmail = template.channel === 'EMAIL';
  return {
    status: 200,
    body: {
      templateId: template.id,
      channel: template.channel,
      subject: isEmail ? renderTemplate(template.subject, request.parameters) : '',
      htmlBody: isEmail
        ? renderTemplate(template.htmlBody, request.parameters, true)
        : '',
      textBody: renderTemplate(template.textBody, request.parameters),
    },
  };
}
