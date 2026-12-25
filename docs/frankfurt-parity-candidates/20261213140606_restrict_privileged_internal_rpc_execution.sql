revoke execute on function cleanup_expired_deletions() from public, anon, authenticated; grant execute on function cleanup_expired_deletions() to service_role;
revoke execute on function cleanup_orphaned_auth_users() from public, anon, authenticated; grant execute on function cleanup_orphaned_auth_users() to service_role;
revoke execute on function enterprise_record_infrastructure_failure(uuid,text,text) from public, anon, authenticated; grant execute on function enterprise_record_infrastructure_failure(uuid,text,text) to service_role;
revoke execute on function get_digest_recipients() from public, anon, authenticated; grant execute on function get_digest_recipients() to service_role;
revoke execute on function log_file_access_backend(uuid,text,text,text,uuid,text,jsonb,text) from public, anon, authenticated; grant execute on function log_file_access_backend(uuid,text,text,text,uuid,text,jsonb,text) to service_role;
revoke execute on function pg_authid_delete_user(uuid) from public, anon, authenticated; grant execute on function pg_authid_delete_user(uuid) to service_role;
revoke execute on function resolve_organization_entitlement_system(uuid) from public, anon, authenticated; grant execute on function resolve_organization_entitlement_system(uuid) to service_role;
