import { Router } from 'express';
import type { Request, Response } from 'express';
import { todoService } from '../services/todoService';
import { bodyAs } from '../utils/bodyAs';
import { requireUser } from '../middleware/requireAdmin';
import type { TBabyContext } from '../types';
import type { TPostTodo, TUpdateTodo, TReorderTodos } from 'baby-statistic-common';

const router = Router();
router.use(requireUser);
const ctx = (req: Request): TBabyContext => ({ babyId: req.user!.babyId!, userId: req.user!.id });

router.get('/', (req: Request, res: Response): void => {
  res.json(todoService.findAll(ctx(req)));
});

router.post('/', (req: Request, res: Response): void => {
  const { text } = bodyAs<TPostTodo>(req);
  if (!text?.trim()) { res.status(400).json({ error: 'text is required' }); return; }
  res.status(201).json(todoService.insert(text.trim(), ctx(req)));
});

router.delete('/done', (req: Request, res: Response): void => {
  todoService.deleteDone(ctx(req));
  res.status(204).send();
});

router.put('/order', (req: Request, res: Response): void => {
  const { ids } = bodyAs<TReorderTodos>(req);
  if (!Array.isArray(ids) || !ids.every((id) => Number.isInteger(id))) { res.status(400).json({ error: 'ids must be an array of integers' }); return; }
  res.json(todoService.reorder(ids, ctx(req)));
});

router.put('/:id', (req: Request, res: Response): void => {
  const { isDone, text } = bodyAs<TUpdateTodo>(req);
  if (isDone === undefined && text === undefined) { res.status(400).json({ error: 'isDone or text is required' }); return; }
  if (isDone !== undefined && typeof isDone !== 'boolean') { res.status(400).json({ error: 'isDone must be a boolean' }); return; }
  if (text !== undefined && (typeof text !== 'string' || !text.trim())) { res.status(400).json({ error: 'text must be a non-empty string' }); return; }
  const id = Number(req.params.id);
  const afterText = text === undefined ? null : todoService.setText(id, text.trim(), ctx(req));
  const data = isDone === undefined ? afterText : todoService.setDone(id, isDone, ctx(req));
  if (!data) { res.status(404).json({ error: 'Not found' }); return; }
  res.json(data);
});

router.delete('/:id', (req: Request, res: Response): void => {
  if (!todoService.deleteOne(Number(req.params.id), ctx(req))) { res.status(404).json({ error: 'Not found' }); return; }
  res.status(204).send();
});

export default router;
