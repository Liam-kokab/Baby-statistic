import type { TTodo } from 'baby-statistic-common';
import { todoRepository } from '../repositories/todoRepository';
import type { TBabyContext } from '../types';

export const todoService = {
  findAll: (ctx: TBabyContext): TTodo[] => todoRepository.findAll(ctx.babyId),

  insert: (text: string, ctx: TBabyContext): TTodo => todoRepository.insert(text, ctx.babyId, ctx.userId),

  setDone: (id: number, isDone: boolean, ctx: TBabyContext): TTodo | null => todoRepository.setDone(id, isDone, ctx.babyId),

  deleteDone: (ctx: TBabyContext): number => todoRepository.deleteDone(ctx.babyId),
};
