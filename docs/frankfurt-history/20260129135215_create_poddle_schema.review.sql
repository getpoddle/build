/*
  # Poddle Platform Schema

  ## Overview
  Creates the complete database schema for Poddle - an AI-powered career and knowledge platform.

  ## New Tables
  
  ### 1. profiles
  - `id` (uuid, FK to auth.users) - User ID
  - `email` (text) - User email
  - `full_name` (text) - User's full name
  - `avatar_url` (text) - Profile photo URL
  - `bio` (text) - User biography
  - `onboarded` (boolean) - Whether user completed onboarding
  - `created_at` (timestamptz) - Account creation timestamp
  - `updated_at` (timestamptz) - Last update timestamp
  
  ### 2. user_skills
  - `id` (uuid, PK) - Skill entry ID
  - `user_id` (uuid, FK) - Reference to profiles
  - `skill_name` (text) - Name of the skill
  - `created_at` (timestamptz)
  
  ### 3. user_interests
  - `id` (uuid, PK) - Interest entry ID
  - `user_id` (uuid, FK) - Reference to profiles
  - `interest_name` (text) - Industry/topic of interest
  - `created_at` (timestamptz)
  
  ### 4. user_challenges
  - `id` (uuid, PK) - Challenge entry ID
  - `user_id` (uuid, FK) - Reference to profiles
  - `challenge_text` (text) - Description of challenge
  - `created_at` (timestamptz)
  
  ### 5. pods
  - `id` (uuid, PK) - Pod ID
  - `name` (text) - Pod name
  - `slug` (text, unique) - URL-friendly identifier
  - `description` (text) - Pod description
  - `icon` (text) - Icon identifier
  - `color` (text) - Theme color
  - `member_count` (integer) - Number of members
  - `insight_count` (integer) - Number of insights
  - `created_at` (timestamptz)
  - `updated_at` (timestamptz)
  
  ### 6. pod_members
  - `id` (uuid, PK) - Membership ID
  - `pod_id` (uuid, FK) - Reference to pods
  - `user_id` (uuid, FK) - Reference to profiles
  - `role` (text) - Member role (member, moderator, admin)
  - `joined_at` (timestamptz)
  
  ### 7. insights
  - `id` (uuid, PK) - Insight ID
  - `pod_id` (uuid, FK) - Reference to pods
  - `author_id` (uuid, FK) - Reference to profiles
  - `title` (text) - Insight title
  - `content` (text) - Insight content
  - `type` (text) - Type: question, insight, discussion
  - `reaction_count` (integer) - Number of reactions
  - `comment_count` (integer) - Number of comments
  - `created_at` (timestamptz)
  - `updated_at` (timestamptz)
  
  ### 8. reactions
  - `id` (uuid, PK) - Reaction ID
  - `insight_id` (uuid, FK) - Reference to insights
  - `user_id` (uuid, FK) - Reference to profiles
  - `type` (text) - Reaction type (upvote, insightful, etc)
  - `created_at` (timestamptz)
  
  ### 9. comments
  - `id` (uuid, PK) - Comment ID
  - `insight_id` (uuid, FK) - Reference to insights
  - `author_id` (uuid, FK) - Reference to profiles
  - `content` (text) - Comment content
  - `created_at` (timestamptz)
  - `updated_at` (timestamptz)

  ## Security
  - Enable RLS on all tables
  - Users can read their own profile data
  - Users can update their own profile
  - Public read access to pods
  - Members can post insights in pods they've joined
  - Users can comment and react to insights
*/

-- Create profiles table
CREATE TABLE IF NOT EXISTS profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  full_name text,
  avatar_url text,
  bio text,
  onboarded boolean DEFAULT false,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view all profiles"
  ON profiles FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Users can update own profile"
  ON profiles FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

CREATE POLICY "Users can insert own profile"
  ON profiles FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = id);

-- Create user_skills table
CREATE TABLE IF NOT EXISTS user_skills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  skill_name text NOT NULL,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE user_skills ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view all skills"
  ON user_skills FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Users can manage own skills"
  ON user_skills FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Create user_interests table
CREATE TABLE IF NOT EXISTS user_interests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  interest_name text NOT NULL,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE user_interests ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view all interests"
  ON user_interests FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Users can manage own interests"
  ON user_interests FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Create user_challenges table
