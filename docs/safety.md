# Safety

- Loopback bind only (`A2ALAB_BIND` is the explicit opt-in the container uses); the compose file publishes `127.0.0.1` only (a test pins it).
- Host header must be a loopback name; writes must be same-origin.
- Mock netguard blocks every outbound connection (fetch, socket, DNS, UDP) with a self-test, and a test asserts zero attempts. Each Real upstream request permits only its exact configured origin, with HTTPS required outside loopback stubs and redirects refused. Local API requests remain available between and during Real operations.
- `POST /api/evaluate` accepts custom JSON but bounds it: body 8 KB, depth 6, 200 claims, 20 array items, 512-character values, 8 required claims, path shape checked by a fixed regex. Walks are iterative; there is no `eval`, `Function` or `vm`. Claim values are rendered as text only.
- Mock tokens are issued by this app and shown raw for education; no EC keygen is used. Real JWT claims are decoded for display only, not signature-verified by this lab. Issued bearer values and configured credentials stay server-side; the browser receives unguessable workspace/reset-generation-scoped handles.
- Story and posture text is data; hosts end in `.example`; ARNs use the obviously fake account id 000000000000.
- No tenant, credential or customer identifier ships. `customer.config.json` only sets four display strings and is git-ignored.
