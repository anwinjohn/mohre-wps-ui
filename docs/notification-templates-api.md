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
  "name": "Payroll transfer processed",
  "channel": "EMAIL",
  "status": "active",
  "parameters": [
    { "key": "fullName" },
    { "key": "reference" },
    { "key": "amount" }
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

| Method   | Path                                            | Behavior                                                                                    |
| -------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `GET`    | `/notifications/templates`                      | List templates for the authorized tenant                                                    |
| `GET`    | `/notifications/templates/{template_id}`        | Read one template within the authorized tenant                                              |
| `POST`   | `/notifications/templates`                      | Create a template; tenant comes from the authorized request context and must match the body |
| `PUT`    | `/notifications/templates/{template_id}`        | Update a template within the authorized tenant                                              |
| `DELETE` | `/notifications/templates/{template_id}`        | Delete a template within the authorized tenant; return `204`                                |
| `POST`   | `/notifications/templates/{template_id}/render` | Render the active saved template using parameters                                           |

Successful create returns `201` and the saved template. List returns an array;
read/update return a template. API errors should return a JSON object with a
human-readable `message` and stable machine-readable `code`.

## Render request and response

The render request uses one generic envelope for both channels: the template
ID (also echoed in the body), the channel, and the parameters. The response
keeps the exact same schema for both channels — `subject` and `htmlBody` are
ALWAYS present, set to `""` (empty string) for SMS. Consumers never branch on
field presence; they simply get empty values for the fields their channel
does not use. This keeps backend handling static: one serializer, one model,
no dynamic element names.

```http
POST /notifications/templates/tmpl_01J.../render
Content-Type: application/json
```

```json
{
  "id": "tmpl_01J...",
  "channel": "EMAIL",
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

### SMS render sample

```json
{
  "id": "tmpl_01J...",
  "channel": "SMS",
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
  "channel": "SMS",
  "subject": "",
  "htmlBody": "",
  "textBody": "Hello John Doe, your transfer WPS-2026-A8F92K for AED 1,250.00 is complete."
}
```

`subject` and `htmlBody` are `""` (empty strings, not `null`, not omitted)
for SMS. The frontend also tolerates `null`/omitted values and a
`body`/`Body` alias for the HTML body plus `template_id` for the ID, so minor
backend deviations do not break the UI, but the canonical contract is the
empty-string form above.

The backend should fetch the template by its ID
require `status=active`, validate the parameter object against the template's
metadata, reject missing required values and unknown parameter keys with `422`,
and replace omitted optional values with an empty string. Unknown IDs return
`404`; inactive templates return `409`. A `channel` in the body that disagrees
with the stored template's channel returns `409` as well. Values inserted into
`htmlBody` must be HTML-escaped (`&`, `<`, `>`, `"`, and `'`) before
substitution. Subject and plain-text/SMS bodies use plain text interpolation.
Do not evaluate template expressions, code, or arbitrary filters. The backend
must validate or sanitize stored email markup on write as well as escape all
render values.

### Unified response schema (both channels)

The response object has exactly five keys for EMAIL and SMS alike:
`templateId`, `channel`, `subject`, `htmlBody`, `textBody`. For SMS the
backend sets `subject` and `htmlBody` to `""`. For EMAIL all three content
fields are filled. The same template schema applies on write: `subject` and
`htmlBody` are always present in create/update payloads too, empty strings
for SMS — never omitted, never `null`.

## Front-end and back-end wiring

| Front-end call (`notificationBuilderApi.ts`) | HTTP request |
| ------------------------------------------- | ------------ |
| `notificationApi.listTemplates(tenantId)`   | `GET /notifications/templates?tenantId={tenant_id}` with `X-Tenant-Id` header |
| `notificationApi.getTemplate(id, tenantId)` | `GET /notifications/templates/{template_id}` with `X-Tenant-Id` header |
| `notificationApi.createTemplate(input)`     | `POST /notifications/templates` — full template body |
| `notificationApi.updateTemplate(id, input)` | `PUT /notifications/templates/{template_id}` — full template body |
| `notificationApi.deleteTemplate(id, tenantId)` | `DELETE /notifications/templates/{template_id}` with `X-Tenant-Id` header |
| `notificationApi.renderTemplate(id, tenantId, parameters, channel)` | `POST /notifications/templates/{template_id}/render` — body `{id, channel, parameters}` |

Every request goes through the shared encrypted `apiClient`, so the backend
receives the standard auth/tenant context plus the `X-Tenant-Id` header. The
render body echoes `id` and `channel` so the backend validates the complete
payload; the ID in the URL remains the source of truth, and a body `channel`
that disagrees with the stored template is a `409`.

The editor's Preview action renders the unsaved draft locally in a sandboxed
iframe. “Render saved version” calls the server endpoint above, so integrations
can exercise the same active-template renderer used by delivery services.

sample:
sample email template:

<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Welcome to {{company_name}}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f6f8; font-family: Arial, Helvetica, sans-serif; color: #333333;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #f4f6f8; padding: 30px 15px;">
    <tr>
      <td align="center">
        <!-- Main Card -->
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width: 560px; background-color: #ffffff; border-radius: 8px; overflow: hidden; box-shadow: 0 2px 8px rgba(0,0,0,0.06);">

          <!-- Header -->
          <tr>
            <td style="background-color: #1a73e8; padding: 24px 30px; text-align: center;">
              <h1 style="margin: 0; color: #ffffff; font-size: 22px; font-weight: bold;">{{company_name}}</h1>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding: 30px;">
              <p style="margin: 0 0 16px; font-size: 16px;">Hi <strong>{{customer_name}}</strong>,</p>
              <p style="margin: 0 0 20px; font-size: 15px; line-height: 1.5; color: #555555;">
                Welcome aboard! Your account is officially active and ready to go. Keep your account details below handy for future reference:
              </p>

              <!-- Account Details Box -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; margin-bottom: 24px;">
                <tr>
                  <td style="padding: 16px 20px;">
                    <p style="margin: 0 0 8px; font-size: 14px; color: #475569;">
                      <strong>Account Holder:</strong> {{customer_full_name}}
                    </p>
                    <p style="margin: 0 0 8px; font-size: 14px; color: #475569;">
                      <strong>Account Code:</strong> <span style="font-family: monospace; background-color: #e2e8f0; padding: 2px 6px; border-radius: 4px; color: #0f172a;">{{account_code}}</span>
                    </p>
                    <p style="margin: 0; font-size: 14px; color: #475569;">
                      <strong>Plan / Tier:</strong> {{plan_name}}
                    </p>
                  </td>
                </tr>
              </table>

              <!-- CTA Button -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td align="center" style="padding-bottom: 24px;">
                    <a href="{{login_url}}" style="display: inline-block; background-color: #1a73e8; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: bold; padding: 12px 28px; border-radius: 6px;">
                      Access Your Dashboard
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin: 0; font-size: 14px; line-height: 1.5; color: #666666;">
                Need help getting started? Reply directly to this email or contact us at <a href="mailto:{{support_email}}" style="color: #1a73e8; text-decoration: none;">{{support_email}}</a>.
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #f8fafc; padding: 16px 30px; text-align: center; border-top: 1px solid #eeeeee;">
              <p style="margin: 0; font-size: 12px; color: #888888;">
                &copy; 2026 {{company_name}}. All rights reserved.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>

  </table>
</body>
</html>

parameter keys:
company_name
customer_name
customer_full_name
plan_name
account_code
support_email
