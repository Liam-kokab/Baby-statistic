import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { authFetch } from '../../utils/authFetch';
import type { TTodo } from 'baby-statistic-common';
import PageLayout from '../../components/PageLayout/PageLayout';
import Button from '../../components/Button/Button';
import Input from '../../components/Input/Input';
import useResource from '../../utils/useResource';
import useLiveDataSync from '../../utils/useLiveDataSync';
import { useTranslation } from '../../i18n/i18n';
import type { TResource } from '../../utils/resourceKeys';
import styles from './TodoPage.module.css';

const RESOURCES: TResource[] = ['todo'];
const TODOS_KEY = '/api/todos';
const fetchTodos = () => authFetch<TTodo[]>(TODOS_KEY);
const EMPTY_TODOS: TTodo[] = [];

const TodoPage = () => {
  const { t } = useTranslation();
  const [newText, setNewText] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editText, setEditText] = useState('');

  const { data, isError, lastUpdatedAt, refresh, setData } = useResource(TODOS_KEY, fetchTodos, RESOURCES);
  const todos = data ?? EMPTY_TODOS;
  const doneCount = todos.filter((todo) => todo.isDone).length;

  const formRef = useRef<HTMLFormElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollPendingRef = useRef(false);

  // Scroll to the newest item once the refreshed list has rendered.
  useEffect(() => {
    if (!scrollPendingRef.current) return;
    scrollPendingRef.current = false;
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [todos]);

  const { visibilityRef, dataFreshness, onBlackScreenOpenChange } = useLiveDataSync(RESOURCES, refresh, { lastUpdatedAt, isError });

  const handleAdd = async (event?: FormEvent): Promise<void> => {
    event?.preventDefault();
    const text = newText.trim();
    if (!text) return;
    const previous = todos;
    setActionError(null);
    setNewText('');
    scrollPendingRef.current = true;
    const tempTodo: TTodo = { id: -Date.now(), text, isDone: false, createdAt: new Date().toISOString() };
    setData([...previous, tempTodo]);
    formRef.current?.querySelector('input')?.focus();
    const res = await authFetch<TTodo>(TODOS_KEY, { method: 'POST', body: JSON.stringify({ text }) });
    if (res.ok) {
      await refresh();
    } else {
      scrollPendingRef.current = false;
      setData(previous);
      setNewText(text);
      setActionError(res.error);
    }
  };

  const handleToggle = async (todo: TTodo): Promise<void> => {
    if (todo.id < 0) return;
    const previous = todos;
    setActionError(null);
    setData(previous.map((item) => (item.id === todo.id ? { ...item, isDone: !item.isDone } : item)));
    const res = await authFetch<TTodo>(`${TODOS_KEY}/${todo.id}`, { method: 'PUT', body: JSON.stringify({ isDone: !todo.isDone }) });
    if (res.ok) {
      await refresh();
    } else {
      setData(previous);
      setActionError(res.error);
    }
  };

  const startEdit = (todo: TTodo): void => {
    setEditingId(todo.id);
    setEditText(todo.text);
  };

  const cancelEdit = (): void => setEditingId(null);

  const handleSaveEdit = async (todo: TTodo): Promise<void> => {
    const text = editText.trim();
    if (!text) return;
    setEditingId(null);
    if (text === todo.text) return;
    const previous = todos;
    setActionError(null);
    setData(previous.map((item) => (item.id === todo.id ? { ...item, text } : item)));
    const res = await authFetch<TTodo>(`${TODOS_KEY}/${todo.id}`, { method: 'PUT', body: JSON.stringify({ text }) });
    if (res.ok) {
      await refresh();
    } else {
      setData(previous);
      setActionError(res.error);
    }
  };

  const handleDeleteOne = async (todo: TTodo): Promise<void> => {
    setEditingId(null);
    const previous = todos;
    setActionError(null);
    setData(previous.filter((item) => item.id !== todo.id));
    const res = await authFetch<null>(`${TODOS_KEY}/${todo.id}`, { method: 'DELETE' });
    if (res.ok) {
      await refresh();
    } else {
      setData(previous);
      setActionError(res.error);
    }
  };

  const handleDeleteDone = async (): Promise<void> => {
    const previous = todos;
    setActionError(null);
    setData(previous.filter((todo) => !todo.isDone));
    const res = await authFetch<null>(`${TODOS_KEY}/done`, { method: 'DELETE' });
    if (res.ok) {
      await refresh();
    } else {
      setData(previous);
      setActionError(res.error);
    }
  };

  return (
    <PageLayout title={t('TODO_PAGE_TITLE')} emoji="✅" gradient="green" ref={visibilityRef} contentClassName={styles.content} dataFreshness={dataFreshness} onBlackScreenOpenChange={onBlackScreenOpenChange}>
      <div className={styles.container}>
        {isError ? <p className={styles.errorMsg}>⚠️ {t('TODO_PAGE_LOAD_ERROR')}</p> : null}
        {actionError ? <p className={styles.errorMsg}>⚠️ {actionError}</p> : null}

        {data === null && !isError ? (
          <p className={styles.message}>{t('COMMON_LOADING')}</p>
        ) : todos.length === 0 ? (
          <p className={styles.message}>{t('TODO_PAGE_NONE')}</p>
        ) : (
          <ul className={styles.list}>
            {todos.map((todo) =>
              editingId === todo.id ? (
                <li key={todo.id} className={styles.item}>
                  <div className={styles.editInput}>
                    <Input value={editText} onChange={setEditText} name={`todoEdit${todo.id}`} onEnter={() => handleSaveEdit(todo)} inputRef={(el) => el?.focus()} />
                  </div>
                  <Button emoji="🗑️" variant="secondary" className={styles.iconBtn} title={t('COMMON_DELETE')} onClick={() => handleDeleteOne(todo)} />
                  <Button emoji="✖️" variant="ghost" className={styles.iconBtn} title={t('COMMON_CANCEL')} onClick={cancelEdit} />
                  <Button emoji="✔️" className={styles.iconBtn} title={t('COMMON_SAVE')} disabled={!editText.trim()} onClick={() => handleSaveEdit(todo)} />
                </li>
              ) : (
                <li key={todo.id} className={styles.item}>
                  <Button
                    emoji={todo.isDone ? '✅' : '⬜'}
                    variant="ghost"
                    className={styles.iconBtn}
                    title={todo.isDone ? t('TODO_PAGE_MARK_UNDONE') : t('TODO_PAGE_MARK_DONE')}
                    onClick={() => handleToggle(todo)}
                  />
                  <button type="button" className={todo.isDone ? styles.textDone : styles.text} onClick={() => handleToggle(todo)}>
                    {todo.text}
                  </button>
                  <Button emoji="✏️" variant="ghost" className={styles.iconBtn} title={t('TODO_PAGE_EDIT')} onClick={() => startEdit(todo)} />
                </li>
              )
            )}
          </ul>
        )}

        <form ref={formRef} className={styles.addBar} onSubmit={handleAdd}>
          <div className={styles.inputWrap}>
            <Input value={newText} onChange={setNewText} placeholder={t('TODO_PAGE_PLACEHOLDER')} name="todoText" />
          </div>
          <Button emoji="➕" type="submit" className={styles.iconBtn} title={t('TODO_PAGE_ADD')} disabled={!newText.trim()} />
          <Button
            emoji="🗑️"
            variant="secondary"
            className={styles.iconBtn}
            title={t('TODO_PAGE_DELETE_DONE')}
            disabled={doneCount === 0}
            onClick={handleDeleteDone}
          />
        </form>
        <div ref={bottomRef} className={styles.bottomAnchor} />
      </div>
    </PageLayout>
  );
};

export default TodoPage;
