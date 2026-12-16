import { AgentDefinition, DataType, JsonSchema, NodeDef, NodeKind } from '../core/models';

/** Port ids of the built-in agent ↔ tool attachment (see backend catalog/builtin.py + registry.py). */
export const AGENT_TOOLS_PORT = 'tools';
export const TOOL_AGENT_PORT = 'agent';

export interface Point {
  x: number;
  y: number;
}

export interface GraphNode {
  id: string;
  type: string;
  version: number;
  kind: NodeKind;
  config: Record<string, unknown>;
  position: Point;
}

export interface GraphConnection {
  id: string;
  source: string; // connector id = "nodeId:portId"
  target: string;
  dataType: DataType;
}

export interface GraphState {
  id?: string;
  name: string;
  nodes: GraphNode[];
  connections: GraphConnection[];
}

export const connectorId = (nodeId: string, portId: string) => `${nodeId}:${portId}`;
export const connectionId = (source: string, target: string) => `${source}->${target}`;

export function splitConnector(id: string): [string, string] {
  const i = id.indexOf(':');
  return [id.slice(0, i), id.slice(i + 1)];
}

/**
 * GraphState -> saved JSON. Tool attachments become `agent.tools`, flow connections become
 * `edges`, positions go to `ui` (logic and presentation stay separate).
 */
export function toDefinition(state: GraphState): AgentDefinition {
  const toolsByAgent = new Map<string, string[]>();
  for (const c of state.connections) {
    if (c.dataType !== 'tool') continue;
    const [agentId] = splitConnector(c.source);
    const [toolId] = splitConnector(c.target);
    toolsByAgent.set(agentId, [...(toolsByAgent.get(agentId) ?? []), toolId]);
  }
  const nodes: NodeDef[] = state.nodes.map((n) => {
    const def: NodeDef = { id: n.id, type: n.type, version: n.version, config: structuredClone(n.config) };
    if (n.kind === 'agent') def.tools = toolsByAgent.get(n.id) ?? [];
    return def;
  });
  const defn: AgentDefinition = {
    schemaVersion: 1,
    name: state.name,
    nodes,
    edges: state.connections.filter((c) => c.dataType === 'flow').map((c) => ({ from: c.source, to: c.target })),
    ui: { positions: Object.fromEntries(state.nodes.map((n) => [n.id, [round(n.position.x), round(n.position.y)]])) },
  };
  if (state.id) defn.id = state.id;
  return defn;
}

/** Saved JSON -> GraphState. `kindOf` comes from the catalog details. */
export function fromDefinition(
  defn: AgentDefinition,
  kindOf: (type: string, version: number) => NodeKind | undefined,
): GraphState {
  const positions = defn.ui?.positions ?? {};
  const nodes: GraphNode[] = defn.nodes.map((n, i) => {
    const pos = positions[n.id] ?? [80 + 220 * i, 120];
    return {
      id: n.id,
      type: n.type,
      version: n.version,
      kind: kindOf(n.type, n.version) ?? 'tool',
      config: structuredClone(n.config ?? {}),
      position: { x: pos[0], y: pos[1] },
    };
  });
  const connections: GraphConnection[] = [];
  for (const e of defn.edges ?? []) {
    connections.push({ id: connectionId(e.from, e.to), source: e.from, target: e.to, dataType: 'flow' });
  }
  for (const n of defn.nodes) {
    for (const toolId of n.tools ?? []) {
      const source = connectorId(n.id, AGENT_TOOLS_PORT);
      const target = connectorId(toolId, TOOL_AGENT_PORT);
      connections.push({ id: connectionId(source, target), source, target, dataType: 'tool' });
    }
  }
  const state: GraphState = { name: defn.name, nodes, connections };
  if (defn.id) state.id = defn.id;
  return state;
}

export function nextNodeId(nodes: { id: string }[]): string {
  const max = nodes.reduce((m, n) => Math.max(m, Number(/^n(\d+)$/.exec(n.id)?.[1] ?? 0)), 0);
  return `n${max + 1}`;
}

/** True if adding source->target to the flow edges would close a cycle. */
export function createsCycle(connections: GraphConnection[], sourceNode: string, targetNode: string): boolean {
  const next = new Map<string, string[]>();
  for (const c of connections) {
    if (c.dataType !== 'flow') continue;
    const [s] = splitConnector(c.source);
    const [t] = splitConnector(c.target);
    next.set(s, [...(next.get(s) ?? []), t]);
  }
  const stack = [targetNode];
  const seen = new Set<string>();
  while (stack.length) {
    const n = stack.pop()!;
    if (n === sourceNode) return true;
    if (seen.has(n)) continue;
    seen.add(n);
    stack.push(...(next.get(n) ?? []));
  }
  return false;
}

/**
 * Lightweight client-side check of a config against its JSON Schema, for the red border.
 * The server does the authoritative validation with `jsonschema`.
 */
export function configProblems(schema: JsonSchema | undefined, config: Record<string, unknown>): string[] {
  if (!schema) return [];
  const problems: string[] = [];
  const props: Record<string, JsonSchema> = schema['properties'] ?? {};
  for (const key of (schema['required'] as string[] | undefined) ?? []) {
    const v = config[key];
    if (v === undefined || v === null || v === '') problems.push(`${props[key]?.['title'] ?? key} es obligatorio`);
  }
  for (const [key, prop] of Object.entries(props)) {
    const v = config[key];
    if (v === undefined || v === null || v === '') continue;
    const title = prop['title'] ?? key;
    if (prop['enum'] && !(prop['enum'] as unknown[]).includes(v)) problems.push(`${title}: valor no permitido`);
    if (typeof v === 'number') {
      if (prop['minimum'] !== undefined && v < prop['minimum']) problems.push(`${title}: mínimo ${prop['minimum']}`);
      if (prop['maximum'] !== undefined && v > prop['maximum']) problems.push(`${title}: máximo ${prop['maximum']}`);
    }
    if (typeof v === 'string' && prop['pattern'] && !new RegExp(prop['pattern']).test(v)) {
      problems.push(`${title}: formato inválido`);
    }
  }
  return problems;
}

const round = (v: number) => Math.round(v * 10) / 10;
