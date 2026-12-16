import { describe, expect, it } from 'vitest';

import { AgentDefinition, NodeKind } from '../core/models';
import { configProblems, createsCycle, fromDefinition, nextNodeId, toDefinition } from './graph';

const KINDS: Record<string, NodeKind> = {
  'trigger.manual': 'trigger',
  'agent.llm': 'agent',
  'ideas.search': 'tool',
  'ideas.tag': 'tool',
};
const kindOf = (type: string) => KINDS[type];

const SAMPLE: AgentDefinition = {
  schemaVersion: 1,
  id: 'agt_123',
  name: 'Triage de ideas',
  nodes: [
    { id: 'n1', type: 'trigger.manual', version: 1, config: {} },
    {
      id: 'n2',
      type: 'agent.llm',
      version: 1,
      config: { model: 'default', instructions: 'Clasifica la idea y detecta duplicados', temperature: 0.2 },
      tools: ['n3', 'n4'],
    },
    { id: 'n3', type: 'ideas.search', version: 1, config: { challenge: 'c9', limit: 10 } },
    { id: 'n4', type: 'ideas.tag', version: 1, config: {} },
  ],
  edges: [{ from: 'n1:out', to: 'n2:in' }],
  ui: { positions: { n1: [80, 120], n2: [320, 120], n3: [300, 300], n4: [420, 300] } },
};

describe('graph serialization', () => {
  it('round-trips the plan example exactly', () => {
    const state = fromDefinition(structuredClone(SAMPLE), kindOf);
    expect(toDefinition(state)).toEqual(SAMPLE);
  });

  it('maps tools to tool-typed connections and edges to flow connections', () => {
    const state = fromDefinition(SAMPLE, kindOf);
    expect(state.connections.map((c) => [c.source, c.target, c.dataType])).toEqual([
      ['n1:out', 'n2:in', 'flow'],
      ['n2:tools', 'n3:agent', 'tool'],
      ['n2:tools', 'n4:agent', 'tool'],
    ]);
    expect(state.nodes.find((n) => n.id === 'n3')?.position).toEqual({ x: 300, y: 300 });
  });

  it('keeps logic and presentation separate', () => {
    const state = fromDefinition(SAMPLE, kindOf);
    state.nodes[0].position = { x: 1.23456, y: 999 };
    const defn = toDefinition(state);
    expect(defn.nodes).toEqual(SAMPLE.nodes);
    expect(defn.ui.positions['n1']).toEqual([1.2, 999]);
  });

  it('always writes a tools array on agent nodes', () => {
    const defn = toDefinition({
      name: 'x',
      nodes: [{ id: 'n1', type: 'agent.llm', version: 1, kind: 'agent', config: {}, position: { x: 0, y: 0 } }],
      connections: [],
    });
    expect(defn.nodes[0].tools).toEqual([]);
    expect(defn.id).toBeUndefined();
  });
});

describe('helpers', () => {
  it('nextNodeId', () => {
    expect(nextNodeId([])).toBe('n1');
    expect(nextNodeId([{ id: 'n2' }, { id: 'n10' }, { id: 'custom' }])).toBe('n11');
  });

  it('createsCycle only follows flow connections', () => {
    const conns = fromDefinition(
      {
        ...SAMPLE,
        nodes: [...SAMPLE.nodes, { id: 'n5', type: 'agent.llm', version: 1, config: {}, tools: [] }],
        edges: [...SAMPLE.edges, { from: 'n2:out', to: 'n5:in' }],
      },
      kindOf,
    ).connections;
    expect(createsCycle(conns, 'n5', 'n2')).toBe(true);
    expect(createsCycle(conns, 'n5', 'n1')).toBe(true);
    expect(createsCycle(conns, 'n1', 'n5')).toBe(false);
  });

  it('configProblems checks required, enum, range and pattern', () => {
    const schema = {
      type: 'object',
      required: ['challenge'],
      properties: {
        challenge: { type: 'string', title: 'Challenge', enum: ['c9'] },
        limit: { type: 'integer', title: 'Límite', minimum: 1, maximum: 5 },
        credentialId: { type: 'string', pattern: '^cred_[a-z0-9]+$' },
      },
    };
    expect(configProblems(schema, { challenge: 'c9', limit: 3 })).toEqual([]);
    expect(configProblems(schema, { limit: 9, credentialId: 'secret!' })).toEqual([
      'Challenge es obligatorio',
      'Límite: máximo 5',
      'credentialId: formato inválido',
    ]);
    expect(configProblems(schema, { challenge: 'zz' })).toEqual(['Challenge: valor no permitido']);
  });
});
