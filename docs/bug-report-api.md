# Bug report API contract

Set `VITE_BUG_REPORT_URL` to the endpoint that accepts bug reports. When it is
set, manual and automatic reports are sent through `apiClient`, including its
TLS checks and ECDH/AES response and request encryption. If it is unset, the
client uses the in-memory mock transport and does not send reports to a server.

The examples below show the **decrypted application payload**. On the wire, the
API client sends the JSON payload encrypted inside its `{ "data": "..." }`
envelope and decrypts the server response before returning it to the reporting
service. Include credentials and tenant authorization as required by the API;
the client adds `X-Tenant-Id` when one is available.

This document is the **single source of truth** for the bug-report contract
across three layers:

1. the reporting client (`src/shared/bugReportTypes.ts` + `src/services/bugReportService.ts`),
2. the admin monitoring/management UI (`src/admin/*`, typed by `src/types/bugtypes.ts`),
3. the backend API and PostgreSQL schema specified below.

When changing a field, update all three layers plus this file in the same change.

## Canonical vocabularies

| Vocabulary | Values | Set by |
|---|---|---|
| `ReportStatus` (lifecycle) | `new` → `investigating` → `ticket_created` → `resolved` | backend on creation (`new`); admins afterwards |
| `Severity` | `low`, `medium`, `high`, `critical` | reporter (client), admins may re-triage |
| `Priority` (help-desk ticket) | `low`, `medium`, `high`, `critical` | admin at ticket creation, seeded from report severity |

Rules:

- `ticket_created` is set **only** by the backend when a help-desk ticket is
  created; the PATCH endpoint rejects it.
- The submission response echoes `status: "new"` — never a free-form
  `received` string.
- `severity` is required on every submission. Manual reports send `medium` by
  default; automatic reports derive it from the triggering HTTP status
  (`>=500 → critical`, `>=400 → high`, otherwise `medium`).
- `context.submittedAt` (client clock) and the server's `receivedAt` are
  separate stamps; both are stored.

## 1. Submission endpoint

`POST {VITE_BUG_REPORT_URL}` — canonical path `POST /bug-reports`.

### 1.1 Request payload (create)

Manual and automatic reports share one schema, `BugReportSubmission`:

```json
{
  "severity": "critical",
  "message": "Automatic report: TypeError: Cannot read properties of undefined",
  "screenshots": {
    "uploaded": null,
    "application": {
      "fileName": "application-screenshot.png",
      "mimeType": "image/png",
      "base64": "iVBORw0KGgo..."
    }
  },
  "context": {
    "reportId": "report-a71d1b8e-32d5-49e9-8b0b-74755aad5f8f",
    "reportType": "automatic",
    "appVersion": "m8r3x2kq",
    "environment": "production",
    "page": "/payroll/runs",
    "userId": "user-123",
    "userName": "Example User",
    "userEmail": "user@example.com",
    "tenantId": "tenant-123",
    "tenantName": "Example LLC",
    "clientId": "client-123",
    "url": "https://app.example.com/payroll/runs",
    "userAgent": "Mozilla/5.0 ...",
    "submittedAt": "2026-12-17T08:00:00.000Z",
    "error": "window.error: TypeError: Cannot read properties of undefined",
    "exception": {
      "name": "TypeError",
      "stack": "TypeError: Cannot read properties of undefined\n    at ...",
      "source": "window.error"
    },
    "client": {
      "platform": "MacIntel",
      "language": "en-US",
      "timezone": "Asia/Dubai",
      "viewport": "1440x900",
      "screen": "1728x1117",
      "browser": "Mozilla/5.0 ..."
    },
    "diagnostics": {
      "environment": "production",
      "secureContext": true,
      "online": true,
      "cookiesEnabled": true,
      "visibilityState": "visible",
      "devicePixelRatio": 2,
      "hardwareConcurrency": 8,
      "deviceMemoryGb": 8,
      "connection": {
        "effectiveType": "4g",
        "rttMs": 50,
        "downlinkMbps": 10,
        "saveData": false
      },
      "navigation": {
        "type": "navigate",
        "redirectCount": 0,
        "transferSize": 35000,
        "domInteractiveMs": 620,
        "domContentLoadedMs": 710,
        "loadEventMs": 920
      },
      "serviceWorkerControlled": false,
      "indexedDbAvailable": true,
      "cryptoSubtleAvailable": true
    }
  },
  "apiTrace": [
    {
      "id": "auto-55cb092a-77e9-4c72-b721-bd08b80a52f9",
      "at": "2026-12-17T08:00:00.012Z",
      "durationMs": 384,
      "failed": true,
      "correlationId": "server-request-76ac",
      "request": {
        "method": "POST",
        "url": "/v1/payroll/runs",
        "headers": {
          "Content-Type": "application/json",
          "Authorization": "***REDACTED***"
        },
        "body": { "month": "2026-12", "companyId": "company-123" }
      },
      "response": {
        "status": 409,
        "statusText": "Conflict",
        "headers": {
          "content-type": "application/json",
          "x-request-id": "server-request-76ac"
        },
        "body": {
          "code": "PAYROLL_RUN_CONFLICT",
          "message": "A run for this period is already being processed."
        }
      }
    }
  ]
}
```

