CREATE OR REPLACE FUNCTION public.register_decision_evidence_file(p_workspace_id uuid, p_storage_path text, p_original_name text, p_mime_type text, p_size_bytes bigint, p_sha256_hex text, p_source_reference text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_id uuid; v_obj storage.objects%ROWTYPE;
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_workspace_member(p_workspace_id, auth.uid()) THEN
  RAISE EXCEPTION 'Not authorized for workspace';
 END IF;
 IF p_storage_path !~ ('^' || p_workspace_id::text || '/' || auth.uid()::text ||
                       '/[0-9a-f-]{36}\.[a-z0-9]+$') THEN
  RAISE EXCEPTION 'Invalid evidence path';
 END IF;
 SELECT * INTO v_obj FROM storage.objects
 WHERE bucket_id='decision-evidence' AND name=p_storage_path;
 IF NOT FOUND THEN RAISE EXCEPTION 'Upload not found'; END IF;
 IF p_size_bytes IS NULL OR p_mime_type IS NULL OR p_sha256_hex IS NULL OR p_storage_path IS NULL THEN RAISE EXCEPTION 'Required file metadata missing'; END IF;
 IF coalesce(v_obj.metadata->>'size','') !~ '^[0-9]+$' THEN RAISE EXCEPTION 'Stored file size unavailable'; END IF;
 IF (v_obj.metadata->>'size')::numeric IS DISTINCT FROM p_size_bytes::numeric OR (v_obj.metadata->>'mimetype') IS DISTINCT FROM p_mime_type THEN RAISE EXCEPTION 'Stored file metadata mismatch'; END IF;
 IF length(trim(coalesce(p_original_name,'')))=0 OR p_size_bytes <= 0
    OR p_size_bytes > 10485760 OR p_sha256_hex !~ '^[0-9a-f]{64}$' THEN
  RAISE EXCEPTION 'Invalid file metadata';
 END IF;
 IF p_mime_type NOT IN ('application/pdf','text/csv','application/vnd.ms-excel',
 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
 'image/png','image/jpeg') THEN RAISE EXCEPTION 'Unsupported file type'; END IF;
 INSERT INTO public.decision_evidence_files
 (workspace_id,storage_path,original_name,mime_type,size_bytes,sha256_hex,source_reference,uploaded_by)
 VALUES (p_workspace_id,p_storage_path,p_original_name,p_mime_type,p_size_bytes,
         p_sha256_hex,p_source_reference,auth.uid()) RETURNING id INTO v_id;
 RETURN v_id;
END $function$
;
