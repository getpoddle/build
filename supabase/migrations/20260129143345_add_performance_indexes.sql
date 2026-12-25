/*\n  # Add Performance Indexes\n\n  1. Performance Improvements\n    - Add indexes on all foreign key columns for faster joins and queries\n    - Add composite indexes for common query patterns\n    - Significantly improves query performance for user-specific data\n  \n  2. Indexes Added\n    - user_skills: index on user_id\n    - user_interests: index on user_id\n    - pod_members: indexes on user_id, pod_id, and composite (pod_id, user_id)\n    - insights: indexes on pod_id, author_id, and created_at\n    - reactions: composite index on (insight_id, user_id)\n    - comments: index on insight_id and author_id\n*/\n\n-- User skills index for faster user profile queries\nCREATE INDEX IF NOT EXISTS idx_user_skills_user_id ON user_skills(user_id);

\n\n-- User interests index for faster user profile queries\nCREATE INDEX IF NOT EXISTS idx_user_interests_user_id ON user_interests(user_id);

\n\n-- User challenges index for faster user profile queries\nCREATE INDEX IF NOT EXISTS idx_user_challenges_user_id ON user_challenges(user_id);

\n\n-- Pod members indexes for faster membership checks and pod listings\nCREATE INDEX IF NOT EXISTS idx_pod_members_user_id ON pod_members(user_id);

\nCREATE INDEX IF NOT EXISTS idx_pod_members_pod_id ON pod_members(pod_id);

\nCREATE INDEX IF NOT EXISTS idx_pod_members_pod_user ON pod_members(pod_id, user_id);

\n\n-- Insights indexes for faster pod detail and user profile queries\nCREATE INDEX IF NOT EXISTS idx_insights_pod_id ON insights(pod_id);

\nCREATE INDEX IF NOT EXISTS idx_insights_author_id ON insights(author_id);

\nCREATE INDEX IF NOT EXISTS idx_insights_created_at ON insights(created_at DESC);

\nCREATE INDEX IF NOT EXISTS idx_insights_pod_created ON insights(pod_id, created_at DESC);

\n\n-- Reactions indexes for faster reaction checks and counts\nCREATE INDEX IF NOT EXISTS idx_reactions_insight_id ON reactions(insight_id);

\nCREATE INDEX IF NOT EXISTS idx_reactions_user_id ON reactions(user_id);

\nCREATE INDEX IF NOT EXISTS idx_reactions_insight_user ON reactions(insight_id, user_id);

\n\n-- Comments indexes for faster comment loading\nCREATE INDEX IF NOT EXISTS idx_comments_insight_id ON comments(insight_id);

\nCREATE INDEX IF NOT EXISTS idx_comments_author_id ON comments(author_id);

\nCREATE INDEX IF NOT EXISTS idx_comments_created_at ON comments(created_at);

\n;
