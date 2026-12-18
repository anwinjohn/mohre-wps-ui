export type TemplateChannel = 'EMAIL' | 'SMS';
export type TemplateStatus = 'draft' | 'active';

/** Parameter metadata is stored with the template and enforced by rendering. */
export interface TemplateParameter {
  key: string;
  required: boolean;
}

export interface NotificationTemplate {
  id: string;
  tenantId: string;
  name: string;
  channel: TemplateChannel;
  status: TemplateStatus;
  parameters: TemplateParameter[];
  /** EMAIL only. Kept as plain text. */
  subject?: string;
  /** EMAIL only. Rich HTML body. */
  htmlBody?: string;
  /** EMAIL fallback body and the SMS body. */
  textBody: string;
  createdAt: string;
  updatedAt: string;
}

export type TemplateInput = Omit<
  NotificationTemplate,
  'id' | 'createdAt' | 'updatedAt'
>;

export interface RenderedNotificationTemplate {
  templateId: string;
  channel: TemplateChannel;
  subject?: string;
  htmlBody?: string;
  textBody: string;
}