Field rules:

- `severity` — required enum `low|medium|high|critical`.
- `message` — required, ≤ 2000 chars (client caps manual reports at 500).
- `screenshots` — `uploaded` (user attachment or `null`) and `application`
  (page capture or `null`). Each asset is `{fileName, mimeType, base64}`;
  base64 has no `data:` prefix.
- `context` — required string fields `reportId`, `reportType`
  (`manual|automatic`), `appVersion`, `environment`, `page`, `userId`,
  `userName`, `tenantId`, `tenantName`, `clientId`, `url`, `userAgent`,
  `submittedAt` (ISO 8601); optional `userEmail`, `error`, `exception`; nested
  required `client`; optional `diagnostics`.
- `apiTrace` — array of `{id, at, durationMs, failed?, correlationId?,
  request: {method, url, headers?, body?}, response: {status, statusText?,
  headers?, body?}}`. Manual reports attach the newest five calls; automatic
  reports attach only the failed exchange, or `[]`.

Differences between the report types:

- **Automatic report:** `message` and `context.error` contain the exception
  summary; `context.exception` may contain its name, stack, and source. The
  screenshot is captured best-effort. `apiTrace` contains only the failed API
  exchange that triggered the report, or an empty array for a non-API exception.
- **Manual report:** `message` is the user's description.
  `screenshots.uploaded` contains an optional user-selected image and
  `screenshots.application` is the best-effort page capture. `apiTrace`
  contains the newest five recorded API calls by default.

`reportId` is generated by the client and is useful for matching client logs
with the received report. `appVersion` uses `VITE_APP_VERSION` when configured,
otherwise the build's asset version when available. For HTTP exceptions,
`context.exception` may also include the HTTP `status`, an application `code`,
and a short `cause` summary. The stack is truncated to 6000 chars.

Screenshots are raw base64 image bytes without a `data:image/...;base64,`
prefix. Application captures hide elements marked `data-private` and password
controls. Capture failure does not block a report.

### 1.2 Data handling

Before storage or transmission, request and response trace fields are redacted
and size-limited. Passwords, tokens, authorization headers, cookies, OTPs,
CAPTCHA values, session credentials, payment values, and government identifiers
are masked. URLs have sensitive query parameter values masked. Screenshots can
still contain visible personal information; mark sensitive UI regions with
`data-private` so they are hidden in the captured image. The backend should
redact again and enforce size limits.

Automatic reports are submitted silently for uncaught browser exceptions,
unhandled promise rejections, raw fetch failures, and non-2xx API responses.
Failure of the report endpoint is deliberately excluded from automatic
reporting to prevent a loop. The original API error is never replaced by a
reporting failure.

### 1.3 Response (receipt)

