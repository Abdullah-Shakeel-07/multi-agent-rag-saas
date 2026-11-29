# API (FastAPI)

Planned layout:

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

Apply [the Stripe billing migration](migrations/20261129000000_stripe_billing.sql) after the initial schema. The migration adds Stripe fields and preserves existing Lemon Squeezy subscription records.

Set `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID`, and `ADMIN_DASHBOARD_URL` in the API environment. Use a recurring $99 USD monthly Price to match the current Pro plan. Start with a test key and a test-mode Price. The admin redirects customers to Stripe-hosted Checkout using the URL returned by the API.

Configure Stripe to send these events to `POST /billing/webhook/stripe` and set `STRIPE_WEBHOOK_SECRET` to that endpoint's signing secret.

- `checkout.session.completed`
- `checkout.session.async_payment_succeeded`
- `customer.subscription.updated`
- `customer.subscription.deleted`
- `customer.subscription.paused`
- `customer.subscription.resumed`

For local testing, use Stripe CLI webhook forwarding to the API. Returning from Checkout also verifies the session against Stripe and activates the authenticated company's plan once payment is confirmed. The webhook keeps the plan current when customers renew or cancel outside the app. Existing Lemon Squeezy subscriptions can continue using their previous webhook and API configuration.

[Stripe test cards](https://docs.stripe.com/testing) · [Stripe CLI webhook forwarding](https://docs.stripe.com/stripe-cli/use-cli)
