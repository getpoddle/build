/*
  # Add Missing Foreign Key Indexes

  ## Changes
  
  ### 1. Add Indexes for Actively Used Foreign Keys
  - comment_mentions: mentioned_by_user_id, mentioned_user_id
  - marketplace_items: seller_id
  - messages: sender_id
  - post_attachments: post_comment_id, post_id
  - post_comments: author_id, post_id
  - post_likes: user_id
  - post_tags: pod_id
  - reactions: user_id
  - user_challenges: user_id

  ### 2. Remove Unused Indexes
  - Drop indexes on tables not yet actively used in the application

  ### 3. Fix Function Security
  - Properly secure check_and_award_achievements function with immutable search path
*/

-- ============================================================================
-- 1. ADD MISSING INDEXES FOR ACTIVELY USED FOREIGN KEYS
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_comment_mentions_mentioned_by_user_id 
  ON comment_mentions(mentioned_by_user_id);

CREATE INDEX IF NOT EXISTS idx_comment_mentions_mentioned_user_id 
  ON comment_mentions(mentioned_user_id);

CREATE INDEX IF NOT EXISTS idx_marketplace_items_seller_id 
  ON marketplace_items(seller_id);

CREATE INDEX IF NOT EXISTS idx_messages_sender_id 
  ON messages(sender_id);

CREATE INDEX IF NOT EXISTS idx_post_attachments_post_comment_id 
  ON post_attachments(post_comment_id);

CREATE INDEX IF NOT EXISTS idx_post_attachments_post_id 
  ON post_attachments(post_id);

CREATE INDEX IF NOT EXISTS idx_post_comments_author_id 
  ON post_comments(author_id);

CREATE INDEX IF NOT EXISTS idx_post_comments_post_id 
  ON post_comments(post_id);

CREATE INDEX IF NOT EXISTS idx_post_likes_user_id 
  ON post_likes(user_id);

CREATE INDEX IF NOT EXISTS idx_post_tags_pod_id 
  ON post_tags(pod_id);

CREATE INDEX IF NOT EXISTS idx_reactions_user_id 
  ON reactions(user_id);

CREATE INDEX IF NOT EXISTS idx_user_challenges_user_id 
  ON user_challenges(user_id);

-- ============================================================================
-- 2. REMOVE UNUSED INDEXES FROM INACTIVE TABLES
-- ============================================================================

DROP INDEX IF EXISTS idx_ai_interactions_user_id_fk;
DROP INDEX IF EXISTS idx_challenge_responses_user_id_fk;
DROP INDEX IF EXISTS idx_challenges_creator_id_fk;
DROP INDEX IF EXISTS idx_content_recommendations_user_id_fk;
DROP INDEX IF EXISTS idx_jobs_poster_id_fk;
DROP INDEX IF EXISTS idx_learning_path_steps_learning_path_id_fk;
DROP INDEX IF EXISTS idx_learning_paths_skill_id_fk;
DROP INDEX IF EXISTS idx_skill_progress_skill_id_fk;
DROP INDEX IF EXISTS idx_skill_progress_user_id_fk;
DROP INDEX IF EXISTS idx_user_achievements_achievement_id_fk;

-- ============================================================================
-- 3. FIX FUNCTION SEARCH PATH SECURITY
-- ============================================================================

-- Drop and recreate the function with proper search_path security
DROP FUNCTION IF EXISTS check_and_award_achievements();

CREATE FUNCTION check_and_award_achievements()
RETURNS TRIGGER
SECURITY DEFINER
SET search_path TO 'public'
LANGUAGE plpgsql
AS $$
DECLARE
  achievement_to_award TEXT;
BEGIN
  IF NEW.posts_count >= 1 AND NOT EXISTS (
    SELECT 1 FROM user_achievements WHERE user_id = NEW.user_id AND achievement = 'first_post'
  ) THEN
    achievement_to_award := 'first_post';
  ELSIF NEW.posts_count >= 10 AND NOT EXISTS (
    SELECT 1 FROM user_achievements WHERE user_id = NEW.user_id AND achievement = 'prolific_poster'
  ) THEN
    achievement_to_award := 'prolific_poster';
  ELSIF NEW.comments_count >= 50 AND NOT EXISTS (
    SELECT 1 FROM user_achievements WHERE user_id = NEW.user_id AND achievement = 'conversation_starter'
  ) THEN
    achievement_to_award := 'conversation_starter';
  ELSIF NEW.likes_received >= 100 AND NOT EXISTS (
    SELECT 1 FROM user_achievements WHERE user_id = NEW.user_id AND achievement = 'community_favorite'
  ) THEN
    achievement_to_award := 'community_favorite';
  ELSIF NEW.pods_joined >= 5 AND NOT EXISTS (
    SELECT 1 FROM user_achievements WHERE user_id = NEW.user_id AND achievement = 'social_butterfly'
  ) THEN
    achievement_to_award := 'social_butterfly';
  ELSIF NEW.challenges_completed >= 10 AND NOT EXISTS (
    SELECT 1 FROM user_achievements WHERE user_id = NEW.user_id AND achievement = 'challenge_master'
  ) THEN
    achievement_to_award := 'challenge_master';
  END IF;

  IF achievement_to_award IS NOT NULL THEN
    INSERT INTO user_achievements (user_id, achievement)
    VALUES (NEW.user_id, achievement_to_award);
  END IF;

  RETURN NEW;
END;
$$;
