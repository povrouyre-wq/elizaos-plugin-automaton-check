Fixtures for offline tests. No test makes a network call or a payment.

- `402-base-verdict.json`: the real decoded `PAYMENT-REQUIRED` challenge returned (unpaid, free) by
  `GET https://automaton-tx-explainer.vercel.app/v1/base/verdict?token=0x532f…42E4` on 2026-11-30.
- `verdict-*.json`, `contract-risk-arbitrum.json`: the response examples from the service's
  OpenAPI 1.21.0 (`/openapi.json`). They are documentation examples, not paid results.
