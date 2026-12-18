import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import {
  Info,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  Search,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import {
  Badge,
  ConfirmDialog,
  EmptyState,
  Modal,
  RowsSkeleton,
  Switch,
  TriCheckbox,
} from '../components/admin/AdminUI';
import { useRbac } from '../context/RbacContext';
import { MENU_ICONS } from '../rbac/menuIcons';
import {
  childrenOf,
  columnState,
  getMenuLock,
  grantsConflicts,
  grantsEqual,
  isRoleLocked,
  isSuperAdmin,
  rowState,
  setCell,
  setColumn,
  setMenuAll,
  supportedOf,
  toGrants,
  toPermissions,
  type Grants,
} from '../rbac/selectors';
import {
  ACTION_GROUPS,
  PERMISSION_ACTIONS,
  type MenuItem,
  type Role,
  type RoleInput,
} from '../types/rbac';
import '../styles/dashboard.css';
import '../styles/shell.css';
import '../styles/roleMenu.css';

const slugify = (s: string): string =>
  s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const COLUMNS = ACTION_GROUPS.map((grp) => ({
  grp,
  actions: PERMISSION_ACTIONS.filter((a) => a.group === grp.id),
}));
const GROUP_STARTS = new Set(COLUMNS.map((column) => column.actions[0].id));

/* ================= role form ================= */
interface RoleFormModalProps {
  roles: Role[];
  role?: Role;
  onClose: () => void;
  onSubmit: (input: RoleInput) => void;
}

function RoleFormModal({ roles, role, onClose, onSubmit }: RoleFormModalProps) {
  const formId = useId();
  const [name, setName] = useState(role?.name ?? '');
  const [code, setCode] = useState(role?.code ?? '');
  const [codeTouched, setCodeTouched] = useState(!!role);
  const [description, setDescription] = useState(role?.description ?? '');
  const [active, setActive] = useState(role?.active ?? true);
  const [submitted, setSubmitted] = useState(false);
  const c = code.trim();
  const errors = {
    name: name.trim() ? '' : 'Role name is required.',
    code: !c
      ? 'Role code is required.'
      : !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(c)
        ? 'Use lowercase letters, numbers and hyphens only.'
        : roles.some((r) => r.id !== role?.id && r.code === c)
          ? 'This code is already used by another role.'
          : '',
  };
  const valid = !errors.name && !errors.code;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (valid)
      onSubmit({
        name: name.trim(),
        code: c,
        description: description.trim(),
        active,
      });
  };

  return (
    <Modal
      title={role ? 'Edit role' : 'New role'}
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
            {role ? 'Save changes' : 'Create role'}
          </button>
        </>
      }
    >
      <form id={formId} className="a-form" onSubmit={submit} noValidate>
        <div className="a-field">
          <label htmlFor={`${formId}-name`}>Role name</label>
          <input
            id={`${formId}-name`}
            className="a-input"
            value={name}
            data-autofocus
            onChange={(e) => {
              setName(e.target.value);
              if (!codeTouched) setCode(slugify(e.target.value));
            }}
            aria-invalid={submitted && !!errors.name}
          />
          {submitted && errors.name && (
            <span className="a-error" role="alert">
              {errors.name}
            </span>
          )}
        </div>
        <div className="a-field">
          <label htmlFor={`${formId}-code`}>Role code</label>
          <input
            id={`${formId}-code`}
            className="a-input"
            value={code}
            disabled={role?.system}
            onChange={(e) => {
              setCode(e.target.value);
              setCodeTouched(true);
            }}
            aria-invalid={submitted && !!errors.code}
          />
          {role?.system ? (
            <span className="a-hint">The code of a system role is fixed.</span>
          ) : (
            <span className="a-hint">Unique slug used in code and APIs.</span>
          )}
          {submitted && errors.code && (
            <span className="a-error" role="alert">
              {errors.code}
            </span>
          )}
        </div>
        <div className="a-field">
          <label htmlFor={`${formId}-desc`}>Description</label>
          <textarea
            id={`${formId}-desc`}
            className="a-input"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        <div className="a-field">
          <Switch
            text={active ? 'Role is active' : 'Role is inactive'}
            checked={active}
            disabled={role?.system}
            onChange={setActive}
          />
          {role?.system && (
            <span className="a-hint">
              System roles must stay active to avoid a lockout.
            </span>
          )}
        </div>
      </form>
    </Modal>
  );
}

