/*
  # Optimize RLS Policies for Performance

  1. Performance Optimizations
    - Wrap all `auth.uid()` calls in `(select auth.uid())` to prevent re-evaluation per row
    - This significantly improves query performance at scale
  
  2. Tables Updated
    - `profiles`: Update and Insert policies
    - `user_skills`: Manage policy
    - `user_interests`: Manage policy
    - `user_challenges`: Manage policy
    - `pod_members`: Join and Leave policies
    - `insights`: Create, Update, Delete policies
    - `reactions`: Add and Remove policies
    - `comments`: Create, Update, Delete policies
  
  3. Security Notes
    - All policies maintain the same security guarantees
    - Only performance is improved by caching auth.uid() result
*/

-- Profiles table policies
DROP POLICY IF EXISTS "Users can update own profile" ON profiles;
CREATE POLICY "Users can update own profile"
  ON profiles FOR UPDATE
  TO authenticated
  USING (id = (select auth.uid()))
  WITH CHECK (id = (select auth.uid()));

DROP POLICY IF EXISTS "Users can insert own profile" ON profiles;
CREATE POLICY "Users can insert own profile"
  ON profiles FOR INSERT
  TO authenticated
  WITH CHECK (id = (select auth.uid()));

-- User skills policies
DROP POLICY IF EXISTS "Users can manage own skills" ON user_skills;
CREATE POLICY "Users can manage own skills"
  ON user_skills FOR ALL
  TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

-- User interests policies
DROP POLICY IF EXISTS "Users can manage own interests" ON user_interests;
CREATE POLICY "Users can manage own interests"
  ON user_interests FOR ALL
  TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

-- User challenges policies
DROP POLICY IF EXISTS "Users can manage own challenges" ON user_challenges;
CREATE POLICY "Users can manage own challenges"
  ON user_challenges FOR ALL
  TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

-- Pod members policies
DROP POLICY IF EXISTS "Users can join pods" ON pod_members;
CREATE POLICY "Users can join pods"
  ON pod_members FOR INSERT
  TO authenticated
  WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "Users can leave pods" ON pod_members;
CREATE POLICY "Users can leave pods"
  ON pod_members FOR DELETE
  TO authenticated
  USING (user_id = (select auth.uid()));

-- Insights policies
DROP POLICY IF EXISTS "Users can create insights in joined pods" ON insights;
CREATE POLICY "Users can create insights in joined pods"
  ON insights FOR INSERT
  TO authenticated
  WITH CHECK (
    author_id = (select auth.uid()) AND
    EXISTS (
      SELECT 1 FROM pod_members
      WHERE pod_members.pod_id = insights.pod_id
      AND pod_members.user_id = (select auth.uid())
    )
  );

DROP POLICY IF EXISTS "Authors can update own insights" ON insights;
CREATE POLICY "Authors can update own insights"
  ON insights FOR UPDATE
  TO authenticated
  USING (author_id = (select auth.uid()))
  WITH CHECK (author_id = (select auth.uid()));

DROP POLICY IF EXISTS "Authors can delete own insights" ON insights;
CREATE POLICY "Authors can delete own insights"
  ON insights FOR DELETE
  TO authenticated
  USING (author_id = (select auth.uid()));

-- Reactions policies
DROP POLICY IF EXISTS "Users can add reactions" ON reactions;
CREATE POLICY "Users can add reactions"
  ON reactions FOR INSERT
  TO authenticated
  WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "Users can remove own reactions" ON reactions;
CREATE POLICY "Users can remove own reactions"
  ON reactions FOR DELETE
  TO authenticated
  USING (user_id = (select auth.uid()));

-- Comments policies
DROP POLICY IF EXISTS "Users can create comments" ON comments;
CREATE POLICY "Users can create comments"
  ON comments FOR INSERT
  TO authenticated
  WITH CHECK (author_id = (select auth.uid()));

DROP POLICY IF EXISTS "Authors can update own comments" ON comments;
CREATE POLICY "Authors can update own comments"
  ON comments FOR UPDATE
  TO authenticated
  USING (author_id = (select auth.uid()))
  WITH CHECK (author_id = (select auth.uid()));

DROP POLICY IF EXISTS "Authors can delete own comments" ON comments;
CREATE POLICY "Authors can delete own comments"
  ON comments FOR DELETE
  TO authenticated
  USING (author_id = (select auth.uid()));