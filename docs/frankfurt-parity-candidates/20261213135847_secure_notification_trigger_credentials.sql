CREATE OR REPLACE FUNCTION public.notify_challenge_posted()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
v_assumption record;
v_pod_name   text;
v_actor_name text;
v_recipient  record;
v_url        text;
v_cron_secret   text;
BEGIN
BEGIN
SELECT pa.created_by, pa.content, pa.pod_id
INTO v_assumption
FROM pod_assumptions pa WHERE pa.id = NEW.assumption_id;

IF v_assumption.created_by IS NULL OR v_assumption.created_by = NEW.user_id THEN
RETURN NEW;
END IF;

SELECT COALESCE(pr.email_notifications_enabled, false)
INTO v_recipient
FROM profiles pr WHERE pr.id = v_assumption.created_by;

IF NOT v_recipient.email_notifications_enabled THEN
RETURN NEW;
END IF;

SELECT p.name INTO v_pod_name FROM pods p WHERE p.id = v_assumption.pod_id;
SELECT COALESCE(pr.first_name, split_part(pr.full_name, ' ', 1), 'Someone')
INTO v_actor_name
FROM profiles pr WHERE pr.id = NEW.user_id;

v_url      := get_supabase_url();
SELECT decrypted_secret INTO v_cron_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1;
IF v_cron_secret IS NULL OR v_cron_secret = '' THEN RETURN NEW; END IF;

PERFORM net.http_post(
url     := v_url || '/functions/v1/send-notifications',
body    := jsonb_build_object(
'type',              'challenge',
'recipientUserId',   v_assumption.created_by::text,
'actorName',         v_actor_name,
'podName',           COALESCE(v_pod_name, 'a decision room'),
'podId',             v_assumption.pod_id::text,
'assumptionSnippet', left(v_assumption.content, 200)
),
headers := jsonb_build_object(
'Content-Type',  'application/json',
'Authorization', 'Bearer ' || v_cron_secret
)
);
EXCEPTION WHEN OTHERS THEN
RAISE WARNING 'notify_challenge_posted error: %', SQLERRM;
END;
RETURN NEW;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.notify_follow_email()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
v_actor_name text;
v_url        text;
v_cron_secret   text;
v_enabled    boolean;
BEGIN
BEGIN
SELECT COALESCE(email_notifications_enabled, false)
INTO v_enabled
FROM profiles WHERE id = NEW.following_id;

IF NOT v_enabled THEN RETURN NEW; END IF;

SELECT COALESCE(first_name, split_part(full_name, ' ', 1), 'Someone')
INTO v_actor_name
FROM profiles WHERE id = NEW.follower_id;

v_url      := get_supabase_url();
SELECT decrypted_secret INTO v_cron_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1;
IF v_cron_secret IS NULL OR v_cron_secret = '' THEN RETURN NEW; END IF;

PERFORM net.http_post(
url     := v_url || '/functions/v1/send-notifications',
body    := jsonb_build_object(
'type',            'follow',
'recipientUserId', NEW.following_id::text,
'actorName',       v_actor_name
),
headers := jsonb_build_object(
'Content-Type',  'application/json',
'Authorization', 'Bearer ' || v_cron_secret
)
);
EXCEPTION WHEN OTHERS THEN
RAISE WARNING 'notify_follow_email error: %', SQLERRM;
END;
RETURN NEW;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.notify_insight_added()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
v_pod_name   text;
v_actor_name text;
v_member     record;
v_url        text;
v_cron_secret   text;
BEGIN
BEGIN
SELECT p.name INTO v_pod_name FROM pods p WHERE p.id = NEW.pod_id;
SELECT COALESCE(pr.first_name, split_part(pr.full_name, ' ', 1), 'Someone')
INTO v_actor_name
FROM profiles pr WHERE pr.id = NEW.created_by;

v_url      := get_supabase_url();
SELECT decrypted_secret INTO v_cron_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1;
IF v_cron_secret IS NULL OR v_cron_secret = '' THEN RETURN NEW; END IF;

FOR v_member IN
SELECT pm.user_id
FROM pod_members pm
JOIN profiles pr ON pr.id = pm.user_id
WHERE pm.pod_id = NEW.pod_id
AND pm.user_id != NEW.created_by
AND COALESCE(pr.email_notifications_enabled, false) = true
LOOP
PERFORM net.http_post(
url     := v_url || '/functions/v1/send-notifications',
body    := jsonb_build_object(
'type',              'insight_added',
'recipientUserId',   v_member.user_id::text,
'actorName',         v_actor_name,
'podName',           COALESCE(v_pod_name, 'a decision room'),
'podId',             NEW.pod_id::text,
'assumptionSnippet', left(NEW.content, 200)
),
headers := jsonb_build_object(
'Content-Type',  'application/json',
'Authorization', 'Bearer ' || v_cron_secret
)
);
END LOOP;
EXCEPTION WHEN OTHERS THEN
RAISE WARNING 'notify_insight_added error: %', SQLERRM;
END;
RETURN NEW;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.notify_mention_email()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
v_actor_name text;
v_url        text;
v_cron_secret   text;
v_enabled    boolean;
BEGIN
IF NEW.type != 'mention' THEN RETURN NEW; END IF;

BEGIN
SELECT COALESCE(email_notifications_enabled, false)
INTO v_enabled
FROM profiles WHERE id = NEW.user_id;

IF NOT v_enabled THEN RETURN NEW; END IF;

SELECT COALESCE(first_name, split_part(full_name, ' ', 1), 'Someone')
INTO v_actor_name
FROM profiles WHERE id = NEW.actor_id;

v_url      := get_supabase_url();
SELECT decrypted_secret INTO v_cron_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1;
IF v_cron_secret IS NULL OR v_cron_secret = '' THEN RETURN NEW; END IF;

PERFORM net.http_post(
url     := v_url || '/functions/v1/send-notifications',
body    := jsonb_build_object(
'type',            'mention',
'recipientUserId', NEW.user_id::text,
'actorName',       v_actor_name,
'actorId',         COALESCE(NEW.related_type, 'mention'),
'podId',           COALESCE(NEW.related_id::text, '')
),
headers := jsonb_build_object(
'Content-Type',  'application/json',
'Authorization', 'Bearer ' || v_cron_secret
)
);
EXCEPTION WHEN OTHERS THEN
RAISE WARNING 'notify_mention_email error: %', SQLERRM;
END;
RETURN NEW;
END;
$function$
;
