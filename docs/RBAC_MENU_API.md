# RBAC Menu API — `/v1/user/access`

Contract and reference implementation for the hierarchical, RBAC-driven menu
tree consumed by the Payroll Connect sidebar, route table and permission
guard. One endpoint serves both access modes:

| Mode | Body | Used by |
| --- | --- | --- |
| Organisation-scoped | `{ userId, basicUser: false, organisationId }` | Organisation picker → main dashboard shell |
| Basic user | `{ userId, basicUser: true }` | "Onboard New Company" flow (no organisation attached) |

The prior `GET /v1/user/access?userId=&organizationId=` shape is superseded;
clients now `POST` the JSON body below.

---

## 1. API Contract

### Request

```
POST /v1/user/access
Content-Type: application/json
Authorization: Bearer <access-token>
X-User-Id: <uuid>            # must equal body.userId
X-Organisation-Id: <uuid>    # org-scoped mode only; omit for basicUser
X-Request-Id: <uuid>         # correlation id, echoed back
```

```jsonc
// Organisation-scoped
{
  "userId": "0f8a4c2e-9d31-4b7a-a1c5-6e2f8b9012d4",
  "basicUser": false,
  "organisationId": "7c1e9a20-55f2-4d18-9b7e-3a5c0d1f6e88"
}

// Basic user (onboarding) — no organisationId
{
  "userId": "0f8a4c2e-9d31-4b7a-a1c5-6e2f8b9012d4",
  "basicUser": true
}
```

Body parameters:

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `userId` | string (uuid) | yes | Authenticated user. Must match `X-User-Id`. |
| `basicUser` | boolean | yes | `true` → baseline onboarding menu, ignore `organisationId`. |
| `organisationId` | string (uuid) | when `basicUser=false` | Target organisation; user must hold an ACTIVE membership. |

### Response `200 OK`

```jsonc
{
  "role": {
    "id": "role-company-admin",
    "name": "Company Admin",
    "code": "company-admin"
  },
  "landingPath": "/dashboard",
  "menus": [
    {
      "id": "dashboard",
      "label": "Dashboard",
      "subtitle": "Overview of compliance and payroll",
      "path": "/dashboard",
      "icon": "dashboard",
      "group": "services",
      "order": 0,
      "isDashboard": true,
      "permissions": { "view": true },
      "children": []
    },
    {
      "id": "wps",
      "label": "WPS Services",
      "subtitle": "Wage Protection System services",
      "path": "/wps",
      "icon": "shield",
      "group": "services",
      "order": 2,
      "isDashboard": false,
      "permissions": { "view": true },
      "children": [
        {
          "id": "wps-files",
          "label": "Salary Files",
          "subtitle": "Upload and approve SIF files",
          "path": "/wps/salary-files",
          "icon": "wallet",
          "group": "services",
          "order": 1,
          "isDashboard": false,
          "permissions": {
            "view": true,
            "create": true,
            "edit": false,
            "delete": false,
            "upload": true,
            "download": true,
            "export": true,
            "submit": true,
            "approve": false,
            "release": false
          },
          "children": []
        }
      ]
    }
  ]
}
```

### Response rules

1. **Filter before serialising.** Only nodes where the caller's role grants
   `view` appear, at every depth. A parent with no viewable children is
   dropped entirely (the client renders it as a leaf only if it itself has
   `view`).
2. **Depth is exactly 2** (`group → parent → child`). Deeper rows are a
   schema error.
3. **`permissions` is always a complete object** on every node — missing keys
   mean denied, but the object itself must exist (`"view"` boolean required).
   The client treats a missing `permissions.view` as a contract error.
4. **`order` is the position among siblings**, ascending. Clients cluster
   consecutive items that share `group` into sidebar sections in encounter
   order; do not regroup alphabetically.
5. **`group`** is a stable slug (`services`, `operations`, `treasury`,
   `insights`, `account`). Children inherit the parent's group server-side.
6. **`landingPath`** is where the client navigates after selection — a path
   of a menu whose `permissions.view` is `true` (prefer an `isDashboard`
   node).
7. **`icon`** values come from the fixed client key set (`dashboard`, `users`,
   `shield`, `landmark`, `chart`, `bell`, `settings`, `help`, `fileCheck`,
   `fileCog`, `hardHat`, `building`, `key`, `tree`, `userCog`, `calendar`,
   `history`, `link`, `wallet`, `usersRound`). Unknown keys fall back to
   `dashboard` on the client.
8. Errors use the platform envelope: `403` when the user has no ACTIVE
   membership in `organisationId` or may not resolve the basic menu, `404`
   for unknown user/organisation, `422` for body violations. Example:

```json
{ "detail": "No active membership in the requested organisation." }
```

---

## 2. Python backend (FastAPI, typed)

Pydantic models mirror the contract; the handler resolves the caller's
role-menu mapping and builds the tree for either mode.

