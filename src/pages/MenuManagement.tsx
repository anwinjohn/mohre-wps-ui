import { useId, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  CornerDownRight,
  LayoutDashboard,
  ListTree,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldOff,
  TriangleAlert,
} from 'lucide-react';
import {
  Badge,
  ConfirmDialog,
  EmptyState,
  Modal,
  RowsSkeleton,
  Switch,
} from '../components/admin/AdminUI';
import { useRbac, RbacProvider } from '../context/RbacContext';
import { MENU_ICONS } from '../rbac/menuIcons';
import {
  ACTION_GROUPS,
  ALL_ACTIONS,
  MENU_GROUPS,
  MENU_ICON_KEYS,
  PERMISSION_ACTIONS,
  type MenuIconKey,
  type MenuInput,
  type MenuItem,
  type PermissionAction,
} from '../types/rbac';
import {
  byOrder,
  canReparent,
  childrenOf,
  getMenuLock,
  withDependencies,
  withoutAction,
} from '../rbac/selectors';
import '../styles/dashboard.css';
import '../styles/shell.css';
import '../styles/roleMenu.css'; // after dashboard.css / shell.css

type StatusFilter =
  | 'all'
  | 'active'
  | 'inactive'
  | 'super-admin-only'
  | 'dashboard'
  | 'revoked';

interface FormTarget {
  menu?: MenuItem; // edit when present
  presetParentId: string | null;
}

/* ================= helpers ================= */
const KEY_RE = /^[a-z][A-Za-z0-9]*$/;
const PATH_RE = /^\/[\w\-/:.]*$/;
const ELEMENT_RE = /^\.\.\/pages\/[\w\-/]+$/;

const kebab = (s: string) =>
  s
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[\s_]+/g, '-')
    .toLowerCase();

/** `/<parent path>/<kebab(key)>` — drives the path auto-fill. */
function suggestPath(
  menus: MenuItem[],
  parentId: string | null,
  key: string
): string {
  const parent = parentId ? menus.find((m) => m.id === parentId) : undefined;
  const base = parent ? parent.path.replace(/\/+$/, '') : '';
  if (!key) return base ? `${base}/` : '';
  return `${base}/${kebab(key)}`;
}

/* ================= form modal ================= */
interface MenuFormModalProps {
  menus: MenuItem[];
  target: FormTarget;
  onClose: () => void;
  onSubmit: (input: MenuInput) => void;
}

