# API (FastAPI)

See the [local backend setup](../README.md#run-the-backend) for environment variables, migrations, and the startup command.

## Layout

```
api/
├── app/
│   ├── core/          config, database client, security, middleware, exceptions
│   ├── features/      one folder per domain (router → service → repository)
│   │   ├── auth/
│   │   ├── users/
│   │   ├── chat/
│   │   ├── documents/
│   │   ├── public/
│   │   ├── analytics/
│   │   ├── appointments/
│   │   └── billing/
│   ├── services/      shared building blocks
│   │   ├── rag/
│   │   └── document_processing/
│   ├── static/        embeddable chat widget
│   └── templates/
├── migrations/        SQL migrations
└── tests/
```

## Stripe billing

Apply [the Stripe billing migration](migrations/20261129000000_stripe_billing.sql) after the initial schema. The migration adds the Stripe subscription and webhook fields.

Set `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID`, and `ADMIN_DASHBOARD_URL` in the API environment. Use a recurring $99 USD monthly Price to match the current Pro plan. Start with a test key and a test-mode Price. The admin redirects customers to Stripe-hosted Checkout using the URL returned by the API.

Configure Stripe to send these events to `POST /billing/webhook/stripe` and set `STRIPE_WEBHOOK_SECRET` to that endpoint's signing secret.

- `checkout.session.completed`
- `checkout.session.async_payment_succeeded`
- `customer.subscription.updated`
- `customer.subscription.deleted`
- `customer.subscription.paused`
- `customer.subscription.resumed`

For local testing, use Stripe CLI webhook forwarding to the API. Returning from Checkout also verifies the session against Stripe and activates the authenticated company's plan once payment is confirmed. The webhook keeps the plan current when customers renew or cancel outside the app.

[Stripe test cards](https://docs.stripe.com/testing) · [Stripe CLI webhook forwarding](https://docs.stripe.com/stripe-cli/use-cli)

### Render environment

Set these variables on the Render API service.

| Variable | Value |
| --- | --- |
| `STRIPE_SECRET_KEY` | A Stripe secret key for the selected Sandbox or live account |
| `STRIPE_PRICE_ID` | The matching recurring Pro Price from the same Stripe mode |
| `STRIPE_WEBHOOK_SECRET` | The signing secret for the Stripe event destination pointing to `https://<render-api-host>/billing/webhook/stripe` |
| `ADMIN_DASHBOARD_URL` | The public admin origin used for Checkout redirects |
| `CORS_ALLOWED_ORIGINS` | The admin origin if you restrict CORS, plus any allowed widget origins |

Keep the existing Supabase, JWT, and AI credentials. Remove the old `LEMONSQUEEZY_*` variables once the Stripe release is deployed. The hosted checkout uses the API-generated URL, so the publishable key is optional.
