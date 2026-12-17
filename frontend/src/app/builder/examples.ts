import { AgentDefinition } from '../core/models';

export const EXAMPLES: { label: string; definition: AgentDefinition }[] = [
  {
    label: 'Idea triage (1 agent)',
    definition: {
      schemaVersion: 1,
      name: 'Idea triage',
      nodes: [
        { id: 'n1', type: 'trigger.manual', version: 1, config: { placeholder: 'Search ideas about energy and tag them' } },
        {
          id: 'n2',
          type: 'agent.llm',
          version: 1,
          config: { model: 'default', instructions: 'Classify the idea and detect duplicates', temperature: 0.2 },
          tools: ['n3', 'n4'],
        },
        { id: 'n3', type: 'ideas.search', version: 1, config: { challenge: 'c9', limit: 10 } },
        { id: 'n4', type: 'ideas.tag', version: 1, config: { allowedTags: ['energy', 'sustainability', 'people', 'costs'] } },
      ],
      edges: [{ from: 'n1:out', to: 'n2:in' }],
      ui: { positions: { n1: [80, 120], n2: [360, 110], n3: [260, 330], n4: [500, 330] } },
    },
  },
  {
    label: 'Research → tag → notify (3 agents)',
    definition: {
      schemaVersion: 1,
      name: 'Multi-agent pipeline',
      nodes: [
        { id: 'n1', type: 'trigger.manual', version: 1, config: { placeholder: 'Search ideas about energy, tag them and send an email' } },
        {
          id: 'n2', type: 'agent.llm', version: 1,
          config: { model: 'default', instructions: 'Researcher: find relevant ideas.', temperature: 0.2 },
          tools: ['n3'],
        },
        { id: 'n3', type: 'ideas.search', version: 1, config: { challenge: 'c9', limit: 5 } },
        {
          id: 'n4', type: 'agent.llm', version: 1,
          config: { model: 'default', instructions: 'Classifier: tag the ideas that were found.', temperature: 0.2 },
          tools: ['n5'],
        },
        { id: 'n5', type: 'ideas.tag', version: 1, config: { allowedTags: ['energy', 'sustainability', 'costs'] } },
        {
          id: 'n6', type: 'agent.llm', version: 1,
          config: { model: 'default', instructions: 'Notifier: send a summary by email.', temperature: 0.2 },
          tools: ['n7'],
        },
        { id: 'n7', type: 'notify.email', version: 1, config: { to: 'team@example.com', credentialId: 'cred_demo' } },
      ],
      edges: [
        { from: 'n1:out', to: 'n2:in' },
        { from: 'n2:out', to: 'n4:in' },
        { from: 'n4:out', to: 'n6:in' },
      ],
      ui: {
        positions: { n1: [40, 140], n2: [300, 130], n3: [320, 340], n4: [620, 130], n5: [640, 340], n6: [940, 130], n7: [960, 340] },
      },
    },
  },
];