function MenuFormModal({
  menus,
  target,
  onClose,
  onSubmit,
}: MenuFormModalProps) {
  const { menu, presetParentId } = target;
  const formId = useId();
  const initialParent = menu ? menu.parentId : presetParentId;
  const initialParentItem = initialParent
    ? menus.find((m) => m.id === initialParent)
    : undefined;

  const [key, setKey] = useState(menu?.key ?? '');
  const [label, setLabel] = useState(menu?.label ?? '');
  const [path, setPath] = useState(
    menu?.path ?? suggestPath(menus, initialParent, '')
  );
  const [icon, setIcon] = useState<MenuIconKey>(menu?.icon ?? 'dashboard');
  const [group, setGroup] = useState(
    menu?.group ?? initialParentItem?.group ?? ''
  );
  const [title, setTitle] = useState(menu?.title ?? '');
  const [subtitle, setSubtitle] = useState(menu?.subtitle ?? '');
  const [element, setElement] = useState(menu?.element ?? '');
  const [superAdminOnly, setSuperAdminOnly] = useState(
    menu?.superAdminOnly ?? false
  );
  const [isDashboard, setIsDashboard] = useState(menu?.isDashboard ?? false);
  const [supported, setSupported] = useState<PermissionAction[]>(
    menu?.supportedActions ?? ['view']
  );
  const [description, setDescription] = useState(menu?.description ?? '');
  const [parentId, setParentId] = useState<string | null>(initialParent);
  const [iconQuery, setIconQuery] = useState('');
  const [submitted, setSubmitted] = useState(false);

  // Auto-fill stays on until the user edits the field themselves.
  const [pathTouched, setPathTouched] = useState(!!menu);
  const [titleTouched, setTitleTouched] = useState(!!menu);

  const parentItem = parentId
    ? menus.find((m) => m.id === parentId)
    : undefined;
  const isChild = parentId !== null;

  const onKeyChange = (v: string) => {
    setKey(v);
    if (!pathTouched) setPath(suggestPath(menus, parentId, v));
  };
  const onLabelChange = (v: string) => {
    setLabel(v);
    if (!titleTouched) setTitle(v);
  };
  const onParentChange = (id: string | null) => {
    setParentId(id);
    const p = id ? menus.find((m) => m.id === id) : undefined;
    if (p) setGroup(p.group ?? ''); // children inherit the parent's group
    if (!pathTouched) setPath(suggestPath(menus, id, key));
  };

  const toggleAction = (a: PermissionAction, on: boolean) =>
    setSupported((prev) =>
      on ? withDependencies([...prev, a], ALL_ACTIONS) : withoutAction(prev, a)
    );

  const hasChildren = !!menu && menus.some((m) => m.parentId === menu.id);
  const parents = menus
    .filter((m) => m.parentId === null && m.id !== menu?.id)
    .sort(byOrder);
  const groupOptions = useMemo(
    () =>
      Array.from(
        new Set<string>([...MENU_GROUPS, ...menus.map((m) => m.group ?? '')])
      ).filter(Boolean),
    [menus]
  );
  const visibleIcons = MENU_ICON_KEYS.filter((k) =>
    k.toLowerCase().includes(iconQuery.trim().toLowerCase())
  );
  const SelectedIcon = MENU_ICONS[icon];

  const heading = menu
    ? 'Edit menu'
    : presetParentId
      ? 'New child menu'
      : 'New parent menu';

  const k = (key ?? '').trim();
  const p = path.trim();
  const el = (element ?? '').trim();
  const errors = {
    key: !k
      ? 'Key is required.'
      : !KEY_RE.test(k)
        ? 'Use camelCase, e.g. roleManagement.'
        : menus.some((m) => m.id !== menu?.id && (m.key ?? '') === k)
          ? 'Another menu already uses this key.'
          : '',
    label: label.trim() ? '' : 'Label is required.',
    path: !p
      ? 'Route / path is required.'
      : !PATH_RE.test(p)
        ? 'Use a path such as /settings/roles.'
        : menus.some(
              (m) =>
                m.id !== menu?.id && m.path.toLowerCase() === p.toLowerCase()
            )
          ? 'Another menu already uses this path.'
          : '',
    group: (group ?? '').trim() ? '' : 'Group is required.',
    title: (title ?? '').trim() ? '' : 'Page title is required.',
    element:
      !el && (isChild || isDashboard)
        ? 'Component is required for pages and dashboards.'
        : el && !ELEMENT_RE.test(el)
          ? 'Use a path such as ../pages/RoleManagement.'
          : '',
    parent: canReparent(menus, menu?.id ?? null, parentId)
      ? ''
      : 'This menu cannot be placed here.',
  };
  const valid = Object.values(errors).every((e) => !e);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (!valid) return;
    onSubmit({
      key: k,
      label: label.trim(),
      path: p,
      icon,
      group: (group ?? '').trim(),
      title: (title ?? '').trim(),
      subtitle: (subtitle ?? '').trim(),
      element: el,
      isDashboard,
      superAdminOnly,
      description: description.trim(),
      parentId,
      supportedActions: supported,
    });
  };

  const moving = !!menu && menu.parentId !== parentId;
  const err = (name: keyof typeof errors) =>
    submitted && errors[name] ? (
      <span className="a-error" role="alert">
        {errors[name]}
      </span>
    ) : null;

  return (
    <Modal
      title={heading}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            className="a-btn a-btn--ghost"
            onClick={onClose}
          >
            Cancel
          </button>
          <button type="submit" form={formId} className="a-btn a-btn--primary">
            {menu ? 'Save changes' : 'Create menu'}
          </button>
        </>
      }
    >
      <form id={formId} className="a-form" onSubmit={submit} noValidate>
        {/* ---- Placement ---- */}
        <fieldset className="a-fieldset">
          <legend className="a-legend">Placement</legend>
          <div className="a-field">
            <label htmlFor={`${formId}-parent`}>Parent menu</label>
            <select
              id={`${formId}-parent`}
              className="a-input"
              value={parentId ?? ''}
              disabled={hasChildren}
              onChange={(e) => onParentChange(e.target.value || null)}
            >
              <option value="">None (top-level menu)</option>
              {parents.map((pm) => (
                <option key={pm.id} value={pm.id}>
                  {pm.label}
                </option>
              ))}
            </select>
            {parentItem && (
              <span className="a-hint">
                Parent key: <code>{parentItem.key}</code>
              </span>
            )}
            {hasChildren ? (
              <span className="a-hint">
                Move or re-map its child menus first to turn this into a child
                menu.
              </span>
            ) : moving ? (
              <span className="a-hint">
                {parentId
                  ? 'It will be placed last under the new parent.'
                  : 'It will be promoted to a top-level menu, placed last.'}
              </span>
            ) : null}
            {err('parent')}
          </div>

          <div className="a-field">
            <label htmlFor={`${formId}-group`}>Navigation group</label>
            <input
              id={`${formId}-group`}
              className="a-input"
              list={`${formId}-groups`}
              value={group}
              placeholder="dashboard, services, payroll..."
              disabled={isChild}
              onChange={(e) => setGroup(e.target.value)}
              aria-invalid={submitted && !!errors.group}
            />
            <datalist id={`${formId}-groups`}>
              {groupOptions.map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
            {isChild && (
              <span className="a-hint">Inherited from the parent menu.</span>
            )}
            {err('group')}
          </div>
        </fieldset>

        {/* ---- Route ---- */}
        <fieldset className="a-fieldset">
          <legend className="a-legend">Route</legend>
          <div className="a-form-grid">
            <div className="a-field">
              <label htmlFor={`${formId}-key`}>Key</label>
              <input
                id={`${formId}-key`}
                className="a-input"
                value={key}
                placeholder="roleManagement"
                data-autofocus
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => onKeyChange(e.target.value)}
                aria-invalid={submitted && !!errors.key}
              />
              {err('key')}
            </div>
            <div className="a-field">
              <label htmlFor={`${formId}-label`}>Sidebar label</label>
              <input
                id={`${formId}-label`}
                className="a-input"
                value={label}
                placeholder="Roles & Permissions"
                onChange={(e) => onLabelChange(e.target.value)}
                aria-invalid={submitted && !!errors.label}
              />
              {err('label')}
            </div>
          </div>

          <div className="a-field">
            <label htmlFor={`${formId}-path`}>Route / path</label>
            <input
              id={`${formId}-path`}
              className="a-input"
              value={path}
              placeholder="/settings/roles"
              spellCheck={false}
              onChange={(e) => {
                setPathTouched(true);
                setPath(e.target.value);
              }}
              aria-invalid={submitted && !!errors.path}
            />
            <span className="a-hint">
              {pathTouched
                ? 'Custom path.'
                : 'Auto-filled from the parent path and key until you edit it.'}
            </span>
            {err('path')}
          </div>

          <div className="a-field">
            <label htmlFor={`${formId}-element`}>
              Component {isChild || isDashboard ? '' : '(optional for groups)'}
            </label>
            <input
              id={`${formId}-element`}
              className="a-input a-mono"
              value={element}
              placeholder="../pages/RoleManagement"
              spellCheck={false}
              onChange={(e) => setElement(e.target.value)}
              aria-invalid={submitted && !!errors.element}
            />
            {err('element')}
          </div>
        </fieldset>

        {/* ---- Icon ---- */}
        <fieldset className="a-fieldset">
          <legend className="a-legend">Icon</legend>
          <div className="a-icon-picker">
            <div className="a-icon-picker-main">
              <input
                className="a-input"
                type="search"
                placeholder="Search icons"
                aria-label="Search icons"
                value={iconQuery}
                onChange={(e) => setIconQuery(e.target.value)}
              />
              <div className="a-icon-grid" role="radiogroup" aria-label="Icon">
                {visibleIcons.map((name) => {
                  const Icon = MENU_ICONS[name];
                  return (
                    <button
                      key={name}
                      type="button"
                      role="radio"
                      aria-checked={icon === name}
                      aria-label={name}
                      title={name}
                      className="a-icon-opt"
                      onClick={() => setIcon(name)}
                    >
                      <Icon aria-hidden="true" />
                    </button>
                  );
                })}
                {visibleIcons.length === 0 && (
                  <span className="a-hint">No icons match.</span>
                )}
              </div>
            </div>

            <div className="a-preview" aria-live="polite">
              <span className="a-preview-cap">Live preview</span>
              <div className="a-preview-item">
                <span className="a-preview-tile">
                  <SelectedIcon aria-hidden="true" />
                </span>
                <span className="a-preview-label">
                  {label.trim() || 'Menu label'}
                </span>
              </div>
              <small className="a-preview-meta">
                {icon} · {(group ?? '').trim() || 'no group'}
              </small>
            </div>
          </div>
        </fieldset>

        {/* ---- Page header ---- */}
        <fieldset className="a-fieldset">
          <legend className="a-legend">Page header</legend>
          <div className="a-field">
            <label htmlFor={`${formId}-title`}>Title</label>
            <input
              id={`${formId}-title`}
              className="a-input"
              value={title}
              onChange={(e) => {
                setTitleTouched(true);
                setTitle(e.target.value);
              }}
              aria-invalid={submitted && !!errors.title}
            />
            {err('title')}
          </div>
          <div className="a-field">
            <label htmlFor={`${formId}-subtitle`}>Subtitle</label>
            <input
              id={`${formId}-subtitle`}
              className="a-input"
              value={subtitle}
              placeholder="Shown under the title"
              onChange={(e) => setSubtitle(e.target.value)}
            />
          </div>
        </fieldset>

        {/* ---- Behaviour ---- */}
        <fieldset className="a-fieldset">
          <legend className="a-legend">Access &amp; behaviour</legend>
          <div className="a-toggle-row">
            <div>
              <strong>Super-Admin only</strong>
              <small>Hidden from every other role, regardless of grants.</small>
            </div>
            <Switch
              text="Super-Admin only"
              checked={superAdminOnly}
              onChange={setSuperAdminOnly}
            />
          </div>
          <div className="a-toggle-row">
            <div>
              <strong>
                <LayoutDashboard aria-hidden="true" /> This is a Dashboard
              </strong>
              <small>
                Flags the menu as a dashboard view so it can be used as a
                role&nbsp;landing page.
              </small>
            </div>
            <Switch
              text="Dashboard"
              checked={isDashboard}
              onChange={setIsDashboard}
            />
          </div>
        </fieldset>

        {/* ---- Actions ---- */}
        <fieldset className="a-fieldset a-actions">
          <legend className="a-legend">Available actions</legend>
          <span className="a-hint">
            Only these actions appear for this menu in Role Management. Removing
            one clears it from every role.
          </span>
          {ACTION_GROUPS.map((grp) => (
            <div key={grp.id} className="a-action-group">
              <span className="a-action-group-title">{grp.label}</span>
              <div className="a-action-opts">
                {PERMISSION_ACTIONS.filter((a) => a.group === grp.id).map(
                  (a) => (
                    <label
                      key={a.id}
                      className="a-action-opt"
                      title={a.description}
                    >
                      <input
                        type="checkbox"
                        className="a-check"
                        checked={supported.includes(a.id)}
                        disabled={a.id === 'view'}
                        onChange={(e) => toggleAction(a.id, e.target.checked)}
                      />
                      {a.short}
                    </label>
                  )
                )}
              </div>
            </div>
          ))}
        </fieldset>

        <div className="a-field">
          <label htmlFor={`${formId}-desc`}>Internal description</label>
          <textarea
            id={`${formId}-desc`}
            className="a-input"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
      </form>
    </Modal>
  );
}

