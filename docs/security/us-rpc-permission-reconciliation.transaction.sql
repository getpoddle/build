-- REVIEW ONLY: captured Frankfurt baseline, not an automatic migration.
-- Validate on staging; do not execute in production until regression tests pass.
BEGIN;
REVOKE EXECUTE ON FUNCTION public."accept_organization_invite"(p_token uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."accept_organization_invite"(p_token uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."accept_organization_invite"(p_token uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."accept_ownership_transfer"(p_request uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."accept_ownership_transfer"(p_request uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."accept_ownership_transfer"(p_request uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."add_war_room_discussed_item"(p_workspace_id uuid, p_item_key text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."add_war_room_discussed_item"(p_workspace_id uuid, p_item_key text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."admin_delete_assumption"(assumption_id_param uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."admin_delete_assumption"(assumption_id_param uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."admin_delete_challenge"(challenge_id_param uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."admin_delete_challenge"(challenge_id_param uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."admin_delete_challenge_response"(response_id_param uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."admin_delete_challenge_response"(response_id_param uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."admin_delete_forecast"(forecast_id_param uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."admin_delete_forecast"(forecast_id_param uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."admin_delete_risk"(risk_id_param uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."admin_delete_risk"(risk_id_param uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."admin_delete_scenario"(scenario_id_param uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."admin_delete_scenario"(scenario_id_param uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."approve_verification"(target_user_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."approve_verification"(target_user_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."approve_verification"(target_user_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."assert_outcome_planning_access"(p_workspace_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."assert_outcome_planning_access"(p_workspace_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."assess_organization_retention"(p_organization_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."assess_organization_retention"(p_organization_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."assess_organization_retention"(p_organization_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."award_referral_points"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."award_referral_points"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."backfill_agent_responses_for_assumption"(p_assumption_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."backfill_agent_responses_for_assumption"(p_assumption_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."backfill_basic_agent_response"(p_agent_id uuid, p_assumption_id uuid, p_assumption_text text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."backfill_basic_agent_response"(p_agent_id uuid, p_assumption_id uuid, p_assumption_text text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."ban_user_account"(target_user_id uuid, reason_param text, notes_param text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."ban_user_account"(target_user_id uuid, reason_param text, notes_param text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."ban_user_account"(target_user_id uuid, reason_param text, notes_param text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."calculate_accuracy_score"(p_predicted_verdict text, p_predicted_confidence integer, p_actual_outcome text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."calculate_accuracy_score"(p_predicted_verdict text, p_predicted_confidence integer, p_actual_outcome text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."can_verify_evidence"(p_workspace_id uuid, p_user_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."can_verify_evidence"(p_workspace_id uuid, p_user_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."can_verify_evidence"(p_workspace_id uuid, p_user_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."cancel_ownership_transfer"(p_request uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."cancel_ownership_transfer"(p_request uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."cancel_ownership_transfer"(p_request uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."check_and_award_achievements"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."check_and_award_achievements"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."check_and_award_achievements"(p_user_id uuid, p_stat_type text, p_stat_value integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."check_and_award_achievements"(p_user_id uuid, p_stat_type text, p_stat_value integer) TO service_role;
REVOKE EXECUTE ON FUNCTION public."check_username_available"(p_username text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."check_username_available"(p_username text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."check_username_available"(p_username text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."check_verification_eligibility"(user_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."check_verification_eligibility"(user_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."cleanup_outcome_evidence_before_workspace_delete"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."cleanup_outcome_evidence_before_workspace_delete"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."complete_teams_account_link"(p_token_hash text, p_poddle_user_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."complete_teams_account_link"(p_token_hash text, p_poddle_user_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."create_decision_snapshot"(p_workspace_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."create_decision_snapshot"(p_workspace_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."create_decision_snapshot"(p_workspace_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."create_external_decision_atomic"(p_actor uuid, p_details jsonb, p_paid boolean, p_expiry timestamp with time zone, p_plan text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."create_external_decision_atomic"(p_actor uuid, p_details jsonb, p_paid boolean, p_expiry timestamp with time zone, p_plan text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."create_first_signin_workspace"(p_user_id uuid, p_workspace_name text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."create_first_signin_workspace"(p_user_id uuid, p_workspace_name text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."create_mention_notification"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."create_mention_notification"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."create_organization"(p_name text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."create_organization"(p_name text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."create_organization"(p_name text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."create_organization_invite"(p_organization_id uuid, p_email text, p_role text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."create_organization_invite"(p_organization_id uuid, p_email text, p_role text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."decision_block_version_changes"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."decision_block_version_changes"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."decision_guard_approval_request"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."decision_guard_approval_request"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."decision_invalidate_on_material_change"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."decision_invalidate_on_material_change"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."decision_lifecycle_action"(p_workspace_id uuid, p_action text, p_note text, p_approver_user_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."decision_lifecycle_action"(p_workspace_id uuid, p_action text, p_note text, p_approver_user_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."decision_lifecycle_action"(p_workspace_id uuid, p_action text, p_note text, p_approver_user_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."decision_multi_action"(p_workspace_id uuid, p_action text, p_note text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."decision_multi_action"(p_workspace_id uuid, p_action text, p_note text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."decision_multi_action"(p_workspace_id uuid, p_action text, p_note text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."decision_multi_approval_guard"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."decision_multi_approval_guard"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."decision_multi_lifecycle_guard"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."decision_multi_lifecycle_guard"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."decision_multi_submit"(p_workspace_id uuid, p_approvers uuid[], p_note text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."decision_multi_submit"(p_workspace_id uuid, p_approvers uuid[], p_note text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."decision_multi_submit"(p_workspace_id uuid, p_approvers uuid[], p_note text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."decision_owner_signoff"(p_workspace_id uuid, p_note text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."decision_owner_signoff"(p_workspace_id uuid, p_note text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."decision_owner_signoff"(p_workspace_id uuid, p_note text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."enforce_beta_expiry_on_workspaces"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."enforce_beta_expiry_on_workspaces"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."enforce_decision_status_permission"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."enforce_decision_status_permission"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."enforce_membership_owner_consistency"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."enforce_membership_owner_consistency"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."enterprise_check_invite_seat"(p_organization_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."enterprise_check_invite_seat"(p_organization_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."enterprise_check_workspace_slot"(p_organization_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."enterprise_check_workspace_slot"(p_organization_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."enterprise_commercial_audit_write"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."enterprise_commercial_audit_write"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."enterprise_has_capability"(p_organization_id uuid, p_capability text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."enterprise_has_capability"(p_organization_id uuid, p_capability text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."enterprise_licence_action"(p_licence_id uuid, p_action text, p_months integer, p_new_authorized_users integer, p_new_max_workspaces integer, p_new_max_departments integer, p_new_ai_session_limit integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."enterprise_licence_action"(p_licence_id uuid, p_action text, p_months integer, p_new_authorized_users integer, p_new_max_workspaces integer, p_new_max_departments integer, p_new_ai_session_limit integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public."enterprise_licence_action"(p_licence_id uuid, p_action text, p_months integer, p_new_authorized_users integer, p_new_max_workspaces integer, p_new_max_departments integer, p_new_ai_session_limit integer) TO service_role;
REVOKE EXECUTE ON FUNCTION public."evaluate_decision_governance_policies"(p_workspace_id uuid, p_approval_cycle integer, p_bound boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."evaluate_decision_governance_policies"(p_workspace_id uuid, p_approval_cycle integer, p_bound boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public."evaluate_decision_governance_policies"(p_workspace_id uuid, p_approval_cycle integer, p_bound boolean) TO service_role;
REVOKE EXECUTE ON FUNCTION public."file_access_audit_for_caller"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."file_access_audit_for_caller"() TO authenticated;
GRANT EXECUTE ON FUNCTION public."file_access_audit_for_caller"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."generate_agent_response"(p_agent_id uuid, p_assumption_id uuid, p_assumption_text text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."generate_agent_response"(p_agent_id uuid, p_assumption_id uuid, p_assumption_text text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."generate_comprehensive_agent_response"(p_agent_id uuid, p_assumption_id uuid, p_assumption_text text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."generate_comprehensive_agent_response"(p_agent_id uuid, p_assumption_id uuid, p_assumption_text text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_admin_all_users"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_admin_all_users"() TO authenticated;
GRANT EXECUTE ON FUNCTION public."get_admin_all_users"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_admin_all_workspaces"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_admin_all_workspaces"() TO authenticated;
GRANT EXECUTE ON FUNCTION public."get_admin_all_workspaces"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_admin_user_workspaces"(target_user_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_admin_user_workspaces"(target_user_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."get_admin_user_workspaces"(target_user_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_all_users_contribution_stats"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_all_users_contribution_stats"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_all_users_moderation_info"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_all_users_moderation_info"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_all_users_referral_stats"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_all_users_referral_stats"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_all_users_workspace_pdf_stats"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_all_users_workspace_pdf_stats"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_benchmark_percentile"(p_category text, p_score integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_benchmark_percentile"(p_category text, p_score integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public."get_benchmark_percentile"(p_category text, p_score integer) TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_decision_benchmark_stats"(p_category text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_decision_benchmark_stats"(p_category text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."get_decision_benchmark_stats"(p_category text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_enterprise_ai_consumption_admin"(p_period_start date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_enterprise_ai_consumption_admin"(p_period_start date) TO authenticated;
GRANT EXECUTE ON FUNCTION public."get_enterprise_ai_consumption_admin"(p_period_start date) TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_follower_count"(user_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_follower_count"(user_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_following_count"(user_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_following_count"(user_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_invite_by_token"(p_token uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_invite_by_token"(p_token uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."get_invite_by_token"(p_token uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_my_complimentary_access"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_my_complimentary_access"() TO authenticated;
GRANT EXECUTE ON FUNCTION public."get_my_complimentary_access"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_my_training_contribution_count"(p_user_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_my_training_contribution_count"(p_user_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."get_my_training_contribution_count"(p_user_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_organization_ai_usage_summary"(p_organization_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_organization_ai_usage_summary"(p_organization_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."get_organization_ai_usage_summary"(p_organization_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_organization_decision_overview"(org_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_organization_decision_overview"(org_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."get_organization_decision_overview"(org_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_organization_governance_dashboard"(p_organization_id uuid, p_from timestamp with time zone, p_to timestamp with time zone) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_organization_governance_dashboard"(p_organization_id uuid, p_from timestamp with time zone, p_to timestamp with time zone) TO authenticated;
GRANT EXECUTE ON FUNCTION public."get_organization_governance_dashboard"(p_organization_id uuid, p_from timestamp with time zone, p_to timestamp with time zone) TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_organization_licence"(p_organization_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_organization_licence"(p_organization_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."get_organization_licence"(p_organization_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_organization_pattern_intelligence"(p_organization_id uuid, p_from timestamp with time zone, p_to timestamp with time zone) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_organization_pattern_intelligence"(p_organization_id uuid, p_from timestamp with time zone, p_to timestamp with time zone) TO authenticated;
GRANT EXECUTE ON FUNCTION public."get_organization_pattern_intelligence"(p_organization_id uuid, p_from timestamp with time zone, p_to timestamp with time zone) TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_organization_portfolio_health"(org_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_organization_portfolio_health"(org_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."get_organization_portfolio_health"(org_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_organization_role"(org_id uuid, uid uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_organization_role"(org_id uuid, uid uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."get_organization_role"(org_id uuid, uid uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_own_profile_sensitive"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_own_profile_sensitive"() TO authenticated;
GRANT EXECUTE ON FUNCTION public."get_own_profile_sensitive"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_pending_reports_count"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_pending_reports_count"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_profiles_sensitive_admin"(target_user_ids uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_profiles_sensitive_admin"(target_user_ids uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public."get_profiles_sensitive_admin"(target_user_ids uuid[]) TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_supabase_anon_key"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_supabase_anon_key"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_supabase_url"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_supabase_url"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_training_dataset_stats"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_training_dataset_stats"() TO authenticated;
GRANT EXECUTE ON FUNCTION public."get_training_dataset_stats"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_user_contribution_stats"(user_id_param uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_user_contribution_stats"(user_id_param uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_user_moderation_info"(user_id_param uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_user_moderation_info"(user_id_param uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_user_referral_stats"(user_id_param uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_user_referral_stats"(user_id_param uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_workspace_role"(p_workspace_id uuid, p_user_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_workspace_role"(p_workspace_id uuid, p_user_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."get_workspace_role"(p_workspace_id uuid, p_user_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."get_workspace_usage_stats"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_workspace_usage_stats"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."guard_dependent_record_legal_hold"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."guard_dependent_record_legal_hold"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."guard_direct_owner_change"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."guard_direct_owner_change"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."guard_external_decision_origin"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."guard_external_decision_origin"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."guard_external_provenance"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."guard_external_provenance"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."guard_outcome_audit_events"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."guard_outcome_audit_events"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."guard_outcome_metric_deletion"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."guard_outcome_metric_deletion"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."guard_outcome_metric_history"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."guard_outcome_metric_history"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."guard_profile_deletion_timestamp"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."guard_profile_deletion_timestamp"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."guard_workspace_legal_hold"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."guard_workspace_legal_hold"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."guard_workspace_organization"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."guard_workspace_organization"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."handle_email_confirmed"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."handle_email_confirmed"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."handle_new_assumption"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."handle_new_assumption"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."handle_new_assumption_challenge"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."handle_new_assumption_challenge"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."handle_new_forecast"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."handle_new_forecast"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."handle_new_risk"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."handle_new_risk"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."handle_new_scenario"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."handle_new_scenario"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."handle_new_user"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."handle_new_user"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."handle_new_user_account_status"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."handle_new_user_account_status"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."increment_assumption_share"(p_assumption_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."increment_assumption_share"(p_assumption_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."increment_assumption_share"(p_assumption_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."increment_assumption_view"(p_assumption_id uuid, p_session_id text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."increment_assumption_view"(p_assumption_id uuid, p_session_id text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."increment_assumption_view"(p_assumption_id uuid, p_session_id text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."increment_blog_view_count"(post_slug text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."increment_blog_view_count"(post_slug text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."increment_blog_view_count"(post_slug text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."increment_post_share"(p_post_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."increment_post_share"(p_post_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."increment_post_share"(p_post_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."increment_thread_view"(p_thread_id uuid, p_session_id text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."increment_thread_view"(p_thread_id uuid, p_session_id text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."is_admin"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."is_admin"() TO authenticated;
GRANT EXECUTE ON FUNCTION public."is_admin"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."is_current_user_admin"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."is_current_user_admin"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."is_decision_owner"(p_workspace_id uuid, p_user_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."is_decision_owner"(p_workspace_id uuid, p_user_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."is_decision_owner"(p_workspace_id uuid, p_user_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."is_evidence_reviewer"(p_workspace_id uuid, p_user_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."is_evidence_reviewer"(p_workspace_id uuid, p_user_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."is_evidence_reviewer"(p_workspace_id uuid, p_user_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."is_following"(follower_user_id uuid, following_user_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."is_following"(follower_user_id uuid, following_user_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."is_pod_member"(pod_uuid uuid, user_uuid uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."is_pod_member"(pod_uuid uuid, user_uuid uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."is_room_member"(room_id_param uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."is_room_member"(room_id_param uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."is_room_owner"(room_id_param uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."is_room_owner"(room_id_param uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."is_workspace_admin_or_owner"(p_workspace_id uuid, p_user_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."is_workspace_admin_or_owner"(p_workspace_id uuid, p_user_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."is_workspace_admin_or_owner"(p_workspace_id uuid, p_user_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."is_workspace_member"(p_workspace_id uuid, p_user_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."is_workspace_member"(p_workspace_id uuid, p_user_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."is_workspace_member"(p_workspace_id uuid, p_user_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."is_workspace_public"(p_workspace_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."is_workspace_public"(p_workspace_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."is_workspace_public"(p_workspace_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."link_decision_evidence_file"(p_claim_id uuid, p_evidence_file_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."link_decision_evidence_file"(p_claim_id uuid, p_evidence_file_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."link_decision_evidence_file"(p_claim_id uuid, p_evidence_file_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."list_organizations_admin"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."list_organizations_admin"() TO authenticated;
GRANT EXECUTE ON FUNCTION public."list_organizations_admin"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."list_workspace_action_item_history"(p_workspace uuid, p_limit integer, p_before timestamp with time zone) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."list_workspace_action_item_history"(p_workspace uuid, p_limit integer, p_before timestamp with time zone) TO authenticated;
GRANT EXECUTE ON FUNCTION public."list_workspace_action_item_history"(p_workspace uuid, p_limit integer, p_before timestamp with time zone) TO service_role;
REVOKE EXECUTE ON FUNCTION public."lock_decision_material_workspace"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."lock_decision_material_workspace"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."log_decision_evidence_link"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."log_decision_evidence_link"() TO authenticated;
GRANT EXECUTE ON FUNCTION public."log_decision_evidence_link"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."log_file_access_client_telemetry"(p_bucket text, p_action text, p_authorization_outcome text, p_workspace_id uuid, p_resource_id text, p_details jsonb, p_purpose text, p_correlation_id text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."log_file_access_client_telemetry"(p_bucket text, p_action text, p_authorization_outcome text, p_workspace_id uuid, p_resource_id text, p_details jsonb, p_purpose text, p_correlation_id text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."log_file_access_client_telemetry"(p_bucket text, p_action text, p_authorization_outcome text, p_workspace_id uuid, p_resource_id text, p_details jsonb, p_purpose text, p_correlation_id text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."log_workspace_creation"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."log_workspace_creation"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."lookup_referral_code"(p_code text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."lookup_referral_code"(p_code text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."lookup_referral_code"(p_code text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."manage_organization_retention"(p_organization_id uuid, p_action text, p_days integer, p_reason text, p_hold_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."manage_organization_retention"(p_organization_id uuid, p_action text, p_days integer, p_reason text, p_hold_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."manage_organization_retention"(p_organization_id uuid, p_action text, p_days integer, p_reason text, p_hold_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."normalize_decision_agent"(p_agent text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."normalize_decision_agent"(p_agent text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."notify_achievement_unlock"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."notify_achievement_unlock"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."notify_admins_on_ai_chat"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."notify_admins_on_ai_chat"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."notify_assumption_comment"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."notify_assumption_comment"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."notify_assumption_mention"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."notify_assumption_mention"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."notify_challenge_mention"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."notify_challenge_mention"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."notify_challenge_posted"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."notify_challenge_posted"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."notify_challenge_response"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."notify_challenge_response"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."notify_challenge_response_mention"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."notify_challenge_response_mention"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."notify_comment_mention"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."notify_comment_mention"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."notify_decision_approval_requested"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."notify_decision_approval_requested"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."notify_follow_email"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."notify_follow_email"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."notify_forecast_comment"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."notify_forecast_comment"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."notify_forecasters_on_outcome"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."notify_forecasters_on_outcome"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."notify_insight_added"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."notify_insight_added"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."notify_insight_comment"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."notify_insight_comment"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."notify_insight_reaction"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."notify_insight_reaction"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."notify_members_on_team_chat"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."notify_members_on_team_chat"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."notify_mention_email"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."notify_mention_email"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."notify_mentioned_members"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."notify_mentioned_members"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."notify_new_follower"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."notify_new_follower"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."notify_organization_invite_accepted"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."notify_organization_invite_accepted"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."notify_risk_comment"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."notify_risk_comment"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."notify_scenario_comment"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."notify_scenario_comment"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."protect_decision_material_identity"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."protect_decision_material_identity"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."protect_subscription_fields_profiles"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."protect_subscription_fields_profiles"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."protect_subscription_fields_workspaces"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."protect_subscription_fields_workspaces"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."provision_enterprise_licence"(p_account_id uuid, p_licence_type text, p_contract_id uuid, p_organization_id uuid, p_authorized_users integer, p_max_workspaces integer, p_max_departments integer, p_ai_session_limit integer, p_governance_capabilities jsonb, p_support_level text, p_access_start date, p_access_end date, p_notes text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."provision_enterprise_licence"(p_account_id uuid, p_licence_type text, p_contract_id uuid, p_organization_id uuid, p_authorized_users integer, p_max_workspaces integer, p_max_departments integer, p_ai_session_limit integer, p_governance_capabilities jsonb, p_support_level text, p_access_start date, p_access_end date, p_notes text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."provision_enterprise_licence"(p_account_id uuid, p_licence_type text, p_contract_id uuid, p_organization_id uuid, p_authorized_users integer, p_max_workspaces integer, p_max_departments integer, p_ai_session_limit integer, p_governance_capabilities jsonb, p_support_level text, p_access_start date, p_access_end date, p_notes text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."provision_enterprise_organization"(p_name text, p_account_id uuid, p_admin_email text, p_admin_role text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."provision_enterprise_organization"(p_name text, p_account_id uuid, p_admin_email text, p_admin_role text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."provision_enterprise_organization"(p_name text, p_account_id uuid, p_admin_email text, p_admin_role text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."provision_org_member_invite"(p_organization_id uuid, p_email text, p_role text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."provision_org_member_invite"(p_organization_id uuid, p_email text, p_role text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."provision_org_member_invite"(p_organization_id uuid, p_email text, p_role text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."recompute_calibration_for_forecasters"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."recompute_calibration_for_forecasters"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."record_decision_outcome_measurement"(p_workspace_id uuid, p_version_id uuid, p_metric_id uuid, p_measured_at timestamp with time zone, p_actual_value numeric, p_actual_text text, p_milestone_completed boolean, p_measurement_notes text, p_evidence_file_id uuid, p_source_reference text, p_evidence_description text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."record_decision_outcome_measurement"(p_workspace_id uuid, p_version_id uuid, p_metric_id uuid, p_measured_at timestamp with time zone, p_actual_value numeric, p_actual_text text, p_milestone_completed boolean, p_measurement_notes text, p_evidence_file_id uuid, p_source_reference text, p_evidence_description text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."record_decision_outcome_measurement"(p_workspace_id uuid, p_version_id uuid, p_metric_id uuid, p_measured_at timestamp with time zone, p_actual_value numeric, p_actual_text text, p_milestone_completed boolean, p_measurement_notes text, p_evidence_file_id uuid, p_source_reference text, p_evidence_description text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."record_decision_outcome_review"(p_workspace_id uuid, p_version_id uuid, p_overall_assessment text, p_executive_summary text, p_lessons_learned text, p_assumptions_validated text, p_assumptions_invalidated text, p_unexpected_outcomes text, p_corrective_actions text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."record_decision_outcome_review"(p_workspace_id uuid, p_version_id uuid, p_overall_assessment text, p_executive_summary text, p_lessons_learned text, p_assumptions_validated text, p_assumptions_invalidated text, p_unexpected_outcomes text, p_corrective_actions text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."record_decision_outcome_review"(p_workspace_id uuid, p_version_id uuid, p_overall_assessment text, p_executive_summary text, p_lessons_learned text, p_assumptions_validated text, p_assumptions_invalidated text, p_unexpected_outcomes text, p_corrective_actions text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."record_outcome_measurement_with_upload"(p_workspace_id uuid, p_version_id uuid, p_metric_id uuid, p_measured_at timestamp with time zone, p_storage_path text, p_original_name text, p_mime_type text, p_size_bytes bigint, p_sha256_hex text, p_actual_value numeric, p_actual_text text, p_milestone_completed boolean, p_measurement_notes text, p_source_reference text, p_evidence_description text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."record_outcome_measurement_with_upload"(p_workspace_id uuid, p_version_id uuid, p_metric_id uuid, p_measured_at timestamp with time zone, p_storage_path text, p_original_name text, p_mime_type text, p_size_bytes bigint, p_sha256_hex text, p_actual_value numeric, p_actual_text text, p_milestone_completed boolean, p_measurement_notes text, p_source_reference text, p_evidence_description text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."record_outcome_measurement_with_upload"(p_workspace_id uuid, p_version_id uuid, p_metric_id uuid, p_measured_at timestamp with time zone, p_storage_path text, p_original_name text, p_mime_type text, p_size_bytes bigint, p_sha256_hex text, p_actual_value numeric, p_actual_text text, p_milestone_completed boolean, p_measurement_notes text, p_source_reference text, p_evidence_description text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."refresh_training_pair_outcomes"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."refresh_training_pair_outcomes"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."register_decision_evidence_file"(p_workspace_id uuid, p_storage_path text, p_original_name text, p_mime_type text, p_size_bytes bigint, p_sha256_hex text, p_source_reference text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."register_decision_evidence_file"(p_workspace_id uuid, p_storage_path text, p_original_name text, p_mime_type text, p_size_bytes bigint, p_sha256_hex text, p_source_reference text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."register_decision_evidence_file"(p_workspace_id uuid, p_storage_path text, p_original_name text, p_mime_type text, p_size_bytes bigint, p_sha256_hex text, p_source_reference text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."register_external_evidence"(p_workspace_id uuid, p_statement text, p_source_kind text, p_source_name text, p_source_reference text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."register_external_evidence"(p_workspace_id uuid, p_statement text, p_source_kind text, p_source_name text, p_source_reference text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."register_external_evidence"(p_workspace_id uuid, p_statement text, p_source_kind text, p_source_name text, p_source_reference text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."reject_verification"(target_user_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."reject_verification"(target_user_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."reject_verification"(target_user_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."remove_decision_outcome_metric"(p_workspace_id uuid, p_metric_id uuid, p_reason text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."remove_decision_outcome_metric"(p_workspace_id uuid, p_metric_id uuid, p_reason text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."remove_decision_outcome_metric"(p_workspace_id uuid, p_metric_id uuid, p_reason text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."remove_organization_member"(p_organization_id uuid, p_user_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."remove_organization_member"(p_organization_id uuid, p_user_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."remove_organization_member"(p_organization_id uuid, p_user_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."replace_decision_outcome_metric"(p_workspace_id uuid, p_metric_id uuid, p_replacement jsonb, p_reason text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."replace_decision_outcome_metric"(p_workspace_id uuid, p_metric_id uuid, p_replacement jsonb, p_reason text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."replace_decision_outcome_metric"(p_workspace_id uuid, p_metric_id uuid, p_replacement jsonb, p_reason text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."request_account_deletion"(p_user_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."request_account_deletion"(p_user_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."request_account_deletion"(p_user_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."request_ownership_transfer"(p_type text, p_resource uuid, p_successor uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."request_ownership_transfer"(p_type text, p_resource uuid, p_successor uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."request_ownership_transfer"(p_type text, p_resource uuid, p_successor uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."request_reverification"(p_claim_id uuid, p_notes text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."request_reverification"(p_claim_id uuid, p_notes text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."request_reverification"(p_claim_id uuid, p_notes text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."restore_account"(p_user_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."restore_account"(p_user_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."restore_account"(p_user_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."reverify_decision_claim"(p_claim_id uuid, p_verification_method text, p_source_reference text, p_notes text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."reverify_decision_claim"(p_claim_id uuid, p_verification_method text, p_source_reference text, p_notes text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."reverify_decision_claim"(p_claim_id uuid, p_verification_method text, p_source_reference text, p_notes text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."revise_evidence_claim"(p_claim_id uuid, p_reason text, p_new_statement text, p_new_classification text, p_source_reference text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."revise_evidence_claim"(p_claim_id uuid, p_reason text, p_new_statement text, p_new_classification text, p_source_reference text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."revise_evidence_claim"(p_claim_id uuid, p_reason text, p_new_statement text, p_new_classification text, p_source_reference text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."revoke_customer_invitation"(p_invitation_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."revoke_customer_invitation"(p_invitation_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."revoke_customer_invitation"(p_invitation_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."save_decision_outcome_metric"(p_workspace_id uuid, p_metric jsonb, p_metric_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."save_decision_outcome_metric"(p_workspace_id uuid, p_metric jsonb, p_metric_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."save_decision_outcome_metric"(p_workspace_id uuid, p_metric jsonb, p_metric_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."save_decision_outcome_plan"(p_workspace_id uuid, p_objective text, p_review_date date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."save_decision_outcome_plan"(p_workspace_id uuid, p_objective text, p_review_date date) TO authenticated;
GRANT EXECUTE ON FUNCTION public."save_decision_outcome_plan"(p_workspace_id uuid, p_objective text, p_review_date date) TO service_role;
REVOKE EXECUTE ON FUNCTION public."set_workspace_organization"(p_workspace_id uuid, p_organization_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."set_workspace_organization"(p_workspace_id uuid, p_organization_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."set_workspace_organization"(p_workspace_id uuid, p_organization_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."suggest_usernames"(p_first_name text, p_last_name text, p_desired_username text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."suggest_usernames"(p_first_name text, p_last_name text, p_desired_username text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."suggest_usernames"(p_first_name text, p_last_name text, p_desired_username text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."suspend_user_account"(target_user_id uuid, reason_param text, duration_days integer, notes_param text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."suspend_user_account"(target_user_id uuid, reason_param text, duration_days integer, notes_param text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."suspend_user_account"(target_user_id uuid, reason_param text, duration_days integer, notes_param text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."sync_all_comment_counts"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."sync_all_comment_counts"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."sync_pattern_intelligence_on_workspace_delete"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."sync_pattern_intelligence_on_workspace_delete"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."teams_get_my_decisions"(p_microsoft_tenant_id text, p_microsoft_user_id text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."teams_get_my_decisions"(p_microsoft_tenant_id text, p_microsoft_user_id text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."toggle_challenge_vote"(p_challenge_id uuid, p_user_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."toggle_challenge_vote"(p_challenge_id uuid, p_user_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."trg_prevent_policy_delete"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."trg_prevent_policy_delete"() TO authenticated;
GRANT EXECUTE ON FUNCTION public."trg_prevent_policy_delete"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."trg_snapshot_governance_policy"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."trg_snapshot_governance_policy"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."trg_validate_governance_policy"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."trg_validate_governance_policy"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."trigger_agent_responses"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."trigger_agent_responses"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."trigger_enhanced_agent_responses"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."trigger_enhanced_agent_responses"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."unlink_decision_evidence_file"(p_claim_id uuid, p_evidence_file_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."unlink_decision_evidence_file"(p_claim_id uuid, p_evidence_file_id uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public."unlink_decision_evidence_file"(p_claim_id uuid, p_evidence_file_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public."unsuspend_user_account"(target_user_id uuid, reason_param text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."unsuspend_user_account"(target_user_id uuid, reason_param text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."unsuspend_user_account"(target_user_id uuid, reason_param text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."update_assumption_challenge_count"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."update_assumption_challenge_count"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."update_blog_posts_updated_at"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."update_blog_posts_updated_at"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."update_decision_dissent_count"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."update_decision_dissent_count"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."update_evidence_classification"(p_claim_id uuid, p_evidence_classification text, p_source_name text, p_source_reference text, p_supporting_document_ref text, p_supporting_notes text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."update_evidence_classification"(p_claim_id uuid, p_evidence_classification text, p_source_name text, p_source_reference text, p_supporting_document_ref text, p_supporting_notes text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."update_evidence_classification"(p_claim_id uuid, p_evidence_classification text, p_source_name text, p_source_reference text, p_supporting_document_ref text, p_supporting_notes text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."update_inbox_brief_updated_at"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."update_inbox_brief_updated_at"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."update_insight_comment_count"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."update_insight_comment_count"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."update_insight_like_count"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."update_insight_like_count"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."update_jobs_search_vector"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."update_jobs_search_vector"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."update_jobs_updated_at"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."update_jobs_updated_at"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."update_marketplace_items_search_vector"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."update_marketplace_items_search_vector"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."update_marketplace_items_updated_at"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."update_marketplace_items_updated_at"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."update_organization_member_role"(p_organization_id uuid, p_user_id uuid, p_new_role text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."update_organization_member_role"(p_organization_id uuid, p_user_id uuid, p_new_role text) TO authenticated;
GRANT EXECUTE ON FUNCTION public."update_organization_member_role"(p_organization_id uuid, p_user_id uuid, p_new_role text) TO service_role;
REVOKE EXECUTE ON FUNCTION public."update_pod_forecast_stats"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."update_pod_forecast_stats"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."update_pods_search_vector"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."update_pods_search_vector"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."update_post_comment_count"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."update_post_comment_count"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."update_post_like_count"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."update_post_like_count"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."update_posts_search_vector"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."update_posts_search_vector"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."update_response_vote_count"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."update_response_vote_count"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."update_stats_on_challenge_response"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."update_stats_on_challenge_response"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."update_stats_on_comment"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."update_stats_on_comment"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."update_stats_on_like"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."update_stats_on_like"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."update_stats_on_pod_join"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."update_stats_on_pod_join"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."update_stats_on_post"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."update_stats_on_post"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."update_user_challenge_streak"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."update_user_challenge_streak"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."update_user_reputation"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."update_user_reputation"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."update_user_streak"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."update_user_streak"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."update_workspace_updated_at"() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."update_workspace_updated_at"() TO service_role;
REVOKE EXECUTE ON FUNCTION public."user_has_thread_access"(p_thread_id uuid, p_user_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public."user_has_thread_access"(p_thread_id uuid, p_user_id uuid) TO service_role;
-- Roll back by default; change only after approved staging validation.

-- Run after proposed grants inside the same staging transaction.
-- Read-only assertion of expected effective permissions for all shared signatures.
DO $check$
DECLARE r record; f oid;
BEGIN
FOR r IN SELECT * FROM (VALUES
('public."normalize_agent_text"(txt text)',true,true,true),
('public."agent_content_hash"(txt text)',true,true,true),
('public."contains_business_terms"(text_content text)',true,true,true),
('public."contains_scale_terms"(text_content text)',true,true,true),
('public."update_decision_thread_timestamp"()',true,true,true),
('public."contains_tech_terms"(text_content text)',true,true,true),
('public."calculate_contextual_probability"(text_content text, agent_bias integer)',true,true,true),
('public."decision_material_content_base"(p_workspace_id uuid)',false,false,true),
('public."decision_guard_approval_request"()',false,false,true),
('public."generate_slug"(input_text text)',true,true,true),
('public."enforce_membership_owner_consistency"()',false,false,true),
('public."update_jobs_updated_at"()',false,false,true),
('public."check_username_available"(p_username text)',false,true,true),
('public."suspend_user_account"(target_user_id uuid, reason_param text, duration_days integer, notes_param text)',false,true,true),
('public."get_workspace_role"(p_workspace_id uuid, p_user_id uuid)',false,true,true),
('public."set_post_slug"()',true,true,true),
('public."set_discussion_slug"()',true,true,true),
('public."get_pending_reports_count"()',false,false,true),
('public."update_jobs_search_vector"()',false,false,true),
('public."update_pods_search_vector"()',false,false,true),
('public."update_profiles_search_vector"()',true,true,true),
('public."update_user_streak"()',false,false,true),
('public."backfill_agent_responses_for_assumption"(p_assumption_id uuid)',false,false,true),
('public."backfill_basic_agent_response"(p_agent_id uuid, p_assumption_id uuid, p_assumption_text text)',false,false,true),
('public."extract_numbers"(text_content text)',true,true,true),
('public."decision_multi_submit"(p_workspace_id uuid, p_approvers uuid[], p_note text)',false,true,true),
('public."decision_multi_action"(p_workspace_id uuid, p_action text, p_note text)',false,true,true),
('public."decision_multi_lifecycle_guard"()',false,false,true),
('public."create_mention_notification"()',false,false,true),
('public."generate_agent_conversation_reply"(p_agent_id uuid, p_user_message text, p_assumption_context text)',true,true,true),
('public."update_post_comments_updated_at"()',true,true,true),
('public."notify_forecast_comment"()',false,false,true),
('public."enterprise_commercial_audit_write"()',false,false,true),
('public."complete_teams_account_link"(p_token_hash text, p_poddle_user_id uuid)',false,false,true),
('public."provision_enterprise_licence"(p_account_id uuid, p_licence_type text, p_contract_id uuid, p_organization_id uuid, p_authorized_users integer, p_max_workspaces integer, p_max_departments integer, p_ai_session_limit integer, p_governance_capabilities jsonb, p_support_level text, p_access_start date, p_access_end date, p_notes text)',false,true,true),
('public."teams_get_my_decisions"(p_microsoft_tenant_id text, p_microsoft_user_id text)',false,false,true),
('public."enterprise_licence_action"(p_licence_id uuid, p_action text, p_months integer, p_new_authorized_users integer, p_new_max_workspaces integer, p_new_max_departments integer, p_new_ai_session_limit integer)',false,true,true),
('public."get_organization_licence"(p_organization_id uuid)',false,true,true),
('public."manage_organization_retention"(p_organization_id uuid, p_action text, p_days integer, p_reason text, p_hold_id uuid)',false,true,true),
('public."increment_assumption_view"(p_assumption_id uuid, p_session_id text)',false,true,true),
('public."list_organizations_admin"()',false,true,true),
('public."increment_assumption_share"(p_assumption_id uuid)',false,true,true),
('public."increment_post_share"(p_post_id uuid)',false,true,true),
('public."is_workspace_admin_or_owner"(p_workspace_id uuid, p_user_id uuid)',false,true,true),
('public."is_decision_owner"(p_workspace_id uuid, p_user_id uuid)',false,true,true),
('public."is_evidence_reviewer"(p_workspace_id uuid, p_user_id uuid)',false,true,true),
('public."can_verify_evidence"(p_workspace_id uuid, p_user_id uuid)',false,true,true),
('public."decision_lifecycle_action"(p_workspace_id uuid, p_action text, p_note text, p_approver_user_id uuid)',false,true,true),
('public."guard_external_decision_origin"()',false,false,true),
('public."reverify_decision_claim"(p_claim_id uuid, p_verification_method text, p_source_reference text, p_notes text)',false,true,true),
('public."register_external_evidence"(p_workspace_id uuid, p_statement text, p_source_kind text, p_source_name text, p_source_reference text)',false,true,true),
('public."update_evidence_classification"(p_claim_id uuid, p_evidence_classification text, p_source_name text, p_source_reference text, p_supporting_document_ref text, p_supporting_notes text)',false,true,true),
('public."is_workspace_member"(p_workspace_id uuid, p_user_id uuid)',false,true,true),
('public."guard_external_provenance"()',false,false,true),
('public."count_recent_agent_posts_with_phrase"(phrase text, hours integer)',true,true,true),
('public."create_external_decision_atomic"(p_actor uuid, p_details jsonb, p_paid boolean, p_expiry timestamp with time zone, p_plan text)',false,false,true),
('public."revise_evidence_claim"(p_claim_id uuid, p_reason text, p_new_statement text, p_new_classification text, p_source_reference text)',false,true,true),
('public."get_my_complimentary_access"()',false,true,true),
('public."decision_owner_signoff"(p_workspace_id uuid, p_note text)',false,true,true),
('public."assess_organization_retention"(p_organization_id uuid)',false,true,true),
('public."guard_workspace_legal_hold"()',false,false,true),
('public."guard_workspace_organization"()',false,false,true),
('public."assign_idea_scores"()',true,true,true),
('public."get_digest_recipients"()',false,false,true),
('public."sync_agent_prediction_to_entity"()',true,true,true),
('public."toggle_challenge_vote"(p_challenge_id uuid, p_user_id uuid)',false,false,true),
('public."guard_dependent_record_legal_hold"()',false,false,true),
('public."get_organization_governance_dashboard"(p_organization_id uuid, p_from timestamp with time zone, p_to timestamp with time zone)',false,true,true),
('public."update_inbox_brief_updated_at"()',false,false,true),
('public."get_organization_pattern_intelligence"(p_organization_id uuid, p_from timestamp with time zone, p_to timestamp with time zone)',false,true,true),
('public."normalize_decision_agent"(p_agent text)',false,false,true),
('public."provision_org_member_invite"(p_organization_id uuid, p_email text, p_role text)',false,true,true),
('public."decision_material_content"(p_workspace_id uuid)',false,false,true),
('public."decision_material_hash"(p_workspace_id uuid)',false,false,true),
('public."update_blog_posts_updated_at"()',false,false,true),
('public."increment_blog_view_count"(post_slug text)',false,true,true),
('public."assert_outcome_planning_access"(p_workspace_id uuid)',false,false,true),
('public."save_decision_outcome_plan"(p_workspace_id uuid, p_objective text, p_review_date date)',false,true,true),
('public."add_war_room_discussed_item"(p_workspace_id uuid, p_item_key text)',false,false,true),
('public."replace_ai_action_items"(p_workspace uuid, p_actor uuid, p_items jsonb)',false,false,true),
('public."save_decision_outcome_metric"(p_workspace_id uuid, p_metric jsonb, p_metric_id uuid)',false,true,true),
('public."log_workspace_creation"()',false,false,true),
('public."decision_outcome_material_content"(p_workspace_id uuid)',false,false,true),
('public."guard_outcome_audit_events"()',false,false,true),
('public."get_all_users_contribution_stats"()',false,false,true),
('public."get_workspace_usage_stats"()',false,false,true),
('public."remove_decision_outcome_metric"(p_workspace_id uuid, p_metric_id uuid, p_reason text)',false,true,true),
('public."provision_enterprise_organization"(p_name text, p_account_id uuid, p_admin_email text, p_admin_role text)',false,true,true),
('public."lookup_referral_code"(p_code text)',false,true,true),
('public."replace_decision_outcome_metric"(p_workspace_id uuid, p_metric_id uuid, p_replacement jsonb, p_reason text)',false,true,true),
('public."guard_outcome_metric_history"()',false,false,true),
('public."guard_outcome_metric_deletion"()',false,false,true),
('public."list_workspace_action_item_history"(p_workspace uuid, p_limit integer, p_before timestamp with time zone)',false,true,true),
('public."protect_subscription_fields_profiles"()',false,false,true),
('public."decision_multi_approval_guard"()',false,false,true),
('public."decision_invalidate_on_material_change"()',false,false,true),
('public."protect_subscription_fields_workspaces"()',false,false,true),
('public."cleanup_outcome_evidence_before_workspace_delete"()',false,false,true),
('public."log_organization_invite_event"(p_organization_id uuid, p_invitation_id uuid, p_action text, p_details jsonb)',false,false,true),
('public."lock_decision_material_workspace"()',false,false,true),
('public."audit_organization_invite_change"()',true,true,true),
('public."protect_decision_material_identity"()',false,false,true),
('public."increment_daily_ai_usage"(p_user_id uuid, p_date date)',false,false,true),
('public."record_decision_outcome_measurement"(p_workspace_id uuid, p_version_id uuid, p_metric_id uuid, p_measured_at timestamp with time zone, p_actual_value numeric, p_actual_text text, p_milestone_completed boolean, p_measurement_notes text, p_evidence_file_id uuid, p_source_reference text, p_evidence_description text)',false,true,true),
('public."get_benchmark_percentile"(p_category text, p_score integer)',false,true,true),
('public."record_outcome_measurement_with_upload"(p_workspace_id uuid, p_version_id uuid, p_metric_id uuid, p_measured_at timestamp with time zone, p_storage_path text, p_original_name text, p_mime_type text, p_size_bytes bigint, p_sha256_hex text, p_actual_value numeric, p_actual_text text, p_milestone_completed boolean, p_measurement_notes text, p_source_reference text, p_evidence_description text)',false,true,true),
('public."revoke_customer_invitation"(p_invitation_id uuid)',false,true,true),
('public."record_decision_outcome_review"(p_workspace_id uuid, p_version_id uuid, p_overall_assessment text, p_executive_summary text, p_lessons_learned text, p_assumptions_validated text, p_assumptions_invalidated text, p_unexpected_outcomes text, p_corrective_actions text)',false,true,true),
('public."before_user_created_invitation_check"(event jsonb)',false,false,true),
('public."check_and_award_achievements"()',false,false,true),
('public."is_admin"()',false,true,true),
('public."get_all_users_workspace_pdf_stats"()',false,false,true),
('public."admin_delete_assumption"(assumption_id_param uuid)',false,false,true),
('public."get_admin_all_workspaces"()',false,true,true),
('public."get_admin_user_workspaces"(target_user_id uuid)',false,true,true),
('public."delete_user_account"(target_user_id uuid)',false,false,true),
('public."create_workspace_invite"(p_workspace_id uuid, p_invited_email text, p_invited_by uuid)',false,false,true),
('public."unsuspend_user_account"(target_user_id uuid, reason_param text)',false,true,true),
('public."get_decision_benchmark_stats"(p_category text)',false,true,true),
('public."get_my_training_contribution_count"(p_user_id uuid)',false,true,true),
('public."get_training_dataset_stats"()',false,true,true),
('public."sync_all_comment_counts"()',false,false,true),
('public."get_admin_all_users"()',false,true,true),
('public."admin_delete_challenge_response"(response_id_param uuid)',false,false,true),
('public."ban_user_account"(target_user_id uuid, reason_param text, notes_param text)',false,true,true),
('public."notify_challenge_response_mention"()',false,false,true),
('public."prevent_workspace_membership_identity_changes"()',true,true,true),
('public."admin_delete_challenge"(challenge_id_param uuid)',false,false,true),
('public."_enterprise_entitlement_core"(p_organization_id uuid)',false,false,true),
('public."get_follower_count"(user_id uuid)',false,false,true),
('public."enterprise_evaluate_usage_alerts"(p_organization_id uuid, p_period_start date)',false,false,true),
('public."resolve_organization_entitlement_system"(p_organization_id uuid)',false,false,true),
('public."enterprise_has_capability"(p_organization_id uuid, p_capability text)',false,false,true),
('public."enterprise_check_workspace_slot"(p_organization_id uuid)',false,false,true),
('public."enterprise_check_invite_seat"(p_organization_id uuid)',false,false,true),
('public."enterprise_consume_ai_session"(p_organization_id uuid, p_workspace_id uuid, p_user_id uuid, p_idempotency_key text)',false,false,true),
('public."resolve_organization_entitlement"(p_organization_id uuid)',true,true,true),
('public."get_organization_entitlement_summary"(p_organization_id uuid)',true,true,true),
('public."list_enterprise_entitlements_admin"()',true,true,true),
('public."notify_assumption_mention"()',false,false,true),
('public."notify_challenge_mention"()',false,false,true),
('public."notify_challenge_posted"()',false,false,true),
('public."consume_war_room_session"(p_workspace_id uuid, p_plan text)',false,false,true),
('public."notify_challenge_response"()',false,false,true),
('public."touch_domain_owners_updated_at"()',true,true,true),
('public."is_workspace_public"(p_workspace_id uuid)',false,true,true),
('public."enterprise_reserve_ai_session"(p_organization_id uuid, p_workspace_id uuid, p_user_id uuid, p_operation_type text, p_idempotency_key text)',false,false,true),
('public."enforce_beta_expiry_on_workspaces"()',false,false,true),
('public."notify_comment_mention"()',false,false,true),
('public."enterprise_finalize_ai_consumption"(p_reservation_id uuid, p_provider text, p_model text, p_input_tokens integer, p_output_tokens integer, p_session_id text, p_estimated_cost_usd numeric)',false,false,true),
('public."get_organization_role"(org_id uuid, uid uuid)',false,true,true),
('public."restore_account"(p_user_id uuid)',false,true,true),
('public."is_current_user_admin"()',false,false,true),
('public."notify_follow_email"()',false,false,true),
('public."enterprise_reconcile_ai_consumption"(p_reservation_id uuid, p_outcome text)',false,false,true),
('public."enterprise_record_infrastructure_failure"(p_organization_id uuid, p_operation_type text, p_detail text)',false,false,true),
('public."get_enterprise_ai_consumption_admin"(p_period_start date)',false,true,true),
('public."get_organization_ai_usage_summary"(p_organization_id uuid)',false,true,true),
('public."create_organization"(p_name text)',false,true,true),
('public."create_organization_invite"(p_organization_id uuid, p_email text, p_role text)',false,false,true),
('public."accept_organization_invite"(p_token uuid)',false,true,true),
('public."notify_new_follower"()',false,false,true),
('public."remove_organization_member"(p_organization_id uuid, p_user_id uuid)',false,true,true),
('public."process_synthesis_queue"()',false,false,true),
('public."get_workspace_war_room_usage"(p_workspace_id uuid)',false,true,true),
('public."handle_email_confirmed"()',false,false,true),
('public."handle_new_user"()',false,false,true),
('public."set_workspace_organization"(p_workspace_id uuid, p_organization_id uuid)',false,true,true),
('public."update_assumption_challenge_count"()',false,false,true),
('public."get_profiles_sensitive_admin"(target_user_ids uuid[])',false,true,true),
('public."get_own_profile_sensitive"()',false,true,true),
('public."enterprise_record_ai_consumption_system"(p_organization_id uuid, p_workspace_id uuid, p_user_id uuid, p_operation_type text, p_provider text, p_model text, p_input_tokens integer, p_output_tokens integer, p_session_id text, p_estimated_cost_usd numeric, p_outcome text, p_reservation_key text)',false,false,true),
('public."update_decision_dissent_count"()',false,false,true),
('public."guard_governance_audit_events"()',true,true,true),
('public."update_user_challenge_streak"()',false,false,true),
('public."update_user_reputation"()',false,false,true),
('public."update_workspace_updated_at"()',false,false,true),
('public."admin_delete_forecast"(forecast_id_param uuid)',false,false,true),
('public."admin_delete_risk"(risk_id_param uuid)',false,false,true),
('public."admin_delete_scenario"(scenario_id_param uuid)',false,false,true),
('public."award_referral_points"()',false,false,true),
('public."calculate_accuracy_score"(p_predicted_verdict text, p_predicted_confidence integer, p_actual_outcome text)',false,false,true),
('public."check_and_award_achievements"(p_user_id uuid, p_stat_type text, p_stat_value integer)',false,false,true),
('public."check_verification_eligibility"(user_id uuid)',false,false,true),
('public."cleanup_orphaned_auth_users"()',false,false,true),
('public."create_first_signin_workspace"(p_user_id uuid, p_workspace_name text)',false,false,true),
('public."cleanup_expired_deletions"()',false,false,true),
('public."get_agent_conversation_history"(p_user_id uuid, p_assumption_id uuid, p_agent_id uuid, p_limit integer)',false,false,true),
('public."get_all_users_moderation_info"()',false,false,true),
('public."get_all_users_referral_stats"()',false,false,true),
('public."get_following_count"(user_id uuid)',false,false,true),
('public."get_supabase_anon_key"()',false,false,true),
('public."get_supabase_url"()',false,false,true),
('public."get_user_contribution_stats"(user_id_param uuid)',false,false,true),
('public."get_user_moderation_info"(user_id_param uuid)',false,false,true),
('public."get_user_referral_stats"(user_id_param uuid)',false,false,true),
('public."handle_new_assumption"()',false,false,true),
('public."handle_new_assumption_challenge"()',false,false,true),
('public."handle_new_forecast"()',false,false,true),
('public."handle_new_risk"()',false,false,true),
('public."handle_new_scenario"()',false,false,true),
('public."handle_new_user_account_status"()',false,false,true),
('public."increment_thread_view"(p_thread_id uuid, p_session_id text)',false,false,true),
('public."is_following"(follower_user_id uuid, following_user_id uuid)',false,false,true),
('public."is_pod_member"(pod_uuid uuid, user_uuid uuid)',false,false,true),
('public."is_room_member"(room_id_param uuid)',false,false,true),
('public."is_room_owner"(room_id_param uuid)',false,false,true),
('public."notify_achievement_unlock"()',false,false,true),
('public."notify_admins_on_ai_chat"()',false,false,true),
('public."notify_assumption_comment"()',false,false,true),
('public."notify_forecasters_on_outcome"()',false,false,true),
('public."notify_insight_added"()',false,false,true),
('public."notify_insight_comment"()',false,false,true),
('public."notify_insight_reaction"()',false,false,true),
('public."notify_members_on_team_chat"()',false,false,true),
('public."notify_mention_email"()',false,false,true),
('public."notify_mentioned_members"()',false,false,true),
('public."notify_risk_comment"()',false,false,true),
('public."notify_scenario_comment"()',false,false,true),
('public."pg_authid_delete_user"(p_user_id uuid)',false,false,true),
('public."recompute_calibration_for_forecasters"()',false,false,true),
('public."request_account_deletion"(p_user_id uuid)',false,true,true),
('public."refresh_training_pair_outcomes"()',false,false,true),
('public."sync_pattern_intelligence_on_workspace_delete"()',false,false,true),
('public."enforce_decision_status_permission"()',false,false,true),
('public."update_insight_comment_count"()',false,false,true),
('public."update_insight_like_count"()',false,false,true),
('public."update_marketplace_items_search_vector"()',false,false,true),
('public."update_marketplace_items_updated_at"()',false,false,true),
('public."update_pod_forecast_stats"()',false,false,true),
('public."update_post_comment_count"()',false,false,true),
('public."update_post_like_count"()',false,false,true),
('public."update_posts_search_vector"()',false,false,true),
('public."update_response_vote_count"()',false,false,true),
('public."update_stats_on_challenge_response"()',false,false,true),
('public."update_stats_on_comment"()',false,false,true),
('public."update_stats_on_like"()',false,false,true),
('public."update_stats_on_pod_join"()',false,false,true),
('public."update_stats_on_post"()',false,false,true),
('public."user_has_thread_access"(p_thread_id uuid, p_user_id uuid)',false,false,true),
('public."generate_agent_response"(p_agent_id uuid, p_assumption_id uuid, p_assumption_text text)',false,false,true),
('public."generate_comprehensive_agent_response"(p_agent_id uuid, p_assumption_id uuid, p_assumption_text text)',false,false,true),
('public."trigger_agent_responses"()',false,false,true),
('public."trigger_enhanced_agent_responses"()',false,false,true),
('public."suggest_usernames"(p_first_name text, p_last_name text, p_desired_username text)',false,true,true),
('public."get_organization_portfolio_health"(org_id uuid)',false,true,true),
('public."get_organization_decision_overview"(org_id uuid)',false,true,true),
('public."get_invite_by_token"(p_token uuid)',false,true,true),
('public."request_reverification"(p_claim_id uuid, p_notes text)',false,true,true),
('public."file_access_audit_for_caller"()',false,true,true),
('public."calculate_realistic_confidence"(p_agent_name text, p_assumption_text text, p_has_numbers boolean, p_has_specifics boolean)',true,true,true),
('public."contains_future_date"(text_content text)',true,true,true),
('public."contains_percentage"(text_content text)',true,true,true),
('public."extract_keywords"(text_content text)',true,true,true),
('public."approve_verification"(target_user_id uuid)',false,true,true),
('public."get_organization_invite_by_token"(p_token uuid)',true,true,true),
('public."reject_verification"(target_user_id uuid)',false,true,true),
('public."notify_organization_invite_accepted"()',false,false,true),
('public."log_file_access_client_telemetry"(p_bucket text, p_action text, p_authorization_outcome text, p_workspace_id uuid, p_resource_id text, p_details jsonb, p_purpose text, p_correlation_id text)',false,true,true),
('public."create_decision_snapshot"(p_workspace_id uuid)',false,true,true),
('public."link_decision_evidence_file"(p_claim_id uuid, p_evidence_file_id uuid)',false,true,true),
('public."notify_decision_approval_requested"()',false,false,true),
('public."register_decision_evidence_file"(p_workspace_id uuid, p_storage_path text, p_original_name text, p_mime_type text, p_size_bytes bigint, p_sha256_hex text, p_source_reference text)',false,true,true),
('public."log_decision_evidence_link"()',false,true,true),
('public."log_file_access_backend"(p_actor_id uuid, p_bucket text, p_action text, p_authorization_outcome text, p_workspace_id uuid, p_resource_id text, p_details jsonb, p_origin text)',false,false,true),
('public."unlink_decision_evidence_file"(p_claim_id uuid, p_evidence_file_id uuid)',false,true,true),
('public."guard_profile_deletion_timestamp"()',false,false,true),
('public."evaluate_decision_governance_policies"(p_workspace_id uuid, p_approval_cycle integer, p_bound boolean)',false,true,true),
('public."guard_direct_owner_change"()',false,false,true),
('public."trg_prevent_policy_delete"()',false,true,true),
('public."decision_block_version_changes"()',false,false,true),
('public."cancel_ownership_transfer"(p_request uuid)',false,true,true),
('public."request_ownership_transfer"(p_type text, p_resource uuid, p_successor uuid)',false,true,true),
('public."trg_snapshot_governance_policy"()',false,false,true),
('public."trg_validate_governance_policy"()',false,false,true),
('public."trg_protect_policy_versions"()',true,true,true),
('public."accept_ownership_transfer"(p_request uuid)',false,true,true),
('public."update_organization_member_role"(p_organization_id uuid, p_user_id uuid, p_new_role text)',false,true,true),
('public."record_enterprise_enquiry_rate_limit"(p_ip_hash text, p_window_minutes integer, p_max integer)',true,true,true)
) AS expected(signature,anon_ok,auth_ok,service_ok) LOOP
 f := to_regprocedure(r.signature);
 IF f IS NULL THEN RAISE EXCEPTION 'Missing function: %',r.signature; END IF;
 IF has_function_privilege('anon',f,'EXECUTE') IS DISTINCT FROM r.anon_ok OR has_function_privilege('authenticated',f,'EXECUTE') IS DISTINCT FROM r.auth_ok OR has_function_privilege('service_role',f,'EXECUTE') IS DISTINCT FROM r.service_ok THEN
 RAISE EXCEPTION 'Permission mismatch: %',r.signature;
 END IF;
END LOOP;
END $check$;

SELECT 'permission assertions passed' AS validation_result;
ROLLBACK;
