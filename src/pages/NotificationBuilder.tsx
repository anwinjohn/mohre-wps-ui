import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Mail,
  MessageSquare,
  Plus,
  Pencil,
  Trash2,
  Eye,
  Save,
  Layers,
  SlidersHorizontal,
  Clock3,
  FileText,
} from 'lucide-react';
import '../styles/notificationBuilder.css';
import { useSession } from '../context/useSession';
import {
  beginCriticalOperation,
  endCriticalOperation,
} from '../services/sessionActivityService';
import { permissionGuard } from '../services/permissionGuard';
import {
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  Modal,
  Spinner,
} from '../components/layout/ui';
import {
  channelLabel,
  notificationApi,
  renderTemplate,
  smsSegmentInfo,
} from '../services/notificationBuilderApi';
import {
  missingRequiredParameters,
  validateTemplate,
} from '../utils/notificationBuilderPolicy';
import {
  buildPreviewDocument,
  htmlToPlainText,
  sanitizeEmailHtml,
} from '../utils/emailHtml';
import type {
  NotificationTemplate,
  RenderedNotificationTemplate,
  TemplateChannel,
  TemplateInput,
} from '../types/notificationBuilder';

interface TemplateDraft {
  id?: string;
  name: string;
  channel: TemplateChannel;
  status: 'draft' | 'active';
  parameterKeys: string;
  subject: string;
  htmlBody: string;
  textBody: string;
}

const CONTROL = 'a-input';
const BUTTON = 'a-btn';

function blankDraft(): TemplateDraft {
  return {
    name: '',
    channel: 'EMAIL',
    status: 'draft',
    parameterKeys: '',
    subject: '',
    htmlBody: '<p>Hello {{fullName}},</p>',
    textBody: 'Hello {{fullName}},',
  };
}

function draftFromTemplate(template: NotificationTemplate): TemplateDraft {
  return {
    id: template.id,
    name: template.name,
    channel: template.channel,
    status: template.status,
    parameterKeys: template.parameters
      .map((parameter) => `${parameter.key}${parameter.required ? '' : '?'}`)
      .join('\n'),
    subject: template.subject ?? '',
    htmlBody: template.htmlBody ?? '',
    textBody: template.textBody,
  };
}

function parametersFromKeys(keys: string) {
  const unique = new Map<string, boolean>();
  for (const raw of keys
    .split(/[\n,]/)
    .map((key) => key.trim())
    .filter(Boolean)) {
    const required = !raw.endsWith('?');
    const key = required ? raw : raw.slice(0, -1).trim();
    if (key) unique.set(key, required);
  }
  return [...unique].map(([key, required]) => ({ key, required }));
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

function parseParameters(raw: string): Record<string, unknown> {
  const value: unknown = JSON.parse(raw || '{}');
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Sample values must be a JSON object.');
  }
  return value as Record<string, unknown>;
}

function sampleJson(draft: TemplateDraft): string {
  return JSON.stringify(
    Object.fromEntries(
      parametersFromKeys(draft.parameterKeys).map((parameter) => [
        parameter.key,
        `Sample ${parameter.key}`,
      ])
    ),
    null,
    2
  );
}

function EmailPreview({ html, title }: { html: string; title: string }) {
  const srcDoc = useMemo(() => buildPreviewDocument(html), [html]);
  return (
    <iframe
      title={title}
      sandbox=""
      srcDoc={srcDoc}
      className="nb-frame"
    />
  );
}

function StatusPill({ status }: { status: NotificationTemplate['status'] }) {
  return (
    <span className={`nb-status nb-status--${status}`}>{status}</span>
  );
}

