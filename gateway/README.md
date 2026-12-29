# Optional draft service

The public demo works without this service. Its standalone download always stays local.

`npm run build:gateway` builds a Worker at `runtime/gateway/index.mjs`. The Worker accepts a test order reference and shopper messages at `POST /draft`. It checks the fictional order and store rules itself. Only the reply wording comes from GPT-5.4 mini. Drafts that fail the same checks in the service or browser fall back to local generation. The service cannot act on orders.

## Cost and access

The service starts disabled. A project spending limit does not isolate free credits from purchased credits. [OpenAI uses purchased credits after free credits run out](https://developers.openai.com/api/docs/guides/chatgpt-api-credits). This service cannot inspect a shared account's promotional balance. Leave it disabled on mixed balances if purchased credits must be protected.

For a verified grant-only deployment, use a separate server secret named `RETURNOPS_API_KEY`, a single trusted `DEMO_ORIGIN` and a D1 binding named `DB`. The explicit `FUNDING=grant-only` setting is an operator assertion. It never changes OpenAI billing. Restrict the key and spending in the provider account as well.

Apply `allowance.sql` once. Each approved UTC month needs a row with `month` in YYYY-MM format, `valid_until` in Unix seconds and `remaining` set to the number of reserved calls. A missing row blocks requests. There is no automatic renewal. Only allocate calls covered by confirmed credits.

A single database update reserves one call before each attempt, even on timeouts. The service accepts at most one call per second globally and 400 attempts per month. Each request has at most 4,096 bytes of serialized input and 192 output tokens. It uses standard processing, no paid tools and no retries. Allow one cent per attempt as a conservative estimate at [current model rates](https://developers.openai.com/api/docs/models/gpt-5.4-mini). Check pricing before granting a new allowance.

The service stops one hour before the configured end time. An authentication, billing or rate-limit rejection suspends the month's remaining allowance for review. Neither the database nor the site stores chat transcripts on the server. Requests set `store: false`. [Provider data controls](https://developers.openai.com/api/docs/guides/your-data) still apply. Use fictional messages only.

## Browser

Set `RETURNOPS_DRAFT_URL` to the deployed HTTPS endpoint ending in `/draft` when building with `python3 pages/offline.py`. This adds a sharing option to the hosted chat. The visitor must opt in before the first message of each conversation. No keys belong in a site build.

`npm test` uses simulated provider responses and an in-memory SQLite database. The tests cover routing, concurrent reservations, missing or expired allowances, interruption, privacy checks and local fallback.
