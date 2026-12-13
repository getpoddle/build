BEGIN;
CREATE TABLE public.enterprise_api_synthesis_sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), account_id uuid NOT NULL,
 product_code text NOT NULL DEFAULT 'war_room_synthesis' CHECK(product_code='war_room_synthesis'),
 request_id uuid NOT NULL, status text NOT NULL DEFAULT 'running' CHECK(status IN ('running','completed','failed')),
 result jsonb, created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz,
 UNIQUE(account_id,request_id),
 FOREIGN KEY(account_id,product_code,request_id) REFERENCES public.enterprise_api_requests(account_id,product_code,request_id),
 CHECK((status='running' AND completed_at IS NULL AND result IS NULL) OR (status='completed' AND completed_at IS NOT NULL AND result IS NOT NULL) OR (status='failed' AND completed_at IS NOT NULL AND result IS NULL))
);
ALTER TABLE public.enterprise_api_synthesis_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.enterprise_api_synthesis_sessions FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON public.enterprise_api_synthesis_sessions TO service_role;
COMMIT;
