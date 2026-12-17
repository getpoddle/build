CREATE OR REPLACE FUNCTION public.update_evidence_classification(p_claim_id uuid, p_evidence_classification text DEFAULT NULL::text, p_source_name text DEFAULT NULL::text, p_source_reference text DEFAULT NULL::text, p_supporting_document_ref text DEFAULT NULL::text, p_supporting_notes text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
v_workspace_id uuid;
v_uid uuid := auth.uid();
BEGIN
IF v_uid IS NULL THEN
RAISE EXCEPTION 'Not signed in';
END IF;

IF p_evidence_classification IS NOT NULL AND p_evidence_classification NOT IN (
'verified_fact', 'reported_fact', 'assumption', 'ai_inference', 'unverified_claim'
) THEN
RAISE EXCEPTION 'Invalid evidence classification';
END IF;

SELECT workspace_id INTO v_workspace_id FROM decision_claims WHERE id = p_claim_id;

IF v_workspace_id IS NULL THEN
RAISE EXCEPTION 'Claim not found';
END IF;

IF public.can_verify_evidence(v_workspace_id, v_uid) IS NOT TRUE THEN
RAISE EXCEPTION 'You are not authorized to classify evidence in this workspace';
END IF;

IF p_evidence_classification = 'verified_fact' THEN
RAISE EXCEPTION 'Use the verification workflow to mark a claim as a verified fact';
END IF;



    PERFORM 1
    FROM public.workspaces
    WHERE id = v_workspace_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Workspace not found';
    END IF;

    IF public.can_verify_evidence(
        v_workspace_id, v_uid
    ) IS NOT TRUE THEN

        RAISE EXCEPTION
            'Not authorized to classify evidence'
            USING ERRCODE = '42501';

    END IF;

    PERFORM 1
    FROM public.decision_claims
    WHERE id = p_claim_id
      AND workspace_id = v_workspace_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Claim not found';
    END IF;

    UPDATE decision_claims SET
verification_status = CASE WHEN (p_evidence_classification IS NOT NULL AND p_evidence_classification IS DISTINCT FROM evidence_classification) OR (p_source_name IS NOT NULL AND p_source_name IS DISTINCT FROM source_name) OR (p_source_reference IS NOT NULL AND p_source_reference IS DISTINCT FROM source_reference) OR (p_supporting_document_ref IS NOT NULL AND p_supporting_document_ref IS DISTINCT FROM supporting_document_ref) OR (p_supporting_notes IS NOT NULL AND p_supporting_notes IS DISTINCT FROM supporting_notes) THEN 'pending' ELSE verification_status END,


evidence_classification = COALESCE(p_evidence_classification, evidence_classification),
source_name = COALESCE(p_source_name, source_name),
source_reference = COALESCE(p_source_reference, source_reference),
supporting_document_ref = COALESCE(p_supporting_document_ref, supporting_document_ref),
supporting_notes = COALESCE(p_supporting_notes, supporting_notes),
last_reviewed_at = now()
WHERE id = p_claim_id;
END;
$function$
;
