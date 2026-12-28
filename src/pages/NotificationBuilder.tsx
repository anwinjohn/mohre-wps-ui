import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Mail,
  MessageSquare,
  Plus,
  Pencil,
  Trash2,
  Eye,
  Save,
} from 'lucide-react';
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
      className="h-80 w-full rounded-lg border border-slate-200 bg-white"
    />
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
      <div className="a-toolbar">
        {loadError && (
          <ErrorBanner message={loadError} onRetry={() => void refresh()} />
        )}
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

      {loading ? (
        <Spinner />
      ) : templates.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white">
          <EmptyState
            icon={<Mail className="h-5 w-5" aria-hidden="true" />}
            title="No templates yet"
            description="Create an email or SMS template to get started."
          />
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <ul className="divide-y divide-slate-100">
            {templates.map((template) => (
              <li
                key={template.id}
                className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span className="mt-0.5 rounded-lg bg-teal-50 p-2 text-teal-700">
                    {template.channel === 'EMAIL' ? (
                      <Mail className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <MessageSquare className="h-4 w-4" aria-hidden="true" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <h2 className="truncate text-sm font-semibold text-slate-900">
                      {template.name}
                    </h2>
                    <p className="mt-1 text-xs text-slate-500">
                      {channelLabel(template.channel)} · {template.status} ·{' '}
                      {template.parameters.length} parameter
                      {template.parameters.length === 1 ? '' : 's'} · Updated{' '}
                      {formatDate(template.updatedAt)}
                    </p>
                    <p className="mt-1 truncate font-mono text-xs text-slate-500">
                      {template.parameters
                        .map((parameter) => `{{${parameter.key}}}`)
                        .join('  ') || 'No dynamic parameters'}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 gap-2 sm:pl-4">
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
              </li>
            ))}
          </ul>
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
          <div className="space-y-4">
            <p className="text-sm text-slate-500">
              {channelLabel(viewing.channel)} · {viewing.status} · Updated{' '}
              {formatDate(viewing.updatedAt)}
            </p>
            {viewing.channel === 'EMAIL' ? (
              <>
                <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
                  <span className="font-medium text-slate-600">Subject:</span>{' '}
                  {viewing.subject}
                </p>
                <EmailPreview
                  html={viewing.htmlBody ?? ''}
                  title="Email template preview"
                />
                <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                  {viewing.textBody}
                </pre>
              </>
            ) : (
              <div className="max-w-sm whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
                {viewing.textBody}
              </div>
            )}
            <div>
              <h3 className="mb-2 text-sm font-semibold text-slate-800">
                Parameters
              </h3>
              {viewing.parameters.length ? (
                <ul className="flex flex-wrap gap-2">
                  {viewing.parameters.map((parameter) => (
                    <li
                      key={parameter.key}
                      className="rounded-md bg-slate-100 px-2 py-1 font-mono text-xs text-slate-700"
                    >
                      {`{{${parameter.key}}}`}{' '}
                      {parameter.required ? '(required)' : '(optional)'}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">No dynamic parameters.</p>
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

  async function renderPreview() {
    setApiError('');
    setErrors([]);
    try {
      const values = parseParameters(sampleValuesText);
      const missing = parameters
        .filter((parameter) => parameter.required)
        .filter(
          (parameter) =>
            values[parameter.key] === undefined ||
            String(values[parameter.key]).trim() === ''
        )
        .map((parameter) => parameter.key);
      if (missing.length) {
        setErrors([`Provide sample values for: ${missing.join(', ')}`]);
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
      const missing = parameters
        .filter((parameter) => parameter.required)
        .filter(
          (parameter) =>
            values[parameter.key] === undefined ||
            String(values[parameter.key]).trim() === ''
        )
        .map((parameter) => parameter.key);
      if (missing.length) {
        setErrors([`Provide sample values for: ${missing.join(', ')}`]);
        return;
      }
      setPreview(
        await notificationApi.renderTemplate(draft.id, tenantId, values)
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
      title={
        draft.id ? 'Edit notification template' : 'New notification template'
      }
      size="xl"
    >
      {apiError && <ErrorBanner message={apiError} />}
      {errors.length > 0 && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          <ul className="list-disc space-y-1 pl-5">
            {errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <label className="block text-sm font-medium text-slate-700 md:col-span-2">
          Template name
          <input
            className={`${CONTROL} mt-1`}
            value={draft.name}
            onChange={(event) => change('name', event.target.value)}
            maxLength={120}
          />
        </label>

        <fieldset className="md:col-span-2">
          <legend className="mb-2 text-sm font-medium text-slate-700">
            Channel
          </legend>
          <div className="flex gap-2">
            {(['EMAIL', 'SMS'] as const).map((channel) => (
              <button
                key={channel}
                type="button"
                aria-pressed={draft.channel === channel}
                onClick={() => change('channel', channel)}
                className={`${BUTTON} ${draft.channel === channel ? 'a-btn--primary' : 'a-btn--ghost'}`}
              >
                {channel === 'EMAIL' ? (
                  <Mail className="h-4 w-4" />
                ) : (
                  <MessageSquare className="h-4 w-4" />
                )}
                {channelLabel(channel)}
              </button>
            ))}
          </div>
        </fieldset>

        {draft.channel === 'EMAIL' && (
          <label className="block text-sm font-medium text-slate-700 md:col-span-2">
            Subject
            <input
              className={`${CONTROL} mt-1`}
              value={draft.subject}
              onChange={(event) => change('subject', event.target.value)}
              maxLength={300}
            />
          </label>
        )}

        <label className="block text-sm font-medium text-slate-700 md:col-span-2">
          {draft.channel === 'EMAIL' ? 'HTML body' : 'SMS body'}
          <textarea
            className={`${CONTROL} mt-1 font-mono text-xs leading-5`}
            rows={draft.channel === 'EMAIL' ? 12 : 5}
            value={draft.channel === 'EMAIL' ? draft.htmlBody : draft.textBody}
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
          <label className="block text-sm font-medium text-slate-700 md:col-span-2">
            Plain text fallback
            <textarea
              className={`${CONTROL} mt-1`}
              rows={3}
              value={draft.textBody}
              onChange={(event) => change('textBody', event.target.value)}
            />
            <button
              type="button"
              className="mt-1 text-xs font-semibold text-teal-700 hover:underline"
              onClick={() =>
                change('textBody', htmlToPlainText(draft.htmlBody))
              }
            >
              Generate from HTML
            </button>
          </label>
        )}

        <label className="block text-sm font-medium text-slate-700">
          Expected parameter keys
          <textarea
            className={`${CONTROL} mt-1 font-mono text-xs`}
            rows={4}
            value={draft.parameterKeys}
            onChange={(event) => {
              change('parameterKeys', event.target.value);
              setSampleValuesText(
                sampleJson({ ...draft, parameterKeys: event.target.value })
              );
            }}
            placeholder={'fullName\nreference_no\namount'}
          />
          <span className="mt-1 block text-xs font-normal text-slate-500">
            One key per line or comma-separated. Append ? to mark a key
            optional.
          </span>
        </label>

        <label className="block text-sm font-medium text-slate-700">
          Sample values (JSON)
          <textarea
            className={`${CONTROL} mt-1 font-mono text-xs`}
            rows={4}
            value={sampleValuesText}
            onChange={(event) => setSampleValuesText(event.target.value)}
            spellCheck={false}
          />
        </label>

        <label className="block text-sm font-medium text-slate-700">
          Status
          <select
            className={`${CONTROL} mt-1`}
            value={draft.status}
            onChange={(event) =>
              change('status', event.target.value as TemplateDraft['status'])
            }
          >
            <option value="draft">Draft</option>
            <option value="active">Active</option>
          </select>
        </label>
        {smsInfo && (
          <p className="self-end pb-2 text-xs text-slate-500">
            {smsInfo.chars} characters · {smsInfo.units} GSM units ·{' '}
            {smsInfo.segments} SMS segment{smsInfo.segments === 1 ? '' : 's'}
            {smsInfo.unicode ? ' (Unicode)' : ' (GSM-7)'}
          </p>
        )}

        {preview && (
          <section
            className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4 md:col-span-2"
            aria-label="Rendered preview"
          >
            <h3 className="text-sm font-semibold text-slate-800">
              Rendered preview
            </h3>
            {preview.channel === 'EMAIL' && (
              <>
                <p className="rounded-md border border-slate-200 bg-white p-2 text-sm">
                  <span className="text-slate-500">Subject:</span>{' '}
                  {preview.subject}
                </p>
                <EmailPreview
                  html={preview.htmlBody ?? ''}
                  title="Rendered email preview"
                />
                <pre className="max-h-36 overflow-auto whitespace-pre-wrap rounded-md border border-slate-200 bg-white p-3 text-xs">
                  {preview.textBody}
                </pre>
              </>
            )}
            {preview.channel === 'SMS' && (
              <div className="max-w-sm rounded-lg border border-slate-200 bg-white p-3 text-sm">
                <p className="whitespace-pre-wrap">{preview.textBody}</p>
                <p className="mt-2 text-right text-xs text-slate-500">
                  {renderedSmsInfo?.segments ?? 0} segment
                  {renderedSmsInfo?.segments === 1 ? '' : 's'}
                </p>
              </div>
            )}
          </section>
        )}
      </div>

      <div className="mt-6 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
        <button className={`${BUTTON} a-btn--ghost`} onClick={onClose}>
          Cancel
        </button>
        <button
          className={`${BUTTON} border border-teal-700 text-teal-800 hover:bg-teal-50`}
          onClick={() => void renderPreview()}
        >
          <Eye className="h-4 w-4" aria-hidden="true" /> Preview
        </button>
        {draft.id && draft.status === 'active' && (
          <button
            className={`${BUTTON} border border-teal-700 text-teal-800 hover:bg-teal-50`}
            onClick={() => void renderSavedTemplate()}
          >
            Render saved version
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
    </Modal>
  );
}
