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
  Braces,
  Play,
  Wrench,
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
import { renderWithMockBackend } from '../services/notificationTemplateMockBackend';
import {
  missingRequiredParameters,
  validateTemplate,
} from '../utils/notificationBuilderPolicy';
import { buildPreviewDocument, htmlToPlainText } from '../utils/emailHtml';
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

type EditorTab = 'build' | 'preview' | 'api';
type TestSource = 'mock' | 'saved';

const TABS = [
  { id: 'build', label: 'Builder', icon: Wrench },
  { id: 'preview', label: 'Preview', icon: Eye },
  { id: 'api', label: 'API & test', icon: Braces },
] as const;

function blankDraft(): TemplateDraft {
  const draft: TemplateDraft = {
    name: '',
    channel: 'EMAIL',
    status: 'draft',
    parameterKeys: '',
    subject: '',
    htmlBody: '<p>Hello {{fullName}},</p>',
    textBody: 'Hello {{fullName}},',
  };
  draft.parameterKeys = parameterKeysFromDraft(draft);
  return draft;
}

function draftFromTemplate(template: NotificationTemplate): TemplateDraft {
  const draft: TemplateDraft = {
    id: template.id,
    name: template.name,
    channel: template.channel,
    status: template.status,
    parameterKeys: template.parameters
      .map((parameter) => `${parameter.key}${parameter.required ? '' : '?'}`)
      .join('\n'),
    subject: template.subject,
    htmlBody: template.htmlBody,
    textBody: template.textBody,
  };
  draft.parameterKeys = parameterKeysFromDraft(draft);
  return draft;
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

function parameterKeysFromDraft(draft: TemplateDraft): string {
  const fields =
    draft.channel === 'EMAIL'
      ? [draft.subject, draft.htmlBody, draft.textBody]
      : [draft.textBody];
  const requiredness = new Map(
    parametersFromKeys(draft.parameterKeys).map((parameter) => [
      parameter.key,
      parameter.required,
    ])
  );
  const keys = new Set<string>();
  for (const field of fields) {
    for (const match of field.matchAll(
      /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g
    )) {
      keys.add(match[1]);
    }
  }
  return [...keys]
    .map((key) => `${key}${requiredness.get(key) === false ? '?' : ''}`)
    .join('\n');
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
    <iframe title={title} sandbox="" srcDoc={srcDoc} className="nb-frame" />
  );
}

function JsonBlock({ label, json }: { label: string; json: string | null }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard
      ?.writeText(json ?? '')
      .then(() => setCopied(true))
      .catch(() => undefined);
    window.setTimeout(() => setCopied(false), 1600);
  };
  return (
    <div>
      <div className="nb-json-head">
        <span>{label}</span>
        <button
          type="button"
          className="nb-link"
          disabled={!json}
          onClick={copy}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="nb-json">
        {json ?? 'Sample values are not valid JSON.'}
      </pre>
    </div>
  );
}

function StatusPill({ status }: { status: NotificationTemplate['status'] }) {
  return <span className={`nb-status nb-status--${status}`}>{status}</span>;
}