```python
from __future__ import annotations

import uuid
from enum import StrEnum
from typing import Any, Literal

from fastapi import APIRouter, Depends, Header, HTTPException, status
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.models import (
    Menu,
    OrganisationMembership,
    Role,
    RoleMenuPermission,
    User,
)

router = APIRouter(prefix="/v1/user", tags=["access"])

MENU_ICON_KEYS: frozenset[str] = frozenset(
    {
        "dashboard", "users", "usersRound", "shield", "landmark", "chart",
        "bell", "settings", "help", "fileCheck", "fileCog", "hardHat",
        "building", "key", "tree", "userCog", "calendar", "history", "link",
        "wallet",
    }
)


class AccessBody(BaseModel):
    userId: uuid.UUID
    basicUser: bool
    organisationId: uuid.UUID | None = None

    @model_validator(mode="after")
    def _org_required_when_scoped(self) -> "AccessBody":
        if not self.basicUser and self.organisationId is None:
            raise ValueError("organisationId is required when basicUser is false")
        return self


class RoleOut(BaseModel):
    id: str
    name: str
    code: str


class MenuNodeOut(BaseModel):
    id: str
    label: str
    subtitle: str
    path: str
    icon: str
    group: str
    order: int
    isDashboard: bool
    permissions: dict[str, bool]
    children: list["MenuNodeOut"]


class AccessOut(BaseModel):
    role: RoleOut
    landingPath: str
    menus: list[MenuNodeOut]


async def _resolve_role(
    db: AsyncSession,
    user_id: uuid.UUID,
    basic_user: bool,
    organisation_id: uuid.UUID | None,
) -> tuple[Role, uuid.UUID | None]:
    """Role for the mode: org-scoped membership role, or the basic-user role."""
    if basic_user:
        role = (
            await db.scalar(select(Role).where(Role.code == "basic-user"))
        )
        if role is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Basic-user role not provisioned")
        return role, None

    assert organisation_id is not None
    membership = await db.scalar(
        select(OrganisationMembership).where(
            OrganisationMembership.user_id == user_id,
            OrganisationMembership.organisation_id == organisation_id,
            OrganisationMembership.status == "ACTIVE",
        )
    )
    if membership is None:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "No active membership in the requested organisation.",
        )
    role = await db.get(Role, membership.role_id)
    if role is None or not role.active:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Role is inactive.")
    return role, organisation_id


def _permissions_for(
    grants: dict[uuid.UUID, set[str]], menu: Menu
) -> dict[str, bool]:
    """Complete flag map: granted actions true, everything else false."""
    granted = grants.get(menu.id, set())
    perms: dict[str, bool] = {}
    for action in menu.supported_actions:  # e.g. ("view", "create", ...)
        perms[action] = action in granted
    perms.setdefault("view", False)
    return perms


def _build_tree(
    menus_by_id: dict[uuid.UUID, Menu],
    grants: dict[uuid.UUID, set[str]],
) -> list[MenuNodeOut]:
    def node(menu: Menu) -> MenuNodeOut | None:
        if "view" not in grants.get(menu.id, set()):
            return None
        children = [
            child_node
            for m in sorted(
                (m for m in menus_by_id.values() if m.parent_id == menu.id),
                key=lambda m: m.order,
            )
            if (child_node := node(m)) is not None
        ]
        if children:
            pass  # parent visible with its viewable children
        elif menu.parent_id is None and menu.element is None:
            pass  # standalone parent (no page) with no visible children: drop
        return MenuNodeOut(
            id=str(menu.id),
            label=menu.label,
            subtitle=menu.subtitle or "",
            path=menu.path,
            icon=menu.icon if menu.icon in MENU_ICON_KEYS else "dashboard",
            group=menu.group,
            order=menu.order,
            isDashboard=menu.is_dashboard,
            permissions=_permissions_for(grants, menu),
            children=children,
        )

    roots = sorted(
        (m for m in menus_by_id.values() if m.parent_id is None),
        key=lambda m: m.order,
    )
    out: list[MenuNodeOut] = []
    for root in roots:
        built = node(root)
        if built is not None and (built.children or not root.is_section_only):
            out.append(built)
    return out


def _landing_path(menus: list[MenuNodeOut]) -> str:
    for root in menus:
        if root.isDashboard and root.permissions.get("view"):
            return root.path
        for child in root.children:
            if child.isDashboard and child.permissions.get("view"):
                return child.path
    return menus[0].path if menus else "/dashboard"


@router.post("/access", response_model=AccessOut)
async def get_user_access(
    body: AccessBody,
    db: AsyncSession = Depends(get_session),
    x_user_id: str = Header(alias="X-User-Id"),
) -> AccessOut:
    if str(body.userId) != x_user_id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "User header mismatch.")

    user = await db.get(User, body.userId)
    if user is None or not user.is_active:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found.")

    role, org_id = await _resolve_role(db, body.userId, body.basicUser, body.organisationId)

    rows = (
        await db.execute(
            select(Menu, RoleMenuPermission.actions).outerjoin(
                RoleMenuPermission,
                (RoleMenuPermission.menu_id == Menu.id)
                & (RoleMenuPermission.role_id == role.id),
            )
        )
    ).all()

    menus_by_id: dict[uuid.UUID, Menu] = {}
    grants: dict[uuid.UUID, set[str]] = {}
    for menu, actions in rows:
        menus_by_id[menu.id] = menu
        # Super-admin or role with implicit full access carries None actions.
        granted = set(actions) if actions is not None else None
        if granted is None:
            grants[menu.id] = {a for a in menu.supported_actions if not menu.revoked}
        else:
            grants[menu.id] = {a for a in granted if a in menu.supported_actions}

    menus = _build_tree(menus_by_id, grants)
    if not menus:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Role grants no menu access.")

    return AccessOut(role=RoleOut.model_validate(role), landingPath=_landing_path(menus), menus=menus)
```

Notes for implementers:

- `Menu.is_section_only` marks parents that exist purely to group children
  (no `element`/page); they are dropped when no child survives filtering.
- Enforcement mirrors the client: `permissions.view === true` gates sidebar
  visibility and route registration; every other flag gates buttons/actions
  in-page. Keep server-side enforcement on each business endpoint — the menu
  tree is navigation, not authorization.
- The basic-user role should return a minimal tree (e.g. dashboard + company
  onboarding + help) so the onboarding shell renders a usable sidebar.
