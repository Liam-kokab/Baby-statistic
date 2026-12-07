import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import type { TChatDataSource } from 'baby-statistic-common';

export type TChatTool = {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export type TMcpSession = {
  tools: TChatTool[];
  callTool: (name: string, args: Record<string, unknown>) => Promise<string>;
  close: () => Promise<void>;
};

const MCP_URL = process.env.MCP_URL ?? `http://localhost:${process.env.MCP_PORT ?? 3001}/sse`;
const CONNECT_TIMEOUT_MS = 5_000;
const MAX_RESULT_LENGTH = 8_000;

// Large dumps are left out to keep answers fast and the context small; destructive tools are never exposed.
const EXCLUDED_TOOLS = ['get_all_data', 'get_all_medicines', 'get_prediction_logs', 'get_mcp_build_time'];

export const DATA_SOURCES: TChatDataSource[] = ['milk', 'sleep', 'nappy', 'pumping', 'medicine', 'milestones', 'todo'];

const SOURCE_TOOLS: Record<TChatDataSource, string[]> = {
  milk: ['get_drank_milk', 'get_current_prediction'],
  sleep: ['get_sleep', 'get_latest_sleep'],
  nappy: ['get_pee', 'get_poop'],
  pumping: ['get_pumping', 'get_latest_pumping'],
  medicine: ['get_medicines'],
  milestones: ['get_milestones', 'get_milestone'],
  todo: ['get_todos'],
};

// Tools that change data; each is only available when its source has both read and write turned on.
const SOURCE_WRITE_TOOLS: Record<TChatDataSource, string[]> = {
  milk: ['create_drank_milk', 'log_milk_waste'],
  sleep: ['start_sleep', 'end_sleep'],
  nappy: ['log_pee', 'log_poop'],
  pumping: ['log_pumping'],
  medicine: ['log_medicine_dose'],
  milestones: ['create_milestone', 'update_milestone'],
  todo: ['create_todo', 'set_todo_done', 'reorder_todos', 'delete_done_todos'],
};

// Tools outside every source (such as get_current_time) are always available.
const isAllowedTool = (name: string, dataSources: TChatDataSource[], writeSources: TChatDataSource[]): boolean => {
  if (EXCLUDED_TOOLS.includes(name)) return false;
  const writeOwner = DATA_SOURCES.find((source) => SOURCE_WRITE_TOOLS[source].includes(name));
  if (writeOwner !== undefined) return dataSources.includes(writeOwner) && writeSources.includes(writeOwner);
  if (!name.startsWith('get_')) return false;
  const owner = DATA_SOURCES.find((source) => SOURCE_TOOLS[source].includes(name));
  return owner === undefined || dataSources.includes(owner);
};

type TToolContent = { type: string; text?: string }[];

// Opens an MCP session authenticated as the calling user: the MCP server forwards the bearer token to the REST API,
// so the assistant only ever sees the data of the user's own baby.
export const openMcpSession = async (accessToken: string, dataSources: TChatDataSource[], writeSources: TChatDataSource[]): Promise<TMcpSession> => {
  const client = new Client({ name: 'baby-statistic-chat', version: '1.0.0' });
  const transport = new SSEClientTransport(new URL(MCP_URL), {
    requestInit: { headers: { Authorization: `Bearer ${accessToken}` } },
  });

  await client.connect(transport, { timeout: CONNECT_TIMEOUT_MS });
  const { tools } = await client.listTools();

  return {
    tools: tools.filter(({ name }) => isAllowedTool(name, dataSources, writeSources)).map(({ name, description, inputSchema }) => ({
      type: 'function',
      function: { name, description: description ?? name, parameters: inputSchema as Record<string, unknown> },
    })),
    callTool: async (name, args) => {
      if (!isAllowedTool(name, dataSources, writeSources)) return `Tool ${name} is not available.`;
      const result = await client.callTool({ name, arguments: args });
      const text = ((result.content ?? []) as TToolContent).map(({ text: t }) => t ?? '').join('\n');
      return text.length > MAX_RESULT_LENGTH ? `${text.slice(0, MAX_RESULT_LENGTH)}\n...(truncated)` : text;
    },
    close: () => client.close(),
  };
};
