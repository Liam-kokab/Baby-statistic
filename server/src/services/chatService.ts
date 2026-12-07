import type {
  TChatConversation, TChatConversationWithMessages, TChatMessage, TChatRegenerateReply, TChatReply, TChatSettings, TChatSettingsResponse, TPostChat, TUpdateChatMessage,
} from 'baby-statistic-common';
import { chatRepository } from '../repositories/chatRepository';
import type { TBabyContext } from '../types';
import { DEFAULT_MAX_TOKENS, DEFAULT_MODEL, CHAT_MODELS, MAX_TOKEN_OPTIONS, OpenRouterError, openRouterClient } from './openRouterClient';
import type { TChatToolkit } from './openRouterClient';
import { DATA_SOURCES, openMcpSession } from './mcpClient';
import { babyProfileService } from './babyProfileService';

export const MAX_MESSAGES_PER_CONVERSATION = 20;
export const MAX_FLAGGED_CONVERSATIONS = 2;
const MAX_MESSAGE_LENGTH = 2000;

export class ChatError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}

export type TChatStreamHandlers = {
  onStart: (conversationId: number, userMessage: TChatMessage) => void;
  onDelta: (text: string) => void;
  onReset: () => void;
};

const readSettings = (babyId: number): TChatSettings => {
  const saved = chatRepository.findSettings(babyId);
  return {
    model: saved && CHAT_MODELS.includes(saved.model) ? saved.model : DEFAULT_MODEL,
    maxTokens: saved && MAX_TOKEN_OPTIONS.includes(saved.maxTokens) ? saved.maxTokens : DEFAULT_MAX_TOKENS,
    reasoning: saved?.reasoning ?? false,
    babyData: saved?.babyData ?? false,
    webSearch: saved?.webSearch ?? false,
    dataSources: saved?.dataSources?.filter((source) => DATA_SOURCES.includes(source)) ?? DATA_SOURCES,
    writeSources: saved?.writeSources.filter((source) => DATA_SOURCES.includes(source)) ?? [],
  };
};

// Opens the MCP toolkit when the baby-data setting is on. Any failure falls back to answering without tools.
const withToolkit = async <T>(settings: TChatSettings, accessToken: string | undefined, run: (toolkit?: TChatToolkit) => Promise<T>): Promise<T> => {
  if (!settings.babyData || !accessToken) return run();
  const session = await openMcpSession(accessToken, settings.dataSources, settings.writeSources).catch((err: unknown) => {
    console.warn(`Chat: MCP unavailable, answering without baby data: ${err instanceof Error ? err.message : String(err)}`);
    return undefined;
  });
  if (!session) return run();
  try {
    return await run({ definitions: session.tools, call: session.callTool, dataSources: settings.dataSources, writeSources: settings.writeSources });
  } finally {
    await session.close().catch(() => undefined);
  }
};

const validateText = (value: string): string => {
  const text = value.trim();
  if (!text) throw new ChatError('message is required', 400);
  if (text.length > MAX_MESSAGE_LENGTH) throw new ChatError(`message must be at most ${MAX_MESSAGE_LENGTH} characters`, 400);
  return text;
};

const requireConversation = (id: number, babyId: number): TChatConversation => {
  const conversation = chatRepository.findConversation(id, babyId);
  if (!conversation) throw new ChatError('Conversation not found', 404);
  return conversation;
};

const requireMessage = (id: number, conversationId: number): TChatMessage => {
  const message = chatRepository.findMessage(id, conversationId);
  if (!message) throw new ChatError('Message not found', 404);
  return message;
};

