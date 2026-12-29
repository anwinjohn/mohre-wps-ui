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
  /** EMAIL only. Always "" for SMS — the schema is identical for both channels. */
  subject: string;
  /** EMAIL only. Always "" for SMS. */
  htmlBody: string;
  /** EMAIL fallback body and the SMS body. */
  textBody: string;
  createdAt: string;
  updatedAt: string;
  /** Set by the backend; the frontend reads but never sends it. */
  createdBy?: string;
}

export type TemplateInput = Omit<
  NotificationTemplate,
  'id' | 'createdAt' | 'updatedAt' | 'createdBy'
>;

/** Unified render response: every field is always present; EMAIL-only fields
 *  are empty strings for SMS, so consumers never branch on field presence. */
export interface RenderedNotificationTemplate {
  templateId: string;
  channel: TemplateChannel;
  subject: string;
  htmlBody: string;
  textBody: string;
}