export default function NotificationBuilder() {
  const { user } = useSession();
  const tenantId = user?.id ?? '';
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
      console.log('...', next);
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
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load; setState happens async in the promise chain, not synchronously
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
                      !permissionGuard.guard('notificationTemplates', 'edit', {
                        message: 'edit notification templates',
                      })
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
                  html={viewing.htmlBody}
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
  const [sampleValuesText, setSampleText] = useState(() => sampleJson(initial));
  const [preview, setPreview] = useState<RenderedNotificationTemplate | null>(
    null
  );
  const [errors, setErrors] = useState<string[]>([]);
  const [apiError, setApiError] = useState('');
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<EditorTab>('build');
  const [testSource, setTestSource] = useState<TestSource>('mock');
  const [testStatus, setTestStatus] = useState<number | null>(null);
  const [testError, setTestError] = useState<{
    message: string;
    code: string;
  } | null>(null);
  const [testResult, setTestResult] =
    useState<RenderedNotificationTemplate | null>(null);
  const [testing, setTesting] = useState(false);
  const testSequence = useRef(0);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  // A response only stays on screen while it matches the current request.
  function clearTestResult() {
    testSequence.current += 1;
    setTestResult(null);
    setTestStatus(null);
    setTestError(null);
  }

  function setSampleValuesText(value: string) {
    setSampleText(value);
    clearTestResult();
  }

  const parameters = useMemo(
    () => parametersFromKeys(draft.parameterKeys),
    [draft.parameterKeys]
  );

  function change<K extends keyof TemplateDraft>(
    key: K,
    value: TemplateDraft[K]
  ) {
    const next = { ...draft, [key]: value };
    if (
      key === 'subject' ||
      key === 'htmlBody' ||
      key === 'textBody' ||
      key === 'channel'
    ) {
      next.parameterKeys = parameterKeysFromDraft(next);
      setSampleValuesText(sampleJson(next));
    }
    setDraft(next);
    setPreview(null);
    clearTestResult();
  }

  function getInput(htmlBody = draft.htmlBody): TemplateInput {
    const isEmail = draft.channel === 'EMAIL';
    return {
      tenantId,
      name: draft.name.trim(),
      channel: draft.channel,
      status: draft.status,
      parameters,
      // Unified schema: EMAIL-only fields are always present, empty for SMS.
      subject: isEmail ? draft.subject.trim() : '',
      htmlBody: isEmail ? htmlBody : '',
      textBody: draft.textBody,
    };
  }

  async function save() {
    const htmlBody = draft.channel === 'EMAIL' ? draft.htmlBody : '';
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
    return missing.length
      ? [`Provide sample values for: ${missing.join(', ')}`]
      : [];
  }

  async function renderPreview() {
    setApiError('');
    setErrors([]);
    setPreview(null);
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
        subject: draft.channel === 'EMAIL' ? draft.subject : '',
        htmlBody: draft.channel === 'EMAIL' ? draft.htmlBody : '',
        textBody: draft.textBody,
        createdAt: '',
        updatedAt: '',
      };
      const missingRequired = missingRequiredParameters(template, values);
      if (missingRequired.length) {
        setErrors([`Provide values for: ${missingRequired.join(', ')}`]);
        return;
      }
      const isEmail = draft.channel === 'EMAIL';
      const rendered: RenderedNotificationTemplate = {
        templateId: template.id,
        channel: draft.channel,
        subject: isEmail ? renderTemplate(draft.subject, values) : '',
        htmlBody: isEmail ? renderTemplate(draft.htmlBody, values, true) : '',
        textBody: renderTemplate(draft.textBody, values),
      };
      setPreview(rendered);
      return rendered;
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
    const sequence = testSequence.current;
    setTesting(true);
    try {
      const values = parseParameters(sampleValuesText);
      const missingErrors = checkMissingValues(values);
      if (missingErrors.length) {
        setErrors(missingErrors);
        return;
      }
      const rendered = await notificationApi.renderTemplate(
        draft.id,
        tenantId,
        values,
        draft.channel
      );
      if (sequence === testSequence.current) setTestResult(rendered);
    } catch (error) {
      setApiError(
        error instanceof Error
          ? error.message
          : 'Could not render saved template.'
      );
    } finally {
      setTesting(false);
    }
  }

  const smsInfo =
    draft.channel === 'SMS' ? smsSegmentInfo(draft.textBody) : null;
  const renderedSmsInfo =
    preview?.channel === 'SMS' ? smsSegmentInfo(preview.textBody) : null;

  const isEmail = draft.channel === 'EMAIL';
  const bodyKey = isEmail ? 'htmlBody' : 'textBody';
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const canTestSaved = Boolean(draft.id) && draft.status === 'active';
  const source: TestSource = canTestSaved ? testSource : 'mock';

  let sampleValues: Record<string, unknown> | null = null;
  try {
    sampleValues = parseParameters(sampleValuesText);
  } catch {
    sampleValues = null;
  }
  const requestJson = sampleValues
    ? JSON.stringify(
        {
          id: draft.id ?? 'preview',
          channel: draft.channel,
          parameters: sampleValues,
        },
        null,
        2
      )
    : null;
  const responseJson = testResult
    ? JSON.stringify(testResult, null, 2)
    : testError
      ? JSON.stringify(testError, null, 2)
      : null;

  function selectTab(next: EditorTab) {
    setTab(next);
    setErrors([]);
    setApiError('');
    if (next === 'preview') void renderPreview();
  }

  function onTabKey(event: React.KeyboardEvent) {
    const step =
      event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const index = TABS.findIndex((item) => item.id === tab);
    const next = TABS[(index + step + TABS.length) % TABS.length].id;
    selectTab(next);
    document.getElementById(`nb-tab-${next}`)?.focus();
  }

  function insertParameter(key: string) {
    const field = bodyRef.current;
    const text = draft[bodyKey];
    const start = field?.selectionStart ?? text.length;
    const end = field?.selectionEnd ?? text.length;
    const token = `{{${key}}}`;
    change(bodyKey, text.slice(0, start) + token + text.slice(end));
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(start + token.length, start + token.length);
    });
  }

  async function runTest() {
    clearTestResult();
    if (source === 'saved') {
      await renderSavedTemplate();
      return;
    }
    // Mock backend replica: same validation order, status codes and error
    // bodies as the documented endpoint, evaluated against the current draft.
    const template: NotificationTemplate = {
      id: draft.id ?? 'preview',
      tenantId,
      name: draft.name,
      channel: draft.channel,
      status: draft.status === 'active' && draft.id ? 'active' : draft.status,
      parameters,
      subject: isEmail ? draft.subject : '',
      htmlBody: isEmail ? draft.htmlBody : '',
      textBody: draft.textBody,
      createdAt: '',
      updatedAt: '',
    };
    const result = renderWithMockBackend(template, {
      id: draft.id ?? 'preview',
      channel: draft.channel,
      parameters: sampleValues ?? {},
    });
    setTestStatus(result.status);
    if (result.status === 200) {
      setTestResult(result.body);
    } else {
      setTestError(result.body);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={
        draft.id ? 'Edit notification template' : 'New notification template'
      }
      size="xxl"
      flush
    >
      <div className="nb-modal">
        <div className="nb-tabs" role="tablist" aria-label="Template editor">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              id={`nb-tab-${id}`}
              type="button"
              role="tab"
              className="nb-tab"
              aria-selected={tab === id}
              aria-controls={`nb-panel-${id}`}
              tabIndex={tab === id ? 0 : -1}
              onClick={() => selectTab(id)}
              onKeyDown={onTabKey}
            >
              <Icon aria-hidden="true" /> {label}
            </button>
          ))}
        </div>

        {(apiError || errors.length > 0) && (
          <div className="nb-alerts">
            {apiError && <ErrorBanner message={apiError} />}
            {errors.length > 0 && (
              <div role="alert" className="nb-errors">
                <ul>
                  {errors.map((error) => (
                    <li key={error}>{error}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* ---------- Tab 1: builder ---------- */}
        <div
          id="nb-panel-build"
          role="tabpanel"
          aria-labelledby="nb-tab-build"
          className="nb-panel nb-panel--build"
          hidden={tab !== 'build'}
        >
          <div className="nb-col">
            <section className="nb-section">
              <p className="nb-section-title">
                <Layers aria-hidden="true" /> Setup
              </p>
              <label className="nb-field">
                <span>Template name</span>
                <input
                  className={CONTROL}
                  value={draft.name}
                  onChange={(event) => change('name', event.target.value)}
                  maxLength={120}
                />
              </label>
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
              <label className="nb-field">
                <span>Status</span>
                <select
                  className={CONTROL}
                  value={draft.status}
                  onChange={(event) =>
                    change(
                      'status',
                      event.target.value as TemplateDraft['status']
                    )
                  }
                >
                  <option value="draft">Draft — hidden from delivery</option>
                  <option value="active">Active — usable by services</option>
                </select>
              </label>
            </section>

            <section className="nb-section">
              <p className="nb-section-title">
                <SlidersHorizontal aria-hidden="true" /> Dynamic parameters
              </p>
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
                      sampleJson({
                        ...draft,
                        parameterKeys: event.target.value,
                      })
                    );
                  }}
                  placeholder={'fullName\nreference\namount'}
                  spellCheck={false}
                />
              </label>
              {parameters.length > 0 && (
                <>
                  <span className="nb-hint">Click a key to insert it</span>
                  <div className="nb-chips">
                    {parameters.map((parameter) => (
                      <button
                        key={parameter.key}
                        type="button"
                        onClick={() => insertParameter(parameter.key)}
                        className={`nb-chip nb-chip--button${
                          parameter.required ? '' : ' nb-chip--optional'
                        }`}
                      >
                        {`{{${parameter.key}}}`}
                        {parameter.required ? '' : ' · optional'}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </section>
          </div>

          <section className="nb-section nb-section--fill">
            <p className="nb-section-title">
              <FileText aria-hidden="true" /> Content
            </p>
            {isEmail && (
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
            <label className="nb-field nb-field--grow">
              <span>{isEmail ? 'HTML body' : 'SMS body'}</span>
              <textarea
                ref={bodyRef}
                className={`${CONTROL} nb-code`}
                rows={isEmail ? 10 : 6}
                value={draft[bodyKey]}
                onChange={(event) => change(bodyKey, event.target.value)}
                spellCheck={!isEmail}
              />
            </label>
            {isEmail && (
              <>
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
                </label>
                <button
                  type="button"
                  className="nb-link"
                  onClick={() =>
                    change('textBody', htmlToPlainText(draft.htmlBody))
                  }
                >
                  Generate from HTML
                </button>
              </>
            )}
            {smsInfo && (
              <p className="nb-hint">
                {smsInfo.chars} characters · {smsInfo.units} GSM units ·{' '}
                {smsInfo.segments} SMS segment
                {smsInfo.segments === 1 ? '' : 's'} ·{' '}
                {smsInfo.unicode ? 'Unicode' : 'GSM-7'}
              </p>
            )}
          </section>
        </div>

        {/* ---------- Tab 2: preview ---------- */}
        <div
          id="nb-panel-preview"
          role="tabpanel"
          aria-labelledby="nb-tab-preview"
          className={`nb-panel${isEmail ? ' nb-panel--preview' : ''}`}
          hidden={tab !== 'preview'}
        >
          {!preview ? (
            <div className="nb-empty-preview">
              <p className="nb-hint">
                The preview could not be rendered. Check the sample values in
                the API test tab.
              </p>
            </div>
          ) : preview.channel === 'EMAIL' ? (
            <>
              <section className="nb-section nb-section--fill">
                <p className="nb-subject-line">
                  <strong>Subject</strong> {preview.subject}
                </p>
                <EmailPreview
                  html={preview.htmlBody ?? ''}
                  title="Rendered email preview"
                />
              </section>
              <section className="nb-section nb-section--fill">
                <p className="nb-section-title">
                  <FileText aria-hidden="true" /> Plain text fallback
                </p>
                <pre className="nb-pre nb-pre--fill">{preview.textBody}</pre>
              </section>
            </>
          ) : (
            <div className="nb-phone">
              <div className="nb-sms">
                <p className="nb-plain">{preview.textBody}</p>
                <p className="nb-sms-meta">
                  {renderedSmsInfo?.segments ?? 0} segment
                  {renderedSmsInfo?.segments === 1 ? '' : 's'}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* ---------- Tab 3: API contract and test ---------- */}
        <div
          id="nb-panel-api"
          role="tabpanel"
          aria-labelledby="nb-tab-api"
          className="nb-panel nb-panel--api"
          hidden={tab !== 'api'}
        >
          <section className="nb-section">
            <p className="nb-section-title">
              <Braces aria-hidden="true" /> Request
            </p>
            <div className="nb-segment" role="group" aria-label="Test source">
              <button
                type="button"
                className="nb-seg-btn"
                aria-pressed={source === 'mock'}
                onClick={() => {
                  setTestSource('mock');
                  clearTestResult();
                }}
              >
                Mock (this draft)
              </button>
              <button
                type="button"
                className="nb-seg-btn"
                aria-pressed={source === 'saved'}
                disabled={!canTestSaved}
                onClick={() => {
                  setTestSource('saved');
                  clearTestResult();
                }}
              >
                Backend (saved)
              </button>
            </div>
            <p className="nb-hint">
              {!canTestSaved
                ? 'Backend testing needs a saved template with Active status.'
                : source === 'saved' && dirty
                  ? 'You have unsaved changes. The backend renders the last saved version.'
                  : source === 'saved'
                    ? 'Calls your render API. No notification is sent.'
                    : 'Rendered in the browser. No API call is made.'}
            </p>

            {parameters.map((parameter) => (
              <label key={parameter.key} className="nb-param">
                <code>
                  {parameter.key}
                  {parameter.required ? '' : '?'}
                </code>
                <input
                  className={CONTROL}
                  value={String(sampleValues?.[parameter.key] ?? '')}
                  disabled={!sampleValues}
                  onChange={(event) =>
                    setSampleValuesText(
                      JSON.stringify(
                        {
                          ...sampleValues,
                          [parameter.key]: event.target.value,
                        },
                        null,
                        2
                      )
                    )
                  }
                />
              </label>
            ))}
            <details className="nb-raw" open={!sampleValues || undefined}>
              <summary>Edit values as JSON</summary>
              <textarea
                className={`${CONTROL} nb-code`}
                aria-label="Sample values JSON"
                rows={6}
                value={sampleValuesText}
                onChange={(event) => setSampleValuesText(event.target.value)}
                spellCheck={false}
              />
            </details>

            <JsonBlock label="Request payload" json={requestJson} />
            <button
              type="button"
              className={`${BUTTON} a-btn--primary`}
              onClick={() => void runTest()}
              disabled={testing}
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              {testing
                ? 'Testing…'
                : source === 'saved'
                  ? 'Send test request'
                  : 'Generate mock response'}
            </button>
          </section>

          <section className="nb-section" aria-live="polite">
            <p className="nb-section-title">
              <Braces aria-hidden="true" /> Response
            </p>
            {testStatus !== null && (
              <p className="nb-hint">
                HTTP {testStatus}{' '}
                {testStatus === 200
                  ? 'OK — rendered successfully'
                  : '— request rejected, same error contract as the backend'}
              </p>
            )}
            {(testResult || testError) && responseJson ? (
              <>
                <JsonBlock label="Response body" json={responseJson} />
                {testResult && (
                  <>
                    <p className="nb-section-title">
                      <Eye aria-hidden="true" /> What the recipient gets
                    </p>
                    {testResult.channel === 'EMAIL' ? (
                      <>
                        <p className="nb-subject-line">
                          <strong>Subject</strong> {testResult.subject}
                        </p>
                        <EmailPreview
                          html={testResult.htmlBody}
                          title="Test response preview"
                        />
                      </>
                    ) : (
                      <div className="nb-sms">
                        <p className="nb-plain">{testResult.textBody}</p>
                      </div>
                    )}
                  </>
                )}
              </>
            ) : (
              <div className="nb-empty-preview">
                <p className="nb-hint">Run a test to see the response.</p>
              </div>
            )}
          </section>
        </div>

        <div className="nb-footer">
          <div className="nb-footer-info">
            <Clock3 aria-hidden="true" style={{ width: 13, height: 13 }} />
            {draft.channel === 'SMS' && smsInfo
              ? `${smsInfo.segments} segment${smsInfo.segments === 1 ? '' : 's'}`
              : 'EMAIL template'}
            {dirty ? ' · Unsaved changes' : ''}
          </div>
          <button
            type="button"
            className={`${BUTTON} a-btn--ghost`}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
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
