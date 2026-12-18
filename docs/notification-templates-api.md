# Notification template API contract

The frontend calls these endpoints through the shared encrypted `apiClient`.
The request therefore uses the application's configured authentication and
tenant context. The builder route is restricted to the existing `admin` role;
the API must enforce authentication, tenant membership, and template-management
authorization independently on every request.

This repository contains the React client only. It has no Python backend,
database models, or server router, so the endpoints below are the contract the
backend must implement.

## Template schema

```json
{
  "id": "tmpl_01J...",
  "tenantId": "tenant-123",
  "name": "Payroll transfer processed",
  "channel": "EMAIL",
  "status": "active",
  "parameters": [
    { "key": "fullName", "required": true },
    { "key": "reference", "required": true },
    { "key": "amount", "required": false }
  ],
  "subject": "Transfer {{reference}} processed",
  "htmlBody": "<p>Hello {{fullName}},</p><p>Reference: {{reference}}</p>",
  "textBody": "Hello {{fullName}}, reference: {{reference}}",
  "createdAt": "2026-12-18T08:00:00Z",
  "updatedAt": "2026-12-18T08:00:00Z"
}
```

For `EMAIL`, `subject` is plain text, `htmlBody` is HTML, and `textBody` is the
plain text fallback. For `SMS`, only `textBody` is used. Parameter keys use
`[A-Za-z_][A-Za-z0-9_]*`; the frontend editor uses a trailing `?` to mark a
parameter optional. Every placeholder must have parameter metadata.

## Endpoints

| Method | Path | Behavior |
| --- | --- | --- |
| `GET` | `/notifications/templates?tenantId=...` | List templates for the authorized tenant |
| `GET` | `/notifications/templates/{template_id}` | Read one template within the authorized tenant |
| `POST` | `/notifications/templates` | Create a template; tenant comes from the authorized request context and must match the body |
| `PUT` | `/notifications/templates/{template_id}` | Update a template within the authorized tenant |
| `DELETE` | `/notifications/templates/{template_id}` | Delete a template within the authorized tenant; return `204` |
| `POST` | `/notifications/templates/{template_id}/render` | Render the active saved template using parameters |

Successful create returns `201` and the saved template. List returns an array;
read/update return a template. API errors should return a JSON object with a
human-readable `message` and stable machine-readable `code`.

## Render request and response

```http
POST /notifications/templates/tmpl_01J.../render
Content-Type: application/json
```

```json
{
  "parameters": {
    "fullName": "John Doe",
    "reference": "WPS-2026-A8F92K",
    "amount": "AED 1,250.00"
  }
}
```

```json
{
  "templateId": "tmpl_01J...",
  "channel": "EMAIL",
  "subject": "Transfer WPS-2026-A8F92K processed",
  "htmlBody": "<p>Hello John Doe,</p><p>Reference: WPS-2026-A8F92K</p>",
  "textBody": "Hello John Doe, reference: WPS-2026-A8F92K"
}
```

The backend should fetch the template by both its ID and authorized tenant,
require `status=active`, validate the parameter object against the template's
metadata, reject missing required values and unknown parameter keys with `422`,
and replace omitted optional values with an empty string. Unknown IDs return
`404`; inactive templates return `409`. Values inserted into `htmlBody` must
be HTML-escaped (`&`, `<`, `>`, `"`, and `'`) before substitution. Subject and
plain-text/SMS bodies use plain text interpolation. Do not evaluate template
expressions, code, or arbitrary filters. The backend must validate or sanitize
stored email markup on write as well as escape all render values.

The editor's Preview action renders the unsaved draft locally in a sandboxed
iframe. “Render saved version” calls the server endpoint above, so integrations
can exercise the same active-template renderer used by delivery services.