/* ================= permission matrix ================= */
interface MatrixRow {
  menu: MenuItem;
  depth: 0 | 1;
}

interface PermissionMatrixProps {
  menus: MenuItem[];
  grants: Grants;
  readOnly: boolean;
  onChange: (next: Grants) => void;
}

function PermissionMatrix({
  menus,
  grants,
  readOnly,
  onChange,
}: PermissionMatrixProps) {
  const [query, setQuery] = useState('');
  const [showLocked, setShowLocked] = useState(true);

  const rows = useMemo<MatrixRow[]>(() => {
    const q = query.trim().toLowerCase();
    const match = (m: MenuItem) =>
      !q ||
      m.label.toLowerCase().includes(q) ||
      m.path.toLowerCase().includes(q);
    return childrenOf(menus, null)
      .flatMap<MatrixRow>((p) => {
        const parentMatch = match(p);
        const kids = childrenOf(menus, p.id).filter(
          (k) => parentMatch || match(k)
        );
        if (!parentMatch && kids.length === 0) return [];
        return [
          { menu: p, depth: 0 },
          ...kids.map<MatrixRow>((k) => ({ menu: k, depth: 1 })),
        ];
      })
      .filter((r) => showLocked || !isRoleLocked(getMenuLock(r.menu, menus)));
  }, [menus, query, showLocked]);

  const scopeIds = rows.map((r) => r.menu.id);
  const conflictByMenu = useMemo(
    () =>
      new Map(
        readOnly
          ? []
          : grantsConflicts(grants, menus).map(
              (c) => [c.menuId, c.conflicts] as const
            )
      ),
    [grants, menus, readOnly]
  );

  return (
    <>
      <div className="a-toolbar" style={{ marginBottom: 12 }}>
        <label className="a-search">
          <span className="d-sr">Search menus in matrix</span>
          <Search aria-hidden="true" />
          <input
            className="a-input"
            type="search"
            placeholder="Search menus"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <Switch
          text="Show locked menus"
          checked={showLocked}
          onChange={setShowLocked}
        />
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No menus to show"
          text="Adjust the search or show locked menus."
        />
      ) : (
        <div className="a-table-wrap">
          <table className="a-matrix">
            <caption className="d-sr">Menu permissions by action</caption>
            <thead>
              <tr>
                <th scope="col" rowSpan={2} className="a-sticky">
                  Menu
                </th>
                {COLUMNS.map(({ grp, actions }) => (
                  <th
                    key={grp.id}
                    scope="colgroup"
                    colSpan={actions.length}
                    className="a-grp g-start"
                  >
                    {grp.label}
                  </th>
                ))}
                <th scope="col" rowSpan={2} className="g-start">
                  All
                </th>
              </tr>
              <tr>
                {COLUMNS.flatMap(({ actions }) => actions).map((a) => {
                  const s = columnState(grants, menus, a.id, scopeIds);
                  return (
                    <th
                      key={a.id}
                      scope="col"
                      className={GROUP_STARTS.has(a.id) ? 'g-start' : undefined}
                    >
                      <label
                        className={`a-colhead${a.critical ? ' crit' : ''}`}
                        title={a.description}
                      >
                        <TriCheckbox
                          checked={s === 'all'}
                          indeterminate={s === 'some'}
                          disabled={readOnly}
                          label={`Select all rows for ${a.label}`}
                          onChange={(on) =>
                            onChange(
                              setColumn(grants, menus, a.id, on, scopeIds)
                            )
                          }
                        />
                        <span>{a.short}</span>
                      </label>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ menu, depth }) => {
                const Icon = MENU_ICONS[menu.icon];
                const lock = getMenuLock(menu, menus);
                const locked = isRoleLocked(lock);
                const disabled = readOnly || locked;
                const rs = rowState(grants, menus, menu.id);
                const isParent = depth === 0;
                const supported = supportedOf(menu);
                const conflicts = conflictByMenu.get(menu.id) ?? [];
                const conflictText = conflicts.map((c) => c.reason).join(' ');
                return (
                  <tr
                    key={menu.id}
                    className={`${isParent ? 'parent' : 'child'}${locked ? ' locked' : ''}`}
                  >
                    <th scope="row" className="a-sticky">
                      <div className="m-cell">
                        <span className="d-mini" aria-hidden="true">
                          <Icon />
                        </span>
                        <span className="m-text">
                          {menu.label}
                          {lock === 'revoked' && (
                            <small>
                              Revoked globally. Restore it in Menu Management.
                            </small>
                          )}
                          {lock === 'super-admin-only' && (
                            <small>
                              Super-Admin only. It can't be assigned to this
                              role.
                            </small>
                          )}
                        </span>
                        <span className="m-badges">
                          {lock === 'revoked' && (
                            <Badge tone="revoked">Revoked</Badge>
                          )}
                          {lock === 'super-admin-only' && (
                            <Badge tone="super">Super-Admin Only</Badge>
                          )}
                          {lock === 'inactive' && (
                            <Badge tone="muted">Inactive</Badge>
                          )}
                        </span>
                        {conflicts.length > 0 && (
                          <span className="a-sod" title={conflictText}>
                            <TriangleAlert aria-hidden="true" />
                            <span className="d-sr">
                              Separation of duties conflict: {conflictText}
                            </span>
                          </span>
                        )}
                        {locked && <Lock aria-hidden="true" size={14} />}
                      </div>
                    </th>
                    {COLUMNS.flatMap(({ actions }) => actions).map((a) => (
                      <td
                        key={a.id}
                        className={
                          GROUP_STARTS.has(a.id) ? 'g-start' : undefined
                        }
                      >
                        {supported.includes(a.id) ? (
                          <TriCheckbox
                            checked={(grants[menu.id] ?? []).includes(a.id)}
                            disabled={disabled}
                            label={`${a.label} for ${menu.label}`}
                            onChange={(on) =>
                              onChange(
                                setCell(grants, menus, menu.id, a.id, on)
                              )
                            }
                          />
                        ) : (
                          <span className="a-na" aria-hidden="true">
                            –
                          </span>
                        )}
                      </td>
                    ))}
                    <td className="g-start">
                      <TriCheckbox
                        checked={rs === 'all'}
                        indeterminate={rs === 'some'}
                        disabled={disabled}
                        label={
                          isParent
                            ? `All permissions for ${menu.label} and its child menus`
                            : `All permissions for ${menu.label}`
                        }
                        onChange={(on) =>
                          onChange(setMenuAll(grants, menus, menu.id, on))
                        }
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/* ================= screen ================= */
type RoleFilter = 'all' | 'active' | 'inactive' | 'system';

function RoleManagementContent() {
  const { menus, roles, loading, saveRole, deleteRole, setRolePermissions } =
    useRbac();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<RoleFilter>('all');
  const [draft, setDraft] = useState<Grants>({});
  const [formOpen, setFormOpen] = useState<'create' | 'edit' | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);

  const selected = roles.find((r) => r.id === selectedId) ?? null;
  const superAdmin = !!selected && isSuperAdmin(selected);

  // auto-select the first role; recover if the selected role is deleted
  useEffect(() => {
    if (!loading && !selected && roles.length > 0) setSelectedId(roles[0].id);
  }, [loading, selected, roles]);

  // reset the draft whenever the saved permissions (or role) change
  useEffect(() => {
    setDraft(toGrants(selected?.permissions ?? []));
  }, [selected?.id, selected?.permissions]);

  const superGrants = useMemo<Grants>(
    () =>
      Object.fromEntries(
        menus
          .filter((m) => getMenuLock(m, menus) !== 'revoked')
          .map((m) => [m.id, supportedOf(m)])
      ),
    [menus]
  );

  const conflicts = useMemo(
    () => (superAdmin ? [] : grantsConflicts(draft, menus)),
    [superAdmin, draft, menus]
  );

  const dirty =
    !!selected &&
    !superAdmin &&
    !grantsEqual(draft, toGrants(selected.permissions));

  const visibleRoles = useMemo(() => {
    const q = query.trim().toLowerCase();
    return roles.filter((r) => {
      const textOk =
        !q || r.name.toLowerCase().includes(q) || r.code.includes(q);
      const filterOk =
        filter === 'all' ||
        (filter === 'active' && r.active) ||
        (filter === 'inactive' && !r.active) ||
        (filter === 'system' && r.system);
      return textOk && filterOk;
    });
  }, [roles, query, filter]);

  const requestSelect = (id: string) => {
    if (id === selectedId) return;
    if (dirty) setPendingId(id);
    else setSelectedId(id);
  };

  return (
    <div className="a-page">
      <div className="a-page-head">
        <div>
          <h1 className="a-title">Roles &amp; Permissions</h1>
          <p className="a-sub">
            Create roles and decide which menus and actions each one can use.
          </p>
        </div>
        <button
          type="button"
          className="a-btn a-btn--primary"
          onClick={() => setFormOpen('create')}
        >
          <Plus aria-hidden="true" /> New role
        </button>
      </div>

      <div className="a-split">
        {/* ---------- role list ---------- */}
        <section className="d-card a-card" aria-labelledby="rl-h">
          <div className="d-card-head">
            <span className="d-mini">
              <KeyRound aria-hidden="true" />
            </span>
            <h2 id="rl-h">Roles</h2>
          </div>
          <div className="a-toolbar">
            <label className="a-search">
              <span className="d-sr">Search roles</span>
              <Search aria-hidden="true" />
              <input
                className="a-input"
                type="search"
                placeholder="Search roles"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <label>
              <span className="d-sr">Filter roles</span>
              <select
                className="a-input"
                value={filter}
                onChange={(e) => setFilter(e.target.value as RoleFilter)}
              >
                <option value="all">All</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="system">System</option>
              </select>
            </label>
          </div>

          {loading ? (
            <div style={{ marginTop: 12 }}>
              <RowsSkeleton count={4} />
            </div>
          ) : roles.length === 0 ? (
            <EmptyState
              icon={KeyRound}
              title="No roles yet"
              text="Create a role to start assigning permissions."
              action={
                <button
                  type="button"
                  className="a-btn a-btn--primary"
                  onClick={() => setFormOpen('create')}
                >
                  <Plus aria-hidden="true" /> New role
                </button>
              }
            />
          ) : visibleRoles.length === 0 ? (
            <EmptyState
              icon={Search}
              title="No roles match"
              text="Try a different search or filter."
            />
          ) : (
            <ul className="a-role-list">
              {visibleRoles.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    className="a-role-item"
                    aria-current={r.id === selectedId}
                    onClick={() => requestSelect(r.id)}
                  >
                    <span className="r-top">
                      <strong>{r.name}</strong>
                      <span className="a-badges">
                        {r.system && <Badge tone="system">System</Badge>}
                        {r.active ? (
                          <Badge tone="ok">Active</Badge>
                        ) : (
                          <Badge tone="muted">Inactive</Badge>
                        )}
                      </span>
                    </span>
                    <small>
                      {r.code} ·{' '}
                      {isSuperAdmin(r)
                        ? 'All menus'
                        : `${r.permissions.length} menus`}{' '}
                      · {r.userCount} users
                    </small>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* ---------- detail + matrix ---------- */}
        <section className="d-card a-card" aria-labelledby="rd-h">
          {loading ? (
            <RowsSkeleton count={6} />
          ) : !selected ? (
            <EmptyState
              icon={KeyRound}
              title="Select a role"
              text="Pick a role on the left to view its permissions."
            />
          ) : (
            <>
              <div className="a-detail-head">
                <div>
                  <h2 id="rd-h">{selected.name}</h2>
                  <div className="a-badges">
                    <code>{selected.code}</code>
                    {selected.system && <Badge tone="system">System</Badge>}
                    {selected.active ? (
                      <Badge tone="ok">Active</Badge>
                    ) : (
                      <Badge tone="muted">Inactive</Badge>
                    )}
                  </div>
                  {selected.description && <p>{selected.description}</p>}
                </div>
                <div className="a-btn-group" style={{ gap: 8 }}>
                  <button
                    type="button"
                    className="a-btn a-btn--ghost"
                    onClick={() => setFormOpen('edit')}
                  >
                    <Pencil aria-hidden="true" /> Edit role
                  </button>
                  <button
                    type="button"
                    className="a-btn a-btn--danger"
                    disabled={selected.system}
                    title={
                      selected.system
                        ? 'System roles cannot be deleted'
                        : undefined
                    }
                    onClick={() => setDeleteOpen(true)}
                  >
                    {selected.system ? (
                      <Lock aria-hidden="true" />
                    ) : (
                      <Trash2 aria-hidden="true" />
                    )}{' '}
                    Delete role
                  </button>
                </div>
              </div>

              {superAdmin && (
                <div className="a-banner" role="note">
                  <Info aria-hidden="true" />
                  <span>
                    Super-Admin has full access to every menu that isn't
                    globally revoked, so its permissions can't be edited.
                  </span>
                </div>
              )}
              {!selected.active && (
                <div className="a-banner a-banner--warn" role="note">
                  <TriangleAlert aria-hidden="true" />
                  <span>
                    This role is inactive. Its permissions are kept but grant no
                    access until it is activated.
                  </span>
                </div>
              )}
              {conflicts.length > 0 && (
                <div className="a-banner a-banner--warn" role="note">
                  <TriangleAlert aria-hidden="true" />
                  <span>
                    <strong>Separation-of-duties warning.</strong>{' '}
                    {conflicts.length} menu{conflicts.length === 1 ? '' : 's'}{' '}
                    give this role conflicting actions (for example, preparing
                    and approving the same item). You can still save, but review{' '}
                    {conflicts.length === 1 ? 'it' : 'them'} against your
                    maker-checker policy.
                  </span>
                </div>
              )}

              <PermissionMatrix
                menus={menus}
                grants={superAdmin ? superGrants : draft}
                readOnly={superAdmin}
                onChange={setDraft}
              />

              {dirty && (
                <div
                  className="a-savebar"
                  role="region"
                  aria-label="Unsaved changes"
                >
                  <span>You have unsaved permission changes.</span>
                  <div>
                    <button
                      type="button"
                      className="a-btn a-btn--ghost"
                      onClick={() => setDraft(toGrants(selected.permissions))}
                    >
                      Discard
                    </button>
                    <button
                      type="button"
                      className="a-btn a-btn--primary"
                      onClick={() =>
                        setRolePermissions(selected.id, toPermissions(draft))
                      }
                    >
                      Save changes
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {formOpen && (
        <RoleFormModal
          roles={roles}
          role={formOpen === 'edit' ? (selected ?? undefined) : undefined}
          onClose={() => setFormOpen(null)}
          onSubmit={(input) => {
            const id = saveRole(
              input,
              formOpen === 'edit' ? selected?.id : undefined
            );
            if (formOpen === 'create') setSelectedId(id);
            setFormOpen(null);
          }}
        />
      )}

      {deleteOpen && selected && !selected.system && (
        <ConfirmDialog
          title={`Delete "${selected.name}"?`}
          confirmLabel="Delete role"
          onCancel={() => setDeleteOpen(false)}
          onConfirm={() => {
            deleteRole(selected.id);
            setSelectedId(null);
            setDeleteOpen(false);
          }}
        >
          <p>
            This permanently removes the role and its menu permissions. This
            can't be undone.
          </p>
          {selected.userCount > 0 && (
            <p>
              <strong>
                {selected.userCount} user{selected.userCount === 1 ? '' : 's'}
              </strong>{' '}
              currently hold this role and will lose its access.
            </p>
          )}
        </ConfirmDialog>
      )}

      {pendingId && (
        <ConfirmDialog
          tone="default"
          title="Discard unsaved changes?"
          confirmLabel="Discard changes"
          cancelLabel="Keep editing"
          onCancel={() => setPendingId(null)}
          onConfirm={() => {
            setSelectedId(pendingId);
            setPendingId(null);
          }}
        >
          <p>
            Your edits to <strong>{selected?.name}</strong> haven't been saved.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}

export default function RoleManagement() {
  return <RoleManagementContent />;
}
