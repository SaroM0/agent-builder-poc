import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { ToolDetail, ref } from '../core/models';
import { ToolCatalogService } from '../core/tool-catalog.service';
import { GraphStore } from './graph.store';

const flow = (id: string, multiple = false) => ({ id, dataType: 'flow' as const, multiple });
const DETAILS: ToolDetail[] = [
  {
    type: 'trigger.manual', version: 1, kind: 'trigger', name: 'T', category: '', icon: '', description: '',
    configSchema: { type: 'object', properties: {} }, inputSchema: null, inputs: [], outputs: [flow('out')],
  },
  {
    type: 'agent.llm', version: 1, kind: 'agent', name: 'A', category: '', icon: '', description: '',
    configSchema: { type: 'object', required: ['instructions'], properties: { instructions: { type: 'string' } } },
    inputSchema: null,
    inputs: [flow('in', true)],
    outputs: [flow('out'), { id: 'tools', dataType: 'tool', multiple: true }],
  },
  {
    type: 'ideas.search', version: 1, kind: 'tool', name: 'S', category: '', icon: '', description: '',
    configSchema: { type: 'object', properties: { limit: { type: 'integer', default: 10 } } },
    inputSchema: {}, inputs: [{ id: 'agent', dataType: 'tool', multiple: false }], outputs: [],
  },
];

class FakeCatalog {
  private map = new Map(DETAILS.map((d) => [ref(d.type, d.version), d]));
  detail(key: string) {
    return this.map.get(key);
  }
  async ensureDetails() {
    return [];
  }
}

describe('GraphStore', () => {
  let store: GraphStore;
  const d = (type: string) => DETAILS.find((x) => x.type === type)!;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [{ provide: ToolCatalogService, useClass: FakeCatalog }] });
    store = TestBed.inject(GraphStore);
    store.reset();
  });

  it('adds nodes with schema defaults and sequential ids', () => {
    const t = store.addNode(d('trigger.manual'), { x: 1, y: 2 });
    const s = store.addNode(d('ideas.search'), { x: 3, y: 4 });
    expect([t.id, s.id]).toEqual(['n1', 'n2']);
    expect(s.config).toEqual({ limit: 10 });
    expect(store.selectedNodeId()).toBe('n2');
    expect(store.dirty()).toBe(true);
  });

  it('validates connections by dataType, multiplicity and cycles', () => {
    store.addNode(d('trigger.manual'), { x: 0, y: 0 }); // n1
    store.addNode(d('agent.llm'), { x: 0, y: 0 }); // n2
    store.addNode(d('ideas.search'), { x: 0, y: 0 }); // n3
    store.addNode(d('agent.llm'), { x: 0, y: 0 }); // n4

    expect(store.connect('n1:out', 'n3:agent')).toMatch(/flow → tool/);
    expect(store.connect('n1:out', 'n2:in')).toBeNull();
    expect(store.connect('n1:out', 'n2:in')).toMatch(/ya existe/);
    expect(store.connect('n2:tools', 'n3:agent')).toBeNull();
    expect(store.connect('n4:tools', 'n3:agent')).toMatch(/ya está conectada/);
    expect(store.connect('n2:out', 'n4:in')).toBeNull();
    expect(store.connect('n4:out', 'n2:in')).toMatch(/ciclo/);
    expect(store.connect('n2:out', 'n2:in')).toMatch(/consigo mismo/);

    expect(store.definition().nodes.find((n) => n.id === 'n2')?.tools).toEqual(['n3']);
    expect(store.definition().edges).toEqual([
      { from: 'n1:out', to: 'n2:in' },
      { from: 'n2:out', to: 'n4:in' },
    ]);
  });

  it('removing a node drops its connections and flags missing config', () => {
    store.addNode(d('agent.llm'), { x: 0, y: 0 });
    store.addNode(d('ideas.search'), { x: 0, y: 0 });
    store.connect('n1:tools', 'n2:agent');
    expect(store.problems().get('n1')).toEqual(['instructions es obligatorio']);
    store.updateConfig('n1', { instructions: 'hola' });
    expect(store.problems().has('n1')).toBe(false);
    store.removeNode('n2');
    expect(store.connections()).toEqual([]);
  });
});
