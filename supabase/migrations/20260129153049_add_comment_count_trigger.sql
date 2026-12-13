/*\n  # Add Comment Count Trigger\n\n  This migration creates a trigger system to automatically update the comment_count field on insights\n  whenever comments are added or deleted.\n\n  ## Changes\n\n  1. **Functions**\n    - `update_insight_comment_count()` - Updates the comment_count on insights table\n    - `sync_all_comment_counts()` - One-time sync to fix any existing data discrepancies\n\n  2. **Triggers**\n    - Automatically increment comment_count when a comment is added\n    - Automatically decrement comment_count when a comment is deleted\n\n  3. **Data Fix**\n    - Sync all existing comment counts to ensure data accuracy\n\n  ## Important Notes\n\n  - This ensures comment counts are always accurate and up-to-date\n  - Prevents discrepancies between actual comments and displayed counts\n  - Critical for user engagement as incorrect counts can discourage participation\n*/\n\n-- Function to update comment count on insights\nCREATE OR REPLACE FUNCTION update_insight_comment_count()\nRETURNS TRIGGER AS $$\nBEGIN\n  IF TG_OP = 'INSERT' THEN\n    UPDATE insights\n    SET comment_count = comment_count + 1\n    WHERE id = NEW.insight_id;

\n    RETURN NEW;

\n  ELSIF TG_OP = 'DELETE' THEN\n    UPDATE insights\n    SET comment_count = GREATEST(0, comment_count - 1)\n    WHERE id = OLD.insight_id;

\n    RETURN OLD;

\n  END IF;

\n  RETURN NULL;

\nEND;

\n$$ LANGUAGE plpgsql SECURITY DEFINER;

\n\n-- Create trigger for comment insertions\nDROP TRIGGER IF EXISTS trigger_increment_comment_count ON comments;

\nCREATE TRIGGER trigger_increment_comment_count\n  AFTER INSERT ON comments\n  FOR EACH ROW\n  EXECUTE FUNCTION update_insight_comment_count();

\n\n-- Create trigger for comment deletions\nDROP TRIGGER IF EXISTS trigger_decrement_comment_count ON comments;

\nCREATE TRIGGER trigger_decrement_comment_count\n  AFTER DELETE ON comments\n  FOR EACH ROW\n  EXECUTE FUNCTION update_insight_comment_count();

\n\n-- Function to sync all comment counts (one-time fix for existing data)\nCREATE OR REPLACE FUNCTION sync_all_comment_counts()\nRETURNS void AS $$\nBEGIN\n  UPDATE insights\n  SET comment_count = (\n    SELECT COUNT(*)\n    FROM comments\n    WHERE comments.insight_id = insights.id\n  );

\nEND;

\n$$ LANGUAGE plpgsql SECURITY DEFINER;

\n\n-- Execute the sync to fix any existing discrepancies\nSELECT sync_all_comment_counts();

;