CREATE TABLE IF NOT EXISTS user_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  challenge_text text NOT NULL,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE user_challenges ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view all challenges"
  ON user_challenges FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Users can manage own challenges"
  ON user_challenges FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Create pods table
CREATE TABLE IF NOT EXISTS pods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text UNIQUE NOT NULL,
  description text NOT NULL,
  icon text DEFAULT 'users',
  color text DEFAULT 'blue',
  member_count integer DEFAULT 0,
  insight_count integer DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE pods ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view pods"
  ON pods FOR SELECT
  TO authenticated
  USING (true);

-- Create pod_members table
CREATE TABLE IF NOT EXISTS pod_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pod_id uuid REFERENCES pods(id) ON DELETE CASCADE NOT NULL,
  user_id uuid REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  role text DEFAULT 'member',
  joined_at timestamptz DEFAULT now(),
  UNIQUE(pod_id, user_id)
);

ALTER TABLE pod_members ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view all pod memberships"
  ON pod_members FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Users can join pods"
  ON pod_members FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can leave pods"
  ON pod_members FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- Create insights table
CREATE TABLE IF NOT EXISTS insights (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pod_id uuid REFERENCES pods(id) ON DELETE CASCADE NOT NULL,
  author_id uuid REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  title text NOT NULL,
  content text NOT NULL,
  type text DEFAULT 'insight',
  reaction_count integer DEFAULT 0,
  comment_count integer DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE insights ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view all insights"
  ON insights FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Users can create insights in joined pods"
  ON insights FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = author_id AND
    EXISTS (
      SELECT 1 FROM pod_members
      WHERE pod_members.pod_id = insights.pod_id
      AND pod_members.user_id = auth.uid()
    )
  );

CREATE POLICY "Authors can update own insights"
  ON insights FOR UPDATE
  TO authenticated
  USING (auth.uid() = author_id)
  WITH CHECK (auth.uid() = author_id);

CREATE POLICY "Authors can delete own insights"
  ON insights FOR DELETE
  TO authenticated
  USING (auth.uid() = author_id);

-- Create reactions table
CREATE TABLE IF NOT EXISTS reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  insight_id uuid REFERENCES insights(id) ON DELETE CASCADE NOT NULL,
  user_id uuid REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  type text DEFAULT 'upvote',
  created_at timestamptz DEFAULT now(),
  UNIQUE(insight_id, user_id)
);

ALTER TABLE reactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view all reactions"
  ON reactions FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Users can add reactions"
  ON reactions FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can remove own reactions"
  ON reactions FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- Create comments table
CREATE TABLE IF NOT EXISTS comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  insight_id uuid REFERENCES insights(id) ON DELETE CASCADE NOT NULL,
  author_id uuid REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  content text NOT NULL,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE comments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view all comments"
  ON comments FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Users can create comments"
  ON comments FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = author_id);

CREATE POLICY "Authors can update own comments"
  ON comments FOR UPDATE
  TO authenticated
  USING (auth.uid() = author_id)
  WITH CHECK (auth.uid() = author_id);

CREATE POLICY "Authors can delete own comments"
  ON comments FOR DELETE
  TO authenticated
  USING (auth.uid() = author_id);

-- Insert default pods
INSERT INTO pods (name, slug, description, icon, color) VALUES
  ('Leadership', 'leadership', 'Leadership strategies, team management, and executive growth', 'crown', 'purple'),
  ('AI & Future of Work', 'ai-future-work', 'Artificial intelligence, automation, and the evolving workplace', 'brain', 'blue'),
  ('Digital Transformation', 'digital-transformation', 'Technology adoption, change management, and organizational evolution', 'zap', 'cyan'),
  ('Career Growth', 'career-growth', 'Professional development, career transitions, and skill building', 'trending-up', 'green'),
  ('Startups', 'startups', 'Entrepreneurship, founding, scaling, and startup culture', 'rocket', 'orange'),
  ('Product Management', 'product-management', 'Product strategy, roadmaps, user research, and execution', 'package', 'pink'),
  ('Business Strategy', 'business-strategy', 'Strategic planning, competitive analysis, and business models', 'target', 'red'),
  ('Mental Growth', 'mental-growth', 'Mindfulness, resilience, mental health, and personal development', 'heart', 'teal')
ON CONFLICT (slug) DO NOTHING;
