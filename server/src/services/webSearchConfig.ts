export const GENERAL_SEARCH_TOOL_NAME = 'search_general_web';

// Approved sources for the chat assistant's web search (bare domains; subdomains such as www. match too).
// Norwegian sites come first and are preferred; international sites follow.
export const WEB_SEARCH_DOMAINS: string[] = [
  'helsenorge.no',
  'fhi.no',
  'helsedirektoratet.no',
  'bufdir.no',
  'helsebiblioteket.no',
  'ammehjelpen.no',
  'lub.no',
  'nhi.no',
  'who.int',
  'unicef.org',
  'nhs.uk',
  'cdc.gov',
];

export const WEB_SEARCH_TOOL = {
  type: 'openrouter:web_search',
  parameters: {
    engine: 'exa',
    max_results: 5,
    max_total_results: 10,
    allowed_domains: WEB_SEARCH_DOMAINS,
  },
} as const;

export const WEB_SEARCH_PROMPT = [
  'You can search the web, restricted to trusted health sites, for medical or baby-care facts.',
  'Search only when a reliable fact is needed and keep the answer short.',
  'Prioritise Norwegian sources: always prefer results from the Norwegian sites (.no: helsenorge.no, fhi.no, helsedirektoratet.no, bufdir.no, helsebiblioteket.no, ammehjelpen.no, lub.no, nhi.no), write the search query in Norwegian, and use the international sites (who.int, unicef.org, nhs.uk, cdc.gov) only when no Norwegian source covers the question. List Norwegian sources first.',
  'Whenever you used a web search, including the trusted health sites, end the answer with the sources you used as full URLs (https://...), copied exactly from the search results; never invent a link.',
  `For any other question that is not about babies, children, health or medicine and needs current or factual information, call the ${GENERAL_SEARCH_TOOL_NAME} function (never use it for baby, child, health or medicine topics).`,
  'When you used the general web search, state clearly in your answer that the information comes from a general web search and may not be reliable.',
].join(' ');

export const GENERAL_SEARCH_TOOL = {
  type: 'function',
  function: {
    name: GENERAL_SEARCH_TOOL_NAME,
    description: 'Search the whole web. Only for questions that are NOT about babies, children, health or medicine.',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string', description: 'The search query' } },
      required: ['query'],
    },
  },
} as const;

// Used inside the general search call: unrestricted web search.
export const GENERAL_WEB_SEARCH_TOOL = {
  type: 'openrouter:web_search',
  parameters: { engine: 'exa', max_results: 5, max_total_results: 10 },
} as const;
