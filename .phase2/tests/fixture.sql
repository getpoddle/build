-- Shared fixture builder: creates org, members, workspace, lifecycle and
-- policy rows for the correction tests. Call per execute_sql session after
-- wrapping in BEGIN ... ROLLBACK.
-- Returns fixture ids via a temp view (fixture_ids).

CREATE TEMP TABLE fixture_ids AS
WITH org AS (
  INSERT INTO public.organizations (id, name, slug, owner_id, require_approval_for_commit)
  VALUES ('11111111-1111-4111-8111-111111111111', 'PH2TEST Org', 'ph2test-org-x', '5c3d2a21-083f-4e7c-b8d0-5378af07a8d0'::uuid, false)
  ON CONFLICT (id) DO NOTHING
  RETURNING id
)
SELECT
  '11111111-1111-4111-8111-111111111111'::uuid AS org_id,
  '22222222-2222-4222-8222-222222222222'::uuid AS ws_id,
  '5c3d2a21-083f-4e7c-b8d0-5378af07a8d0'::uuid AS u1_owner,
  'c4131077-bdc7-4797-93ab-797562253014'::uuid AS u2_authority_a,
  '6cd25f39-55bf-49a6-8726-5b3cb9821afc'::uuid AS u3_authority_b,
  'ee51ce2a-c8e8-4201-89ce-a24b1e679bed'::uuid AS u4_extra,
  '94efacdc-d6d9-4973-9215-2f2ac3edecbf'::uuid AS u5_foreign;

-- members
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
('22222222-2222-4222-8222-222222222222', '5c3d2a21-083f-4e7c-b8d0-5378af07a8d0', 'owner'),
('22222222-2222-4222-8222-222222222222', 'c4131077-bdc7-4797-93ab-797562253014', 'admin'),
('22222222-2222-4222-8222-222222222222', '6cd25f39-55bf-49a6-8726-5b3cb9821afc', 'admin'),
('22222222-2222-4222-8222-222222222222', 'ee51ce2a-c8e8-4201-89ce-a24b1e679bed', 'admin')
ON CONFLICT DO NOTHING;

-- workspace (org-scoped decision, category 'financial')
INSERT INTO public.workspaces (id, name, owner_id, workspace_type, is_encrypted, plan, subscription_status, seats, decision_category, decision_status, is_public, organization_id, source)
VALUES ('22222222-2222-4222-8222-222222222222', 'PH2TEST Decision', '5c3d2a21-083f-4e7c-b8d0-5378af07a8d0', 'decision', false, 'free', 'active', 1, 'financial', 'draft', false, '11111111-1111-4111-8111-111111111111', 'direct')
ON CONFLICT (id) DO NOTHING;

-- lifecycle row (draft, cycle 0)
INSERT INTO public.decision_lifecycles (workspace_id) VALUES ('22222222-2222-4222-8222-222222222222') ON CONFLICT DO NOTHING;

-- profiles for name fallback
INSERT INTO public.profiles (id, email, full_name) VALUES
('5c3d2a21-083f-4e7c-b8d0-5378af07a8d0', 'ph2test-u1@example.com', 'PH2 Owner'),
('c4131077-bdc7-4797-93ab-797562253014', 'ph2test-u2@example.com', 'PH2 Authority A'),
('6cd25f39-55bf-49a6-8726-5b3cb9821afc', 'ph2test-u3@example.com', 'PH2 Authority B'),
('ee51ce2a-c8e8-4201-89ce-a24b1e679bed', 'ph2test-u4@example.com', 'PH2 Extra')
ON CONFLICT (id) DO NOTHING;
