/*\n  # Optimize RLS Policies for Performance\n\n  ## Overview\n  This migration optimizes all Row Level Security (RLS) policies to improve query performance\n  at scale by wrapping auth.uid() calls with SELECT statements.\n\n  ## Changes Made\n\n  ### 1. Profiles Table Policies\n  - Optimized "Users can update own profile" policy\n  - Optimized "Users can insert own profile" policy\n\n  ### 2. User Skills Table Policies\n  - Optimized "Users can manage own skills" policy\n\n  ### 3. User Interests Table Policies\n  - Optimized "Users can manage own interests" policy\n\n  ### 4. User Challenges Table Policies\n  - Optimized "Users can manage own challenges" policy\n\n  ### 5. Pod Members Table Policies\n  - Optimized "Users can join pods" policy\n  - Optimized "Users can leave pods" policy\n\n  ### 6. Insights Table Policies\n  - Optimized "Users can create insights in joined pods" policy\n  - Optimized "Authors can update own insights" policy\n  - Optimized "Authors can delete own insights" policy\n\n  ### 7. Reactions Table Policies\n  - Optimized "Users can add reactions" policy\n  - Optimized "Users can remove own reactions" policy\n\n  ### 8. Comments Table Policies\n  - Optimized "Users can create comments" policy\n  - Optimized "Authors can update own comments" policy\n  - Optimized "Authors can delete own comments" policy\n\n  ## Performance Impact\n  By using (select auth.uid()), the auth function is evaluated once per query instead of\n  once per row, significantly improving query performance at scale.\n*/\n\n-- Profiles table policies\nDROP POLICY IF EXISTS "Users can update own profile" ON profiles;

\nCREATE POLICY "Users can update own profile"\n  ON profiles\n  FOR UPDATE\n  TO authenticated\n  USING (id = (select auth.uid()))\n  WITH CHECK (id = (select auth.uid()));

\n\nDROP POLICY IF EXISTS "Users can insert own profile" ON profiles;

\nCREATE POLICY "Users can insert own profile"\n  ON profiles\n  FOR INSERT\n  TO authenticated\n  WITH CHECK (id = (select auth.uid()));

\n\n-- User skills table policies\nDROP POLICY IF EXISTS "Users can manage own skills" ON user_skills;

\nCREATE POLICY "Users can manage own skills"\n  ON user_skills\n  FOR ALL\n  TO authenticated\n  USING (user_id = (select auth.uid()))\n  WITH CHECK (user_id = (select auth.uid()));

\n\n-- User interests table policies\nDROP POLICY IF EXISTS "Users can manage own interests" ON user_interests;

\nCREATE POLICY "Users can manage own interests"\n  ON user_interests\n  FOR ALL\n  TO authenticated\n  USING (user_id = (select auth.uid()))\n  WITH CHECK (user_id = (select auth.uid()));

\n\n-- User challenges table policies\nDROP POLICY IF EXISTS "Users can manage own challenges" ON user_challenges;

\nCREATE POLICY "Users can manage own challenges"\n  ON user_challenges\n  FOR ALL\n  TO authenticated\n  USING (user_id = (select auth.uid()))\n  WITH CHECK (user_id = (select auth.uid()));

\n\n-- Pod members table policies\nDROP POLICY IF EXISTS "Users can join pods" ON pod_members;

\nCREATE POLICY "Users can join pods"\n  ON pod_members\n  FOR INSERT\n  TO authenticated\n  WITH CHECK (user_id = (select auth.uid()));

\n\nDROP POLICY IF EXISTS "Users can leave pods" ON pod_members;

\nCREATE POLICY "Users can leave pods"\n  ON pod_members\n  FOR DELETE\n  TO authenticated\n  USING (user_id = (select auth.uid()));

\n\n-- Insights table policies\nDROP POLICY IF EXISTS "Users can create insights in joined pods" ON insights;

\nCREATE POLICY "Users can create insights in joined pods"\n  ON insights\n  FOR INSERT\n  TO authenticated\n  WITH CHECK (\n    author_id = (select auth.uid()) AND\n    EXISTS (\n      SELECT 1 FROM pod_members\n      WHERE pod_members.pod_id = insights.pod_id\n      AND pod_members.user_id = (select auth.uid())\n    )\n  );

\n\nDROP POLICY IF EXISTS "Authors can update own insights" ON insights;

\nCREATE POLICY "Authors can update own insights"\n  ON insights\n  FOR UPDATE\n  TO authenticated\n  USING (author_id = (select auth.uid()))\n  WITH CHECK (author_id = (select auth.uid()));

\n\nDROP POLICY IF EXISTS "Authors can delete own insights" ON insights;

\nCREATE POLICY "Authors can delete own insights"\n  ON insights\n  FOR DELETE\n  TO authenticated\n  USING (author_id = (select auth.uid()));

\n\n-- Reactions table policies\nDROP POLICY IF EXISTS "Users can add reactions" ON reactions;

\nCREATE POLICY "Users can add reactions"\n  ON reactions\n  FOR INSERT\n  TO authenticated\n  WITH CHECK (user_id = (select auth.uid()));

\n\nDROP POLICY IF EXISTS "Users can remove own reactions" ON reactions;

\nCREATE POLICY "Users can remove own reactions"\n  ON reactions\n  FOR DELETE\n  TO authenticated\n  USING (user_id = (select auth.uid()));

\n\n-- Comments table policies\nDROP POLICY IF EXISTS "Users can create comments" ON comments;

\nCREATE POLICY "Users can create comments"\n  ON comments\n  FOR INSERT\n  TO authenticated\n  WITH CHECK (author_id = (select auth.uid()));

\n\nDROP POLICY IF EXISTS "Authors can update own comments" ON comments;

\nCREATE POLICY "Authors can update own comments"\n  ON comments\n  FOR UPDATE\n  TO authenticated\n  USING (author_id = (select auth.uid()))\n  WITH CHECK (author_id = (select auth.uid()));

\n\nDROP POLICY IF EXISTS "Authors can delete own comments" ON comments;

\nCREATE POLICY "Authors can delete own comments"\n  ON comments\n  FOR DELETE\n  TO authenticated\n  USING (author_id = (select auth.uid()));

;
