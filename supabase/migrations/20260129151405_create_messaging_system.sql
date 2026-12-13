/*\n  # Create Messaging System\n\n  This migration creates a complete messaging system for direct user-to-user communication.\n\n  ## New Tables\n\n  1. `conversations`\n    - `id` (uuid, primary key)\n    - `user_one_id` (uuid, references auth.users) - First participant\n    - `user_two_id` (uuid, references auth.users) - Second participant\n    - `last_message_at` (timestamptz) - For sorting conversations by activity\n    - `created_at` (timestamptz)\n    - Unique constraint on (user_one_id, user_two_id) to prevent duplicates\n\n  2. `messages`\n    - `id` (uuid, primary key)\n    - `conversation_id` (uuid, references conversations)\n    - `sender_id` (uuid, references auth.users)\n    - `content` (text) - Message content\n    - `read` (boolean) - Track if message has been read\n    - `created_at` (timestamptz)\n\n  ## Security\n\n  - Enable RLS on all tables\n  - Users can only view conversations they are part of\n  - Users can only send messages in their conversations\n  - Users can only read messages in their conversations\n  - Users can only mark messages as read in conversations they are part of\n\n  ## Indexes\n\n  - Index on conversation participants for quick lookup\n  - Index on messages by conversation for fast retrieval\n  - Index on messages by created_at for ordering\n  - Index on unread messages for notification counts\n*/\n\n-- Create conversations table\nCREATE TABLE IF NOT EXISTS conversations (\n  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),\n  user_one_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,\n  user_two_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,\n  last_message_at timestamptz DEFAULT now() NOT NULL,\n  created_at timestamptz DEFAULT now() NOT NULL,\n  CONSTRAINT different_users CHECK (user_one_id != user_two_id),\n  CONSTRAINT ordered_users CHECK (user_one_id < user_two_id)\n);

\n\n-- Create unique index to prevent duplicate conversations\nCREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_users \n  ON conversations(user_one_id, user_two_id);

\n\n-- Index for finding conversations by participant\nCREATE INDEX IF NOT EXISTS idx_conversations_user_one \n  ON conversations(user_one_id, last_message_at DESC);

\nCREATE INDEX IF NOT EXISTS idx_conversations_user_two \n  ON conversations(user_two_id, last_message_at DESC);

\n\n-- Create messages table\nCREATE TABLE IF NOT EXISTS messages (\n  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),\n  conversation_id uuid REFERENCES conversations(id) ON DELETE CASCADE NOT NULL,\n  sender_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,\n  content text NOT NULL,\n  read boolean DEFAULT false NOT NULL,\n  created_at timestamptz DEFAULT now() NOT NULL\n);

\n\n-- Indexes for messages\nCREATE INDEX IF NOT EXISTS idx_messages_conversation \n  ON messages(conversation_id, created_at DESC);

\nCREATE INDEX IF NOT EXISTS idx_messages_unread \n  ON messages(conversation_id, read) WHERE read = false;

\n\n-- Enable RLS\nALTER TABLE conversations ENABLE ROW LEVEL SECURITY;

\nALTER TABLE messages ENABLE ROW LEVEL SECURITY;

\n\n-- RLS Policies for conversations\nCREATE POLICY "Users can view their own conversations"\n  ON conversations\n  FOR SELECT\n  TO authenticated\n  USING (auth.uid() = user_one_id OR auth.uid() = user_two_id);

\n\nCREATE POLICY "Users can create conversations"\n  ON conversations\n  FOR INSERT\n  TO authenticated\n  WITH CHECK (\n    auth.uid() = user_one_id OR auth.uid() = user_two_id\n  );

\n\nCREATE POLICY "Users can update their conversation timestamps"\n  ON conversations\n  FOR UPDATE\n  TO authenticated\n  USING (auth.uid() = user_one_id OR auth.uid() = user_two_id)\n  WITH CHECK (auth.uid() = user_one_id OR auth.uid() = user_two_id);

\n\n-- RLS Policies for messages\nCREATE POLICY "Users can view messages in their conversations"\n  ON messages\n  FOR SELECT\n  TO authenticated\n  USING (\n    EXISTS (\n      SELECT 1 FROM conversations\n      WHERE conversations.id = messages.conversation_id\n      AND (conversations.user_one_id = auth.uid() OR conversations.user_two_id = auth.uid())\n    )\n  );

\n\nCREATE POLICY "Users can send messages in their conversations"\n  ON messages\n  FOR INSERT\n  TO authenticated\n  WITH CHECK (\n    auth.uid() = sender_id\n    AND EXISTS (\n      SELECT 1 FROM conversations\n      WHERE conversations.id = messages.conversation_id\n      AND (conversations.user_one_id = auth.uid() OR conversations.user_two_id = auth.uid())\n    )\n  );

\n\nCREATE POLICY "Users can mark messages as read in their conversations"\n  ON messages\n  FOR UPDATE\n  TO authenticated\n  USING (\n    EXISTS (\n      SELECT 1 FROM conversations\n      WHERE conversations.id = messages.conversation_id\n      AND (conversations.user_one_id = auth.uid() OR conversations.user_two_id = auth.uid())\n    )\n  )\n  WITH CHECK (\n    EXISTS (\n      SELECT 1 FROM conversations\n      WHERE conversations.id = messages.conversation_id\n      AND (conversations.user_one_id = auth.uid() OR conversations.user_two_id = auth.uid())\n    )\n  );

\n\n-- Function to update last_message_at when a new message is sent\nCREATE OR REPLACE FUNCTION update_conversation_timestamp()\nRETURNS TRIGGER AS $$\nBEGIN\n  UPDATE conversations\n  SET last_message_at = NEW.created_at\n  WHERE id = NEW.conversation_id;

\n  RETURN NEW;

\nEND;

\n$$ LANGUAGE plpgsql SECURITY DEFINER;

\n\n-- Trigger to automatically update conversation timestamp\nDROP TRIGGER IF EXISTS trigger_update_conversation_timestamp ON messages;

\nCREATE TRIGGER trigger_update_conversation_timestamp\n  AFTER INSERT ON messages\n  FOR EACH ROW\n  EXECUTE FUNCTION update_conversation_timestamp();

;
