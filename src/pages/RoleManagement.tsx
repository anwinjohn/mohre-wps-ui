import {
  Fragment,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Info,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  Users,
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
import { useRbac, RbacProvider } from '../context/RbacContext';
import { MENU_ICONS } from '../rbac/menuIcons';
import {
  childrenOf,
  columnState,
  getMenuLock,
  grantsConflicts,
  grantsEqual,
  isRoleLocked,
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
  isSuperAdminCode,
  isSuperAdminRole,
  slugify,
  superAdminCodeFor,
} from '../rbac/superAdmin';
import {
  ACTION_GROUPS,
  PERMISSION_ACTIONS,
  type MenuItem,
  type PermissionAction,
  type Role,
  type RoleInput,
} from '../types/rbac';
import '../styles/dashboard.css';
import '../styles/shell.css';
import '../styles/roleMenu.css';
import '../styles/roleManagement.css';

const COLUMNS = ACTION_GROUPS.map((grp, i) => ({
  grp,
  tone: i % 5,
  actions: PERMISSION_ACTIONS.filter((a) => a.group === grp.id),
}));
const ALL_ACTIONS = COLUMNS.flatMap((c) =>
  c.actions.map((a) => ({ ...a, tone: c.tone }))
);
const GROUP_STARTS = new Set(COLUMNS.map((c) => c.actions[0]?.id));

/* ================= role badges ================= */
function RoleBadges({ role }: { role: Role }) {
  return (
    <span className="rm-badges">
      {isSuperAdminRole(role) && <Badge tone="super">Super-Admin</Badge>}
      {role.system && <Badge tone="system">System</Badge>}
      {role.active ? (
        <Badge tone="ok">Active</Badge>
      ) : (
        <Badge tone="muted">Inactive</Badge>
      )}
    </span>
  );
}

/* ================= role picker (single select, searchable) ================= */
interface RoleSelectProps {
  roles: Role[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

function RoleSelect({ roles, selectedId, onSelect }: RoleSelectProps) {
  const uid = useId();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const selected = roles.find((r) => r.id === selectedId) ?? null;

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return roles.filter(
      (r) => !t || r.name.toLowerCase().includes(t) || r.code.includes(t)
    );
  }, [roles, q]);

  useEffect(() => {
    if (!open) return;
    setQ('');
    setHi(
      Math.max(
        0,
        roles.findIndex((r) => r.id === selectedId)
      )
    );
    requestAnimationFrame(() => search.current?.focus());
    const away = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => setHi(0), [q]);
  useEffect(() => {
    if (open)
      document
        .getElementById(`${uid}-opt-${hi}`)
        ?.scrollIntoView({ block: 'nearest' });
  }, [hi, open, uid]);

  const choose = (id: string) => {
    onSelect(id);
    setOpen(false);
    trigger.current?.focus();
  };

  const onSearchKey = (e: ReactKeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHi((h) => Math.min(h + 1, list.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHi((h) => Math.max(h - 1, 0));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setHi(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setHi(list.length - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (list[hi]) choose(list[hi].id);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    } else if (e.key === 'Tab') setOpen(false);
  };

  return (
    <div className="rm-select" ref={wrap}>
      <button
        ref={trigger}
        type="button"
        className="rm-select-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Role: ${selected?.name ?? 'none selected'}. Change role`}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className="rm-select-icon" aria-hidden="true">
          {selected && isSuperAdminRole(selected) ? (
            <ShieldCheck />
          ) : (
            <KeyRound />
          )}
        </span>
        <span className="rm-select-text">
          <strong>{selected?.name ?? 'Select a role'}</strong>
          {selected && <small>{selected.code}</small>}
        </span>
        {selected && <RoleBadges role={selected} />}
        <ChevronDown className="rm-caret" aria-hidden="true" />
      </button>

      {open && (
        <div className="rm-pop">
          <label className="rm-pop-search">
            <span className="d-sr">Search roles</span>
            <Search aria-hidden="true" />
            <input
              ref={search}
              role="combobox"
              aria-expanded="true"
              aria-controls={`${uid}-list`}
              aria-activedescendant={list[hi] ? `${uid}-opt-${hi}` : undefined}
              aria-autocomplete="list"
              type="search"
              placeholder="Search roles"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={onSearchKey}
            />
          </label>
          <ul
            id={`${uid}-list`}
            role="listbox"
            aria-label="Roles"
            className="rm-options"
          >
            {list.map((r, i) => (
              <li
                key={r.id}
                id={`${uid}-opt-${i}`}
                role="option"
                aria-selected={r.id === selectedId}
                className={`rm-option${i === hi ? ' hi' : ''}${r.id === selectedId ? ' sel' : ''}`}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setHi(i)}
                onClick={() => choose(r.id)}
              >
                <span className="rm-option-main">
                  <strong>{r.name}</strong>
                  <small>
                    {r.code} · {r.userCount} user{r.userCount === 1 ? '' : 's'}
                  </small>
                </span>
                <RoleBadges role={r} />
                {r.id === selectedId && (
                  <Check aria-hidden="true" className="rm-tick" />
                )}
              </li>
            ))}
            {list.length === 0 && (
              <li className="rm-option-empty">No roles match.</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

/* ================= role form ================= */
interface RoleFormModalProps {
  roles: Role[];
  role?: Role;
  onClose: () => void;
  onSubmit: (input: RoleInput) => void;
}

function RoleFormModal({ roles, role, onClose, onSubmit }: RoleFormModalProps) {
  const formId = useId();
  const isEdit = !!role;
  const [name, setName] = useState(role?.name ?? '');
  const [code, setCode] = useState(role?.code ?? '');
  const [codeTouched, setCodeTouched] = useState(isEdit);
  const [description, setDescription] = useState(role?.description ?? '');
  const [active, setActive] = useState(role?.active ?? true);
  const [superOn, setSuperOn] = useState(role ? isSuperAdminRole(role) : false);
  const [ack, setAck] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const takenCodes = roles.filter((r) => r.id !== role?.id).map((r) => r.code);
  // Super-Admin roles get a generated key; it is locked after creation.
  const effectiveCode = superOn
    ? isEdit
      ? role.code
      : superAdminCodeFor(name, takenCodes)
    : code.trim();
  const codeLocked = !!role?.system || superOn;
  const needsAck = !isEdit && superOn;

  const errors = {
    name: name.trim() ? '' : 'Role name is required.',
    code: !effectiveCode
      ? 'Role code is required.'
      : !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(effectiveCode)
        ? 'Use lowercase letters, numbers and hyphens only.'
        : !superOn && isSuperAdminCode(effectiveCode)
          ? 'Codes starting with "super-admin" are reserved for Super-Admin roles.'
          : takenCodes.includes(effectiveCode)
            ? 'This code is already used by another role.'
            : '',
    ack: needsAck && !ack ? 'Please confirm to create a Super-Admin role.' : '',
  };
  const valid = !errors.name && !errors.code && !errors.ack;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (valid)
      onSubmit({
        name: name.trim(),
        code: effectiveCode,
        description: description.trim(),
        active,
      });
  };

  const toggleSuper = (on: boolean) => {
    setSuperOn(on);
    setAck(false);
    if (!codeTouched) setCode(slugify(name));
  };

  return (
    <Modal
      title={isEdit ? 'Edit role' : 'New role'}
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
            {isEdit ? 'Save changes' : 'Create role'}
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
              if (!codeTouched && !superOn) setCode(slugify(e.target.value));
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
            value={superOn ? effectiveCode : code}
            disabled={codeLocked}
            onChange={(e) => {
              setCode(e.target.value);
              setCodeTouched(true);
            }}
            aria-invalid={submitted && !!errors.code}
          />
          <span className="a-hint">
            {role?.system
              ? 'The code of a system role is fixed.'
              : superOn
                ? 'Generated from the Super-Admin key and locked.'
                : 'Unique slug used in code and APIs.'}
          </span>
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

        <div className="a-field rm-super-field">
          <Switch
            text="Super-Admin role"
            checked={superOn}
            disabled={isEdit}
            onChange={toggleSuper}
          />
          <span className="a-hint">
            {isEdit
              ? 'Super-Admin status is fixed once a role exists.'
              : 'Grants unrestricted access to every menu that is not globally revoked.'}
          </span>
        </div>

        {needsAck && (
          <div className="rm-warnbox" role="note">
            <TriangleAlert aria-hidden="true" />
            <div>
              <strong>This role will have full access.</strong>
              <p>
                Super-Admin permissions cannot be limited per menu. Assign it
                only to people who must administer everything.
              </p>
              <label className="rm-ack">
                <input
                  type="checkbox"
                  checked={ack}
                  onChange={(e) => setAck(e.target.checked)}
                />
                <span>I understand and want to create a Super-Admin role.</span>
              </label>
              {submitted && errors.ack && (
                <span className="a-error" role="alert">
                  {errors.ack}
                </span>
              )}
            </div>
          </div>
        )}
      </form>
    </Modal>
  );
}

/* ================= permission matrix (collapsible tree) ================= */
interface PermissionMatrixProps {
  menus: MenuItem[];
  grants: Grants;
  readOnly: boolean;
  onChange: (next: Grants) => void;
}

interface TreeNode {
  parent: MenuItem;
  /** every child, used for aggregates */
  allKids: MenuItem[];
  /** children that pass the current filters */
  kids: MenuItem[];
}

function PermissionMatrix({
  menus,
  grants,
  readOnly,
  onChange,
}: PermissionMatrixProps) {
  const [query, setQuery] = useState('');
  const [showLocked, setShowLocked] = useState(true);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set()); // collapsed by default
  const q = query.trim().toLowerCase();

  const tree = useMemo<TreeNode[]>(() => {
    const match = (m: MenuItem) =>
      !q ||
      m.label.toLowerCase().includes(q) ||
      m.path.toLowerCase().includes(q);
    const unlocked = (m: MenuItem) =>
      showLocked || !isRoleLocked(getMenuLock(m, menus));
    return childrenOf(menus, null).flatMap<TreeNode>((parent) => {
      const allKids = childrenOf(menus, parent.id);
      const parentMatch = match(parent);
      const kids = allKids.filter(
        (k) => (parentMatch || match(k)) && unlocked(k)
      );
      if (q && !parentMatch && kids.length === 0) return [];
      if (!unlocked(parent) && kids.length === 0) return [];
      return [{ parent, allKids, kids }];
    });
  }, [menus, q, showLocked]);

  const expandable = tree
    .filter((n) => n.allKids.length > 0)
    .map((n) => n.parent.id);
  const allOpen =
    expandable.length > 0 && expandable.every((id) => expanded.has(id));
  const toggleOne = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // column select-all covers every matching menu, even inside collapsed parents
  const scopeIds = tree.flatMap((n) => [
    n.parent.id,
    ...n.kids.map((k) => k.id),
  ]);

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
  const granted = Object.values(grants).reduce((n, a) => n + a.length, 0);

  const supports = (m: MenuItem, actionId: PermissionAction) =>
    supportedOf(m).includes(actionId) && !isRoleLocked(getMenuLock(m, menus));

  const renderRow = (menu: MenuItem, depth: 0 | 1, node?: TreeNode) => {
    const Icon = MENU_ICONS[menu.icon];
    const lock = getMenuLock(menu, menus);
    const locked = isRoleLocked(lock);
    const isGroup = depth === 0 && !!node && node.allKids.length > 0;
    const open = isGroup && (q ? true : expanded.has(menu.id));
    const rs = rowState(grants, menus, menu.id);
    const family = isGroup ? [menu, ...node.allKids] : [menu];
    const ownConflicts = conflictByMenu.get(menu.id) ?? [];
    const kidConflicts = isGroup
      ? node.allKids.filter((k) => (conflictByMenu.get(k.id) ?? []).length > 0)
          .length
      : 0;
    const conflictText = [
      ...ownConflicts.map((c) => c.reason),
      ...(kidConflicts
        ? [
            `${kidConflicts} sub-menu${kidConflicts === 1 ? '' : 's'} with conflicts.`,
          ]
        : []),
    ].join(' ');
    const configured = isGroup
      ? node.allKids.filter((k) => (grants[k.id]?.length ?? 0) > 0).length
      : 0;
    const rowDisabled = readOnly || (locked && !isGroup);
    const childIds = isGroup
      ? node.kids.map((k) => `rm-row-${k.id}`).join(' ')
      : undefined;

    return (
      <tr
        key={menu.id}
        id={`rm-row-${menu.id}`}
        className={`rm-row ${depth === 0 ? 'is-parent' : 'is-child'}${locked ? ' is-locked' : ''}${open ? ' is-open' : ''}`}
      >
        <th scope="row" className="rm-sticky">
          <div className="rm-menu">
            {depth === 0 ? (
              isGroup ? (
                <button
                  type="button"
                  className="rm-chevron"
                  aria-expanded={open}
                  aria-controls={childIds}
                  aria-label={`${open ? 'Collapse' : 'Expand'} ${menu.label}`}
                  disabled={!!q}
                  onClick={() => toggleOne(menu.id)}
                >
                  <ChevronRight aria-hidden="true" />
                </button>
              ) : (
                <span className="rm-chevron-gap" />
              )
            ) : (
              <span className="rm-branch" aria-hidden="true" />
            )}
            <span className="rm-icon" aria-hidden="true">
              <Icon />
            </span>
            <span className="rm-label">
              <span className="rm-name">{menu.label}</span>
              {isGroup && (
                <small>
                  {node.allKids.length} sub-menu
                  {node.allKids.length === 1 ? '' : 's'}
                  {!open && ` · ${configured} configured`}
                </small>
              )}
              {lock === 'revoked' && (
                <small>Revoked globally. Restore it in Menu Management.</small>
              )}
              {lock === 'super-admin-only' && (
                <small>
                  Super-Admin only. It can't be assigned to this role.
                </small>
              )}
            </span>
            <span className="rm-flags">
              {lock === 'revoked' && <Badge tone="revoked">Revoked</Badge>}
              {lock === 'super-admin-only' && (
                <Badge tone="super">Super-Admin Only</Badge>
              )}
              {lock === 'inactive' && <Badge tone="muted">Inactive</Badge>}
              {conflictText && (
                <span className="rm-sod" title={conflictText}>
                  <TriangleAlert aria-hidden="true" />
                  <span className="d-sr">
                    Separation of duties conflict: {conflictText}
                  </span>
                </span>
              )}
              {locked && <Lock aria-hidden="true" size={14} />}
            </span>
          </div>
        </th>

        {ALL_ACTIONS.map((a) => {
          const start = GROUP_STARTS.has(a.id) ? ' g-start' : '';
          const applicable = family.filter((m) => supports(m, a.id));
          if (applicable.length === 0) {
            return (
              <td key={a.id} className={`rm-cell${start}`}>
                <span className="rm-na" aria-hidden="true">
                  –
                </span>
              </td>
            );
          }
          if (isGroup) {
            // aggregate of the parent and all of its sub-menus
            const ids = applicable.map((m) => m.id);
            const s = columnState(grants, menus, a.id, ids);
            return (
              <td key={a.id} className={`rm-cell${start}`}>
                <TriCheckbox
                  checked={s === 'all'}
                  indeterminate={s === 'some'}
                  disabled={readOnly}
                  label={`${a.label} for ${menu.label} and its sub-menus`}
                  onChange={(on) =>
                    onChange(setColumn(grants, menus, a.id, on, ids))
                  }
                />
              </td>
            );
          }
          return (
            <td key={a.id} className={`rm-cell${start}`}>
              <TriCheckbox
                checked={(grants[menu.id] ?? []).includes(a.id)}
                disabled={rowDisabled}
                label={`${a.label} for ${menu.label}`}
                onChange={(on) =>
                  onChange(setCell(grants, menus, menu.id, a.id, on))
                }
              />
            </td>
          );
        })}

        <td className="rm-cell g-start">
          <TriCheckbox
            checked={rs === 'all'}
            indeterminate={rs === 'some'}
            disabled={readOnly || (locked && !isGroup)}
            label={
              isGroup
                ? `All permissions for ${menu.label} and its sub-menus`
                : `All permissions for ${menu.label}`
            }
            onChange={(on) => onChange(setMenuAll(grants, menus, menu.id, on))}
          />
        </td>
      </tr>
    );
  };

  return (
    <>
      <div className="rm-toolbar">
        <label className="rm-search">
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
        <button
          type="button"
          className="a-btn a-btn--ghost"
          disabled={!!q || expandable.length === 0}
          onClick={() => setExpanded(allOpen ? new Set() : new Set(expandable))}
        >
          {allOpen ? (
            <ChevronsDownUp aria-hidden="true" />
          ) : (
            <ChevronsUpDown aria-hidden="true" />
          )}
          {allOpen ? 'Collapse all' : 'Expand all'}
        </button>
        <span className="rm-count" aria-live="polite">
          <strong>{granted}</strong> permission{granted === 1 ? '' : 's'}{' '}
          granted
        </span>
      </div>

      {tree.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No menus to show"
          text="Adjust the search or show locked menus."
        />
      ) : (
        <div className="rm-scroll">
          <table className="rm-matrix">
            <caption className="d-sr">
              Menu permissions by action. Parent rows summarise their sub-menus.
            </caption>
            <thead>
              <tr className="rm-grouprow">
                <th scope="col" rowSpan={2} className="rm-sticky rm-corner">
                  Menu
                </th>
                {COLUMNS.map(({ grp, actions, tone }) => (
                  <th
                    key={grp.id}
                    scope="colgroup"
                    colSpan={actions.length}
                    className={`rm-grp g-start tone-${tone}`}
                  >
                    {grp.label}
                  </th>
                ))}
                <th scope="col" rowSpan={2} className="rm-all g-start">
                  All
                </th>
              </tr>
              <tr className="rm-actionrow">
                {ALL_ACTIONS.map((a) => {
                  const s = columnState(grants, menus, a.id, scopeIds);
                  return (
                    <th
                      key={a.id}
                      scope="col"
                      className={`tone-${a.tone}${GROUP_STARTS.has(a.id) ? ' g-start' : ''}`}
                    >
                      <label
                        className={`rm-colhead${a.critical ? ' crit' : ''}`}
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
              {tree.map((node) => {
                const open =
                  node.allKids.length > 0 &&
                  (q ? true : expanded.has(node.parent.id));
                return (
                  <Fragment key={node.parent.id}>
                    {renderRow(node.parent, 0, node)}
                    {open && node.kids.map((k) => renderRow(k, 1))}
                  </Fragment>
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
function RoleManagementContent() {
  const {
    menus,
    roles,
    loading,
    error: rbacError,
    retry: retryRbac,
    saveRole,
    deleteRole,
    setRolePermissions,
  } = useRbac();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Grants>({});
  const [formOpen, setFormOpen] = useState<'create' | 'edit' | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);

  const selected = roles.find((r) => r.id === selectedId) ?? null;
  const superAdmin = isSuperAdminRole(selected);

  // default to the first role; recover if the selected role is deleted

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

  const requestSelect = (id: string) => {
    if (id === selectedId) return;
    if (dirty) setPendingId(id);
    else setSelectedId(id);
  };

  return (
    <div className="a-page rm">
      {/* ---------- card 1: role bar ---------- */}
      <section className="d-card rm-card rm-roles" aria-labelledby="rm-roles-h">
        <div className="rm-bar">
          <div className="rm-bar-pick">
            <h2 id="rm-roles-h" className="rm-eyebrow">
              Role
            </h2>
            {loading ? (
              <div className="rm-skel" aria-hidden="true" />
            ) : roles.length === 0 ? (
              <span className="rm-muted">No roles yet</span>
            ) : (
              <RoleSelect
                roles={roles}
                selectedId={selectedId}
                onSelect={requestSelect}
              />
            )}
          </div>

          {selected && (
            <dl className="rm-stats">
              <div>
                <dt>
                  <Users aria-hidden="true" size={14} /> Users
                </dt>
                <dd>{selected.userCount}</dd>
              </div>
              <div>
                <dt>
                  <KeyRound aria-hidden="true" size={14} /> Menus
                </dt>
                <dd>{superAdmin ? 'All' : selected.permissions.length}</dd>
              </div>
            </dl>
          )}

          <div className="rm-actions">
            {selected && (
              <>
                <button
                  type="button"
                  className="a-btn a-btn--ghost"
                  onClick={() => setFormOpen('edit')}
                >
                  <Pencil aria-hidden="true" /> Edit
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
                  Delete
                </button>
              </>
            )}
            <button
              type="button"
              className="a-btn a-btn--primary"
              onClick={() => setFormOpen('create')}
            >
              <Plus aria-hidden="true" /> New role
            </button>
          </div>
        </div>

        {selected?.description && (
          <p className="rm-desc">{selected.description}</p>
        )}
      </section>

      {/* ---------- notices ---------- */}
      {rbacError && (
        <div className="rm-banner rm-banner--warn" role="alert">
          <TriangleAlert aria-hidden="true" />
          <span>
            <strong>Something went wrong.</strong> {rbacError}{' '}
            <button type="button" className="d-link" onClick={() => void retryRbac()}>
              Try again
            </button>
          </span>
        </div>
      )}
      {selected && superAdmin && (
        <div className="rm-banner rm-banner--super" role="note">
          <ShieldCheck aria-hidden="true" />
          <span>
            <strong>Super-Admin role.</strong> Identified by its{' '}
            <code>super-admin</code> key, it has full access to every menu that
            isn't globally revoked, so its permissions can't be edited.
          </span>
        </div>
      )}
      {selected && !selected.active && (
        <div className="rm-banner rm-banner--warn" role="note">
          <TriangleAlert aria-hidden="true" />
          <span>
            This role is inactive. Its permissions are kept but grant no access
            until it is activated.
          </span>
        </div>
      )}
      {conflicts.length > 0 && (
        <div className="rm-banner rm-banner--warn" role="note">
          <TriangleAlert aria-hidden="true" />
          <span>
            <strong>Separation-of-duties warning.</strong> {conflicts.length}{' '}
            menu{conflicts.length === 1 ? '' : 's'} give this role conflicting
            actions (for example, preparing and approving the same item). You
            can still save, but review {conflicts.length === 1 ? 'it' : 'them'}{' '}
            against your maker-checker policy.
          </span>
        </div>
      )}

      {/* ---------- card 2: permissions ---------- */}
      <section className="d-card rm-card rm-perms" aria-labelledby="rm-perms-h">
        <div className="rm-card-head">
          <span className="d-mini">
            <Info aria-hidden="true" />
          </span>
          <div>
            <h2 id="rm-perms-h">Menu permissions</h2>
            <p>
              {selected ? (
                <>
                  What <strong>{selected.name}</strong> can see and do in each
                  menu.
                </>
              ) : (
                'Select a role to view its permissions.'
              )}
            </p>
          </div>
        </div>

        {loading ? (
          <RowsSkeleton count={6} />
        ) : !selected ? (
          <EmptyState
            icon={KeyRound}
            title={roles.length === 0 ? 'No roles yet' : 'Select a role'}
            text={
              roles.length === 0
                ? 'Create a role to start assigning permissions.'
                : 'Pick a role above to view its permissions.'
            }
            action={
              roles.length === 0 ? (
                <button
                  type="button"
                  className="a-btn a-btn--primary"
                  onClick={() => setFormOpen('create')}
                >
                  <Plus aria-hidden="true" /> New role
                </button>
              ) : undefined
            }
          />
        ) : (
          <PermissionMatrix
            menus={menus}
            grants={superAdmin ? superGrants : draft}
            readOnly={superAdmin}
            onChange={setDraft}
          />
        )}

        {dirty && selected && (
          <div
            className="rm-savebar"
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
                  void setRolePermissions(selected.id, toPermissions(draft))
                }
              >
                Save changes
              </button>
            </div>
          </div>
        )}
      </section>

      {formOpen && (
        <RoleFormModal
          roles={roles}
          role={formOpen === 'edit' ? (selected ?? undefined) : undefined}
          onClose={() => setFormOpen(null)}
          onSubmit={(input) => {
            void saveRole(
              input,
              formOpen === 'edit' ? selected?.id : undefined
            )
              .then((id) => {
                if (formOpen === 'create') setSelectedId(id);
              })
              .catch(() => {
                /* surfaced through the context error banner */
              });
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
            void deleteRole(selected.id);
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
  return (
    <RbacProvider>
      <RoleManagementContent />
    </RbacProvider>
  );
}
