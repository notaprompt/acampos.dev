// The public profile every agent endpoint returns. One copy, so the
// endpoints cannot drift from each other or from llms.txt.

export const PERSON = {
  name: 'Alexander Campos',
  title: 'Software and operations',
  description:
    'Builds software, works in operations, and writes about the systems people depend on. Research interests include compute economics, ownership, and individual agency. Background includes six years in regulated finance.',
  location: 'Virginia',
  email: 'alex@campos.works',
  website: 'https://campos.works',
};

export const PROJECTS = [
  {
    name: 'ForgeFrame',
    url: 'https://campos.works/projects/forgeframe',
    description: 'Localhost PII/secret scrubbing proxy, provenance ledger, code-enforced sensitivity rules, and 11-harness memory exporter over MCP.',
    status: 'active',
  },
  {
    name: 'Assistant Axis Drift',
    url: 'https://campos.works/research/assistant-axis-drift',
    description: 'Pre-registered multi-turn persona drift audit separating user framing from memory and model updates across 2,359 chats and 1,152 MLX turns.',
    status: 'shipped',
  },
  {
    name: 'Assay',
    url: 'https://campos.works/projects/assay',
    description: 'TypeScript rubric workbench with compiler-enforced authorship guards for adversarial model evaluations.',
    status: 'shipped',
  },
  {
    name: 'CREATURE',
    url: 'https://campos.works/projects/creature',
    description: 'A personal agent system running on one machine: memory, model routing, scheduled jobs, and approval queues. An experiment in making context, permissions, and failures inspectable.',
    status: 'active',
  },
  {
    name: 'Reframed',
    url: 'https://campos.works/projects/reframed',
    description: "A live resume tool with several analytical perspectives and signed records of text changes. Its receipts document editing; they do not prove a claim is true.",
    status: 'shipped',
  },
];

export const CAPABILITIES = [
  'typescript', 'python', 'sql',
  'model-context-protocol', 'ollama', 'local-first-architecture',
  'memory-systems', 'model-routing', 'evaluation-and-rubric-design',
  'sqlite-fts5', 'react', 'nextjs', 'astro', 'streaming-sse', 'structured-tool-use',
];

export const LINKS = {
  github: 'https://github.com/notaprompt',
  linkedin: 'https://linkedin.com/in/alexander-d-campos',
  x: 'https://x.com/flapfinned',
  writing: 'https://campos.works/writing',
  research: 'https://campos.works/research',
  resume: 'https://campos.works/resume',
};

export const DISCOVERY = {
  llms_txt: 'https://campos.works/llms.txt',
  agent_json: 'https://campos.works/.well-known/agent.json',
  a2a_card: 'https://campos.works/.well-known/a2a-agent-card.json',
  mcp_discovery: 'https://campos.works/.well-known/mcp.json',
  openapi: 'https://campos.works/openapi.json',
};
