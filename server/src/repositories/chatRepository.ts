import type { TChatConversation, TChatDataSource, TChatMessage, TChatMessageDb, TChatRole, TChatSettings } from 'baby-statistic-common';
import { db } from '../db';

export const MAX_CONVERSATIONS_PER_BABY = 7;

// `dataSources` is null until the user has chosen, which means every source is allowed.
// `writeSources` is empty until the user opts in.
type TStoredChatSettings = Omit<TChatSettings, 'dataSources'> & { dataSources: TChatDataSource[] | null };

type TConversationDb = { id: number; baby_id: number; created_at: string; message_count: number; is_flagged: number; preview: string | null };

const messageFromDb = (row: TChatMessageDb): TChatMessage => ({
  id: row.id,
  conversationId: row.conversation_id,
  role: row.role,
  content: row.content,
  reasoning: row.reasoning,
  createdAt: row.created_at,
});

const conversationFromDb = (row: TConversationDb): TChatConversation => ({
  id: row.id,
  babyId: row.baby_id,
  createdAt: row.created_at,
  messageCount: row.message_count,
  isFlagged: row.is_flagged === 1,
  preview: row.preview ?? '',
});

const CONVERSATION_SELECT = `
  SELECT c.id, c.baby_id, c.created_at, c.is_flagged, COUNT(m.id) AS message_count,
    (SELECT content FROM chat_message WHERE conversation_id = c.id ORDER BY id ASC LIMIT 1) AS preview
  FROM chat_conversation c
  LEFT JOIN chat_message m ON m.conversation_id = c.id
`;

// Keeps the newest MAX_CONVERSATIONS_PER_BABY unflagged conversations; flagged ones are never deleted.
const pruneConversations = (babyId: number): void => {
  const stale = db.prepare<unknown[], { id: number }>(
    'SELECT id FROM chat_conversation WHERE baby_id = ? AND is_flagged = 0 ORDER BY id DESC LIMIT -1 OFFSET ?'
  ).all(babyId, MAX_CONVERSATIONS_PER_BABY);
  stale.forEach(({ id }) => {
    db.prepare('DELETE FROM chat_message WHERE conversation_id = ?').run(id);
    db.prepare('DELETE FROM chat_conversation WHERE id = ?').run(id);
  });
};

