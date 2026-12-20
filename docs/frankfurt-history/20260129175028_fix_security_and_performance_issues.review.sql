/*
  # Fix Security and Performance Issues

  This migration addresses multiple security and performance issues identified in the database:

  ## 1. Unindexed Foreign Keys
    - Add missing index on `notifications.actor_id` foreign key
    - This improves query performance when filtering by actor

  ## 2. Auth RLS Optimization
    - Update RLS policies on `notifications` table to use `(select auth.uid())` instead of `auth.uid()`
    - This prevents re-evaluation of auth functions for each row, significantly improving performance at scale
    - Affects 3 policies: read, update, and delete own notifications

  ## 3. Unused Indexes Cleanup
    - Drop unused indexes that consume storage and slow down write operations
    - Removed indexes: user_challenges_user_id, pod_members_pod_id, insights_pod_id, insights_created_at,
      reactions_insight_id, reactions_user_id, reactions_insight_user, messages_sender_id,
      comments_author_id, comments_created_at, notifications_created

  ## 4. Function Security Improvements
    - Set immutable search_path on trigger functions to prevent search_path manipulation attacks
    - Affects functions: notify_new_message, notify_insight_reaction, notify_insight_comment

  ## 5. Manual Configuration Required (Cannot be automated via migration)
    - Auth DB Connection Strategy: Change from fixed (10 connections) to percentage-based allocation
      Location: Supabase Dashboard > Settings > Database > Connection Pooling
    - Leaked Password Protection: Enable HaveIBeenPwned.org password checking
      Location: Supabase Dashboard > Authentication > Providers > Email > Advanced Settings
*/

-- ============================================================================
-- 1. Add Missing Index for Foreign Key
-- ============================================================================

-- Add index for notifications.actor_id foreign key
CREATE INDEX IF NOT EXISTS idx_notifications_actor_id ON notifications(actor_id);

-- ============================================================================
-- 2. Optimize RLS Policies (Auth Function Evaluation)
-- ============================================================================

-- Drop existing policies
DROP POLICY IF EXISTS "Users can read own notifications" ON notifications;
DROP POLICY IF EXISTS "Users can update own notifications" ON notifications;
DROP POLICY IF EXISTS "Users can delete own notifications" ON notifications;

-- Recreate policies with optimized auth function calls
CREATE POLICY "Users can read own notifications"
  ON notifications
  FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

CREATE POLICY "Users can update own notifications"
  ON notifications
  FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

CREATE POLICY "Users can delete own notifications"
  ON notifications
  FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = user_id);

-- ============================================================================
-- 3. Drop Unused Indexes
-- ============================================================================

-- Drop unused indexes to improve write performance and reduce storage
DROP INDEX IF EXISTS idx_user_challenges_user_id;
DROP INDEX IF EXISTS idx_pod_members_pod_id;
DROP INDEX IF EXISTS idx_insights_pod_id;
DROP INDEX IF EXISTS idx_insights_created_at;
DROP INDEX IF EXISTS idx_reactions_insight_id;
DROP INDEX IF EXISTS idx_reactions_user_id;
DROP INDEX IF EXISTS idx_reactions_insight_user;
DROP INDEX IF EXISTS idx_messages_sender_id;
DROP INDEX IF EXISTS idx_comments_author_id;
DROP INDEX IF EXISTS idx_comments_created_at;
DROP INDEX IF EXISTS idx_notifications_created;

-- ============================================================================
-- 4. Fix Function Search Path (Security)
-- ============================================================================

-- Recreate notify_new_message function with secure search_path
CREATE OR REPLACE FUNCTION notify_new_message()
RETURNS TRIGGER
SECURITY DEFINER
SET search_path = public, pg_temp
LANGUAGE plpgsql
AS $$
DECLARE
  recipient_id uuid;
  sender_name text;
BEGIN
  -- Get the other participant in the conversation
  SELECT CASE 
    WHEN user_one_id = NEW.sender_id THEN user_two_id
    ELSE user_one_id
  END INTO recipient_id
  FROM conversations
  WHERE id = NEW.conversation_id;

  -- Get sender's name
  SELECT full_name INTO sender_name
  FROM profiles
  WHERE id = NEW.sender_id;

  -- Create notification for recipient
  INSERT INTO notifications (
    user_id,
    type,
    title,
    content,
    related_id,
    related_type,
    actor_id
  )
  VALUES (
    recipient_id,
    'message',
    'New message',
    sender_name || ' sent you a message',
    NEW.conversation_id,
    'conversation',
    NEW.sender_id
  );

  RETURN NEW;
END;
$$;

-- Recreate notify_insight_reaction function with secure search_path
CREATE OR REPLACE FUNCTION notify_insight_reaction()
RETURNS TRIGGER
SECURITY DEFINER
SET search_path = public, pg_temp
LANGUAGE plpgsql
AS $$
DECLARE
  insight_author_id uuid;
  reactor_name text;
BEGIN
  -- Get insight author
  SELECT author_id INTO insight_author_id
  FROM insights
  WHERE id = NEW.insight_id;

  -- Don't notify if user reacted to their own insight
  IF insight_author_id = NEW.user_id THEN
    RETURN NEW;
  END IF;

  -- Get reactor's name
  SELECT full_name INTO reactor_name
  FROM profiles
  WHERE id = NEW.user_id;

  -- Create notification
  INSERT INTO notifications (
    user_id,
    type,
    title,
    content,
    related_id,
    related_type,
    actor_id
  )
  VALUES (
    insight_author_id,
    'reaction',
    'New reaction',
    reactor_name || ' reacted to your insight',
    NEW.insight_id,
    'insight',
    NEW.user_id
  );

  RETURN NEW;
END;
$$;

-- Recreate notify_insight_comment function with secure search_path
CREATE OR REPLACE FUNCTION notify_insight_comment()
RETURNS TRIGGER
SECURITY DEFINER
SET search_path = public, pg_temp
LANGUAGE plpgsql
AS $$
DECLARE
  insight_author_id uuid;
  commenter_name text;
BEGIN
  -- Get insight author
  SELECT author_id INTO insight_author_id
  FROM insights
  WHERE id = NEW.insight_id;

  -- Don't notify if user commented on their own insight
  IF insight_author_id = NEW.author_id THEN
    RETURN NEW;
  END IF;

  -- Get commenter's name
  SELECT full_name INTO commenter_name
  FROM profiles
  WHERE id = NEW.author_id;

  -- Create notification
  INSERT INTO notifications (
    user_id,
    type,
    title,
    content,
    related_id,
    related_type,
    actor_id
  )
  VALUES (
    insight_author_id,
    'comment',
    'New comment',
    commenter_name || ' commented on your insight',
    NEW.insight_id,
    'insight',
    NEW.author_id
  );

  RETURN NEW;
END;
$$;