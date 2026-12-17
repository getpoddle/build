/*\n  # Optimize RLS Policies for Performance\n\n  1. Performance Optimizations\n    - Wrap all `auth.uid()` calls in `(select auth.uid())` to prevent re-evaluation per row\n    - This significantly improves query performance at scale\n  \n  2. Tables Updated\n    - `profiles`: Update and Insert policies\n    - `user_skills`: Manage policy\n    - `user_interests`: Manage policy\n    - `user_challenges`: Manage policy\n    - `pod_members`: Join and Leave policies\n    - `insights`: Create, Update, Delete policies\n    - `reactions`: Add and Remove policies\n    - `comments`: Create, Update, Delete policies\n  \n  3. Security Notes\n    - All policies maintain the same security guarantees\n    - Only performance is improved by caching auth.uid() result\n*/\n\n-- Profiles table policies\nDROP POLICY IF EXISTS "Users can update own profile" ON profiles;

\nCREATE POLICY "Users can update own profile"\n  ON profiles FOR UPDATE\n  TO authenticated\n  USING (id = (select auth.uid()))\n  WITH CHECK (id = (select auth.uid()));

\n\nDROP POLICY IF EXISTS "Users can insert own profile" ON profiles;

\nCREATE POLICY "Users can insert own profile"\n  ON profiles FOR INSERT\n  TO authenticated\n  WITH CHECK (id = (select auth.uid()));

\n\n-- User skills policies\nDROP POLICY IF EXISTS "Users can manage own skills" ON user_skills;

\nCREATE POLICY "Users can manage own skills"\n  ON user_skills FOR ALL\n  TO authenticated\n  USING (user_id = (select auth.uid()))\n  WITH CHECK (user_id = (select auth.uid()));

\n\n-- User interests policies\nDROP POLICY IF EXISTS "Users can manage own interests" ON user_interests;

\nCREATE POLICY "Users can manage own interests"\n  ON user_interests FOR ALL\n  TO authenticated\n  USING (user_id = (select auth.uid()))\n  WITH CHECK (user_id = (select auth.uid()));

\n\n-- User challenges policies\nDROP POLICY IF EXISTS "Users can manage own challenges" ON user_challenges;

\nCREATE POLICY "Users can manage own challenges"\n  ON user_challenges FOR ALL\n  TO authenticated\n  USING (user_id = (select auth.uid()))\n  WITH CHECK (user_id = (select auth.uid()));

\n\n-- Pod members policies\nDROP POLICY IF EXISTS "Users can join pods" ON pod_members;

\nCREATE POLICY "Users can join pods"\n  ON pod_members FOR INSERT\n  TO authenticated\n  WITH CHECK (user_id = (select auth.uid()));

\n\nDROP POLICY IF EXISTS "Users can leave pods" ON pod_members;

\nCREATE POLICY "Users can leave pods"\n  ON pod_members FOR DELETE\n  TO authenticated\n  USING (user_id = (select auth.uid()));

\n\n-- Insights policies\nDROP POLICY IF EXISTS "Users can create insights in joined pods" ON insights;

\nCREATE POLICY "Users can create insights in joined pods"\n  ON insights FOR INSERT\n  TO authenticated\n  WITH CHECK (\n    author_id = (select auth.uid()) AND\n    EXISTS (\n      SELECT 1 FROM pod_members\n      WHERE pod_members.pod_id = insights.pod_id\n      AND pod_members.user_id = (select auth.uid())\n    )\n  );

\n\nDROP POLICY IF EXISTS "Authors can update own insights" ON insights;

\nCREATE POLICY "Authors can update own insights"\n  ON insights FOR UPDATE\n  TO authenticated\n  USING (author_id = (select auth.uid()))\n  WITH CHECK (author_id = (select auth.uid()));

\n\nDROP POLICY IF EXISTS "Authors can delete own insights" ON insights;

\nCREATE POLICY "Authors can delete own insights"\n  ON insights FOR DELETE\n  TO authenticated\n  USING (author_id = (select auth.uid()));

\n\n-- Reactions policies\nDROP POLICY IF EXISTS "Users can add reactions" ON reactions;

\nCREATE POLICY "Users can add reactions"\n  ON reactions FOR INSERT\n  TO authenticated\n  WITH CHECK (user_id = (select auth.uid()));

\n\nDROP POLICY IF EXISTS "Users can remove own reactions" ON reactions;

\nCREATE POLICY "Users can remove own reactions"\n  ON reactions FOR DELETE\n  TO authenticated\n  USING (user_id = (select auth.uid()));

\n\n-- Comments policies\nDROP POLICY IF EXISTS "Users can create comments" ON comments;

\nCREATE POLICY "Users can create comments"\n  ON comments FOR INSERT\n  TO authenticated\n  WITH CHECK (author_id = (select auth.uid()));

\n\nDROP POLICY IF EXISTS "Authors can update own comments" ON comments;

\nCREATE POLICY "Authors can update own comments"\n  ON comments FOR UPDATE\n  TO authenticated\n  USING (author_id = (select auth.uid()))\n  WITH CHECK (author_id = (select auth.uid()));

\n\nDROP POLICY IF EXISTS "Authors can delete own comments" ON comments;

\nCREATE POLICY "Authors can delete own comments"\n  ON comments FOR DELETE\n  TO authenticated\n  USING (author_id = (select auth.uid()));

;
