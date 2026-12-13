revoke execute on function decision_material_content(uuid) from public, anon, authenticated; grant execute on function decision_material_content(uuid) to service_role;
revoke execute on function decision_material_content_base(uuid) from public, anon, authenticated; grant execute on function decision_material_content_base(uuid) to service_role;
revoke execute on function decision_material_hash(uuid) from public, anon, authenticated; grant execute on function decision_material_hash(uuid) to service_role;
revoke execute on function decision_outcome_material_content(uuid) from public, anon, authenticated; grant execute on function decision_outcome_material_content(uuid) to service_role;
revoke execute on function replace_ai_action_items(uuid,uuid,jsonb) from public, anon, authenticated; grant execute on function replace_ai_action_items(uuid,uuid,jsonb) to service_role;