`201 Created`. `status` is always `new` at submission time; `receivedAt` is the
server clock (distinct from the client's `context.submittedAt`).

```json
{
  "id": "01934a5e-8c1b-7cc2-9f4e-3d9b1a2c4d5f",
  "status": "new",
  "receivedAt": "2026-12-17T08:00:01.000Z"
}
```

The client accepts the receipt at the top level or under `data` (encrypted
envelope unwrap). Error responses use the shared envelope:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "..." } }
```

## 2. Admin endpoints

All admin endpoints require an authenticated admin (RBAC role `admin` or
`superadmin`); anonymous or non-admin callers get `401`/`403`. Every admin read
and write is audit-logged server-side.

### 2.1 GET /bug-reports (paginated list with filters)

Returns summary rows only — never screenshots or full trace bodies.

| Param | Type | Notes |
|---|---|---|
| `q` | string ≤ 200 | full-text over message, reporter name/email, tenant name, page, report id, error |
| `tenantId` | UUID | filter by organisation |
| `status` | enum | `new`, `investigating`, `ticket_created`, `resolved` |
| `severity` | enum | `low`, `medium`, `high`, `critical` |
| `range` | enum | `24h`, `7d`, `30d`, `all` → window on `received_at` |
| `failedOnly` | bool | only reports with ≥ 1 failed API call |
| `page` | int ≥ 1 | 1-based |
| `pageSize` | int 1–100 | default 25 |

Response `200`:

```json
{
  "items": [
    {
      "id": "01934a5e-8c1b-7cc2-9f4e-3d9b1a2c4d5f",
      "receivedAt": "2026-12-17T08:00:01.000Z",
      "status": "new",
      "severity": "critical",
      "message": "Automatic report: TypeError ...",
      "tenantId": "tenant-123",
      "tenantName": "Example LLC",
      "userName": "Example User",
      "reporter": "Example User",
      "reporterEmail": "user@example.com",
      "page": "/payroll/runs",
      "errorLabel": "500 - Internal Server Error",
      "hasUploaded": false,
      "hasApplicationShot": true,
      "apiCalls": 1,
      "failedCalls": 1,
      "occurrences": 1,
      "assignee": null,
      "ticket": null
    }
  ],
  "total": 1,
  "counts": {
    "all": 1,
    "new": 1,
    "investigating": 0,
    "ticket_created": 0,
    "resolved": 0
  },
  "tenants": [{ "id": "tenant-123", "name": "Example LLC" }]
}
```

`counts` is computed **after** `q`/`tenantId`/`range`/`failedOnly` filters but
**before** the `status`/`severity` filters, so the status tabs always show how
many reports each state holds for the current filter set. `tenants` lists every
organisation present in the current filter set (for the org dropdown).

`occurrences` counts submissions sharing this row's error fingerprint
(canonical records produced by 2.5 carry the merged total; rows never merged
report `1`). The admin inbox shows an `×N` badge when it is above 1.

### 2.2 GET /bug-reports/{id} (view)

Full record including screenshots (base64), the complete `apiTrace`, full
`context` (diagnostics, exception), `ticket`, `assignee`, `resolutionNotes`.
`404` when the id is unknown.

```json
{
  "id": "01934a5e-8c1b-7cc2-9f4e-3d9b1a2c4d5f",
  "receivedAt": "2026-12-17T08:00:01.000Z",
  "status": "new",
  "severity": "critical",
  "message": "Automatic report: TypeError ...",
  "screenshots": {
    "uploaded": null,
    "application": {
      "fileName": "application-screenshot.png",
      "mimeType": "image/png",
      "base64": "iVBORw0KGgo..."
    }
  },
  "context": { "…same shape as the submission context object": "…" },
  "apiTrace": [{ "…same shape as the submission apiTrace entries": "…" }],
  "assignee": null,
  "resolutionNotes": null,
  "ticket": null
}
```

`ticket`, when set, has the shape documented in 2.4.

### 2.3 PATCH /bug-reports/{id} (status / severity / assignee / resolution notes)

Partial update; the body may contain any combination of:

```json
{ "status": "investigating" }
```

```json
{ "severity": "high" }
```

```json
{ "assignee": "ops-user-uuid-or-name" }
```

```json
{ "assignee": null, "resolutionNotes": "" }
```

Validation rules:

- Unknown fields are rejected with `422 VALIDATION_ERROR`.
- `status` must be one of `new`, `investigating`, `resolved`;
  `ticket_created` is rejected with `422`.
- `severity` must be one of the four enum values.
- `assignee` accepts a user reference or `null` to unassign.
- Setting `status: "resolved"` requires non-empty `resolutionNotes` — either
  sent in the same patch or already stored — otherwise `422`.

Response `200` — the full updated record (same shape as the GET detail
response). `updated_at` is refreshed; `resolved_at` is stamped when the status
first becomes `resolved`.

### 2.4 POST /bug-reports/{id}/ticket (create help-desk ticket)

Creates the help-desk ticket through the backend (help-desk credentials stay
server-side). **Idempotent per report**: repeat calls with the same
`Idempotency-Key: ticket-{reportId}` header return the existing ticket instead
of creating a duplicate.

Request:

```json
{
  "title": "[Example LLC] Payroll upload rejected",
  "description": "Bug report 01934a5e-...\nReporter: Example User <user@example.com>",
  "priority": "high",
  "includeScreenshots": true,
  "includeApiTrace": true
}
```

Response `201`:

```json
{
  "id": "HD-2088",
  "url": "https://helpdesk.example.com/tickets/HD-2088",
  "priority": "high",
  "createdAt": "2026-12-17T09:12:00.000Z",
  "createdBy": "admin-user-uuid"
}
```

On success the report's `status` becomes `ticket_created` and its `ticket`
field is populated with this object.

### 2.5 POST /v1/admin/bug-reports/purge-duplicates (deduplication purge)

Admin-only maintenance operation. Consolidates every duplicate report inside
the given `received_at` window that shares an **error fingerprint** into one
canonical record per fingerprint and deletes the redundant rows. The canonical
record keeps the earliest `received_at`, the latest metadata (status,
severity, assignee, notes, ticket) and the merged occurrence count.

Requires the admin RBAC menu to carry the `purge` action flag; callers without
it get `403`. Every call is audit-logged.

Request (both fields required, ISO 8601, `fromDate <= toDate`):

```json
{
  "fromDate": "2026-12-10T00:00:00.000Z",
  "toDate": "2026-12-17T23:59:59.999Z"
}
```

Validation:

- Missing or malformed dates → `422 VALIDATION_ERROR`.
- `fromDate > toDate` → `422 VALIDATION_ERROR`.
- Windows wider than 92 days are rejected with `422` (split large backlogs).

Response `200`:

```json
{
  "purged": 14,
  "consolidated": 3
}
```

`purged` = duplicate rows removed; `consolidated` = canonical records that
absorbed them. The operation is idempotent: running it twice over the same
window returns `{ "purged": 0, "consolidated": 0 }` the second time.

## 3. PostgreSQL schema

UUID primary keys, JSONB for metadata/stack/device payloads, CITEXT for
case-insensitive search columns, CHECK constraints on status/severity/priority,
TIMESTAMPTZ audit stamps, and foreign keys to `users`.

```sql
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pgcrypto;  -- gen_random_uuid()

