import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { TChatConversation, TChatConversationWithMessages, TChatMessage } from 'baby-statistic-common';
import PageLayout from '../../components/PageLayout/PageLayout';
import Button from '../../components/Button/Button';
import Input from '../../components/Input/Input';
import Textarea from '../../components/Textarea/Textarea';
import ChatMessageText from '../../components/ChatMessageText/ChatMessageText';
import { authFetch } from '../../utils/authFetch';
import { chatStream } from '../../utils/chatStream';
import { authStore } from '../../utils/authStore';
import { useTranslation } from '../../i18n/i18n';
import styles from './ChatConversationPage.module.css';

const RECOVERY_INTERVAL_MS = 3000;
const RECOVERY_ATTEMPTS = 40;
const CHARS_PER_LINE = 40;

// Rows needed to show a text at roughly its original size.
const rowsFor = (text: string): number => Math.min(24, Math.max(3, text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / CHARS_PER_LINE)), 0)));

const ChatConversationPage = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { id } = useParams();
  const babyId = authStore.getUser()?.babyId;
  const isNew = id === 'new';
  const base = `/api/chat/${babyId}/conversations`;

  const [messages, setMessages] = useState<TChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [pendingUserText, setPendingUserText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [busyMessageId, setBusyMessageId] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editText, setEditText] = useState('');
  const [editRows, setEditRows] = useState(3);
  const [error, setError] = useState('');
  const [streamText, setStreamText] = useState('');
  const [regeneratingId, setRegeneratingId] = useState<number | null>(null);
  const runIdRef = useRef(0);
  const startedIdRef = useRef<number | null>(null);
  const pendingRef = useRef<{ knownCount: number } | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async (): Promise<void> => {
    if (isNew) {
      setMessages([]);
      return;
    }
    const result = await authFetch<TChatConversationWithMessages>(`${base}/${id}`);
    if (result.ok) setMessages(result.data.messages);
    else setError(t('CHAT_LOAD_ERROR'));
  }, [base, id, isNew, t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, pendingUserText, streamText]);

  const errorFor = (status?: number): string => {
    if (status === 409) return t('CHAT_FULL');
    if (status === 429) return t('CHAT_RATE_LIMITED');
    if (status === 502) return t('CHAT_PROVIDER_ERROR');
    return t('CHAT_ACTION_ERROR');
  };

  const clearSending = (): void => {
    pendingRef.current = null;
    setIsSending(false);
    setPendingUserText('');
    setStreamText('');
  };

  // Polls until the stored conversation holds the assistant's answer (at least `minCount` messages, ending with the assistant).
  // The server keeps generating after the client disconnects, so this recovers from a locked phone or a dropped connection.
  const waitForReply = async (conversationId: number, runId: number, minCount: number, attempt = 0): Promise<TChatMessage[] | null> => {
    if (runIdRef.current !== runId || attempt >= RECOVERY_ATTEMPTS) return null;
    const result = await authFetch<TChatConversationWithMessages>(`${base}/${conversationId}`);
    if (result.ok) {
      const stored = result.data.messages;
      if (stored.length >= minCount && stored[stored.length - 1]?.role === 'assistant') return stored;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, RECOVERY_INTERVAL_MS));
    return waitForReply(conversationId, runId, minCount, attempt + 1);
  };

  const finishSend = (conversationId: number, stored: TChatMessage[]): void => {
    clearSending();
    if (isNew) navigate(`/chat/${conversationId}`, { replace: true });
    else setMessages(stored);
  };

  const findConversationId = async (): Promise<number | null> => {
    if (startedIdRef.current !== null) return startedIdRef.current;
    if (!isNew) return Number(id);
    const list = await authFetch<TChatConversation[]>(base);
    if (!list.ok || list.data.length === 0) return null;
    return Math.max(...list.data.map((conversation) => conversation.id));
  };

  const recover = async (runId: number, knownCount: number): Promise<void> => {
    const conversationId = await findConversationId();
    const stored = conversationId === null ? null : await waitForReply(conversationId, runId, knownCount + 2);
    if (runIdRef.current !== runId) return;
    if (conversationId !== null && stored) {
      finishSend(conversationId, stored);
      return;
    }
    clearSending();
    setError(t('CHAT_ACTION_ERROR'));
    if (!isNew) await load();
  };

  // When the phone wakes up while a request is in flight the stream is usually dead, so switch to polling the stored result.
  useEffect(() => {
    const onVisible = (): void => {
      const pending = pendingRef.current;
      if (document.visibilityState !== 'visible' || !pending) return;
      runIdRef.current += 1;
      void recover(runIdRef.current, pending.knownCount);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  });

  const onSend = async (): Promise<void> => {
    const text = draft.trim();
    if (!text || isSending) return;
    setError('');
    inputRef.current?.focus();
    setIsSending(true);
    setPendingUserText(text);
    setStreamText('');
    setDraft('');
    runIdRef.current += 1;
    const runId = runIdRef.current;
    const knownCount = messages.length;
    pendingRef.current = { knownCount };
    startedIdRef.current = isNew ? null : Number(id);
    let started = false;
    let completed = false;
    let failure = '';

    const result = await chatStream(isNew ? `${base}/stream` : `${base}/${id}/messages/stream`, { message: text }, (event) => {
      if (runIdRef.current !== runId) return;
      if (event.type === 'start') {
        started = true;
        startedIdRef.current = event.conversationId;
      } else if (event.type === 'delta') setStreamText((prev) => `${prev}${event.text}`);
      else if (event.type === 'reset') setStreamText('');
      else if (event.type === 'done') completed = true;
      else if (event.type === 'error') failure = event.error;
    });
    if (runIdRef.current !== runId) return;

    if (!result.ok && result.status === undefined) {
      await recover(runId, knownCount);
      return;
    }
    if (!result.ok || failure) {
      const conversationId = startedIdRef.current;
      clearSending();
      setError(failure || errorFor(result.ok ? undefined : result.status));
      if (!started) setDraft(text);
      else if (conversationId !== null) finishSend(conversationId, (await authFetch<TChatConversationWithMessages>(`${base}/${conversationId}`).then((r) => (r.ok ? r.data.messages : messages))));
      return;
    }
    if (completed && startedIdRef.current !== null) {
      const stored = await authFetch<TChatConversationWithMessages>(`${base}/${startedIdRef.current}`);
      finishSend(startedIdRef.current, stored.ok ? stored.data.messages : messages);
    }
  };

  const onSaveEdit = async (messageId: number): Promise<void> => {
    const content = editText.trim();
    if (!content) return;
    setBusyMessageId(messageId);
    const result = await authFetch<TChatMessage>(`${base}/${id}/messages/${messageId}`, {
      method: 'PUT',
      body: JSON.stringify({ content }),
    });
    setBusyMessageId(null);
    if (result.ok) {
      setEditingId(null);
      await load();
    } else {
      setError(t('CHAT_ACTION_ERROR'));
    }
  };

  const onDeleteMessage = async (messageId: number): Promise<void> => {
    if (!window.confirm(t('CHAT_DELETE_MESSAGE_CONFIRM'))) return;
    setBusyMessageId(messageId);
    const result = await authFetch<unknown>(`${base}/${id}/messages/${messageId}`, { method: 'DELETE' });
    setBusyMessageId(null);
    if (result.ok) await load();
    else setError(t('CHAT_ACTION_ERROR'));
  };

  const onRegenerate = async (messageId: number): Promise<void> => {
    setBusyMessageId(messageId);
    setRegeneratingId(messageId);
    setStreamText('');
    const result = await chatStream(`${base}/${id}/messages/${messageId}/regenerate/stream`, {}, (event) => {
      if (event.type === 'delta') setStreamText((prev) => `${prev}${event.text}`);
      else if (event.type === 'reset') setStreamText('');
    });
    setRegeneratingId(null);
    setStreamText('');
    setBusyMessageId(null);
    await load();
    if (!result.ok) setError(errorFor(result.status));
  };

  const onStartEdit = (message: TChatMessage): void => {
    setEditingId(message.id);
    setEditText(message.content);
    setEditRows(rowsFor(message.content));
  };

  return (
    <PageLayout title={t('CHAT_PAGE_TITLE')} emoji="💬" gradient="indigo" bannerSlug="chat" contentClassName={styles.content}>
      <div className={styles.container}>
        <div className={styles.topBar}>
          <Button emoji="⬅️" text={t('CHAT_BACK')} variant="secondary" onClick={() => navigate('/chat')} />
        </div>

        {messages.length === 0 && !pendingUserText ? <p className={styles.message}>{t('CHAT_START_HINT')}</p> : null}

        <ul className={styles.list}>
          {messages.map((message) => (
            <li key={message.id} className={message.role === 'user' ? styles.userRow : styles.assistantRow}>
              <div className={[message.role === 'user' ? styles.userBubble : styles.assistantBubble, editingId === message.id ? styles.editing : ''].join(' ')}>
                {editingId === message.id ? (
                  <div className={styles.editBox}>
                    <Textarea value={editText} onChange={setEditText} rows={editRows} />
                    <div className={styles.actions}>
                      <Button text={t('CHAT_SAVE')} loading={busyMessageId === message.id} onClick={() => void onSaveEdit(message.id)} />
                      <Button text={t('CHAT_CANCEL')} variant="secondary" onClick={() => setEditingId(null)} />
                    </div>
                  </div>
                ) : (
                  <>
                    {message.reasoning ? (
                      <details className={styles.thinking}>
                        <summary className={styles.thinkingSummary}>{t('CHAT_SHOW_THINKING')}</summary>
                        <p className={styles.thinkingText}>{message.reasoning}</p>
                      </details>
                    ) : null}
                    <ChatMessageText className={styles.text} text={regeneratingId === message.id && streamText ? streamText : message.content} markdown={message.role === 'assistant'} />
                    <div className={styles.actions}>
                      <Button variant="ghost" className={styles.iconBtn} emoji="✏️" title={t('CHAT_EDIT')} disabled={busyMessageId !== null} onClick={() => onStartEdit(message)} />
                      {message.role === 'assistant' ? (
                        <Button variant="ghost" className={styles.iconBtn} emoji="🔄" title={t('CHAT_REGENERATE')} loading={busyMessageId === message.id} disabled={busyMessageId !== null} onClick={() => void onRegenerate(message.id)} />
                      ) : null}
                      <Button variant="ghost" className={styles.iconBtn} emoji="🗑️" title={t('CHAT_DELETE')} disabled={busyMessageId !== null} onClick={() => void onDeleteMessage(message.id)} />
                    </div>
                  </>
                )}
              </div>
            </li>
          ))}
          {pendingUserText ? (
            <li className={styles.userRow}>
              <div className={styles.userBubble}><p className={styles.text}>{pendingUserText}</p></div>
            </li>
          ) : null}
          {isSending ? (
            <li className={styles.assistantRow}>
              <div className={styles.assistantBubble}>
                {streamText ? <ChatMessageText className={styles.text} text={streamText} markdown /> : <p className={styles.text}>{t('CHAT_THINKING')}</p>}
              </div>
            </li>
          ) : null}
        </ul>

        {error ? <p className={styles.error}>{error}</p> : null}
        <div ref={bottomRef} className={styles.bottomAnchor} />
      </div>

      <div className={styles.sendBar}>
        <div className={styles.inputWrap}>
          <Input value={draft} onChange={setDraft} placeholder={t('CHAT_INPUT_PLACEHOLDER')} inputRef={inputRef} onEnter={() => void onSend()} />
        </div>
        <Button emoji="📤" text={t('CHAT_SEND')} loading={isSending} disabled={!draft.trim()} onClick={() => void onSend()} />
      </div>
    </PageLayout>
  );
};

export default ChatConversationPage;
