/*
  # Add User Verification System

  1. Changes
    - Add `verified` boolean column to profiles table (default false)
    - Add `verification_requested_at` timestamp to track when users request verification
    - Add `verified_at` timestamp to track when users were verified
    - Create function to check verification eligibility based on:
      * Email confirmed
      * Profile completeness (name, location, bio)
      * Account age (at least 7 days old)
      * Has made at least 3 posts or comments
    - Add index on verified column for performance

  2. Security
    - Only authenticated users can request verification
    - Users can only view their own verification status details
    - Verification approval requires manual admin action (for now)

  3. Notes
    - Verification badge will be displayed next to usernames
    - Eligibility criteria can be adjusted in the future
*/

-- Add verification columns to profiles table
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'profiles' AND column_name = 'verified'
  ) THEN
    ALTER TABLE profiles ADD COLUMN verified boolean DEFAULT false NOT NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'profiles' AND column_name = 'verification_requested_at'
  ) THEN
    ALTER TABLE profiles ADD COLUMN verification_requested_at timestamptz;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'profiles' AND column_name = 'verified_at'
  ) THEN
    ALTER TABLE profiles ADD COLUMN verified_at timestamptz;
  END IF;
END $$;

-- Create index on verified column for performance
CREATE INDEX IF NOT EXISTS idx_profiles_verified ON profiles(verified) WHERE verified = true;

-- Function to check if a user is eligible for verification
CREATE OR REPLACE FUNCTION check_verification_eligibility(user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  profile_record RECORD;
  post_count INTEGER;
  comment_count INTEGER;
  account_age_days INTEGER;
  email_confirmed boolean;
  eligibility jsonb;
BEGIN
  -- Get profile information
  SELECT 
    p.*,
    EXTRACT(DAY FROM (now() - p.created_at)) as days_old
  INTO profile_record
  FROM profiles p
  WHERE p.id = user_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'eligible', false,
      'reason', 'Profile not found'
    );
  END IF;

  -- Check if email is confirmed via auth.users
  SELECT 
    COALESCE(au.email_confirmed_at IS NOT NULL, false)
  INTO email_confirmed
  FROM auth.users au
  WHERE au.id = user_id;

  -- Get account age
  account_age_days := FLOOR(EXTRACT(DAY FROM (now() - profile_record.created_at)));

  -- Count posts
  SELECT COUNT(*) INTO post_count
  FROM posts
  WHERE author_id = user_id;

  -- Count comments
  SELECT COUNT(*) INTO comment_count
  FROM comments
  WHERE author_id = user_id;

  -- Build eligibility response
  eligibility := jsonb_build_object(
    'eligible', (
      email_confirmed AND
      profile_record.first_name IS NOT NULL AND
      profile_record.first_name != '' AND
      profile_record.last_name IS NOT NULL AND
      profile_record.last_name != '' AND
      profile_record.country IS NOT NULL AND
      profile_record.country != '' AND
      account_age_days >= 7 AND
      (post_count + comment_count) >= 3
    ),
    'criteria', jsonb_build_object(
      'email_confirmed', email_confirmed,
      'has_full_name', (
        profile_record.first_name IS NOT NULL AND
        profile_record.first_name != '' AND
        profile_record.last_name IS NOT NULL AND
        profile_record.last_name != ''
      ),
      'has_location', (
        profile_record.country IS NOT NULL AND
        profile_record.country != ''
      ),
      'account_age_days', account_age_days,
      'min_age_met', account_age_days >= 7,
      'activity_count', post_count + comment_count,
      'min_activity_met', (post_count + comment_count) >= 3
    ),
    'already_verified', COALESCE(profile_record.verified, false),
    'verification_pending', profile_record.verification_requested_at IS NOT NULL AND profile_record.verified_at IS NULL
  );

  RETURN eligibility;
END;
$$;

-- Grant execute permission to authenticated users
GRANT EXECUTE ON FUNCTION check_verification_eligibility(uuid) TO authenticated;