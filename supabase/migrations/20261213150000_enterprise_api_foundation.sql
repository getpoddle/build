-- Enterprise API foundation: service-only, no automatic application licence access.
BEGIN;
ALTER TABLE public.enterprise_contracts ADD CONSTRAINT enterprise_contracts_api_account_unique UNIQUE (id, account_id);
CREATE TABLE public.enterprise_api_products (
 code text PRIMARY KEY CHECK (code ~ '^[a-z][a-z0-9_]{1,63}$'),
 enabled boolean NOT NULL DEFAULT false
);
INSERT INTO public.enterprise_api_products(code) VALUES ('war_room'), ('war_room_synthesis');
CREATE TABLE public.enterprise_api_entitlements (
 account_id uuid NOT NULL REFERENCES public.enterprise_accounts(id),
 contract_id uuid NOT NULL,
 product_code text NOT NULL REFERENCES public.enterprise_api_products(code),
 enabled boolean NOT NULL DEFAULT false,
 monthly_limit bigint NOT NULL CHECK (monthly_limit > 0),
 valid_from timestamptz NOT NULL,
 valid_until timestamptz NOT NULL CHECK (valid_until > valid_from),
 PRIMARY KEY(account_id, product_code),
 FOREIGN KEY(contract_id, account_id) REFERENCES public.enterprise_contracts(id, account_id)
);
CREATE TABLE public.enterprise_api_keys (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account_id uuid NOT NULL REFERENCES public.enterprise_accounts(id),
 key_digest text NOT NULL UNIQUE CHECK (key_digest ~ '^[0-9a-f]{64}$'),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 revoked_at timestamptz,
 UNIQUE(id, account_id),
 CHECK(expires_at > created_at)
);
CREATE TABLE public.enterprise_api_key_scopes (
 key_id uuid NOT NULL,
 account_id uuid NOT NULL,
 product_code text NOT NULL,
 PRIMARY KEY(key_id, product_code),
 FOREIGN KEY(key_id, account_id) REFERENCES public.enterprise_api_keys(id, account_id),
 FOREIGN KEY(account_id, product_code) REFERENCES public.enterprise_api_entitlements(account_id, product_code)
);
CREATE TABLE public.enterprise_api_requests (
 account_id uuid NOT NULL,
 key_id uuid NOT NULL,
 product_code text NOT NULL,
 request_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(account_id, product_code, request_id),
 FOREIGN KEY(key_id, account_id) REFERENCES public.enterprise_api_keys(id, account_id),
 FOREIGN KEY(account_id, product_code) REFERENCES public.enterprise_api_entitlements(account_id, product_code)
);
CREATE TABLE public.enterprise_api_usage (
 account_id uuid NOT NULL,
 product_code text NOT NULL,
 period_start date NOT NULL CHECK (extract(day from period_start)=1),
 consumed bigint NOT NULL DEFAULT 0 CHECK(consumed >= 0),
 PRIMARY KEY(account_id, product_code, period_start),
 FOREIGN KEY(account_id, product_code) REFERENCES public.enterprise_api_entitlements(account_id, product_code)
);
CREATE TABLE public.enterprise_api_audit_logs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account_id uuid REFERENCES public.enterprise_accounts(id),
 actor_id uuid,
 action text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['enterprise_api_products','enterprise_api_entitlements','enterprise_api_keys','enterprise_api_key_scopes','enterprise_api_requests','enterprise_api_usage','enterprise_api_audit_logs'] LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated, service_role',t);
 EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE public.%I TO service_role',t);
 END LOOP;
 REVOKE UPDATE ON public.enterprise_api_audit_logs, public.enterprise_api_requests FROM service_role;
END $$;
COMMIT;
