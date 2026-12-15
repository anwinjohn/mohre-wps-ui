# Bug report API contract

Set `VITE_BUG_REPORT_API_URL` to the endpoint that accepts bug reports. If it is
unset, reports use the in-memory mock transport and are not sent to a server.
The HTTP transport sends JSON with credentials included and adds `X-Tenant-Id`
when a tenant is selected.

## Request

```json
{
  "message": "The payroll summary is blank after choosing March.",
  "screenshots": {
    "uploaded": {
      "fileName": "payroll.png",
      "mimeType": "image/png",
      "base64": "iVBORw0KGgo..."
    },
    "application": {
      "fileName": "application-screenshot.png",
      "mimeType": "image/png",
      "base64": "iVBORw0KGgo..."
    }
  },
  "context": {
    "page": "/dashboard",
    "tenantId": "tenant-123",
    "tenantName": "Example LLC",
    "userId": "user-123",
    "userName": "Example User",
    "userEmail": "user@example.com",
    "apiExchange": {
      "method": "GET",
      "url": "/api/payroll?month=2026-03",
      "request": { "month": "2026-03" },
      "status": 500,
      "response": { "code": "PAYROLL_READ_FAILED", "message": "..." }
    },
    "client": {
      "platform": "MacIntel",
      "language": "en-US",
      "timezone": "Asia/Dubai",
      "viewport": "1440x900",
      "screen": "1728x1117",
      "browser": "Mozilla/5.0 ..."
    },
    "url": "https://app.example.com/dashboard",
    "userAgent": "Mozilla/5.0 ...",
    "submittedAt": "2026-12-14T08:00:00.000Z"
  }
}
```

`uploaded` and `application` are optional and omitted from JSON when absent.
Base64 is the raw encoded image bytes without a `data:image/...;base64,`
prefix. The application capture uses the browser's screen sharing chooser, so
the user chooses what to share. Images are limited by
`maxScreenshotBytes` (5 MB by default).

## Response

Return JSON with a string `id`. Extra fields are preserved and available in the
submitted result.

```json
{
  "id": "BUG-2026-00142",
  "status": "received",
  "createdAt": "2026-12-14T08:00:01.000Z"
}
```

## Capturing API failures

Wrap a request with `withBugReportOnException` or call
`reportApiException(error, exchange)` in its catch block. The report dialog is
prefilled and includes sanitized request/response context; by default the user
reviews and submits it. Set `bugReport.configure({ autoSubmitOnException: true
})` to enable immediate exception submission without screenshots. Avoid putting
credentials, payment data, or other secrets in exception context. Common
secret-like keys such as `password`, `token`, `authorization`, `cookie`, and
`secret` are redacted from request/response payloads.
