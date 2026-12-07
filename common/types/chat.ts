export type TChatRole = 'user' | 'assistant';

export type TChatMessageDb = {
  id: number;
  conversation_id: number;
  role: TChatRole;
  content: string;
  reasoning: string | null;
  created_at: string;
};

export type TChatMessage = {
  id: number;
  conversationId: number;
  role: TChatRole;
  content: string;
  /** The model's thinking text; only set for assistant answers generated with reasoning on. */
  reasoning: string | null;
  createdAt: string;
};

export type TChatConversation = {
  id: number;
  babyId: number;
  createdAt: string;
  messageCount: number;
  isFlagged: boolean;
  /** Text of the first message, used as the conversation title in lists. */
  preview: string;
};

export type TChatFlagRequest = {
  isFlagged: boolean;
};

export type TChatDataSource = 'milk' | 'sleep' | 'nappy' | 'pumping' | 'medicine' | 'milestones' | 'todo';

export type TChatSettings = {
  model: string;
  maxTokens: number;
  /** Let the model think before answering (slower, uses extra tokens). */
  reasoning: boolean;
  /** Let the assistant read this baby's recorded data through the MCP server. */
  babyData: boolean;
  /** Which kinds of recorded data the assistant may read when `babyData` is on. */
  dataSources: TChatDataSource[];
  /** Which kinds of recorded data the assistant may also change (only effective for sources it may read). Empty by default. */
  writeSources: TChatDataSource[];
  webSearch: boolean;
};

export type TChatSettingsResponse = TChatSettings & {
  availableModels: string[];
  availableMaxTokens: number[];
  availableDataSources: TChatDataSource[];
};

export type TChatConversationWithMessages = {
  conversation: TChatConversation;
  messages: TChatMessage[];
};

export type TPostChat = {
  message: string;
};

export type TUpdateChatMessage = {
  content: string;
};

export type TChatReply = {
  conversationId: number;
  reply: TChatMessage;
  model: string;
};

/** One line of the NDJSON stream returned by the `.../stream` chat endpoints. */
export type TChatStreamEvent =
  | { type: 'start'; conversationId: number; userMessage: TChatMessage }
  | { type: 'delta'; text: string }
  | { type: 'reset' }
  | { type: 'done'; reply: TChatMessage; model: string }
  | { type: 'error'; error: string };

export type TChatRegenerateReply = {
  message: TChatMessage;
  model: string;
};
