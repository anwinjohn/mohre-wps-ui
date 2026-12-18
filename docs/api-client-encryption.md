# Shared API client encryption contract

All application API calls made through `apiClient` use a new request context
for every network attempt, including GET/DELETE requests without a body,
retries, token refresh, bootstrap, and downloads:

- `X-Encrypted: true`
- `X-Timestamp`: Unix seconds, used as AES-GCM additional data and HKDF context
- `X-Nonce`: 12-byte AES-GCM nonce encoded as 24 lowercase hex characters
- `X-Request-ID`: a fresh UUID
- `X-Client-Ephemeral-Pub`: Base64 encoded uncompressed P-256 public key

The ephemeral public key in the header is the same key used to encrypt a
request body and to decrypt its response. JSON request bodies are encrypted as
AES-256-GCM envelopes shaped `{ "data": "<base64 ciphertext>" }`. A request
without a body still includes all security headers and the ephemeral public
key so the server can encrypt its response to that request context.

For uploads, FormData is encrypted as JSON before transmission. After
decryption, the server receives:

```json
{
  "formData": {
    "fields": { "description": "Example" },
    "files": [
      {
        "fieldName": "attachment",
        "fileName": "document.pdf",
        "mimeType": "application/pdf",
        "base64": "JVBERi0x..."
      }
    ]
  }
}
```

An encrypted download response decrypts to an object with `content_base64` (or
`base64`) and optional `mime_type`/`mimeType` fields.

For every response with a body, the server must return the encrypted response
envelope. It must echo the request's `X-Nonce`; the client rejects a missing or
mismatched echo and rejects non-empty plaintext response bodies. The response
`X-Timestamp` is used to decrypt the response (if omitted, the request
timestamp is used). For browser clients, CORS must allow the request headers
above and expose at least `X-Nonce` and `X-Timestamp` to JavaScript. `204 No
Content` responses may omit a body, but must still echo `X-Nonce`.

The Have I Been Pwned range lookup in `passwordApi.ts` is a direct call to the
third-party k-anonymity API and does not use the application's ECDH protocol.
