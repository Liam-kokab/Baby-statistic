import type { TTodo, TTodoDb } from 'baby-statistic-common';
import { db } from '../db';
import { nowOslo, toOsloIso } from '../utils/time';

const fromDb = (row: TTodoDb): TTodo => ({
  id: row.id,
  text: row.text,
  isDone: row.is_done === 1,
  createdAt: toOsloIso(row.created_at),
});

export const todoRepository = {
  findAll: (babyId: number): TTodo[] => {
    const rows = db.prepare<[number], TTodoDb>('SELECT * FROM todo WHERE baby_id = ? ORDER BY id ASC').all(babyId);
    return rows.map(fromDb);
  },

  insert: (text: string, babyId: number, createdBy: number): TTodo => {
    const result = db.prepare<[string, string, number, number]>(
      'INSERT INTO todo (text, created_at, baby_id, created_by) VALUES (?, ?, ?, ?)'
    ).run(text, nowOslo(), babyId, createdBy);
    const row = db.prepare<[number], TTodoDb>('SELECT * FROM todo WHERE rowid = ?').get(result.lastInsertRowid as number);
    return fromDb(row!);
  },

  setDone: (id: number, isDone: boolean, babyId: number): TTodo | null => {
    const result = db.prepare<[number, number, number]>('UPDATE todo SET is_done = ? WHERE id = ? AND baby_id = ?').run(isDone ? 1 : 0, id, babyId);
    if (result.changes === 0) return null;
    const row = db.prepare<[number], TTodoDb>('SELECT * FROM todo WHERE id = ?').get(id);
    return row ? fromDb(row) : null;
  },

  deleteDone: (babyId: number): number => {
    const result = db.prepare<[number]>('DELETE FROM todo WHERE is_done = 1 AND baby_id = ?').run(babyId);
    return result.changes;
  },
};
