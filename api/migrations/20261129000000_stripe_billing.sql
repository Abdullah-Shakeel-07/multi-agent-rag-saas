ALTER TABLE public.companies
    ADD COLUMN stripe_customer_id TEXT UNIQUE,
    ADD COLUMN stripe_subscription_id TEXT UNIQUE,
    ADD COLUMN stripe_subscription_status TEXT,
    ADD COLUMN stripe_checkout_session_id TEXT,
    ADD COLUMN stripe_billing_revision BIGINT NOT NULL DEFAULT 0;

ALTER TABLE public.webhook_events
    ADD COLUMN stripe_subscription_id TEXT;