/* ================= single row ================= */
interface MenuRowProps {
  menu: MenuItem;
  isChild: boolean;
  dim: boolean;
  isFirst: boolean;
  isLast: boolean;
  reorderDisabled: boolean;
  childCount: number;
  expanded?: boolean;
  onToggleExpand?: () => void;
  onEdit: () => void;
  onAddChild?: () => void;
  onMove: (direction: -1 | 1) => void;
  onToggleActive: (value: boolean) => void;
  onToggleSuper: (value: boolean) => void;
  onRevoke: () => void;
  onRestore: () => void;
}

function MenuRow({
  menu,
  isChild,
  dim,
  isFirst,
  isLast,
  reorderDisabled,
  childCount,
  expanded,
  onToggleExpand,
  onEdit,
  onAddChild,
  onMove,
  onToggleActive,
  onToggleSuper,
  onRevoke,
  onRestore,
}: MenuRowProps) {
  const Icon = MENU_ICONS[menu.icon];
  const reorderHint = reorderDisabled
    ? 'Clear search and filters to reorder'
    : undefined;

  return (
    <div className={`a-row${isChild ? ' child' : ''}${dim ? ' dim' : ''}`}>
      <div className="a-row-main">
        {!isChild &&
          (childCount > 0 ? (
            <button
              type="button"
              className={`a-icon-btn a-chev${expanded ? '' : ' collapsed'}`}
              onClick={onToggleExpand}
              aria-expanded={expanded}
              aria-label={`${expanded ? 'Collapse' : 'Expand'} ${menu.label}`}
            >
              <ChevronDown aria-hidden="true" />
            </button>
          ) : (
            <span className="a-chev-spacer" aria-hidden="true" />
          ))}
        <span className="d-mini" aria-hidden="true">
          <Icon />
        </span>
        <div className="a-row-text">
          <strong>{menu.label}</strong>
          <code>{menu.path}</code>
          <small className="a-row-meta">
            <span>{menu.key || '—'}</span>
            <span aria-hidden="true">·</span>
            <span>{menu.group || '—'}</span>
          </small>
          {menu.description && <small>{menu.description}</small>}
          {menu.revoked && (
            <span className="a-revoked-note">
              Access revoked for all roles. Grant it again from Role Management
              after restoring.
            </span>
          )}
        </div>
        <div className="a-badges">
          {menu.revoked ? (
            <Badge tone="revoked">Revoked</Badge>
          ) : menu.active ? (
            <Badge tone="ok">Active</Badge>
          ) : (
            <Badge tone="muted">Inactive</Badge>
          )}
          {menu.isDashboard && <Badge tone="muted">Dashboard</Badge>}
          {menu.superAdminOnly && <Badge tone="super">Super-Admin Only</Badge>}
          {!isChild && childCount > 0 && (
            <Badge tone="muted">
              {childCount} child{childCount > 1 ? 'ren' : ''}
            </Badge>
          )}
        </div>
      </div>

      <div className="a-row-controls">
        <Switch
          text="Active"
          checked={menu.active}
          disabled={menu.revoked}
          onChange={onToggleActive}
        />
        <Switch
          text="Super-Admin only"
          checked={menu.superAdminOnly}
          disabled={menu.revoked}
          onChange={onToggleSuper}
        />
        <div
          className="a-btn-group"
          role="group"
          aria-label={`Actions for ${menu.label}`}
        >
          <button
            type="button"
            className="a-icon-btn"
            onClick={() => onMove(-1)}
            disabled={reorderDisabled || isFirst}
            title={reorderHint ?? 'Move up'}
            aria-label={`Move ${menu.label} up`}
          >
            <ArrowUp aria-hidden="true" />
          </button>
          <button
            type="button"
            className="a-icon-btn"
            onClick={() => onMove(1)}
            disabled={reorderDisabled || isLast}
            title={reorderHint ?? 'Move down'}
            aria-label={`Move ${menu.label} down`}
          >
            <ArrowDown aria-hidden="true" />
          </button>
          {onAddChild && (
            <button
              type="button"
              className="a-icon-btn"
              onClick={onAddChild}
              title="Add child menu"
              aria-label={`Add child menu under ${menu.label}`}
            >
              <CornerDownRight aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="a-icon-btn"
            onClick={onEdit}
            title="Edit or re-map"
            aria-label={`Edit ${menu.label}`}
          >
            <Pencil aria-hidden="true" />
          </button>
        </div>
        {menu.revoked ? (
          <button
            type="button"
            className="a-btn a-btn--ghost"
            onClick={onRestore}
          >
            <RotateCcw aria-hidden="true" /> Restore access
          </button>
        ) : (
          <button
            type="button"
            className="a-btn a-btn--danger"
            onClick={onRevoke}
            aria-label={`Revoke ${menu.label} for all roles`}
            title="Revoke for all roles"
          >
            <ShieldOff aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}

/* ================= screen ================= */
function MenuManagementContent() {
  const {
    menus,
    roles,
    loading,
    error,
    retry,
    saveMenu,
    moveMenu,
    setMenuActive,
    setMenuSuperAdminOnly,
    revokeMenuGlobally,
    restoreMenu,
  } = useRbac();

  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  // Collapsed by default: only parents the user opens are tracked.
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [form, setForm] = useState<FormTarget | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<MenuItem | null>(null);

  const filtering = query.trim() !== '' || status !== 'all';

  const tree = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matches = (m: MenuItem): boolean => {
      const textOk =
        !q ||
        [m.label, m.path, m.description, m.key, m.group, m.title].some((s) =>
          (s ?? '').toLowerCase().includes(q)
        );
      const statusOk =
        status === 'all' ||
        (status === 'active' && m.active && !m.revoked) ||
        (status === 'inactive' && !m.active) ||
        (status === 'super-admin-only' && m.superAdminOnly) ||
        (status === 'dashboard' && m.isDashboard) ||
        (status === 'revoked' && m.revoked);
      return textOk && statusOk;
    };
    return childrenOf(menus, null)
      .map((parent) => {
        const allKids = childrenOf(menus, parent.id);
        const selfMatch = matches(parent);
        const kids =
          !filtering || selfMatch ? allKids : allKids.filter(matches);
        return {
          parent,
          kids,
          allKids,
          show: !filtering || selfMatch || kids.length > 0,
        };
      })
      .filter((n) => n.show);
  }, [menus, query, status, filtering]);

  const affectedRoles = (menu: MenuItem): number => {
    const ids = new Set([
      menu.id,
      ...menus.filter((m) => m.parentId === menu.id).map((m) => m.id),
    ]);
    return roles.filter(
      (r) => !r.system && r.permissions.some((p) => ids.has(p.menuId))
    ).length;
  };

  const toggleExpand = (id: string) =>
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const topLevel = childrenOf(menus, null);
  const expandable = topLevel.filter((p) => childrenOf(menus, p.id).length > 0);
  const allExpanded =
    expandable.length > 0 && expandable.every((p) => expandedIds.has(p.id));
  const expandAll = () => setExpandedIds(new Set(expandable.map((p) => p.id)));
  const collapseAll = () => setExpandedIds(new Set());

  const rowDim = (m: MenuItem) =>
    getMenuLock(m, menus) !== null && !m.revoked && m.active === false
      ? true
      : getMenuLock(m, menus) === 'inactive' || m.revoked;

  const renderRow = (
    menu: MenuItem,
    isChild: boolean,
    siblings: MenuItem[],
    extra?: Partial<MenuRowProps>
  ) => {
    const i = siblings.findIndex((s) => s.id === menu.id);
    return (
      <MenuRow
        menu={menu}
        isChild={isChild}
        dim={rowDim(menu)}
        isFirst={i === 0}
        isLast={i === siblings.length - 1}
        reorderDisabled={filtering}
        childCount={menus.filter((m) => m.parentId === menu.id).length}
        onEdit={() => setForm({ menu, presetParentId: menu.parentId })}
        onMove={(dir) => void moveMenu(menu.id, dir)}
        onToggleActive={(v) => void setMenuActive(menu.id, v)}
        onToggleSuper={(v) => void setMenuSuperAdminOnly(menu.id, v)}
        onRevoke={() => setRevokeTarget(menu)}
        onRestore={() => void restoreMenu(menu.id)}
        {...extra}
      />
    );
  };

  return (
    <div className="a-page">
      <section className="d-card a-card" aria-label="Filters">
        <div className="a-toolbar">
          <label className="a-search">
            <span className="d-sr">Search menus</span>
            <Search aria-hidden="true" />
            <input
              className="a-input"
              type="search"
              placeholder="Search by label, key, path, group or description"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <label>
            <span className="d-sr">Filter by status</span>
            <select
              className="a-input"
              value={status}
              onChange={(e) => setStatus(e.target.value as StatusFilter)}
            >
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="super-admin-only">Super-Admin only</option>
              <option value="dashboard">Dashboards</option>
              <option value="revoked">Revoked</option>
            </select>
          </label>
          <span className="a-count" aria-live="polite">
            {loading
              ? ''
              : `${menus.length} menus · ${topLevel.length} top-level`}
          </span>
        </div>
      </section>

      <section className="d-card a-card" aria-labelledby="mm-tree-h">
        <div className="d-card-head">
          <span className="d-mini">
            <ListTree aria-hidden="true" />
          </span>
          <h2 id="mm-tree-h">Menu tree</h2>
          {!loading && menus.length > 0 && (
            <div className="a-head-actions">
              <button
                type="button"
                className="a-btn a-btn--ghost"
                onClick={allExpanded ? collapseAll : expandAll}
                disabled={filtering || expandable.length === 0}
                title={
                  filtering
                    ? 'Groups are expanded while searching or filtering'
                    : undefined
                }
              >
                {allExpanded ? (
                  <ChevronsDownUp aria-hidden="true" />
                ) : (
                  <ChevronsUpDown aria-hidden="true" />
                )}
                {allExpanded ? 'Collapse all' : 'Expand all'}
              </button>
              <button
                type="button"
                className="a-btn a-btn--primary"
                onClick={() => setForm({ presetParentId: null })}
              >
                <Plus aria-hidden="true" /> New parent menu
              </button>
            </div>
          )}
        </div>

        {loading ? (
          <RowsSkeleton count={6} />
        ) : error ? (
          <EmptyState
            icon={TriangleAlert}
            title="Couldn't load the menu tree"
            text={error}
            action={
              <button
                type="button"
                className="a-btn a-btn--primary"
                onClick={retry}
              >
                Try again
              </button>
            }
          />
        ) : menus.length === 0 ? (
          <EmptyState
            icon={ListTree}
            title="No menus yet"
            text="Create your first parent menu to start building the navigation."
            action={
              <button
                type="button"
                className="a-btn a-btn--primary"
                onClick={() => setForm({ presetParentId: null })}
              >
                <Plus aria-hidden="true" /> New parent menu
              </button>
            }
          />
        ) : tree.length === 0 ? (
          <EmptyState
            icon={Search}
            title="No menus match your filters"
            text="Try a different search term or status."
            action={
              <button
                type="button"
                className="a-btn a-btn--ghost"
                onClick={() => {
                  setQuery('');
                  setStatus('all');
                }}
              >
                Clear filters
              </button>
            }
          />
        ) : (
          <ul className="a-tree">
            {tree.map(({ parent, kids, allKids }) => {
              const expanded = filtering || expandedIds.has(parent.id);
              const hasPanel = kids.length > 0 || !filtering;
              return (
                <li key={parent.id} className="a-node">
                  {renderRow(parent, false, topLevel, {
                    expanded,
                    onToggleExpand: () => toggleExpand(parent.id),
                    onAddChild: () => setForm({ presetParentId: parent.id }),
                  })}
                  {hasPanel && (
                    <div
                      className={`a-collapse${expanded ? ' open' : ''}`}
                      aria-hidden={!expanded}
                    >
                      <ul className="a-children">
                        {kids.map((kid) => (
                          <li key={kid.id}>{renderRow(kid, true, allKids)}</li>
                        ))}
                        {kids.length === 0 && (
                          <li className="a-empty-child">
                            No child menus yet.{' '}
                            <button
                              type="button"
                              className="d-link"
                              onClick={() =>
                                setForm({ presetParentId: parent.id })
                              }
                            >
                              Add one
                            </button>
                          </li>
                        )}
                      </ul>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {form && (
        <MenuFormModal
          menus={menus}
          target={form}
          onClose={() => setForm(null)}
          onSubmit={(input) => {
            void saveMenu(input, form.menu?.id);
            // reveal the new/edited item's parent so the change is visible
            if (input.parentId) {
              setExpandedIds((prev) => new Set(prev).add(input.parentId!));
            }
            setForm(null);
          }}
        />
      )}

      {revokeTarget && (
        <ConfirmDialog
          title={`Revoke "${revokeTarget.label}" for everyone?`}
          confirmLabel="Revoke for all roles"
          onCancel={() => setRevokeTarget(null)}
          onConfirm={() => {
            void revokeMenuGlobally(revokeTarget.id);
            setRevokeTarget(null);
          }}
        >
          <p>
            Access is removed immediately across{' '}
            <strong>all roles and users</strong>, including Super-Admins, and
            the menu disappears from every sidebar.
          </p>
          <p>
            {affectedRoles(revokeTarget)} custom role
            {affectedRoles(revokeTarget) === 1 ? '' : 's'} currently grant
            access to this menu
            {menus.some((m) => m.parentId === revokeTarget.id)
              ? ' or its child menus'
              : ''}
            . Their permissions will be cleared. Restoring the menu later does
            not bring them back.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}

export default function MenuManagement() {
  return (
    <RbacProvider>
      <MenuManagementContent />
    </RbacProvider>
  );
}
