import { useId, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  CornerDownRight,
  ListTree,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldOff,
} from 'lucide-react';
import {
  Badge,
  ConfirmDialog,
  EmptyState,
  Modal,
  RowsSkeleton,
  Switch,
} from '../components/admin/AdminUI';
import { useRbac } from '../context/RbacContext';
import { MENU_ICONS } from '../rbac/menuIcons';
import {
  ACTION_GROUPS,
  ALL_ACTIONS,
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
  | 'revoked';

interface FormTarget {
  menu?: MenuItem; // edit when present
  presetParentId: string | null;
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
  const [label, setLabel] = useState(menu?.label ?? '');
  const [path, setPath] = useState(menu?.path ?? '');
  const [icon, setIcon] = useState<MenuIconKey>(menu?.icon ?? 'dashboard');
  const [supported, setSupported] = useState<PermissionAction[]>(
    menu?.supportedActions ?? ['view']
  );
  const [description, setDescription] = useState(menu?.description ?? '');
  const [parentId, setParentId] = useState<string | null>(
    menu ? menu.parentId : presetParentId
  );
  const [submitted, setSubmitted] = useState(false);

  const toggleAction = (a: PermissionAction, on: boolean) =>
    setSupported((prev) =>
      on ? withDependencies([...prev, a], ALL_ACTIONS) : withoutAction(prev, a)
    );

  const hasChildren = !!menu && menus.some((m) => m.parentId === menu.id);
  const parents = menus
    .filter((m) => m.parentId === null && m.id !== menu?.id)
    .sort(byOrder);
  const title = menu
    ? 'Edit menu'
    : presetParentId
      ? 'New child menu'
      : 'New parent menu';

  const p = path.trim();
  const errors = {
    label: label.trim() ? '' : 'Label is required.',
    path: !p
      ? 'Route / path is required.'
      : !/^\/[\w\-/:.]*$/.test(p)
        ? 'Use a path such as /employees/list.'
        : menus.some(
              (m) =>
                m.id !== menu?.id && m.path.toLowerCase() === p.toLowerCase()
            )
          ? 'Another menu already uses this path.'
          : '',
    parent: canReparent(menus, menu?.id ?? null, parentId)
      ? ''
      : 'This menu cannot be placed here.',
  };
  const valid = !errors.label && !errors.path && !errors.parent;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (!valid) return;
    onSubmit({
      label: label.trim(),
      path: p,
      icon,
      description: description.trim(),
      parentId,
      supportedActions: supported,
    });
  };

  const moving = !!menu && menu.parentId !== parentId;

  return (
    <Modal
      title={title}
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
        <div className="a-field">
          <label htmlFor={`${formId}-label`}>Label</label>
          <input
            id={`${formId}-label`}
            className="a-input"
            value={label}
            data-autofocus
            onChange={(e) => setLabel(e.target.value)}
            aria-invalid={submitted && !!errors.label}
          />
          {submitted && errors.label && (
            <span className="a-error" role="alert">
              {errors.label}
            </span>
          )}
        </div>

        <div className="a-field">
          <label htmlFor={`${formId}-path`}>Route / path</label>
          <input
            id={`${formId}-path`}
            className="a-input"
            value={path}
            placeholder="/section/page"
            onChange={(e) => setPath(e.target.value)}
            aria-invalid={submitted && !!errors.path}
          />
          {submitted && errors.path && (
            <span className="a-error" role="alert">
              {errors.path}
            </span>
          )}
        </div>

        <div className="a-field">
          <span className="a-label" id={`${formId}-icon`}>
            Icon
          </span>
          <div
            className="a-icon-grid"
            role="radiogroup"
            aria-labelledby={`${formId}-icon`}
          >
            {MENU_ICON_KEYS.map((key) => {
              const Icon = MENU_ICONS[key];
              return (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={icon === key}
                  aria-label={key}
                  title={key}
                  className="a-icon-opt"
                  onClick={() => setIcon(key)}
                >
                  <Icon aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>

        <div className="a-field">
          <label htmlFor={`${formId}-parent`}>Parent menu</label>
          <select
            id={`${formId}-parent`}
            className="a-input"
            value={parentId ?? ''}
            disabled={hasChildren}
            onChange={(e) => setParentId(e.target.value || null)}
          >
            <option value="">None (top-level menu)</option>
            {parents.map((pm) => (
              <option key={pm.id} value={pm.id}>
                {pm.label}
              </option>
            ))}
          </select>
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
          {submitted && errors.parent && (
            <span className="a-error" role="alert">
              {errors.parent}
            </span>
          )}
        </div>
        <fieldset className="a-field a-actions">
          <legend className="a-label">Available actions</legend>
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
          <label htmlFor={`${formId}-desc`}>Description</label>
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
        {!isChild && (
          <button
            type="button"
            className={`a-icon-btn a-chev${expanded ? '' : ' collapsed'}`}
            onClick={onToggleExpand}
            aria-expanded={expanded}
            aria-label={`${expanded ? 'Collapse' : 'Expand'} ${menu.label}`}
          >
            <ChevronDown aria-hidden="true" />
          </button>
        )}
        <span className="d-mini" aria-hidden="true">
          <Icon />
        </span>
        <div className="a-row-text">
          <strong>{menu.label}</strong>
          <code>{menu.path}</code>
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
    saveMenu,
    moveMenu,
    setMenuActive,
    setMenuSuperAdminOnly,
    revokeMenuGlobally,
    restoreMenu,
  } = useRbac();

  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [form, setForm] = useState<FormTarget | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<MenuItem | null>(null);

  const filtering = query.trim() !== '' || status !== 'all';

  const tree = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matches = (m: MenuItem): boolean => {
      const textOk =
        !q ||
        [m.label, m.path, m.description].some((s) =>
          s.toLowerCase().includes(q)
        );
      const statusOk =
        status === 'all' ||
        (status === 'active' && m.active && !m.revoked) ||
        (status === 'inactive' && !m.active) ||
        (status === 'super-admin-only' && m.superAdminOnly) ||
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
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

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
        onMove={(dir) => moveMenu(menu.id, dir)}
        onToggleActive={(v) => setMenuActive(menu.id, v)}
        onToggleSuper={(v) => setMenuSuperAdminOnly(menu.id, v)}
        onRevoke={() => setRevokeTarget(menu)}
        onRestore={() => restoreMenu(menu.id)}
        {...extra}
      />
    );
  };

  const topLevel = childrenOf(menus, null);

  return (
    <div className="a-page">
      <div className="a-page-head">
        <div>
          <h1 className="a-title">Menu Management</h1>
          <p className="a-sub">
            Build the navigation tree, set its order and control who can see
            each menu.
          </p>
        </div>
        <button
          type="button"
          className="a-btn a-btn--primary"
          onClick={() => setForm({ presetParentId: null })}
        >
          <Plus aria-hidden="true" /> New parent menu
        </button>
      </div>

      <section className="d-card a-card" aria-label="Filters">
        <div className="a-toolbar">
          <label className="a-search">
            <span className="d-sr">Search menus</span>
            <Search aria-hidden="true" />
            <input
              className="a-input"
              type="search"
              placeholder="Search by label, path or description"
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
        </div>

        {loading ? (
          <RowsSkeleton count={6} />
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
              const expanded = filtering || !collapsed.has(parent.id);
              return (
                <li key={parent.id} className="a-node">
                  {renderRow(parent, false, topLevel, {
                    expanded,
                    onToggleExpand: () => toggleExpand(parent.id),
                    onAddChild: () => setForm({ presetParentId: parent.id }),
                  })}
                  {expanded && (kids.length > 0 || !filtering) && (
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
            saveMenu(input, form.menu?.id);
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
            revokeMenuGlobally(revokeTarget.id);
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
  return <MenuManagementContent />;
}
