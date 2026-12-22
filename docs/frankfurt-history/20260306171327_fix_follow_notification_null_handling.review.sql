/*
  # Fix follower notification null handling

  1. Changes
    - Update notify_new_follower function to handle null full_name values
    - Use COALESCE to provide default 'Someone' when full_name is null
  
  2. Security
    - Maintains existing RLS policies
    - Function remains SECURITY DEFINER with proper search_path
*/

CREATE OR REPLACE FUNCTION notify_new_follower()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  follower_name text;
BEGIN
  SELECT COALESCE(full_name, 'Someone') INTO follower_name
  FROM profiles
  WHERE id = NEW.follower_id;

  INSERT INTO notifications (user_id, type, title, content, actor_id)
  VALUES (
    NEW.following_id,
    'follow',
    'New Follower',
    follower_name || ' started following you',
    NEW.follower_id
  );

  RETURN NEW;
END;
$$;
