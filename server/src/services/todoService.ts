import type { TTodo } from 'baby-statistic-common';
import { todoRepository } from '../repositories/todoRepository';
import type { TBabyContext } from '../types';

export const todoService = {
  findAll: (ctx: TBabyContext): TTodo[] => todoRepository.findAll(ctx.babyId),

  insert: (text: string, ctx: TBabyContext): TTodo => todoRepository.insert(text, ctx.babyId, ctx.userId),

  setDone: (id: number, isDone: boolean, ctx: TBabyContext): TTodo | null => todoRepository.setDone(id, isDone, ctx.babyId),

  setText: (id: number, text: string, ctx: TBabyContext): TTodo | null => todoRepository.setText(id, text, ctx.babyId),

  deleteOne: (id: number, ctx: TBabyContext): boolean => todoRepository.deleteOne(id, ctx.babyId),

  reorder: (ids: number[], ctx: TBabyContext): TTodo[] => {
    const existing = todoRepository.findAll(ctx.babyId).map((todo) => todo.id);
    const rest = existing.filter((id) => !ids.includes(id));
    todoRepository.reorder([...ids.filter((id) => existing.includes(id)), ...rest], ctx.babyId);
    return todoRepository.findAll(ctx.babyId);
  },

  deleteDone: (ctx: TBabyContext): number => todoRepository.deleteDone(ctx.babyId),
};