export const chatService = {
  getSettings: ({ babyId }: TBabyContext): TChatSettingsResponse => ({
    ...readSettings(babyId),
    availableModels: CHAT_MODELS,
    availableMaxTokens: MAX_TOKEN_OPTIONS,
    availableDataSources: DATA_SOURCES,
  }),

  updateSettings: ({ model, maxTokens, reasoning, babyData, webSearch, dataSources, writeSources }: Partial<TChatSettings>, ctx: TBabyContext): TChatSettingsResponse => {
    const current = readSettings(ctx.babyId);
    const next = { model: model ?? current.model, maxTokens: maxTokens ?? current.maxTokens, reasoning: reasoning ?? current.reasoning, babyData: babyData ?? current.babyData, webSearch: webSearch ?? current.webSearch, dataSources: dataSources ?? current.dataSources, writeSources: writeSources ?? current.writeSources };
    if (next.dataSources.some((source) => !DATA_SOURCES.includes(source))) throw new ChatError(`dataSources must only contain: ${DATA_SOURCES.join(', ')}`, 400);
    if (next.writeSources.some((source) => !DATA_SOURCES.includes(source))) throw new ChatError(`writeSources must only contain: ${DATA_SOURCES.join(', ')}`, 400);
    if (!CHAT_MODELS.includes(next.model)) throw new ChatError(`model must be one of: ${CHAT_MODELS.join(', ')}`, 400);
    if (!MAX_TOKEN_OPTIONS.includes(next.maxTokens)) throw new ChatError(`maxTokens must be one of: ${MAX_TOKEN_OPTIONS.join(', ')}`, 400);
    chatRepository.saveSettings(ctx.babyId, next);
    return chatService.getSettings(ctx);
  },

  setFlagged: (id: number, isFlagged: unknown, { babyId }: TBabyContext): TChatConversation => {
    if (typeof isFlagged !== 'boolean') throw new ChatError('isFlagged must be a boolean', 400);
    const conversation = requireConversation(id, babyId);
    if (isFlagged && !conversation.isFlagged && chatRepository.countFlagged(babyId) >= MAX_FLAGGED_CONVERSATIONS) {
      throw new ChatError(`You can flag at most ${MAX_FLAGGED_CONVERSATIONS} conversations`, 409);
    }
    chatRepository.setFlagged(id, babyId, isFlagged);
    return requireConversation(id, babyId);
  },

  listConversations: ({ babyId }: TBabyContext): TChatConversation[] => chatRepository.findConversations(babyId),

  getConversation: (id: number, { babyId }: TBabyContext): TChatConversationWithMessages => {
    const conversation = requireConversation(id, babyId);
    return { conversation, messages: chatRepository.findMessages(id) };
  },

  deleteConversation: (id: number, { babyId }: TBabyContext): void => {
    if (!chatRepository.deleteConversation(id, babyId)) throw new ChatError('Conversation not found', 404);
  },

  // Sends a user message and stores the assistant's answer. Without `conversationId` a new conversation is created.
  // The user message is stored before the model is called, so it survives a client that disconnects (for example a locked phone).
  send: async ({ message }: TPostChat, { babyId }: TBabyContext, conversationId?: number, accessToken?: string, stream?: TChatStreamHandlers): Promise<TChatReply> => {
    const text = validateText(message);

    const existing = conversationId === undefined ? undefined : requireConversation(conversationId, babyId);
    // A turn adds 2 messages, so a conversation is full once it cannot fit another pair.
    if (existing && existing.messageCount + 2 > MAX_MESSAGES_PER_CONVERSATION) {
      throw new ChatError(`Conversation is full (max ${MAX_MESSAGES_PER_CONVERSATION} messages). Start a new one.`, 409);
    }

    const history = existing ? chatRepository.findMessages(existing.id) : [];
    const settings = { ...readSettings(babyId), profilePrompt: babyProfileService.toPrompt(babyId), onDelta: stream?.onDelta, onReset: stream?.onReset };
    const id = existing?.id ?? chatRepository.createConversation(babyId);
    const [userMessage] = chatRepository.insertMessages(id, [{ role: 'user', content: text }]);
    stream?.onStart(id, userMessage);

    // A failed model call is stored as the assistant's answer so the user keeps the history and can regenerate or delete it.
    const { content, reasoning, model } = await withToolkit(settings, accessToken, (toolkit) => openRouterClient.complete([
      ...history.map(({ role, content: c }) => ({ role, content: c })),
      { role: 'user', content: text },
    ], settings, toolkit)).catch((err: unknown) => {
      if (!(err instanceof OpenRouterError)) throw err;
      return { content: `⚠️ ${err.message}`, reasoning: null, model: settings.model };
    });

    const [reply] = chatRepository.insertMessages(id, [{ role: 'assistant', content, reasoning }]);
    return { conversationId: id, reply, model };
  },

  // Edits the text of any message (user or assistant); does not trigger a new answer.
  updateMessage: (conversationId: number, messageId: number, { content }: TUpdateChatMessage, { babyId }: TBabyContext): TChatMessage => {
    requireConversation(conversationId, babyId);
    requireMessage(messageId, conversationId);
    chatRepository.updateMessageContent(messageId, validateText(content));
    return requireMessage(messageId, conversationId);
  },

  deleteMessage: (conversationId: number, messageId: number, { babyId }: TBabyContext): void => {
    requireConversation(conversationId, babyId);
    requireMessage(messageId, conversationId);
    chatRepository.deleteMessage(messageId);
  },

  // Asks the model for a new answer to the conversation up to (not including) the given assistant message,
  // and replaces that message's content in place. Later messages are left untouched.
  regenerate: async (conversationId: number, messageId: number, { babyId }: TBabyContext, accessToken?: string, stream?: Pick<TChatStreamHandlers, 'onDelta' | 'onReset'>): Promise<TChatRegenerateReply> => {
    requireConversation(conversationId, babyId);
    const target = requireMessage(messageId, conversationId);
    if (target.role !== 'assistant') throw new ChatError('Only assistant messages can be regenerated', 400);

    const before = chatRepository.findMessages(conversationId).filter(({ id }) => id < messageId);
    if (before.length === 0 || before[before.length - 1].role !== 'user') {
      throw new ChatError('There is no user message to answer before this message', 400);
    }

    const settings = { ...readSettings(babyId), profilePrompt: babyProfileService.toPrompt(babyId), onDelta: stream?.onDelta, onReset: stream?.onReset };
    const { content, reasoning, model } = await withToolkit(settings, accessToken, (toolkit) => openRouterClient.complete(before.map(({ role, content: c }) => ({ role, content: c })), settings, toolkit));
    chatRepository.updateMessageAnswer(messageId, content, reasoning);
    return { message: requireMessage(messageId, conversationId), model };
  },
};
