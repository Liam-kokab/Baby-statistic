import { z } from 'zod';
import { apiCall } from '../apiClient';
import type { ToolDefinition } from '../types';
import { jsonResponse } from '../utils';
import descriptions from '../descriptions.json';

export const todoTools: ToolDefinition[] = [
  {
    name: 'get_todos',
    description: descriptions.get_todos.description,
    inputSchema: z.object({}),
    handler: async () => {
      const res = await apiCall('GET', '/api/todos');
      return jsonResponse(res);
    },
  },
  {
    name: 'create_todo',
    description: descriptions.create_todo.description,
    inputSchema: z.object({
      text: z.string().describe(descriptions.create_todo.params.text),
    }),
    handler: async (args: Record<string, unknown>) => {
      const res = await apiCall('POST', '/api/todos', { text: args.text });
      return jsonResponse(res);
    },
  },
  {
    name: 'set_todo_done',
    description: descriptions.set_todo_done.description,
    inputSchema: z.object({
      id: z.number().describe(descriptions.set_todo_done.params.id),
      isDone: z.boolean().describe(descriptions.set_todo_done.params.isDone),
    }),
    handler: async (args: Record<string, unknown>) => {
      const res = await apiCall('PUT', `/api/todos/${args.id as number}`, { isDone: args.isDone });
      return jsonResponse(res);
    },
  },
  {
    name: 'reorder_todos',
    description: descriptions.reorder_todos.description,
    inputSchema: z.object({
      ids: z.array(z.number()).describe(descriptions.reorder_todos.params.ids),
    }),
    handler: async (args: Record<string, unknown>) => {
      const res = await apiCall('PUT', '/api/todos/order', { ids: args.ids });
      return jsonResponse(res);
    },
  },
  {
    name: 'delete_done_todos',
    description: descriptions.delete_done_todos.description,
    inputSchema: z.object({}),
    handler: async () => {
      const res = await apiCall('DELETE', '/api/todos/done');
      return jsonResponse(res);
    },
  },
];
