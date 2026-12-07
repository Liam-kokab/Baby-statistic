import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import type { TChatSettings, TChatStreamEvent, TPostChat, TUpdateChatMessage } from 'baby-statistic-common';
import { chatService, ChatError } from '../services/chatService';
import { OpenRouterError } from '../services/openRouterClient';
import { requireUser } from '../middleware/requireAdmin';
import type { TBabyContext } from '../types';

// Mounted at /api/chat/:babyId — the baby id in the path must match the authenticated user's baby.
const router = Router({ mergeParams: true });
router.use(requireUser);

const ctx = (req: Request): TBabyContext => ({ babyId: req.user!.babyId!, userId: req.user!.id });

router.use((req: Request, res: Response, next: NextFunction): void => {
  if (Number(req.params.babyId) !== req.user!.babyId) {
    res.status(403).json({ error: 'You do not have access to this baby' });
    return;
  }
  next();
});

const parseId = (value: unknown): number | undefined => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : undefined;
};

// Wraps a handler: validates numeric path ids and maps chat/OpenRouter errors to HTTP responses.
const handle = (
  idParams: string[],
  fn: (req: Request, res: Response, ids: number[]) => Promise<void> | void,
) => async (req: Request, res: Response): Promise<void> => {
  const ids = idParams.map((name) => parseId(req.params[name]));
  if (ids.some((id) => id === undefined)) {
    res.status(400).json({ error: `Invalid ${idParams.join('/')}` });
    return;
  }
  try {
    await fn(req, res, ids as number[]);
  } catch (err) {
    if (err instanceof ChatError || err instanceof OpenRouterError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    throw err;
  }
};

// The user's own access token, forwarded to the MCP server so the assistant reads data as that user.
const bearerToken = (req: Request): string | undefined => req.headers.authorization?.replace(/^Bearer\s+/i, '');

const bodyString = (req: Request, key: string): string | undefined => {
  const value = (req.body as Record<string, unknown> | undefined)?.[key];
  return typeof value === 'string' ? value : undefined;
};

router.get('/settings', (req: Request, res: Response): void => {
  res.json(chatService.getSettings(ctx(req)));
});

router.put('/settings', handle([], (req, res) => {
  const { model, maxTokens, reasoning, babyData, webSearch, dataSources, writeSources } = (req.body ?? {}) as Record<string, unknown>;
  if (dataSources !== undefined && (!Array.isArray(dataSources) || dataSources.some((source) => typeof source !== 'string'))) throw new ChatError('dataSources must be an array of strings', 400);
  if (writeSources !== undefined && (!Array.isArray(writeSources) || writeSources.some((source) => typeof source !== 'string'))) throw new ChatError('writeSources must be an array of strings', 400);
  if (webSearch !== undefined && typeof webSearch !== 'boolean') throw new ChatError('webSearch must be a boolean', 400);
  if (babyData !== undefined && typeof babyData !== 'boolean') throw new ChatError('babyData must be a boolean', 400);
  if (model !== undefined && typeof model !== 'string') throw new ChatError('model must be a string', 400);
  if (maxTokens !== undefined && typeof maxTokens !== 'number') throw new ChatError('maxTokens must be a number', 400);
  if (reasoning !== undefined && typeof reasoning !== 'boolean') throw new ChatError('reasoning must be a boolean', 400);
  res.json(chatService.updateSettings({ model, maxTokens, reasoning, babyData, webSearch, dataSources, writeSources } as Partial<TChatSettings>, ctx(req)));
}));

router.get('/conversations', (req: Request, res: Response): void => {
  res.json(chatService.listConversations(ctx(req)));
});

// Starts a new conversation with a first message.
router.post('/conversations', handle([], async (req, res) => {
  const message = bodyString(req, 'message');
  if (message === undefined) throw new ChatError('message (string) is required', 400);
  const body: TPostChat = { message };
  res.status(201).json(await chatService.  send(body, ctx(req), undefined, bearerToken(req)));
}));

router.get('/conversations/:id', handle(['id'], (req, res, [id]) => {
  res.json(chatService.getConversation(id, ctx(req)));
}));

router.put('/conversations/:id/flag', handle(['id'], (req, res, [id]) => {
  res.json(chatService.setFlagged(id, (req.body as Record<string, unknown> | undefined)?.isFlagged, ctx(req)));
}));

router.delete('/conversations/:id', handle(['id'], (req, res, [id]) => {
  chatService.deleteConversation(id, ctx(req));
  res.status(204).end();
}));

// Sends a message in an existing conversation and returns the assistant's answer.
router.post('/conversations/:id/messages', handle(['id'], async (req, res, [id]) => {
  const message = bodyString(req, 'message');
  if (message === undefined) throw new ChatError('message (string) is required', 400);
  const body: TPostChat = { message };
  res.json(await chatService.send(body, ctx(req), id, bearerToken(req)));
}));

router.put('/conversations/:id/messages/:messageId', handle(['id', 'messageId'], (req, res, [id, messageId]) => {
  const content = bodyString(req, 'content');
  if (content === undefined) throw new ChatError('content (string) is required', 400);
  const body: TUpdateChatMessage = { content };
  res.json(chatService.updateMessage(id, messageId, body, ctx(req)));
}));

router.delete('/conversations/:id/messages/:messageId', handle(['id', 'messageId'], (req, res, [id, messageId]) => {
  chatService.deleteMessage(id, messageId, ctx(req));
  res.status(204).end();
}));

router.post('/conversations/:id/messages/:messageId/regenerate', handle(['id', 'messageId'], async (req, res, [id, messageId]) => {
  res.json(await chatService.regenerate(id, messageId, ctx(req), bearerToken(req)));
}));

// Streaming variants: respond with newline-delimited JSON (TChatStreamEvent). The model call is never aborted
// when the client disconnects, so the reply is still stored and can be fetched after a reconnect.
const startStream = (res: Response): ((event: TChatStreamEvent) => void) => {
  res.status(200);
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  return (event) => {
    if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(event)}\n`);
  };
};

const streamErrorText = (err: unknown): string => (err instanceof ChatError || err instanceof OpenRouterError ? err.message : 'Something went wrong');

const streamSend = (conversationId?: number) => handle(conversationId === undefined ? [] : ['id'], async (req, res, ids) => {
  const message = bodyString(req, 'message');
  if (message === undefined) throw new ChatError('message (string) is required', 400);
  const token = bearerToken(req);
  const context = ctx(req);
  const emit = startStream(res);
  try {
    const { reply, model } = await chatService.send({ message }, context, ids[0], token, {
      onStart: (id, userMessage) => emit({ type: 'start', conversationId: id, userMessage }),
      onDelta: (text) => emit({ type: 'delta', text }),
      onReset: () => emit({ type: 'reset' }),
    });
    emit({ type: 'done', reply, model });
  } catch (err) {
    emit({ type: 'error', error: streamErrorText(err) });
  }
  res.end();
});

router.post('/conversations/stream', streamSend());
router.post('/conversations/:id/messages/stream', streamSend(0));

router.post('/conversations/:id/messages/:messageId/regenerate/stream', handle(['id', 'messageId'], async (req, res, [id, messageId]) => {
  const token = bearerToken(req);
  const context = ctx(req);
  const emit = startStream(res);
  try {
    const { message, model } = await chatService.regenerate(id, messageId, context, token, {
      onDelta: (text) => emit({ type: 'delta', text }),
      onReset: () => emit({ type: 'reset' }),
    });
    emit({ type: 'done', reply: message, model });
  } catch (err) {
    emit({ type: 'error', error: streamErrorText(err) });
  }
  res.end();
}));

export default router;
