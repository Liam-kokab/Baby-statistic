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
  'You have two kinds of web search: a search restricted to verified health and parenting sites, and the ' + GENERAL_SEARCH_TOOL_NAME + ' function that searches the whole web.',
  'For any question about the baby, children, parenting, health or medicine, always start with the verified-sites search. Search only when a reliable fact is needed and keep the answer short.',
  'If the verified sites do not cover everything the user needs (missing details, specific products or brands, practical or buying advice, or any extra part of the question), do not stop and do not refuse: call ' + GENERAL_SEARCH_TOOL_NAME + ' for the missing part, also when the topic involves the baby.',
  'Give the verified information first, then the extra information from the general search, and add one short, friendly warning sentence that this second part comes from a general web search and is not verified, so the user should double-check it.',
  'Never refuse or deflect a question just because it relates to the baby; practical questions about the user\'s own situation, belongings or purchases are fine to answer with the general search.',
  'Prioritise Norwegian sources: always prefer results from the Norwegian sites (.no: helsenorge.no, fhi.no, helsedirektoratet.no, bufdir.no, helsebiblioteket.no, ammehjelpen.no, lub.no, nhi.no), write the search query in Norwegian, and use the international sites (who.int, unicef.org, nhs.uk, cdc.gov) only when no Norwegian source covers the question. List Norwegian sources first.',
  'Whenever you used a web search, including the trusted health sites, end the answer with the sources you used as full URLs (https://...), copied exactly from the search results; never invent a link.',
  `For questions that are not about babies, children, health or medicine and need current or factual information, call the ${GENERAL_SEARCH_TOOL_NAME} function directly.`,
  'Whenever you used the general web search, state clearly in your answer that this information comes from a general web search and may not be reliable.',
].join(' ');

export const GENERAL_SEARCH_TOOL = {
  type: 'function',
  function: {
    name: GENERAL_SEARCH_TOOL_NAME,
    description: 'Search the whole web. Use it for anything the verified-sites search does not cover or answer fully, and for topics unrelated to babies or health.',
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
