BEGIN;
\i docs/enterprise-automatic-unified-response.review.sql
DO $$
DECLARE a uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); k uuid:=gen_random_uuid();
 w uuid; f uuid:=gen_random_uuid(); v1 uuid:=gen_random_uuid(); v2 uuid:=gen_random_uuid(); vf uuid:=gen_random_uuid();
 metric uuid:=gen_random_uuid(); p text; d text:=repeat('e',64);
 old_metric jsonb; new_metric jsonb; old_content jsonb; new_content jsonb;
 reg uuid:=gen_random_uuid(); r jsonb; prior_revision bigint;
BEGIN
 INSERT INTO public.enterprise_accounts(id,legal_company_name,status,organization_id) VALUES(a,'Version binding test','active',o);
 INSERT INTO public.enterprise_contracts(id,account_id,status,start_date,end_date) VALUES(c,a,'active',current_date-1,current_date+30);
 INSERT INTO public.enterprise_licences(account_id,organization_id,contract_id,status,access_start,access_end) VALUES(a,o,c,'active',current_date-1,current_date+30);
 INSERT INTO public.enterprise_api_keys(id,account_id,key_digest,expires_at) VALUES(k,a,d,now()+interval '1 day');
 FOREACH p IN ARRAY ARRAY['decision_ledger','outcome_intelligence','governance_report'] LOOP
  UPDATE public.enterprise_api_products SET runtime_ready=true,enabled=true WHERE code=p;
  INSERT INTO public.enterprise_api_entitlements(account_id,contract_id,product_code,enabled,monthly_limit,valid_from,valid_until,requests_per_minute)
   VALUES(a,c,p,true,100,now()-interval '1 hour',now()+interval '1 day',100);
  INSERT INTO public.enterprise_api_key_scopes(key_id,account_id,product_code) VALUES(k,a,p);
 END LOOP;
 SET LOCAL ROLE service_role;
 r:=public.enterprise_api_register_decision(d,reg,'{"title":"Versioned outcomes test","description":"Synthetic outcome projection"}');
 RESET ROLE;
 IF r->>'status' IS DISTINCT FROM 'created' THEN RAISE EXCEPTION 'Registration failed: %',r; END IF;
 w:=(r->>'decision_id')::uuid;
 INSERT INTO public.workspaces(id,organization_id,is_encrypted) VALUES(f,gen_random_uuid(),false);
 old_metric:=jsonb_build_object('metric_id',metric,'name','Revenue','target_value',100,'measurement_type','higher_is_better');
 new_metric:=old_metric||'{"target_value":200}'::jsonb;
 old_content:=jsonb_build_object('outcome',jsonb_build_object('metrics',jsonb_build_array(old_metric)));
 new_content:=jsonb_build_object('outcome',jsonb_build_object('metrics',jsonb_build_array(new_metric)));
 INSERT INTO public.decision_versions(id,workspace_id,version_number,content_hash,content) VALUES
 (v1,w,1,encode(sha256(convert_to(old_content::text,'UTF8')),'hex'),old_content),
 (v2,w,2,encode(sha256(convert_to(new_content::text,'UTF8')),'hex'),new_content),
 (vf,f,1,encode(sha256(convert_to(new_content::text,'UTF8')),'hex'),new_content);
 UPDATE public.workspaces SET fixture_material_content=new_content WHERE id=w;
 UPDATE public.decision_lifecycles SET status='approved',current_version_id=v2,bound_content_hash=public.decision_material_hash(w) WHERE workspace_id=w;
 INSERT INTO public.decision_outcome_metrics(id,workspace_id,name,target_value) VALUES(metric,w,'Revenue',200);
 INSERT INTO public.decision_outcome_measurements(id,workspace_id,metric_id,version_id,metric_snapshot,actual_value) VALUES
 (gen_random_uuid(),w,metric,v1,old_metric,110),
 (gen_random_uuid(),w,metric,v2,new_metric,180),
 (gen_random_uuid(),w,metric,v2,old_metric||'{"name":"tampered snapshot"}',999),
 (gen_random_uuid(),w,metric,vf,new_metric||'{"name":"foreign snapshot"}',999),
 (gen_random_uuid(),f,metric,vf,new_metric||'{"name":"foreign measurement"}',888);
 INSERT INTO public.decision_outcome_reviews(id,workspace_id,version_id,overall_assessment,executive_summary) VALUES
 (gen_random_uuid(),w,v1,'achieved','Prior version review'),
 (gen_random_uuid(),w,v2,'partially_achieved','Current version review'),
 (gen_random_uuid(),f,vf,'achieved','Foreign review');
 SET LOCAL ROLE service_role;
 r:=public.enterprise_api_read_governance(d,w,'outcome_intelligence',0,100);
 IF r->>'status' IS DISTINCT FROM 'ok' OR jsonb_array_length(r#>'{data,measurements}')<>4 OR jsonb_array_length(r#>'{data,reviews}')<>2
  OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r#>'{data,measurements}') x WHERE x->>'version_binding'='historical_version' AND x->>'version_id'=v1::text AND x#>>'{metric_snapshot,target_value}'='100')
  OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r#>'{data,measurements}') x WHERE x->>'version_binding'='current_bound_version' AND x->>'version_id'=v2::text AND x#>>'{metric_snapshot,target_value}'='200')
  OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r#>'{data,measurements}') x WHERE x->>'version_binding'='invalid_metric_snapshot' AND x->'metric_snapshot'='null'::jsonb)
  OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r#>'{data,measurements}') x WHERE x->>'version_binding'='invalid_version' AND x->'metric_snapshot'='null'::jsonb)
  OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r#>'{data,reviews}') x WHERE x->>'version_binding'='historical_version' AND x->>'version_id'=v1::text)
  OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r#>'{data,reviews}') x WHERE x->>'version_binding'='current_bound_version' AND x->>'review_scope'='decision_version')
  OR r::text LIKE '%foreign measurement%' OR r::text LIKE '%tampered snapshot%' OR r::text LIKE '%Foreign review%'
 THEN RAISE EXCEPTION 'Version projection or isolation failed: %',r; END IF;
 IF public.enterprise_api_read_governance(d,f,'outcome_intelligence',0,10) IS NOT NULL THEN RAISE EXCEPTION 'Foreign workspace exposed'; END IF;
 IF jsonb_array_length(public.enterprise_api_read_governance(d,w,'outcome_intelligence',1,1)#>'{data,measurements}')<>1 THEN RAISE EXCEPTION 'Pagination failed'; END IF;
 IF public.enterprise_api_read_governance(d,w,'governance_report',0,100)#>'{data,outcome_reviews}' IS DISTINCT FROM r#>'{data,reviews}' THEN RAISE EXCEPTION 'Governance review parity failed'; END IF;
 IF public.enterprise_api_read_automatic_decision(d,reg,NULL,ARRAY['outcome_intelligence'],0,25,true)#>'{sections,outcome_intelligence,data}' IS DISTINCT FROM r->'data' THEN RAISE EXCEPTION 'Unified outcome parity failed'; END IF;
 RESET ROLE;
 SELECT revision INTO prior_revision FROM public.enterprise_api_input_revisions WHERE scope='decision' AND scope_id=w::text;
 UPDATE public.decision_outcome_metrics SET target_value=300 WHERE id=metric;
 IF NOT EXISTS(SELECT 1 FROM public.enterprise_api_input_revisions WHERE scope='decision' AND scope_id=w::text AND revision>coalesce(prior_revision,0)) THEN RAISE EXCEPTION 'Metric change did not invalidate captured authorization inputs'; END IF;
 UPDATE public.workspaces SET fixture_material_content=old_content WHERE id=w;
 SET LOCAL ROLE service_role;
 r:=public.enterprise_api_read_governance(d,w,'outcome_intelligence',0,100);
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(r#>'{data,reviews}') x WHERE x->>'version_binding'='current_bound_version') OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r#>'{data,reviews}') x WHERE x->>'version_binding'='not_currently_bound') THEN RAISE EXCEPTION 'Changed material still looks current'; END IF;
 RESET ROLE;
 DELETE FROM public.enterprise_api_key_scopes WHERE key_id=k AND product_code='outcome_intelligence';
 SET LOCAL ROLE service_role;
 IF public.enterprise_api_read_governance(d,w,'outcome_intelligence',0,100) IS NOT NULL THEN RAISE EXCEPTION 'Scope bypass'; END IF;
 RESET ROLE;
 IF has_function_privilege('authenticated','public.enterprise_api_outcome_measurements(uuid,integer,integer)','EXECUTE') OR has_function_privilege('anon','public.enterprise_api_outcome_reviews(uuid,integer,integer)','EXECUTE') OR has_function_privilege('authenticated','public.enterprise_api_outcome_version_binding(uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'Unsafe helper grants'; END IF;
END $$;
ROLLBACK;
