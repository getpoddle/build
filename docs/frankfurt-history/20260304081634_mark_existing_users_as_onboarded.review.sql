/*
  # Mark Existing Users as Onboarded

  This migration ensures that all existing users who have been using the platform
  are marked as onboarded, even if they don't have first_name and last_name fields.
  
  This fixes the issue where existing users were being redirected to onboarding
  after the first_name/last_name fields were added to the schema.
  
  1. Changes
    - Update all profiles where onboarded is false or null to set onboarded = true
    - This allows existing users to continue using the app without being forced through onboarding
*/

-- Mark all existing users as onboarded if they're not already
UPDATE profiles
SET onboarded = true
WHERE onboarded IS NULL OR onboarded = false;