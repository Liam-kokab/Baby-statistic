export type TTodoDb = {
  id: number;
  text: string;
  is_done: number;
  baby_id: number;
  created_by: number;
  created_at: string;
};

export type TTodo = {
  id: number;
  text: string;
  isDone: boolean;
  createdAt: string;
};

export type TPostTodo = {
  text: string;
};

export type TReorderTodos = {
  ids: number[];
};

export type TUpdateTodo = {
  isDone?: boolean;
  text?: string;
};
