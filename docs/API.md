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

| Header                   | Value                                                            |
| ------------------------ | ---------------------------------------------------------------- |
| `Authorization`          | `Bearer <access token>` from the login response                  |
| `X-User-Id`              | Signed-in user's id (the same value passed as a query parameter) |
| `X-Organisation-Id`      | Active organisation id (absent on `GET /v1/user/organizations`)  |
| `X-Encrypted`            | `true`                                                           |
| `X-Timestamp`            | Unix seconds (AES-GCM additional data / HKDF context)            |
| `X-Nonce`                | 12-byte AES-GCM nonce, 24 lowercase hex characters               |
| `X-Request-ID`           | Fresh UUID per attempt                                           |
| `X-Client-Ephemeral-Pub` | Base64 uncompressed P-256 public key                             |

Request and response bodies travel in the encrypted envelope described in
`docs/api-client-encryption.md` (`{ "data": "<base64 ciphertext>" }`); the
server must echo the request `X-Nonce` in the response.

## Endpoints

| Method | Path                     | Purpose                                                         |
| ------ | ------------------------ | --------------------------------------------------------------- |
| `POST` | `/auth/refresh`          | Exchange a valid refresh token for a new token pair             |
| `GET`  | `/v1/user/organizations` | Memberships for the org picker / header switcher                |
| `GET`  | `/v1/user/access`        | Role-group + hierarchical menu tree for the active organisation |
| `GET`  | `/v1/dashboard/summary`  | All dashboard widget data for the active organisation           |

## POST /auth/refresh

Exchanges a still-valid refresh token for a fresh token pair. The client calls
this in two situations: **reactively** after any API call returns `401`
(single-flight — one refresh, then every queued request replays with the new
token), and **proactively** every 30 s while the user is active and the access
token is within 2 minutes of expiring, so long active sessions never hit a
`401` mid-task. It is called before login exists (refresh tokens arrive with
the client bootstrap), so it is excluded from the bearer-token requirement —
but not from the encryption contract.

Request body (encrypted envelope, same contract as every endpoint above):

```json
{
  "data": "<base64 ciphertext of {\"refresh_token\": \"<token>\", \"client\": \"<client_id>\"}>"
}
```

Headers: the standard `X-Encrypted / X-Timestamp / X-Nonce / X-Request-ID /
X-Client-Ephemeral-Pub` set. No `Authorization` header is required.

Response (`200`, encrypted envelope):

| Field           | Type   | Notes                                                                                                                                                                                                             |
| --------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `access_token`  | string | New bearer token (required — a response without it fails the refresh)                                                                                                                                             |
| `refresh_token` | string | Replacement refresh token (required; the client rotates to this value)                                                                                                                                            |
| `expires_in`    | number | Seconds until `access_token` expires. Optional; when present the client caches the absolute expiry so the proactive refresh fires at the right time, and when absent it falls back to parsing the JWT `exp` claim |

The server must echo the request `X-Nonce` in the response headers, exactly as
on every other endpoint.

Status codes:

| Code  | When                                                                                                                                                                            |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `200` | Success — new token pair                                                                                                                                                        |
| `401` | Refresh token missing, invalid, expired or revoked. The client treats this as a hard authentication failure: the local session is cleared and the user is sent to sign in again |
| `500` | Unexpected server error                                                                                                                                                         |

Notes:

- Refresh is single-flight client-side: concurrent 401s share one in-flight
  refresh and the queued requests replay once with the new token.
- A `401` (or any non-zero HTTP status) on refresh triggers the client's
  authentication-failure path; the error is still reported to the bug-report
  pipeline unless the caller suppressed reporting.
- If the backend cannot return `expires_in`, keep the access-token lifetime
  at 15 minutes so the client's fallback (JWT `exp` parse with a 60 s safety
  buffer) stays accurate.

## GET /v1/user/organizations

Returns the organisation memberships for one user, in the exact schema of the
login response's `organizations` array. Called after sign-in (picker) and every
time the header switcher opens, so the list always reflects current statuses.

Query parameters:

| Name     | Required | Notes                   |
| -------- | -------- | ----------------------- |
| `userId` | yes      | The signed-in user's id |

Status codes:

| Code  | When                                                                                                 |
| ----- | ---------------------------------------------------------------------------------------------------- |
| `200` | Success — body always carries `organizations` (an array, or `null` when the user has no memberships) |
| `401` | Token missing/expired                                                                                |
| `403` | Authenticated but the `X-User-Id` does not match the token's subject                                 |
| `500` | Unexpected server error                                                                              |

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

| Name             | Required | Notes                          |
| ---------------- | -------- | ------------------------------ |
| `userId`         | yes      | The signed-in user's id        |
| `organizationId` | yes      | The selected organisation's id |

Status codes:

