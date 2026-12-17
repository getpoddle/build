/*\n  # Fix Multiple Permissive RLS Policies\n\n  This migration consolidates multiple permissive policies into single, clear policies\n  to eliminate security risks from overlapping access rules.\n\n  1. Changes to `user_challenges`\n    - Drop existing SELECT policies: "Users can manage own challenges" and "Users can view all challenges"\n    - Create single SELECT policy: "Authenticated users can view all challenges"\n    - Keep existing policies for INSERT/UPDATE/DELETE\n\n  2. Changes to `user_interests`\n    - Drop existing SELECT policies: "Users can manage own interests" and "Users can view all interests"\n    - Create single SELECT policy: "Authenticated users can view all interests"\n    - Keep existing policies for INSERT/UPDATE/DELETE\n\n  3. Changes to `user_skills`\n    - Drop existing SELECT policies: "Users can manage own skills" and "Users can view all skills"\n    - Create single SELECT policy: "Authenticated users can view all skills"\n    - Keep existing policies for INSERT/UPDATE/DELETE\n\n  ## Security Notes\n  - Consolidated policies reduce complexity and potential security holes\n  - Users can view all records but can only modify their own\n  - All policies require authentication\n*/\n\n-- Fix user_challenges policies\nDO $$ \nBEGIN\n  -- Drop existing SELECT policies if they exist\n  DROP POLICY IF EXISTS "Users can manage own challenges" ON user_challenges;

\n  DROP POLICY IF EXISTS "Users can view all challenges" ON user_challenges;

\n  \n  -- Create single consolidated SELECT policy\n  CREATE POLICY "Authenticated users can view all challenges"\n    ON user_challenges\n    FOR SELECT\n    TO authenticated\n    USING (true);

\n\n  -- Ensure INSERT policy exists\n  DROP POLICY IF EXISTS "Users can insert own challenges" ON user_challenges;

\n  CREATE POLICY "Users can insert own challenges"\n    ON user_challenges\n    FOR INSERT\n    TO authenticated\n    WITH CHECK (auth.uid() = user_id);

\n\n  -- Ensure UPDATE policy exists\n  DROP POLICY IF EXISTS "Users can update own challenges" ON user_challenges;

\n  CREATE POLICY "Users can update own challenges"\n    ON user_challenges\n    FOR UPDATE\n    TO authenticated\n    USING (auth.uid() = user_id)\n    WITH CHECK (auth.uid() = user_id);

\n\n  -- Ensure DELETE policy exists\n  DROP POLICY IF EXISTS "Users can delete own challenges" ON user_challenges;

\n  CREATE POLICY "Users can delete own challenges"\n    ON user_challenges\n    FOR DELETE\n    TO authenticated\n    USING (auth.uid() = user_id);

\nEND $$;

\n\n-- Fix user_interests policies\nDO $$ \nBEGIN\n  -- Drop existing SELECT policies if they exist\n  DROP POLICY IF EXISTS "Users can manage own interests" ON user_interests;

\n  DROP POLICY IF EXISTS "Users can view all interests" ON user_interests;

\n  \n  -- Create single consolidated SELECT policy\n  CREATE POLICY "Authenticated users can view all interests"\n    ON user_interests\n    FOR SELECT\n    TO authenticated\n    USING (true);

\n\n  -- Ensure INSERT policy exists\n  DROP POLICY IF EXISTS "Users can insert own interests" ON user_interests;

\n  CREATE POLICY "Users can insert own interests"\n    ON user_interests\n    FOR INSERT\n    TO authenticated\n    WITH CHECK (auth.uid() = user_id);

\n\n  -- Ensure UPDATE policy exists\n  DROP POLICY IF EXISTS "Users can update own interests" ON user_interests;

\n  CREATE POLICY "Users can update own interests"\n    ON user_interests\n    FOR UPDATE\n    TO authenticated\n    USING (auth.uid() = user_id)\n    WITH CHECK (auth.uid() = user_id);

\n\n  -- Ensure DELETE policy exists\n  DROP POLICY IF EXISTS "Users can delete own interests" ON user_interests;

\n  CREATE POLICY "Users can delete own interests"\n    ON user_interests\n    FOR DELETE\n    TO authenticated\n    USING (auth.uid() = user_id);

\nEND $$;

\n\n-- Fix user_skills policies\nDO $$ \nBEGIN\n  -- Drop existing SELECT policies if they exist\n  DROP POLICY IF EXISTS "Users can manage own skills" ON user_skills;

\n  DROP POLICY IF EXISTS "Users can view all skills" ON user_skills;

\n  \n  -- Create single consolidated SELECT policy\n  CREATE POLICY "Authenticated users can view all skills"\n    ON user_skills\n    FOR SELECT\n    TO authenticated\n    USING (true);

\n\n  -- Ensure INSERT policy exists\n  DROP POLICY IF EXISTS "Users can insert own skills" ON user_skills;

\n  CREATE POLICY "Users can insert own skills"\n    ON user_skills\n    FOR INSERT\n    TO authenticated\n    WITH CHECK (auth.uid() = user_id);

\n\n  -- Ensure UPDATE policy exists\n  DROP POLICY IF EXISTS "Users can update own skills" ON user_skills;

\n  CREATE POLICY "Users can update own skills"\n    ON user_skills\n    FOR UPDATE\n    TO authenticated\n    USING (auth.uid() = user_id)\n    WITH CHECK (auth.uid() = user_id);

\n\n  -- Ensure DELETE policy exists\n  DROP POLICY IF EXISTS "Users can delete own skills" ON user_skills;

\n  CREATE POLICY "Users can delete own skills"\n    ON user_skills\n    FOR DELETE\n    TO authenticated\n    USING (auth.uid() = user_id);

\nEND $$;

;
