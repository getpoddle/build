BEGIN;
ALTER TABLE public.enterprise_api_products ADD COLUMN family text NOT NULL DEFAULT 'decision_intelligence', ADD COLUMN display_name text NOT NULL DEFAULT '', ADD COLUMN runtime_ready boolean NOT NULL DEFAULT false;
UPDATE public.enterprise_api_products SET enabled=false;
INSERT INTO public.enterprise_api_products(code,family,display_name) VALUES ('war_room','decision_intelligence','War Room'),
('war_room_synthesis','decision_intelligence','War Room Synthesis'),
('quick_analysis','decision_intelligence','Quick Analysis'),
('live_deliberation','decision_intelligence','Live Deliberation'),
('evidence_identification','decision_intelligence','Evidence Identification'),
('decision_ledger','governance','Decision Ledger'),
('decision_trail','governance','Decision Trail'),
('decision_map','governance','Decision Map'),
('decision_replay','governance','Decision Replay'),
('decision_ownership','governance','Decision Ownership'),
('decision_assurance','governance','Decision Assurance'),
('decision_exposure','governance','Decision Exposure'),
('delegation_of_authority','governance','Delegation Of Authority'),
('bias_fingerprint','pattern_intelligence','Bias Fingerprint'),
('decision_style','pattern_intelligence','Decision Style'),
('risk_tolerance','pattern_intelligence','Risk Tolerance'),
('decision_brief','reporting','Decision Brief'),
('board_brief','reporting','Board Brief'),
('decision_record','reporting','Decision Record'),
('governance_report','reporting','Governance Report')
ON CONFLICT(code) DO UPDATE SET family=excluded.family,display_name=excluded.display_name;
ALTER TABLE public.enterprise_api_products ADD CONSTRAINT api_product_ready_before_enable CHECK (NOT enabled OR runtime_ready);
CREATE TABLE public.enterprise_api_prices (
 product_code text NOT NULL REFERENCES public.enterprise_api_products(code),
 currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
 annual_price_minor bigint NOT NULL CHECK(annual_price_minor>=0),
 PRIMARY KEY(product_code,currency)
);
CREATE TABLE public.enterprise_api_bundles (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
 currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
 annual_price_minor bigint NOT NULL CHECK(annual_price_minor>=0)
);
CREATE TABLE public.enterprise_api_bundle_products (
 bundle_id uuid REFERENCES public.enterprise_api_bundles(id) ON DELETE CASCADE,
 product_code text REFERENCES public.enterprise_api_products(code),
 PRIMARY KEY(bundle_id,product_code)
);
CREATE TABLE public.enterprise_api_negotiated_prices (
 account_id uuid NOT NULL,
 contract_id uuid NOT NULL,
 product_code text NOT NULL REFERENCES public.enterprise_api_products(code),
 currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
 annual_price_minor bigint NOT NULL CHECK(annual_price_minor>=0),
 PRIMARY KEY(account_id,contract_id,product_code),
 FOREIGN KEY(contract_id,account_id) REFERENCES public.enterprise_contracts(id,account_id)
);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['enterprise_api_prices','enterprise_api_bundles','enterprise_api_bundle_products','enterprise_api_negotiated_prices'] LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC,anon,authenticated,service_role',t);
 END LOOP;
END $$;
CREATE FUNCTION public.enterprise_api_commercial_snapshot() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=auth.uid()) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('prices',(SELECT coalesce(jsonb_agg(to_jsonb(p)),'[]') FROM public.enterprise_api_prices p),'bundles',(SELECT coalesce(jsonb_agg(to_jsonb(b)||jsonb_build_object('products',(SELECT jsonb_agg(bp.product_code ORDER BY bp.product_code) FROM public.enterprise_api_bundle_products bp WHERE bp.bundle_id=b.id))),'[]') FROM public.enterprise_api_bundles b),'negotiated',(SELECT coalesce(jsonb_agg(to_jsonb(n)),'[]') FROM public.enterprise_api_negotiated_prices n));
END $$;
CREATE FUNCTION public.enterprise_api_set_price(p_product text,p_currency text,p_minor bigint,p_account uuid DEFAULT NULL,p_contract uuid DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=auth.uid()) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF p_account IS NULL AND p_contract IS NULL THEN
 INSERT INTO public.enterprise_api_prices VALUES(p_product,p_currency,p_minor) ON CONFLICT(product_code,currency) DO UPDATE SET annual_price_minor=excluded.annual_price_minor;
 ELSIF p_account IS NOT NULL AND p_contract IS NOT NULL THEN
 INSERT INTO public.enterprise_api_negotiated_prices VALUES(p_account,p_contract,p_product,p_currency,p_minor) ON CONFLICT(account_id,contract_id,product_code) DO UPDATE SET currency=excluded.currency,annual_price_minor=excluded.annual_price_minor;
 ELSE RAISE EXCEPTION 'Account and contract must be provided together'; END IF;
 INSERT INTO public.enterprise_api_audit_logs(account_id,actor_id,action) VALUES(p_account,auth.uid(),'price_updated:'||p_product);
END $$;
CREATE FUNCTION public.enterprise_api_save_bundle(p_name text,p_currency text,p_minor bigint,p_products text[]) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_id uuid;
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=auth.uid()) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF p_products IS NULL OR cardinality(p_products) NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'Select products'; END IF;
 INSERT INTO public.enterprise_api_bundles(name,currency,annual_price_minor) VALUES(p_name,p_currency,p_minor) RETURNING id INTO v_id;
 INSERT INTO public.enterprise_api_bundle_products SELECT v_id,code FROM (SELECT DISTINCT unnest(p_products) AS code) s;
 INSERT INTO public.enterprise_api_audit_logs(actor_id,action) VALUES(auth.uid(),'bundle_created:'||v_id::text);
 RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_commercial_snapshot(),public.enterprise_api_set_price(text,text,bigint,uuid,uuid),public.enterprise_api_save_bundle(text,text,bigint,text[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_commercial_snapshot(),public.enterprise_api_set_price(text,text,bigint,uuid,uuid),public.enterprise_api_save_bundle(text,text,bigint,text[]) TO authenticated;
COMMIT;