| Code  | When                                                                  |
| ----- | --------------------------------------------------------------------- |
| `200` | Success — role, landing path and menu tree                            |
| `400` | Missing/invalid `userId` or `organizationId`                          |
| `401` | Token missing/expired                                                 |
| `403` | User is not a member of the organisation, or membership is not ACTIVE |
| `404` | Organisation id unknown                                               |
| `500` | Unexpected server error                                               |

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

| Name             | Required | Notes                          |
| ---------------- | -------- | ------------------------------ |
| `userId`         | yes      | The signed-in user's id        |
| `organizationId` | yes      | The selected organisation's id |

Status codes:

| Code  | When                                                           |
| ----- | -------------------------------------------------------------- |
| `200` | Success — full widget payload                                  |
| `400` | Missing/invalid `userId` or `organizationId`                   |
| `401` | Token missing/expired                                          |
| `403` | User is not a member of the organisation                       |
| `404` | Organisation id unknown                                        |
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
    "dates": [
      "01 Nov",
      "05 Nov",
      "10 Nov",
      "15 Nov",
      "20 Nov",
      "25 Nov",
      "30 Nov"
    ],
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

## Zero-trust OTP login and device enrollment

The frontend uses the shared encrypted `apiClient` for these JSON APIs. It
adds the normal Bearer and `Content-Type: application/json` headers and
decrypts responses. Examples below show the decrypted body. Session identifiers
are 128-bit random values stored in `sessionStorage`; the same value is sent
as `X-Client-Session-Id` through the applicable flow.

`apiClient` uses the configured client access token returned by
`POST /v1/config/sync` before an account session exists. Device registration
overrides it with the short-lived `deviceEnrollmentToken`. The OTP endpoint
uses the in-memory `pre_auth_token`; after OTP success, the returned full
session token is installed by the existing session provider and stored through
the secure session store. The direct successful login response supplies that
full session token.

The device key is ECDSA P-256/SHA-256, generated with
`extractable: false` and the valid ECDSA usages `sign` and `verify`. ECDSA
does not support `encrypt` or `decrypt`; including those usages makes key
generation invalid. Its `CryptoKey` is structured-cloned directly into
IndexedDB under `device_key_<hex SHA-256(normalized email)>`; the record is
`{ deviceId, deviceKeyId, publicKeySpki, userId, privateKey, createdAt }`.
`deviceKeyId` is the Base64URL encoding of `SHA-256(SPKI DER bytes)`; it is
bound to this email namespace and public key, not shared between user records
on a shared browser. The frontend exports only the SPKI public key, Base64URL
encoded. Browser and network data are risk hints,
not authentication proof. The backend derives ASN from the peer IP; the
browser does not send an ASN or claim a location. WebGL and client-hint values
may be unavailable or spoofed and do not prove hardware identity. A
non-extractable browser key does not imply hardware-backed storage or protect
signing from same-origin script compromise.

### POST /v1/user/self/onboarding

The existing onboarding request includes `X-Client-Session-Id`. After HTTP
200/201 succeeds, the UI immediately and best-effort enrolls the current
device when both fields are present in the decrypted response:

```json
{
  "user_id": "<UUID>",
  "deviceEnrollmentToken": "<short-lived signed token>"
}
```

### POST /api/device/register

Called after onboarding success or after a `NEW_DEVICE_OTP` verification.
Authorization is `Bearer <deviceEnrollmentToken>`. The same flow's
`X-Client-Session-Id` is sent. HTTP 200 stores the returned device ID and
non-extractable private key in the email-namespaced IndexedDB record.

Request:

```json
{
  "public_key_spki": "<Base64URL SPKI public key>",
  "deviceKeyId": "<Base64URL SHA-256 thumbprint of SPKI DER>",
  "device_name": "Chrome on macOS",
  "signals": {
    "userAgent": "<navigator.userAgent>",
    "platform": "MacIntel",
    "userAgentData": {
      "brands": [{ "brand": "Chromium", "version": "..." }],
      "mobile": false,
      "platform": "macOS",
      "platformVersion": "...",
      "architecture": "arm",
      "model": ""
    },
    "timezone": "Asia/Dubai",
    "language": "en-US",
    "languages": ["en-US", "en"],
    "hardwareConcurrency": 8,
    "deviceMemory": 8,
    "maxTouchPoints": 0,
    "webglVendor": "<GPU vendor or null>",
    "webglRenderer": "<GPU renderer or null>",
    "screenResolution": "1920x1080",
    "colorDepth": 24,
    "pixelRatio": 2,
    "webdriver": false,
    "pdfViewerEnabled": true
  }
}
```

Unsupported or privacy-blocked properties are sent as `null`, `false`, an
empty string, or an empty array as appropriate. High-entropy hints and WebGL
inspection are best-effort and never block registration or login. The backend
must accept these optional signal fields; it should treat them as untrusted
context and avoid making a security decision from any single field.

Success (`200`):

