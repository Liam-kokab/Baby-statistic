import type { TChatStreamEvent } from 'baby-statistic-common';
import { authStore } from './authStore';
import { getWsClientId } from './wsClientId';
import { tryRefresh } from './authFetch';

export type TChatStreamResult = { ok: true } | { ok: false; status?: number };

const openStream = (url: string, body: unknown): Promise<Response> => {
  const token = authStore.getAccessToken();
  return fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Ws-Client-Id': getWsClientId(),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body ?? {}),
  });
};

// POSTs to a streaming chat endpoint and calls onEvent for every newline-delimited JSON event.
// Resolves with ok:false when the request fails or the connection drops before a `done`/`error` event.
export const chatStream = async (url: string, body: unknown, onEvent: (event: TChatStreamEvent) => void): Promise<TChatStreamResult> => {
  try {
    const first = await openStream(url, body);
    const response = first.status === 401 && await tryRefresh() ? await openStream(url, body) : first;
    if (!response.ok || !response.body) return { ok: false, status: response.status };

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finished = false;
    const handleLine = (line: string): void => {
      if (!line.trim()) return;
      const event = JSON.parse(line) as TChatStreamEvent;
      if (event.type === 'done' || event.type === 'error') finished = true;
      onEvent(event);
    };

    const pump = async (): Promise<void> => {
      const { done, value } = await reader.read();
      if (done) {
        handleLine(buffer);
        return;
      }
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      lines.forEach(handleLine);
      await pump();
    };
    await pump();
    return finished ? { ok: true } : { ok: false };
  } catch {
    return { ok: false };
  }
};