export default function NotificationBuilder() {
  const { user, selectedOrganization } = useSession();
  const tenantId = selectedOrganization?.id ?? '';
  const canManage =
    user?.role === 'super-admin' || Boolean(user?.isPortalAdmin);
  const [templates, setTemplates] = useState<NotificationTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [editing, setEditing] = useState<TemplateDraft | null>(null);
  const [viewing, setViewing] = useState<NotificationTemplate | null>(null);
  const [deleting, setDeleting] = useState<NotificationTemplate | null>(null);
  const [pageBusy, setPageBusy] = useState(false);
  const loadSequence = useRef(0);

  const refresh = useCallback(async () => {
    const sequence = ++loadSequence.current;
    if (!tenantId || !canManage) {
      setTemplates([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError('');
    try {
      const next = await notificationApi.listTemplates(tenantId);
      if (sequence === loadSequence.current) setTemplates(next);
    } catch (error) {
      if (sequence === loadSequence.current)
        setLoadError(
          error instanceof Error ? error.message : 'Could not load templates.'
        );
    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
  }, [tenantId, canManage]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function deleteTemplate() {
    if (!deleting) return;
    if (
      !permissionGuard.guard('notificationTemplates', 'delete', {
        message: 'delete notification templates',
      })
    ) {
      return;
    }
    setPageBusy(true);
    try {
      await notificationApi.deleteTemplate(deleting.id, tenantId);
      setDeleting(null);
      await refresh();
    } catch (error) {
      setLoadError(
        error instanceof Error ? error.message : 'Could not delete template.'
      );
      setDeleting(null);
    } finally {
      setPageBusy(false);
    }
  }

  async function viewTemplate(template: NotificationTemplate) {
    setLoadError('');
    setViewing(template);
    try {
      setViewing(await notificationApi.getTemplate(template.id, tenantId));
    } catch (error) {
      setViewing(null);
      setLoadError(
        error instanceof Error
          ? error.message
          : 'Could not load template details.'
      );
    }
  }

  if (!canManage) {
    return (
      <div className="a-page">
        <ErrorBanner message="You do not have permission to manage notification templates." />
      </div>
    );
  }

  return (
    <div className="a-page">
      <div className="nb-toolbar">
        <div className="nb-summary">
          <span className="nb-summary-icon">
            <Layers aria-hidden="true" />
          </span>
          <div>
            <h2>Notification templates</h2>
            <p>
              {templates.length} template{templates.length === 1 ? '' : 's'} in
              this organisation
            </p>
          </div>
        </div>
        <button
          className={`${BUTTON} a-btn--primary`}
          onClick={() => {
            if (
              !permissionGuard.guard('notificationTemplates', 'create', {
                message: 'create notification templates',
              })
            ) {
              return;
            }
            setEditing(blankDraft());
          }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" /> New template
        </button>
      </div>

      {loadError && (
        <ErrorBanner message={loadError} onRetry={() => void refresh()} />
      )}

      {loading ? (
        <Spinner />
      ) : templates.length === 0 ? (
        <div className="nb-empty">
          <EmptyState
            icon={<Mail className="h-5 w-5" aria-hidden="true" />}
            title="No templates yet"
            description="Create an email or SMS template to get started."
          />
        </div>
      ) : (
        <div className="nb-list">
          {templates.map((template) => (
            <article key={template.id} className="nb-item">
              <span
                className={`nb-channel nb-channel--${
                  template.channel === 'EMAIL' ? 'email' : 'sms'
                }`}
              >
                {template.channel === 'EMAIL' ? (
                  <Mail aria-hidden="true" />
                ) : (
                  <MessageSquare aria-hidden="true" />
                )}
              </span>
              <div className="nb-item-body">
                <div className="nb-item-title">
                  <h2>{template.name}</h2>
                  <StatusPill status={template.status} />
                </div>
                <p className="nb-meta">
                  <span>{channelLabel(template.channel)}</span>
                  <span className="nb-meta-dot" />
                  <span>
                    {template.parameters.length} parameter
                    {template.parameters.length === 1 ? '' : 's'}
                  </span>
                  <span className="nb-meta-dot" />
                  <span>Updated {formatDate(template.updatedAt)}</span>
                </p>
                <p className="nb-keys">
                  {template.parameters.map((p) => `{{${p.key}}}`).join('  ') ||
                    'No dynamic parameters'}
                </p>
              </div>
              <div className="nb-actions">
                <button
                  className={`${BUTTON} a-btn--ghost`}
                  onClick={() => void viewTemplate(template)}
                >
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" /> View
                </button>
                <button
                  className={`${BUTTON} a-btn--ghost`}
                  onClick={() => {
                    if (
                      !permissionGuard.guard(
                        'notificationTemplates',
                        'edit',
                        {
                          message: 'edit notification templates',
                        }
                      )
                    ) {
                      return;
                    }
                    setEditing(draftFromTemplate(template));
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
                </button>
                <button
                  className={`${BUTTON} a-btn--danger`}
                  onClick={() => {
                    if (
                      !permissionGuard.guard(
                        'notificationTemplates',
                        'delete',
                        {
                          message: 'delete notification templates',
                        }
                      )
                    ) {
                      return;
                    }
                    setDeleting(template);
                  }}
                  aria-label={`Delete ${template.name}`}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Delete
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {editing && (
        <TemplateEditor
          initial={editing}
          tenantId={tenantId}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await refresh();
          }}
        />
      )}
      {viewing && (
        <Modal
          open
          onClose={() => setViewing(null)}
          title={viewing.name}
          size="xl"
        >
          <div className="nb-view">
            <p className="nb-view-meta">
              <span>{channelLabel(viewing.channel)}</span>
              <span className="nb-meta-dot" />
              <StatusPill status={viewing.status} />
              <span className="nb-meta-dot" />
              <span>Updated {formatDate(viewing.updatedAt)}</span>
            </p>
            {viewing.channel === 'EMAIL' && (
              <>
                <p className="nb-subject-line">
                  <strong>Subject</strong> {viewing.subject}
                </p>
                <EmailPreview
                  html={viewing.htmlBody ?? ''}
                  title="Email template preview"
                />
              </>
            )}
            {viewing.channel === 'SMS' && (
              <div className="nb-sms">
                <p className="nb-plain">{viewing.textBody}</p>
                <p className="nb-sms-meta">
                  {smsSegmentInfo(viewing.textBody).segments} segment
                  {smsSegmentInfo(viewing.textBody).segments === 1 ? '' : 's'}
                </p>
              </div>
            )}
            {viewing.channel === 'EMAIL' && (
              <div>
                <p className="nb-section-title" style={{ marginBottom: 8 }}>
                  <FileText aria-hidden="true" /> Plain text fallback
                </p>
                <pre className="nb-pre">{viewing.textBody}</pre>
              </div>
            )}
            <div>
              <p className="nb-section-title" style={{ marginBottom: 8 }}>
                <SlidersHorizontal aria-hidden="true" /> Parameters
              </p>
              {viewing.parameters.length ? (
                <ul className="nb-chips" style={{ listStyle: 'none' }}>
                  {viewing.parameters.map((parameter) => (
                    <li
                      key={parameter.key}
                      className={`nb-chip${
                        parameter.required ? '' : ' nb-chip--optional'
                      }`}
                    >
                      {`{{${parameter.key}}}`}
                      {parameter.required ? '' : ' · optional'}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="nb-hint">No dynamic parameters.</p>
              )}
            </div>
            <div className="flex justify-end border-t border-slate-100 pt-4">
              <button
                className={`${BUTTON} a-btn--ghost`}
                onClick={() => setViewing(null)}
              >
                Close
              </button>
            </div>
          </div>
        </Modal>
      )}
      <ConfirmDialog
        open={!!deleting}
        title="Delete template?"
        message={`“${deleting?.name ?? ''}” will be permanently deleted.`}
        confirmLabel={pageBusy ? 'Deleting…' : 'Delete template'}
        onConfirm={() => void deleteTemplate()}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}

function TemplateEditor({
  initial,
  tenantId,
  onClose,
  onSaved,
}: {
  initial: TemplateDraft;
  tenantId: string;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [draft, setDraft] = useState(initial);
  const [sampleValuesText, setSampleValuesText] = useState(() =>
    sampleJson(initial)
  );
  const [preview, setPreview] = useState<RenderedNotificationTemplate | null>(
    null
  );
  const [errors, setErrors] = useState<string[]>([]);
  const [apiError, setApiError] = useState('');
  const [busy, setBusy] = useState(false);

  const parameters = useMemo(
    () => parametersFromKeys(draft.parameterKeys),
    [draft.parameterKeys]
  );

  function change<K extends keyof TemplateDraft>(
    key: K,
    value: TemplateDraft[K]
  ) {
    setDraft((current) => ({ ...current, [key]: value }));
    setPreview(null);
  }

  function getInput(htmlBody = draft.htmlBody): TemplateInput {
    return {
      tenantId,
      name: draft.name.trim(),
      channel: draft.channel,
      status: draft.status,
      parameters,
      ...(draft.channel === 'EMAIL'
        ? { subject: draft.subject.trim(), htmlBody }
        : {}),
      textBody: draft.textBody,
    };
  }

  async function save() {
    const htmlBody =
      draft.channel === 'EMAIL' ? sanitizeEmailHtml(draft.htmlBody) : '';
    const input = getInput(htmlBody);
    const validationErrors = validateTemplate({
      name: input.name,
      channel: input.channel,
      subject: input.subject ?? '',
      htmlBody: input.htmlBody ?? '',
      textBody: input.textBody,
      parameters: input.parameters,
    });
    setErrors(validationErrors);
    setApiError('');
    if (validationErrors.length) return;

    setBusy(true);
    beginCriticalOperation();
    try {
      if (draft.id) await notificationApi.updateTemplate(draft.id, input);
      else await notificationApi.createTemplate(input);
      await onSaved();
    } catch (error) {
      setApiError(
        error instanceof Error ? error.message : 'Could not save template.'
      );
    } finally {
      endCriticalOperation();
      setBusy(false);
    }
  }

  function checkMissingValues(values: Record<string, unknown>): string[] {
    const missing = parameters
      .filter((parameter) => parameter.required)
      .filter(
        (parameter) =>
          values[parameter.key] === undefined ||
          String(values[parameter.key]).trim() === ''
      )
      .map((parameter) => parameter.key);
    return missing.length ? [`Provide sample values for: ${missing.join(', ')}`] : [];
  }

  async function renderPreview() {
    setApiError('');
    setErrors([]);
    try {
      const values = parseParameters(sampleValuesText);
      const missingErrors = checkMissingValues(values);
      if (missingErrors.length) {
        setErrors(missingErrors);
        return;
      }

      const template: NotificationTemplate = {
        id: draft.id ?? 'preview',
        tenantId,
        name: draft.name,
        channel: draft.channel,
        status: draft.status,
        parameters,
        subject: draft.subject,
        htmlBody: draft.htmlBody,
        textBody: draft.textBody,
        createdAt: '',
        updatedAt: '',
      };
      const missingRequired = missingRequiredParameters(template, values);
      if (missingRequired.length) {
        setErrors([`Provide values for: ${missingRequired.join(', ')}`]);
        return;
      }
      setPreview({
        templateId: template.id,
        channel: draft.channel,
        ...(draft.channel === 'EMAIL'
          ? {
              subject: renderTemplate(draft.subject, values),
              htmlBody: renderTemplate(
                sanitizeEmailHtml(draft.htmlBody),
                values,
                true
              ),
            }
          : {}),
        textBody: renderTemplate(draft.textBody, values),
      });
    } catch (error) {
      setApiError(
        error instanceof Error ? error.message : 'Could not render template.'
      );
    }
  }

  async function renderSavedTemplate() {
    if (!draft.id) return;
    setApiError('');
    setErrors([]);
    try {
      const values = parseParameters(sampleValuesText);
      const missingErrors = checkMissingValues(values);
      if (missingErrors.length) {
        setErrors(missingErrors);
        return;
      }
      setPreview(
        await notificationApi.renderTemplate(
          draft.id,
          tenantId,
          values,
          draft.channel
        )
      );
    } catch (error) {
      setApiError(
        error instanceof Error
          ? error.message
          : 'Could not render saved template.'
      );
    }
  }

  const smsInfo =
    draft.channel === 'SMS' ? smsSegmentInfo(draft.textBody) : null;
  const renderedSmsInfo =
    preview?.channel === 'SMS' ? smsSegmentInfo(preview.textBody) : null;

  return (
    <Modal
      open
      onClose={onClose}
      title={draft.id ? 'Edit notification template' : 'New notification template'}
      size="xl"
      flush
    >
      <div className="nb-modal">
        {apiError && <ErrorBanner message={apiError} />}
        {errors.length > 0 && (
          <div
            role="alert"
            className="mb-1 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
          >
            <ul className="list-disc space-y-1 pl-5">
              {errors.map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="nb-section">
          <p className="nb-section-title">
            <Layers aria-hidden="true" /> Identity
          </p>
          <div className="nb-grid nb-grid--2">
            <label className="nb-field">
              <span>Template name</span>
              <input
                className={CONTROL}
                value={draft.name}
                onChange={(event) => change('name', event.target.value)}
                maxLength={120}
              />
            </label>
            <label className="nb-field">
              <span>Status</span>
              <select
                className={CONTROL}
                value={draft.status}
                onChange={(event) =>
                  change('status', event.target.value as TemplateDraft['status'])
                }
              >
                <option value="draft">Draft — hidden from delivery</option>
                <option value="active">Active — usable by services</option>
              </select>
            </label>
          </div>
          <div className="nb-grid">
            <div className="nb-field">
              <span>Channel</span>
              <div className="nb-segment" role="group" aria-label="Channel">
                {(['EMAIL', 'SMS'] as const).map((channel) => (
                  <button
                    key={channel}
                    type="button"
                    aria-pressed={draft.channel === channel}
                    onClick={() => change('channel', channel)}
                    className="nb-seg-btn"
                  >
                    {channel === 'EMAIL' ? (
                      <Mail aria-hidden="true" />
                    ) : (
                      <MessageSquare aria-hidden="true" />
                    )}
                    {channelLabel(channel)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="nb-split">
          <div className="nb-section">
            <p className="nb-section-title">
              <FileText aria-hidden="true" /> Content
            </p>
            {draft.channel === 'EMAIL' && (
              <label className="nb-field">
                <span>Subject</span>
                <input
                  className={CONTROL}
                  value={draft.subject}
                  onChange={(event) => change('subject', event.target.value)}
                  maxLength={300}
                />
              </label>
            )}
            <label className="nb-field">
              <span>{draft.channel === 'EMAIL' ? 'HTML body' : 'SMS body'}</span>
              <textarea
                className={`${CONTROL} nb-code`}
                rows={draft.channel === 'EMAIL' ? 10 : 5}
                value={
                  draft.channel === 'EMAIL' ? draft.htmlBody : draft.textBody
                }
                onChange={(event) =>
                  change(
                    draft.channel === 'EMAIL' ? 'htmlBody' : 'textBody',
                    event.target.value
                  )
                }
                spellCheck={draft.channel !== 'EMAIL'}
              />
            </label>
            {draft.channel === 'EMAIL' && (
              <label className="nb-field">
                <span>
                  Plain text fallback{' '}
                  <span className="nb-hint">
                    used when the client cannot render HTML
                  </span>
                </span>
                <textarea
                  className={CONTROL}
                  rows={3}
                  value={draft.textBody}
                  onChange={(event) => change('textBody', event.target.value)}
                />
                <button
                  type="button"
                  className="nb-link"
                  onClick={() =>
                    change('textBody', htmlToPlainText(draft.htmlBody))
                  }
                >
                  Generate from HTML
                </button>
              </label>
            )}
            {smsInfo && (
              <p className="nb-hint">
                {smsInfo.chars} characters · {smsInfo.units} GSM units ·{' '}
                {smsInfo.segments} SMS segment{smsInfo.segments === 1 ? '' : 's'}{' '}
                · {smsInfo.unicode ? 'Unicode' : 'GSM-7'}
              </p>
            )}
          </div>

          <div className="nb-section">
            <p className="nb-section-title">
              <SlidersHorizontal aria-hidden="true" /> Preview
            </p>
            {preview ? (
              <div className="nb-grid">
                {preview.channel === 'EMAIL' && (
                  <>
                    <p className="nb-subject-line">
                      <strong>Subject</strong> {preview.subject}
                    </p>
                    <EmailPreview
                      html={preview.htmlBody ?? ''}
                      title="Rendered email preview"
                    />
                    <pre className="nb-pre" style={{ maxHeight: 120 }}>
                      {preview.textBody}
                    </pre>
                  </>
                )}
                {preview.channel === 'SMS' && (
                  <div className="nb-sms">
                    <p className="nb-plain">{preview.textBody}</p>
                    <p className="nb-sms-meta">
                      {renderedSmsInfo?.segments ?? 0} segment
                      {renderedSmsInfo?.segments === 1 ? '' : 's'}
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <div className="nb-empty-preview">
                <p className="nb-hint">
                  Add parameter keys and sample values, then press Preview to
                  render the {draft.channel === 'EMAIL' ? 'email' : 'message'}{' '}
                  exactly as recipients will receive it.
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="nb-section">
          <p className="nb-section-title">
            <SlidersHorizontal aria-hidden="true" /> Dynamic parameters
          </p>
          <div className="nb-grid nb-grid--2">
            <label className="nb-field">
              <span>
                Expected keys{' '}
                <span className="nb-hint">
                  one per line · append ? for optional
                </span>
              </span>
              <textarea
                className={`${CONTROL} nb-code`}
                rows={5}
                value={draft.parameterKeys}
                onChange={(event) => {
                  change('parameterKeys', event.target.value);
                  setSampleValuesText(
                    sampleJson({ ...draft, parameterKeys: event.target.value })
                  );
                }}
                placeholder={'fullName\nreference\namount'}
              />
            </label>
            <label className="nb-field">
              <span>
                Sample values{' '}
                <span className="nb-hint">JSON, used for preview only</span>
              </span>
              <textarea
                className={`${CONTROL} nb-code`}
                rows={5}
                value={sampleValuesText}
                onChange={(event) => setSampleValuesText(event.target.value)}
                spellCheck={false}
              />
            </label>
          </div>
          {parameters.length > 0 && (
            <ul className="nb-chips" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {parameters.map((parameter) => (
                <li
                  key={parameter.key}
                  className={`nb-chip${
                    parameter.required ? '' : ' nb-chip--optional'
                  }`}
                >
                  {`{{${parameter.key}}}`}
                  {parameter.required ? '' : ' · optional'}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="nb-footer">
          <div className="nb-footer-info">
            <Clock3 aria-hidden="true" style={{ width: 13, height: 13 }} />
            {draft.channel === 'SMS' && smsInfo
              ? `${smsInfo.segments} segment${smsInfo.segments === 1 ? '' : 's'}`
              : 'EMAIL template'}
          </div>
          <button className={`${BUTTON} a-btn--ghost`} onClick={onClose}>
            Cancel
          </button>
          <button
            className={`${BUTTON} a-btn--ghost`}
            onClick={() => void renderPreview()}
          >
            <Eye className="h-4 w-4" aria-hidden="true" /> Preview
          </button>
          {draft.id && draft.status === 'active' && (
            <button
              className={`${BUTTON} a-btn--ghost`}
              onClick={() => void renderSavedTemplate()}
            >
              Render saved
            </button>
          )}
          <button
            className={`${BUTTON} a-btn--primary`}
            onClick={() => void save()}
            disabled={busy}
          >
            <Save className="h-4 w-4" aria-hidden="true" />{' '}
            {busy ? 'Saving…' : 'Save template'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