```json
{ "device_id": "uuid-string" }
```

The backend must accept `deviceKeyId` alongside `public_key_spki` and bind
the thumbprint to the account identified by `deviceEnrollmentToken`.

### POST /api/auth/challenge

Called when the user submits login credentials. The email is trimmed and
lowercased, hashed with SHA-256, and sent with the current account's
`deviceKeyId` as payload:

```json
{
  "sha256_email": "<hex SHA-256 of normalized email>",
  "deviceKeyId": "<Base64URL SPKI thumbprint-or-null>"
}
```
The login flow's client session ID is also sent as
`X-Client-Session-Id`. Challenge, browser crypto, IndexedDB, and signal
collection failures are isolated; the UI still submits password login with
`device_id`, `signature`, and `nonce` set to `null` when a proof could not be
created. The backend must accept this password-only fallback for device
collection to remain non-blocking.

Success (`200`):

```json
{ "nonce": "<single-use Base64URL nonce>" }
```

### POST /v1/user/auth

The frontend signs
`<nonce>:<sha256_email>:<timestamp>` with the stored non-extractable key.
Timestamp is Unix epoch milliseconds as a decimal string. Web Crypto ECDSA
signatures are sent Base64URL encoded. If no key is present, `device_id` and
`signature` are null. If the challenge could not be obtained, `nonce` is also
null. `deviceKeyId` is read from the same email-namespaced IndexedDB record
and is sent unchanged to both the challenge and login request. The request
retains the email/password/captcha fields and adds device proof and signals.

Request:

```json
{
  "email": "user@example.com",
  "password": "<password>",
  "captcha_token": "<captcha token>",
  "device_id": "<server device UUID or null>",
  "deviceKeyId": "<Base64URL SPKI thumbprint-or-null>",
  "signature": "<Base64URL ECDSA signature-or-null>",
  "nonce": "<challenge nonce-or-null>",
  "timestamp": "<Unix milliseconds>",
  "signals": {
    "userAgent": "<navigator.userAgent>",
    "platform": "MacIntel",
    "userAgentData": {
      "brands": [{ "brand": "Chromium", "version": "..." }],
      "mobile": false,
      "platform": "macOS",
      "platformVersion": "...",
      "architecture": "arm",
      "model": ""
    },
    "timezone": "Asia/Dubai",
    "language": "en-US",
    "languages": ["en-US", "en"],
    "hardwareConcurrency": 8,
    "deviceMemory": 8,
    "maxTouchPoints": 0,
    "webglVendor": "<GPU vendor or null>",
    "webglRenderer": "<GPU renderer or null>",
    "screenResolution": "1920x1080",
    "colorDepth": 24,
    "pixelRatio": 2,
    "webdriver": false,
    "pdfViewerEnabled": true
  }
}
```

Trusted login (`200`) uses the existing login response shape:

```json
{
  "user": { "id": "<UUID>", "email": "user@example.com" },
  "organizations": [],
  "token": { "tokenType": "Bearer", "accessToken": "<token>", "expiresIn": 900 }
}
```

OTP step-up (`202`) keeps `pre_auth_token` in memory only and retains the
pending user/organisations for session completion:

```json
{
  "pre_auth_token": "<restricted short-lived token>",
  "enrollment_reason": "NEW_DEVICE_OTP",
  "user": { "id": "<UUID>", "email": "user@example.com" },
  "organizations": []
}
```

`enrollment_reason` is `NEW_DEVICE_OTP` or `GEO_STEP_UP`.

### POST /api/auth/verify-otp

The OTP request uses `Authorization: Bearer <pre_auth_token>` and the same
`X-Client-Session-Id` as login. Success returns the full-access session token
and user/device-enrollment identity fields:

```json
{
  "otp_code": "123456"
}
```

Success (`200`):

```json
{
  "token": {
    "tokenType": "Bearer",
    "accessToken": "<token>",
    "expiresIn": 900
  },
  "user_id": "<UUID>",
  "deviceEnrollmentToken": "<short-lived signed token>"
}
```

For `NEW_DEVICE_OTP`, the UI best-effort calls `/api/device/register` and
stores the new key. For `GEO_STEP_UP`, it does not generate or overwrite a
key. Both cases install the full-access token and continue through the
existing organisation selection and dashboard routing.

### GET /api/devices and DELETE /api/devices/{device_id}

Both use the current full-access bearer token. List response:

```json
{
  "devices": [
    {
      "device_id": "uuid-string",
      "device_name": "Chrome on macOS",
      "ip_address": "203.0.113.10",
      "last_active_at": "2026-12-24T08:00:00Z"
    }
  ]
}
```

DELETE succeeds with `204 No Content`. The fixed **Trusted Devices** screen
shows name, IP, and last active time. Revoking the device whose ID matches the
current email-namespaced IndexedDB record deletes that local record and signs
the user out.