CREATE TABLE users (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email       citext UNIQUE NOT NULL,
    display_name text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE tenants (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name       text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE bug_reports (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    -- lifecycle (admin-managed; 'ticket_created' is set by the backend only)
    status            text NOT NULL DEFAULT 'new'
                      CHECK (status IN ('new', 'investigating', 'ticket_created', 'resolved')),
    severity          text NOT NULL DEFAULT 'medium'
                      CHECK (severity IN ('low', 'medium', 'high', 'critical')),
    assignee_id       uuid REFERENCES users(id) ON DELETE SET NULL,
    resolution_notes  text,

    -- submission payload (mirrors BugReportSubmission)
    message           text NOT NULL,
    screenshots       jsonb  NOT NULL
                      DEFAULT '{"uploaded": null, "application": null}'::jsonb,
    context           jsonb  NOT NULL,
    api_trace         jsonb  NOT NULL DEFAULT '[]'::jsonb,

    -- denormalised columns kept in sync with `context` on insert
    tenant_id         uuid REFERENCES tenants(id) ON DELETE SET NULL,
    user_id           uuid REFERENCES users(id) ON DELETE SET NULL,
    client_id         text,
    reporter_name     citext,
    reporter_email    citext,
    page              text,
    error_label       text,
    report_type       text NOT NULL DEFAULT 'manual'
                      CHECK (report_type IN ('manual', 'automatic')),

    -- help-desk linkage
    ticket_id         text,
    ticket_url        text,
    ticket_priority   text
                      CHECK (ticket_priority IN ('low', 'medium', 'high', 'critical')),
    ticket_created_at timestamptz,
    ticket_created_by uuid REFERENCES users(id) ON DELETE SET NULL,

    -- audit stamps
    submitted_at      timestamptz NOT NULL,          -- from context.submittedAt (client clock)
    received_at       timestamptz NOT NULL DEFAULT now(),  -- server clock
    updated_at        timestamptz NOT NULL DEFAULT now(),
    resolved_at       timestamptz,

    -- integrity: a ticket implies the lifecycle state
    CONSTRAINT ticket_state_consistent CHECK (
        (ticket_id IS NULL) = (status <> 'ticket_created')
    )
);

CREATE TABLE audit_log (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     uuid REFERENCES users(id) ON DELETE SET NULL,
    action      text NOT NULL,        -- e.g. 'bug_report.view', 'bug_report.update'
    resource    text NOT NULL,        -- e.g. 'bug_report'
    resource_id text NOT NULL,        -- report id as text
    at          timestamptz NOT NULL DEFAULT now()
);
```

### Recommended indexes

```sql
-- filter columns used by the status tabs / severity / period filters
CREATE INDEX idx_bug_reports_status      ON bug_reports (status);
CREATE INDEX idx_bug_reports_severity    ON bug_reports (severity);
CREATE INDEX idx_bug_reports_received_at ON bug_reports (received_at DESC);

-- per-tenant and per-user monitoring queries
CREATE INDEX idx_bug_reports_tenant ON bug_reports (tenant_id, received_at DESC);
CREATE INDEX idx_bug_reports_user   ON bug_reports (user_id, received_at DESC);

-- 'failedOnly' filter: reports whose api_trace contains at least one failed call
CREATE INDEX idx_bug_reports_failed_calls ON bug_reports USING gin (api_trace jsonb_path_ops)
    WHERE api_trace @? '$[*] ? (@.failed == true)';

-- 'q' search across the columns the admin panel searches
CREATE INDEX idx_bug_reports_search ON bug_reports USING gin (
    to_tsvector('simple',
        coalesce(message, '') || ' ' ||
        coalesce(reporter_name::text, '') || ' ' ||
        coalesce(reporter_email::text, '') || ' ' ||
        coalesce(page, '') || ' ' ||
        coalesce(error_label, ''))
);

-- assignee workload view
CREATE INDEX idx_bug_reports_assignee ON bug_reports (assignee_id)
    WHERE assignee_id IS NOT NULL;
```

## 4. FastAPI implementation

Production-grade reference implementation of the four endpoints using
`asyncpg`, Pydantic v2 validation, structured error handling, and RBAC for the
admin endpoints. Requires: `fastapi`, `uvicorn`, `asyncpg`, `pydantic`,
`pyjwt` (or your session validation of choice).

```python
# app.py
from __future__ import annotations

import json
import os
import uuid
from datetime import datetime, timedelta
from enum import Enum
from typing import Annotated, Any, Literal

import asyncpg
import jwt
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, field_validator

DATABASE_URL = os.environ["DATABASE_URL"]
JWT_SECRET = os.environ["JWT_SECRET"]

app = FastAPI(title="Bug report service")


# --------------------------------------------------------------------------
# Lifecycle / connection pool
# --------------------------------------------------------------------------
@app.on_event("startup")
async def startup() -> None:
    app.state.pool = await asyncpg.create_pool(DATABASE_URL, min_size=2, max_size=10)


@app.on_event("shutdown")
async def shutdown() -> None:
    await app.state.pool.close()


def db_pool(request: Request) -> asyncpg.Pool:
    return request.app.state.pool


PoolDep = Annotated[asyncpg.Pool, Depends(db_pool)]


# --------------------------------------------------------------------------
# Errors: every response, success or failure, uses a stable JSON envelope
# --------------------------------------------------------------------------
class ApiError(Exception):
    def __init__(self, code: str, message: str, http_status: int = 400):
        self.code, self.message, self.http_status = code, message, http_status


def error_body(code: str, message: str) -> dict:
    return {"error": {"code": code, "message": message}}


@app.exception_handler(ApiError)
async def api_error_handler(_: Request, exc: ApiError) -> JSONResponse:
    return JSONResponse(status_code=exc.http_status,
                        content=error_body(exc.code, exc.message))


@app.exception_handler(RequestValidationError)
async def validation_handler(_: Request, exc: RequestValidationError) -> JSONResponse:
    return JSONResponse(status_code=422,
                        content=error_body("VALIDATION_ERROR", json.dumps(
                            exc.errors()[:5], default=str)))


@app.exception_handler(Exception)
async def unhandled_handler(_: Request, exc: Exception) -> JSONResponse:
    return JSONResponse(status_code=500,
                        content=error_body("INTERNAL_ERROR", "Internal server error"))


# --------------------------------------------------------------------------
# Auth / RBAC
# --------------------------------------------------------------------------
class Principal(BaseModel):
    user_id: uuid.UUID
    role: str


def current_principal(
    authorization: Annotated[str | None, Header()] = None,
) -> Principal:
    if not authorization or not authorization.startswith("Bearer "):
        raise ApiError("UNAUTHENTICATED", "Missing bearer token", 401)
    try:
        claims = jwt.decode(authorization[7:], JWT_SECRET, algorithms=["HS256"])
        return Principal(user_id=uuid.UUID(claims["sub"]), role=claims["role"])
    except (jwt.PyJWTError, KeyError, ValueError) as exc:
        raise ApiError("UNAUTHENTICATED", "Invalid or expired token", 401) from exc


PrincipalDep = Annotated[Principal, Depends(current_principal)]


def require_admin(principal: Principal) -> None:
    if principal.role not in {"admin", "superadmin"}:
        raise ApiError("FORBIDDEN", "Admin role required", 403)


# --------------------------------------------------------------------------
# Vocabularies
# --------------------------------------------------------------------------
class ReportStatus(str, Enum):
    new = "new"
    investigating = "investigating"
    ticket_created = "ticket_created"
    resolved = "resolved"


class Severity(str, Enum):
    low = "low"
    medium = "medium"
    high = "high"
    critical = "critical"


class Priority(str, Enum):
    low = "low"
    medium = "medium"
    high = "high"
    critical = "critical"


ADMIN_SETTABLE_STATUS = frozenset({"new", "investigating", "resolved"})
RANGE_INTERVALS = {"24h": timedelta(hours=24),
                   "7d": timedelta(days=7),
                   "30d": timedelta(days=30)}


# --------------------------------------------------------------------------
# Pydantic models (mirror src/shared/bugReportTypes.ts)
# --------------------------------------------------------------------------
class ScreenshotAsset(BaseModel):
    fileName: str = Field(min_length=1, max_length=255)
    mimeType: str
    base64: str = Field(min_length=1, max_length=8_000_000)

    @field_validator("mimeType")
    @classmethod
    def image_only(cls, v: str) -> str:
        if v not in {"image/png", "image/jpeg"}:
            raise ValueError("Only image/png and image/jpeg are supported")
        return v


class Screenshots(BaseModel):
    uploaded: ScreenshotAsset | None = None
    application: ScreenshotAsset | None = None


class ClientInfo(BaseModel):
    platform: str = Field(max_length=100)
    language: str = Field(max_length=35)
    timezone: str = Field(max_length=64)
    viewport: str = Field(max_length=20)
    screen: str = Field(max_length=20)
    browser: str = Field(max_length=500)


class ExceptionDetails(BaseModel):
    name: str = Field(max_length=100)
    stack: str | None = Field(default=None, max_length=6000)
    source: str | None = Field(default=None, max_length=200)
    status: int | None = None
    code: str | None = Field(default=None, max_length=100)
    cause: dict[str, Any] | None = None


class ReportContext(BaseModel):
    reportId: str = Field(max_length=64)
    reportType: Literal["manual", "automatic"]
    appVersion: str = Field(max_length=64)
    environment: str = Field(max_length=32)
    page: str = Field(max_length=512)
    userId: str = Field(max_length=64)
    userName: str = Field(max_length=200)
    userEmail: str | None = Field(default=None, max_length=320)
    tenantId: str = Field(max_length=64)
    tenantName: str = Field(max_length=200)
    clientId: str = Field(max_length=64)
    url: str = Field(max_length=2048)
    userAgent: str = Field(max_length=500)
    submittedAt: datetime
    error: str | None = Field(default=None, max_length=5000)
    exception: ExceptionDetails | None = None
    client: ClientInfo
    diagnostics: dict[str, Any] | None = None


class ApiCall(BaseModel):
    id: str = Field(max_length=64)
    at: datetime
    durationMs: int = Field(ge=0)
    failed: bool | None = None
    correlationId: str | None = Field(default=None, max_length=128)
    request: dict[str, Any]      # {method, url, headers?, body?}
    response: dict[str, Any]     # {status, statusText?, headers?, body?}


class BugReportSubmission(BaseModel):
    severity: Severity = Severity.medium
    message: str = Field(min_length=1, max_length=2000)
    screenshots: Screenshots
    context: ReportContext
    apiTrace: list[ApiCall] = Field(default_factory=list, max_length=50)


class ReportPatch(BaseModel):
    status: Literal["new", "investigating", "resolved"] | None = None
    severity: Severity | None = None
    assignee: uuid.UUID | None = None
    assignee_clear: bool = False
    resolution_notes: str | None = Field(default=None, max_length=4000)


class TicketInput(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(min_length=1, max_length=10_000)
    priority: Priority
    includeScreenshots: bool = False
    includeApiTrace: bool = False


# --------------------------------------------------------------------------
# Submission: POST /bug-reports
# --------------------------------------------------------------------------
INSERT_SQL = """
INSERT INTO bug_reports (
    id, status, severity, message, screenshots, context, api_trace,
    tenant_id, user_id, client_id, reporter_name, reporter_email,
    page, error_label, report_type, submitted_at, received_at, updated_at
) VALUES (
    $1, 'new', $2, $3, $4, $5, $6,
    $7, $8, $9, $10, $11,
    $12, $13, $14, $15, now(), now()
)
RETURNING id, status, received_at;
"""


def _maybe_uuid(value: str) -> uuid.UUID | None:
    try:
        return uuid.UUID(value)
    except (ValueError, AttributeError, TypeError):
        return None


@app.post("/bug-reports", status_code=201)
async def submit_bug_report(
    submission: BugReportSubmission, db: PoolDep
) -> JSONResponse:
    c = submission.context
    try:
        row = await db.fetchrow(
            INSERT_SQL,
            uuid.uuid4(),
            submission.severity.value,
            submission.message,
            json.dumps(submission.screenshots.model_dump(exclude_none=True)),
            json.dumps(c.model_dump(mode="json", exclude_none=True)),
            json.dumps([a.model_dump(mode="json", exclude_none=True)
                        for a in submission.apiTrace]),
            _maybe_uuid(c.tenantId),
            _maybe_uuid(c.userId),
            c.clientId,
            c.userName,
            c.userEmail,
            c.page,
            c.error,
            c.reportType,
            c.submittedAt,
        )
    except asyncpg.PostgresError as exc:
        raise ApiError("DB_ERROR", "Could not store the report", 503) from exc

    return JSONResponse(status_code=201, content={
        "id": str(row["id"]),
        "status": row["status"],
        "receivedAt": row["received_at"].isoformat(),
    })


# --------------------------------------------------------------------------
# Admin: GET /bug-reports (paginated list with filters)
# --------------------------------------------------------------------------
LIST_SQL = """
SELECT id, status, severity, received_at, message,
       tenant_id, tenant_name, reporter_name, reporter_email, page,
       error_label,
       (screenshots->>'uploaded') IS NOT NULL     AS has_uploaded,
       (screenshots->>'application') IS NOT NULL  AS has_application,
       jsonb_array_length(api_trace)              AS api_calls,
       (SELECT count(*) FROM jsonb_array_elements(api_trace) el
         WHERE (el->>'failed')::boolean)          AS failed_calls,
       assignee_id, ticket_id, ticket_url, ticket_priority,
       ticket_created_at, ticket_created_by,
       count(*) OVER ()                           AS total
FROM bug_reports
WHERE ({conditions})
ORDER BY received_at DESC
LIMIT $limit OFFSET $offset;
"""

COUNTS_SQL = """
SELECT status, count(*) FROM bug_reports
WHERE ({conditions})
GROUP BY status;
"""

TENANTS_SQL = """
SELECT DISTINCT tenant_id, tenant_name FROM bug_reports
WHERE tenant_id IS NOT NULL AND ({conditions})
ORDER BY tenant_name;
"""


def _list_conditions(
    q: str | None,
    tenant_id: uuid.UUID | None,
    severity: Severity | None,
    since: datetime | None,
    failed_only: bool,
) -> tuple[str, list[Any]]:
    """Builds the WHERE clause shared by the page, the counts, and the tenant list."""
    clauses, params = ["TRUE"], []
    if q:
        n = len(params) + 1
        params.append(f"%{q}%")
        clauses.append(
            "(message ILIKE $%d OR reporter_name ILIKE $%d OR reporter_email ILIKE $%d"
            " OR page ILIKE $%d OR error_label ILIKE $%d OR id::text ILIKE $%d)"
            % (n, n, n, n, n, n)
        )
    if tenant_id:
        params.append(tenant_id)
        clauses.append(f"tenant_id = ${len(params)}")
    if severity:
        params.append(severity.value)
        clauses.append(f"severity = ${len(params)}")
    if since:
        params.append(since)
        clauses.append(f"received_at >= ${len(params)}")
    if failed_only:
        clauses.append("api_trace @? '$[*] ? (@.failed == true)'")
    return " AND ".join(clauses), params


@app.get("/bug-reports")
async def list_bug_reports(
    db: PoolDep,
    principal: PrincipalDep,
    q: Annotated[str | None, Query(max_length=200)] = None,
    tenantId: uuid.UUID | None = None,
    status: ReportStatus | None = None,
    severity: Severity | None = None,
    range: Literal["24h", "7d", "30d", "all"] = "all",
    failedOnly: bool = False,
    page: Annotated[int, Query(ge=1)] = 1,
    pageSize: Annotated[int, Query(ge=1, le=100)] = 25,
) -> dict:
    require_admin(principal)
    since = (datetime.now().astimezone() - RANGE_INTERVALS[range]
             ) if range != "all" else None
    where, params = _list_conditions(q, tenantId, severity, since, failedOnly)

    # status tab counts ignore the status filter but respect every other one
    count_where, count_params = _list_conditions(
        q, tenantId, severity, since, failedOnly)
    count_rows = await db.fetch(
        COUNTS_SQL.format(conditions=count_where), *count_params)
    counts: dict[str, int] = {s.value: 0 for s in ReportStatus}
    counts["all"] = sum(r["count"] for r in count_rows)
    for r in count_rows:
        counts[r["status"]] = r["count"]

    tenant_rows = await db.fetch(
        TENANTS_SQL.format(conditions=where), *params)

    offset = (page - 1) * pageSize
    try:
        rows = await db.fetch(
            LIST_SQL.format(conditions=where), *params,
            limit=pageSize, offset=offset,
        )
    except asyncpg.PostgresError as exc:
        raise ApiError("DB_ERROR", "Could not load reports", 503) from exc

    total = rows[0]["total"] if rows else 0
    items = [{
        "id": str(r["id"]),
        "receivedAt": r["received_at"].isoformat(),
        "status": r["status"],
        "severity": r["severity"],
        "message": r["message"],
        "tenantId": str(r["tenant_id"]) if r["tenant_id"] else None,
        "tenantName": r["tenant_name"],
        "userName": r["reporter_name"],
        "reporter": r["reporter_name"],
        "reporterEmail": r["reporter_email"],
        "page": r["page"],
        "errorLabel": r["error_label"],
        "hasUploaded": r["has_uploaded"],
        "hasApplicationShot": r["has_application"],
        "apiCalls": r["api_calls"],
        "failedCalls": r["failed_calls"],
        "assignee": str(r["assignee_id"]) if r["assignee_id"] else None,
        "ticket": _ticket_from_row(r),
    } for r in rows]

    return {
        "items": items,
        "total": total,
        "counts": counts,
        "tenants": [{"id": str(t["tenant_id"]), "name": t["tenant_name"]}
                    for t in tenant_rows],
    }


def _ticket_from_row(r: asyncpg.Record) -> dict | None:
    if not r["ticket_id"]:
        return None
    return {
        "id": r["ticket_id"],
        "url": r["ticket_url"],
        "priority": r["ticket_priority"],
        "createdAt": r["ticket_created_at"].isoformat()
        if r["ticket_created_at"] else None,
        "createdBy": str(r["ticket_created_by"]) if r["ticket_created_by"] else None,
    }


# --------------------------------------------------------------------------
# Admin: GET /bug-reports/{id} (detail)
# --------------------------------------------------------------------------
DETAIL_SQL = """
SELECT id, status, severity, received_at, submitted_at, message,
       screenshots, context, api_trace,
       assignee_id, resolution_notes,
       ticket_id, ticket_url, ticket_priority, ticket_created_at, ticket_created_by
FROM bug_reports
WHERE id = $1;
"""


@app.get("/bug-reports/{report_id}")
async def get_bug_report(
    report_id: uuid.UUID, db: PoolDep, principal: PrincipalDep
) -> dict:
    require_admin(principal)
    await _audit(db, principal, "bug_report.view", report_id)
    row = await db.fetchrow(DETAIL_SQL, report_id)
    if row is None:
        raise ApiError("NOT_FOUND", "Report not found", 404)
    return _record_from_row(row)


def _record_from_row(r: asyncpg.Record) -> dict:
    return {
        "id": str(r["id"]),
        "receivedAt": r["received_at"].isoformat(),
        "status": r["status"],
        "severity": r["severity"],
        "message": r["message"],
        "screenshots": json.loads(r["screenshots"]),
        "context": json.loads(r["context"]),
        "apiTrace": json.loads(r["api_trace"]),
        "assignee": str(r["assignee_id"]) if r["assignee_id"] else None,
        "resolutionNotes": r["resolution_notes"],
        "ticket": _ticket_from_row(r),
    }


# --------------------------------------------------------------------------
# Admin: PATCH /bug-reports/{id} (status / severity / assignee / notes)
# --------------------------------------------------------------------------
PATCH_SQL = """
UPDATE bug_reports SET
    status           = COALESCE($2, status),
    severity         = COALESCE($3, severity),
    assignee_id      = CASE WHEN $4 THEN NULL ELSE COALESCE($5, assignee_id) END,
    resolution_notes = COALESCE($6, resolution_notes),
    resolved_at      = CASE WHEN $2 = 'resolved' AND resolved_at IS NULL
                            THEN now() ELSE resolved_at END,
    updated_at       = now()
WHERE id = $1
RETURNING id, status, severity, received_at, submitted_at, message,
          screenshots, context, api_trace,
          assignee_id, resolution_notes,
          ticket_id, ticket_url, ticket_priority, ticket_created_at, ticket_created_by;
"""


@app.patch("/bug-reports/{report_id}")
async def patch_bug_report(
    report_id: uuid.UUID,
    patch: ReportPatch,
    db: PoolDep,
    principal: PrincipalDep,
) -> dict:
    require_admin(principal)
    if patch.status is None and patch.severity is None \
            and not patch.assignee_clear and patch.assignee is None \
            and patch.resolution_notes is None:
        raise ApiError("VALIDATION_ERROR", "Empty patch", 422)

    current = await db.fetchrow(
        "SELECT status, resolution_notes FROM bug_reports WHERE id = $1",
        report_id)
    if current is None:
        raise ApiError("NOT_FOUND", "Report not found", 404)

    if patch.status == "resolved" and not (patch.resolution_notes or
                                           current["resolution_notes"]):
        raise ApiError("VALIDATION_ERROR",
                       "Resolution notes are required to resolve a report", 422)

    row = await db.fetchrow(
        PATCH_SQL,
        report_id,
        patch.status,
        patch.severity.value if patch.severity else None,
        patch.assignee_clear,
        patch.assignee,
        patch.resolution_notes,
    )
    await _audit(db, principal, "bug_report.update", report_id)
    return _record_from_row(row)


# --------------------------------------------------------------------------
# Admin: POST /bug-reports/{id}/ticket (idempotent help-desk creation)
# --------------------------------------------------------------------------
async def _create_helpdesk_ticket(
    report: asyncpg.Record, input: TicketInput, idempotency_key: str
) -> dict:
    """Call the real help-desk here. The reference keeps the shape used by the UI."""
    return {
        "id": f"HD-{report['id'].hex[:8].upper()}",
        "url": f"https://helpdesk.example.com/tickets/{idempotency_key}",
        "priority": input.priority.value,
        "createdAt": datetime.now().astimezone().isoformat(),
        "createdBy": None,
    }


@app.post("/bug-reports/{report_id}/ticket", status_code=201)
async def create_ticket(
    report_id: uuid.UUID,
    input: TicketInput,
    db: PoolDep,
    principal: PrincipalDep,
    idempotency_key: Annotated[str | None, Header()] = None,
) -> JSONResponse:
    require_admin(principal)
    row = await db.fetchrow(
        "SELECT id, ticket_id, ticket_url, ticket_priority, ticket_created_at, "
        "ticket_created_by, screenshots, context, api_trace, status "
        "FROM bug_reports WHERE id = $1",
        report_id)
    if row is None:
        raise ApiError("NOT_FOUND", "Report not found", 404)

    # idempotency: an existing ticket is returned instead of duplicated
    if row["ticket_id"]:
        return JSONResponse(status_code=200, content=_ticket_from_row(row))

    key = idempotency_key or f"ticket-{report_id}"
    ticket = await _create_helpdesk_ticket(row, input, key)

    await db.execute(
        """
        UPDATE bug_reports SET
            status = 'ticket_created', ticket_id = $2, ticket_url = $3,
            ticket_priority = $4, ticket_created_at = $5,
            ticket_created_by = $6, updated_at = now()
        WHERE id = $1
        """,
        report_id,
        ticket["id"], ticket["url"], ticket["priority"],
        datetime.now().astimezone(), principal.user_id,
    )
    await _audit(db, principal, "bug_report.ticket", report_id)
    ticket["createdBy"] = str(principal.user_id)
    return JSONResponse(status_code=201, content=ticket)


# --------------------------------------------------------------------------
# Audit logging
# --------------------------------------------------------------------------
async def _audit(
    db: asyncpg.Pool, principal: Principal, action: str, report_id: uuid.UUID
) -> None:
    await db.execute(
        "INSERT INTO audit_log (user_id, action, resource, resource_id) "
        "VALUES ($1, $2, 'bug_report', $3)",
        principal.user_id, action, str(report_id),
    )
```

Run with `uvicorn app:app`. Notes:

- `asyncpg` accepts `datetime` objects for `timestamptz` parameters directly;
  JSONB parameters are passed as pre-serialized JSON strings (`$n` typed as
  `jsonb` via the column cast).
- `_create_helpdesk_ticket` is the integration point for the real help-desk;
  wrap it with retry/timeout handling and keep its credentials server-side.
- For very large deployments, replace the ILIKE search conditions with the
  `to_tsvector`/`websearch_to_tsquery` variant backed by
  `idx_bug_reports_search`.

## 5. Mock/manual payload

A manual report uses the same keys and nested shapes as the automatic example.
Its top-level fields remain `severity`, `message`, `screenshots`, `context`,
and `apiTrace`; set `context.reportType` to `manual`, put the user's text in
`message`, and include the latest recorded calls in `apiTrace`. Do not wrap an
`apiExchange` inside `context`; API exchanges belong in `apiTrace` for both
manual and automatic submissions.