export const chatRepository = {
  findConversations: (babyId: number): TChatConversation[] =>
    db.prepare<unknown[], TConversationDb>(`${CONVERSATION_SELECT} WHERE c.baby_id = ? GROUP BY c.id ORDER BY c.is_flagged DESC, c.id DESC`)
      .all(babyId)
      .map(conversationFromDb),

  countFlagged: (babyId: number): number =>
    db.prepare<unknown[], { n: number }>('SELECT COUNT(*) AS n FROM chat_conversation WHERE baby_id = ? AND is_flagged = 1')
      .get(babyId)!.n,

  // Unflagging can leave more than MAX_CONVERSATIONS_PER_BABY unflagged conversations, so it prunes too.
  setFlagged: (id: number, babyId: number, isFlagged: boolean): void => {
    const update = db.transaction((): void => {
      db.prepare('UPDATE chat_conversation SET is_flagged = ? WHERE id = ? AND baby_id = ?').run(isFlagged ? 1 : 0, id, babyId);
      pruneConversations(babyId);
    });
    update();
  },

  findSettings: (babyId: number): TStoredChatSettings | undefined => {
    const row = db.prepare<unknown[], { model: string; max_tokens: number; reasoning: number; baby_data: number; web_search: number; data_sources: string | null; write_sources: string | null }>('SELECT model, max_tokens, reasoning, baby_data, web_search, data_sources, write_sources FROM chat_settings WHERE baby_id = ?').get(babyId);
    return row ? {
      model: row.model,
      maxTokens: row.max_tokens,
      reasoning: row.reasoning === 1,
      babyData: row.baby_data === 1,
      webSearch: row.web_search === 1,
      dataSources: row.data_sources === null ? null : (row.data_sources.split(',').filter(Boolean) as TChatDataSource[]),
      writeSources: (row.write_sources ?? '').split(',').filter(Boolean) as TChatDataSource[],
    } : undefined;
  },

  saveSettings: (babyId: number, { model, maxTokens, reasoning, babyData, webSearch, dataSources, writeSources }: TChatSettings): void => {
    db.prepare(
      'INSERT INTO chat_settings (baby_id, model, max_tokens, reasoning, baby_data, web_search, data_sources, write_sources) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(baby_id) DO UPDATE SET model = excluded.model, max_tokens = excluded.max_tokens, reasoning = excluded.reasoning, baby_data = excluded.baby_data, web_search = excluded.web_search, data_sources = excluded.data_sources, write_sources = excluded.write_sources'
    ).run(babyId, model, maxTokens, reasoning ? 1 : 0, babyData ? 1 : 0, webSearch ? 1 : 0, dataSources.join(','), writeSources.join(','));
  },

  findConversation: (id: number, babyId: number): TChatConversation | undefined => {
    const row = db.prepare<unknown[], TConversationDb>(`${CONVERSATION_SELECT} WHERE c.id = ? AND c.baby_id = ? GROUP BY c.id`)
      .get(id, babyId);
    return row ? conversationFromDb(row) : undefined;
  },

  findMessages: (conversationId: number): TChatMessage[] =>
    db.prepare<unknown[], TChatMessageDb>('SELECT * FROM chat_message WHERE conversation_id = ? ORDER BY id ASC')
      .all(conversationId)
      .map(messageFromDb),

  findMessage: (id: number, conversationId: number): TChatMessage | undefined => {
    const row = db.prepare<unknown[], TChatMessageDb>('SELECT * FROM chat_message WHERE id = ? AND conversation_id = ?')
      .get(id, conversationId);
    return row ? messageFromDb(row) : undefined;
  },

  updateMessageContent: (id: number, content: string): void => {
    db.prepare('UPDATE chat_message SET content = ? WHERE id = ?').run(content, id);
  },

  updateMessageAnswer: (id: number, content: string, reasoning: string | null): void => {
    db.prepare('UPDATE chat_message SET content = ?, reasoning = ? WHERE id = ?').run(content, reasoning, id);
  },

  deleteMessage: (id: number): void => {
    db.prepare('DELETE FROM chat_message WHERE id = ?').run(id);
  },

  // Creates a conversation and prunes the baby's oldest unflagged ones beyond MAX_CONVERSATIONS_PER_BABY.
  createConversation: (babyId: number): number => {
    const create = db.transaction((): number => {
      const { lastInsertRowid } = db.prepare('INSERT INTO chat_conversation (baby_id) VALUES (?)').run(babyId);
      pruneConversations(babyId);
      return Number(lastInsertRowid);
    });
    return create();
  },

  insertMessages: (conversationId: number, messages: { role: TChatRole; content: string; reasoning?: string | null }[]): TChatMessage[] => {
    const insert = db.transaction((): TChatMessage[] =>
      messages.map(({ role, content, reasoning }) => {
        const { lastInsertRowid } = db.prepare('INSERT INTO chat_message (conversation_id, role, content, reasoning) VALUES (?, ?, ?, ?)')
          .run(conversationId, role, content, reasoning ?? null);
        return messageFromDb(
          db.prepare<unknown[], TChatMessageDb>('SELECT * FROM chat_message WHERE id = ?').get(Number(lastInsertRowid))!
        );
      })
    );
    return insert();
  },

  deleteConversation: (id: number, babyId: number): boolean => {
    const remove = db.transaction((): boolean => {
      const existing = db.prepare('SELECT id FROM chat_conversation WHERE id = ? AND baby_id = ?').get(id, babyId);
      if (!existing) return false;
      db.prepare('DELETE FROM chat_message WHERE conversation_id = ?').run(id);
      db.prepare('DELETE FROM chat_conversation WHERE id = ?').run(id);
      return true;
    });
    return remove();
  },
};
