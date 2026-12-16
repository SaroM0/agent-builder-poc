import { AgentDefinition } from '../core/models';

export const EXAMPLES: { label: string; definition: AgentDefinition }[] = [
  {
    label: 'Triage de ideas (1 agente)',
    definition: {
      schemaVersion: 1,
      name: 'Triage de ideas',
      nodes: [
        { id: 'n1', type: 'trigger.manual', version: 1, config: { placeholder: 'Busca ideas sobre energía y etiquétalas' } },
        {
          id: 'n2',
          type: 'agent.llm',
          version: 1,
          config: { model: 'default', instructions: 'Clasifica la idea y detecta duplicados', temperature: 0.2 },
          tools: ['n3', 'n4'],
        },
        { id: 'n3', type: 'ideas.search', version: 1, config: { challenge: 'c9', limit: 10 } },
        { id: 'n4', type: 'ideas.tag', version: 1, config: { allowedTags: ['energía', 'sostenibilidad', 'personas', 'costos'] } },
      ],
      edges: [{ from: 'n1:out', to: 'n2:in' }],
      ui: { positions: { n1: [80, 120], n2: [360, 110], n3: [260, 330], n4: [500, 330] } },
    },
  },
  {
    label: 'Investigar → etiquetar → avisar (3 agentes)',
    definition: {
      schemaVersion: 1,
      name: 'Pipeline multi-agente',
      nodes: [
        { id: 'n1', type: 'trigger.manual', version: 1, config: { placeholder: 'Busca ideas sobre energía, etiquétalas y envía un email' } },
        {
          id: 'n2', type: 'agent.llm', version: 1,
          config: { model: 'default', instructions: 'Investigador: encuentra ideas relevantes.', temperature: 0.2 },
          tools: ['n3'],
        },
        { id: 'n3', type: 'ideas.search', version: 1, config: { challenge: 'c9', limit: 5 } },
        {
          id: 'n4', type: 'agent.llm', version: 1,
          config: { model: 'default', instructions: 'Clasificador: etiqueta las ideas encontradas.', temperature: 0.2 },
          tools: ['n5'],
        },
        { id: 'n5', type: 'ideas.tag', version: 1, config: { allowedTags: ['energía', 'sostenibilidad', 'costos'] } },
        {
          id: 'n6', type: 'agent.llm', version: 1,
          config: { model: 'default', instructions: 'Notificador: envía un resumen por email.', temperature: 0.2 },
          tools: ['n7'],
        },
        { id: 'n7', type: 'notify.email', version: 1, config: { to: 'equipo@example.com', credentialId: 'cred_demo' } },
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
