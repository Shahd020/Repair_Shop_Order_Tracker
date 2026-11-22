# API contract — Service 2 (portal-service)
Owner: Engy Oraby

Base path(s): `/api/tracking`, `/api/notifications`
All errors: `{ "error": { "code": "...", "message": "...", "field": "..." } }` (`field` only on 400s about one input).
Auth: `Authorization: Bearer <JWT>` unless the endpoint says "public".

## Endpoints
<!-- Copy this block per endpoint.

### METHOD /api/path
- **Who:** admin | technician | public
- **Request:** headers, query params, JSON body (with an example)
- **Success:** status + example response body
- **Errors:** status + code + when it happens
-->
