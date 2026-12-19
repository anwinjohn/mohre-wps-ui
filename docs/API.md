# Portal session APIs

Contract for the three endpoints that drive the authenticated shell: the
organisation picker, the role/menu resolution and the dashboard summary. The
React client calls all three through the shared encrypted `apiClient`, so every
request automatically carries the application's authentication and encryption
headers — the backend must enforce authentication, organisation membership and
per-organisation role authorization independently on every call (never trust
the headers alone for authorization).

This repository contains the React client only; the endpoints below are the
contract the backend must implement.

## Request context

Every request (including GETs without a body) carries:

| Header | Value |
| --- | --- |
| `Authorization` | `Bearer <access token>` from the login response |
| `X-User-Id` | Signed-in user's id (the same value passed as a query parameter) |
| `X-Organisation-Id` | Active organisation id (absent on `GET /v1/user/organizations`) |
| `X-Encrypted` | `true` |
| `X-Timestamp` | Unix seconds (AES-GCM additional data / HKDF context) |
| `X-Nonce` | 12-byte AES-GCM nonce, 24 lowercase hex characters |
| `X-Request-ID` | Fresh UUID per attempt |
| `X-Client-Ephemeral-Pub` | Base64 uncompressed P-256 public key |

Request and response bodies travel in the encrypted envelope described in
`docs/api-client-encryption.md` (`{ "data": "<base64 ciphertext>" }`); the
server must echo the request `X-Nonce` in the response.

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/user/organizations` | Memberships for the org picker / header switcher |
| `GET` | `/v1/user/access` | Role-group + hierarchical menu tree for the active organisation |
| `GET` | `/v1/dashboard/summary` | All dashboard widget data for the active organisation |

## GET /v1/user/organizations

Returns the organisation memberships for one user, in the exact schema of the
login response's `organizations` array. Called after sign-in (picker) and every
time the header switcher opens, so the list always reflects current statuses.

Query parameters:

| Name | Required | Notes |
| --- | --- | --- |
| `userId` | yes | The signed-in user's id |

Status codes:

| Code | When |
| --- | --- |
| `200` | Success — body always carries `organizations` (an array, or `null` when the user has no memberships) |
| `401` | Token missing/expired |
| `403` | Authenticated but the `X-User-Id` does not match the token's subject |
| `500` | Unexpected server error |

Mock response (`200`):

```json
{
  "organizations": [
    {
      "id": "org_9f2c41a8",
      "code": "ARE-0124",
      "name": "Al Rostamani International Exchange",
      "onboardingStatus": "COMPLETE",
      "status": "ACTIVE",
      "isDefault": true
    },
    {
      "id": "org_51b7de03",
      "code": "ARE-0388",
      "name": "Rostamani Exchange - Sharjah",
      "onboardingStatus": "COMPLETE",
      "status": "ACTIVE",
      "isDefault": false
    },
    {
      "id": "org_7c1d9f45",
      "code": "ARE-0511",
      "name": "Rostamani Exchange - Ajman",
      "onboardingStatus": "PENDING_WPS_REGISTRATION",
      "status": "SUSPENDED",
      "isDefault": false
    }
  ]
}
```

A user with no memberships returns `{ "organizations": null }` and the client
routes to the dashboard's onboarding state. Only `status === "ACTIVE"` rows are
selectable in the UI; every other status renders with a badge and stays
disabled. `isDefault` pre-selects an ACTIVE row.

## GET /v1/user/access

Returns the role-group metadata plus the hierarchical menu tree the user's
role is allowed to see **in this organisation** — a user may hold different
role-groups per organisation, so the response is scoped by both ids.

Query parameters:

| Name | Required | Notes |
| --- | --- | --- |
| `userId` | yes | The signed-in user's id |
| `organizationId` | yes | The selected organisation's id |

Status codes:

| Code | When |
| --- | --- |
| `200` | Success — role, landing path and menu tree |
| `400` | Missing/invalid `userId` or `organizationId` |
| `401` | Token missing/expired |
| `403` | User is not a member of the organisation, or membership is not ACTIVE |
| `404` | Organisation id unknown |
| `500` | Unexpected server error |

Mock response (`200`):

```json
{
  "role": {
    "id": "role_2b81f7",
    "name": "Payroll Manager",
    "code": "PAYROLL_MANAGER"
  },
  "landingPath": "/dashboard",
  "menus": [
    {
      "id": "dashboard",
      "label": "Dashboard",
      "path": "/dashboard",
      "icon": "layout-grid",
      "group": "",
      "order": 1,
      "isDashboard": true,
      "permissions": {
        "view": true
      },
      "children": []
    },
    {
      "id": "employees",
      "label": "Employee Management",
      "path": "/employees",
      "icon": "users-round",
      "group": "services",
      "order": 2,
      "isDashboard": false,
      "permissions": {
        "view": true,
        "create": true,
        "edit": true,
        "delete": false,
        "upload": true,
        "export": true
      },
      "children": [
        {
          "id": "employee-directory",
          "label": "Employee Directory",
          "path": "/employees",
          "icon": "users-round",
          "group": "services",
          "order": 1,
          "isDashboard": false,
          "permissions": {
            "view": true,
            "create": true,
            "edit": true,
            "delete": false,
            "upload": true,
            "export": true
          },
          "children": []
        },
        {
          "id": "employee-verifications",
          "label": "Wage Verifications",
          "path": "/employees/verifications",
          "icon": "file-check",
          "group": "services",
          "order": 2,
          "isDashboard": false,
          "permissions": {
            "view": true,
            "submit": true,
            "approve": false,
            "reject": true
          },
          "children": []
        }
      ]
    },
    {
      "id": "notifications",
      "label": "Notifications",
      "path": "/notifications",
      "icon": "bell",
      "group": "insights",
      "order": 3,
      "isDashboard": false,
      "permissions": {
        "view": true
      },
      "children": []
    },
    {
      "id": "notification-templates",
      "label": "Notification Templates",
      "path": "/settings/notification-templates",
      "icon": "file-cog",
      "group": "account",
      "order": 4,
      "isDashboard": false,
      "permissions": {
        "view": true,
        "create": true,
        "edit": true,
        "delete": false
      },
      "children": []
    },
    {
      "id": "audit-logs",
      "label": "Audit Logs",
      "path": "/admin/logs",
      "icon": "history",
      "group": "account",
      "order": 5,
      "isDashboard": false,
      "permissions": {
        "view": true,
        "export": true
      },
      "children": []
    },
    {
      "id": "payroll-runs",
      "label": "Payroll Release",
      "path": "/payroll/release",
      "icon": "wallet",
      "group": "treasury",
      "order": 6,
      "isDashboard": false,
      "permissions": {
        "view": false,
        "edit": true,
        "approve": true,
        "release": true
      },
      "children": []
    }
  ]
}
```

Rules:

- Every node carries a `permissions` object with granular boolean action
  flags. The standard keys are `view, create, edit, delete, upload, download,
  export, submit, approve, reject, approve_l2, release`; organisations may
  add custom keys — the client treats unknown keys generically and missing
  keys as denied.
- `view` is mandatory on every node and must be a boolean. `view: false`
  hides the menu from the sidebar and blocks navigation to its path, even
  when other flags are `true` (see the `payroll-runs` example above: a
  restricted approver can act on items inside the page from elsewhere, but
  cannot open the page itself).
- `menus` is an ordered tree, depth max 2 (section → item). `group` groups
  top-level items into labelled sidebar sections (`""` renders standalone).
- `icon` must be one of the client's known icon keys; unknown keys fall back
  to a default glyph.
- `landingPath` must be a path from the tree; the client lands there after
  selection/switch.
- Paths the client bundle does not know yet render a "coming soon" placeholder,
  so new menus can ship before their pages exist.
- The client enforces `permissions.view === true` for sidebar visibility and
  route access, and checks the individual action flags (via the client-side
  permission guard) before dispatching sensitive operations. The backend
  must re-validate every action server-side; client flags are UX only.

## GET /v1/dashboard/summary

All dashboard widget data for one organisation, scoped to the requesting user.

Query parameters:

| Name | Required | Notes |
| --- | --- | --- |
| `userId` | yes | The signed-in user's id |
| `organizationId` | yes | The selected organisation's id |

Status codes:

| Code | When |
| --- | --- |
| `200` | Success — full widget payload |
| `400` | Missing/invalid `userId` or `organizationId` |
| `401` | Token missing/expired |
| `403` | User is not a member of the organisation |
| `404` | Organisation id unknown |
| `503` | Data warehouse temporarily unavailable (client offers a retry) |

Mock response (`200`):

```json
{
  "employees": {
    "total": 428,
    "delta": 3.2,
    "trend": [402, 409, 411, 418, 421, 424, 428]
  },
  "wps": {
    "state": "compliant",
    "checked": "2026-12-18 09:12 GST"
  },
  "payroll": {
    "period": "Nov 2026",
    "state": "Processed successfully"
  },
  "services": ["operational", "operational", "operational", "degraded"],
  "trends": {
    "dates": ["01 Nov", "05 Nov", "10 Nov", "15 Nov", "20 Nov", "25 Nov", "30 Nov"],
    "compliance": [96.4, 97.1, 96.8, 97.6, 98.0, 98.2, 98.4],
    "payrolls": [71.0, 74.5, 76.2, 78.8, 80.1, 82.6, 84.0]
  },
  "activity": [
    {
      "at": "09:41",
      "text": "WPS salary file for Nov 2026 submitted to the bank",
      "tag": "WPS",
      "tone": "ok"
    },
    {
      "at": "08:15",
      "text": "12 employee records updated by Maya K.",
      "tag": "EMPLOYEES",
      "tone": "solid"
    },
    {
      "at": "Yesterday",
      "text": "SIF validation warnings resolved automatically",
      "tag": "SYSTEM",
      "tone": "info"
    }
  ],
  "pending": [
    {
      "title": "Approve December salary file",
      "due": "Due 24 Dec"
    },
    {
      "title": "2 employee MoHRE cards expiring",
      "due": "Due 30 Dec"
    }
  ]
}
```

Rules:

- `services` is an array of 4 statuses in the fixed order of the client's
  service tiles; `"operational"` or `"degraded"`.
- `activity.tone` is one of `"solid" | "ok" | "icon" | "info" | "warn"`.
- `trends.dates`, `trends.compliance` and `trends.payrolls` are equal-length
  series (last 30 days); the "Last 7 Days" view is derived client-side.
- When the user has no organisation (`organizations` was `null`), the client
  never calls this endpoint and shows the onboarding banner instead.
