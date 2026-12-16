import { Injectable, computed, inject, signal } from '@angular/core';

import { AgentDefinition, Port, ToolDetail, ValidationIssue, ref } from '../core/models';
import { ToolCatalogService } from '../core/tool-catalog.service';
import {
  GraphConnection,
  GraphNode,
  GraphState,
  Point,
  configProblems,
  connectionId,
  createsCycle,
  fromDefinition,
  nextNodeId,
  splitConnector,
  toDefinition,
} from './graph';
import { applySchemaDefaults } from './schema-defaults';

/** Editable graph state for the builder canvas (signals; immutable updates). */
@Injectable({ providedIn: 'root' })
export class GraphStore {
  private readonly catalog = inject(ToolCatalogService);

  readonly agentId = signal<string | undefined>(undefined);
  readonly name = signal('Nuevo agente');
  readonly nodes = signal<GraphNode[]>([]);
  readonly connections = signal<GraphConnection[]>([]);
  readonly selectedNodeId = signal<string | null>(null);
  readonly selectedConnectionId = signal<string | null>(null);
  readonly serverIssues = signal<ValidationIssue[]>([]);
  readonly dirty = signal(false);

  readonly selectedNode = computed(() => this.nodes().find((n) => n.id === this.selectedNodeId()) ?? null);

  readonly state = computed<GraphState>(() => ({
    id: this.agentId(),
    name: this.name(),
    nodes: this.nodes(),
    connections: this.connections(),
  }));

  readonly definition = computed<AgentDefinition>(() => toDefinition(this.state()));

  /** nodeId -> problems (client-side config check + last server-side issues). */
  readonly problems = computed(() => {
    const out = new Map<string, string[]>();
    for (const n of this.nodes()) {
      const detail = this.catalog.detail(ref(n.type, n.version));
      const list = configProblems(detail?.configSchema, n.config);
      if (list.length) out.set(n.id, list);
    }
    for (const issue of this.serverIssues()) {
      if (!issue.nodeId) continue;
      out.set(issue.nodeId, [...(out.get(issue.nodeId) ?? []), issue.message]);
    }
    return out;
  });

  readonly globalIssues = computed(() => this.serverIssues().filter((i) => !i.nodeId));

  detailOf(node: GraphNode): ToolDetail | undefined {
    return this.catalog.detail(ref(node.type, node.version));
  }

  reset(): void {
    this.agentId.set(undefined);
    this.name.set('Nuevo agente');
    this.nodes.set([]);
    this.connections.set([]);
    this.clearSelection();
    this.serverIssues.set([]);
    this.dirty.set(false);
  }

  async load(defn: AgentDefinition): Promise<void> {
    const missing = await this.catalog.ensureDetails(defn.nodes.map((n) => ref(n.type, n.version)));
    const state = fromDefinition(defn, (t, v) => this.catalog.detail(ref(t, v))?.kind);
    this.agentId.set(state.id);
    this.name.set(state.name);
    this.nodes.set(state.nodes);
    this.connections.set(state.connections);
    this.clearSelection();
    this.serverIssues.set(
      missing.map((m) => ({ message: `El tipo ${m} ya no existe en el catálogo` })),
    );
    this.dirty.set(false);
  }

  markSaved(defn: AgentDefinition): void {
    this.agentId.set(defn.id);
    this.serverIssues.set([]);
    this.dirty.set(false);
  }

  addNode(detail: ToolDetail, position: Point): GraphNode {
    const node: GraphNode = {
      id: nextNodeId(this.nodes()),
      type: detail.type,
      version: detail.version,
      kind: detail.kind,
      config: applySchemaDefaults(detail.configSchema),
      position: { x: Math.round(position.x), y: Math.round(position.y) },
    };
    this.nodes.update((ns) => [...ns, node]);
    this.selectedNodeId.set(node.id);
    this.touch();
    return node;
  }

  moveNodes(moves: { id: string; position: Point }[]): void {
    const byId = new Map(moves.map((m) => [m.id, m.position]));
    this.nodes.update((ns) => ns.map((n) => (byId.has(n.id) ? { ...n, position: { ...byId.get(n.id)! } } : n)));
    this.touch();
  }

  updateConfig(nodeId: string, config: Record<string, unknown>): void {
    this.nodes.update((ns) => ns.map((n) => (n.id === nodeId ? { ...n, config: structuredClone(config) } : n)));
    this.serverIssues.update((issues) => issues.filter((i) => i.nodeId !== nodeId));
    this.touch();
  }

  /** Validates by dataType, multiplicity and cycles. Returns an error message or null. */
  connect(source: string, target: string): string | null {
    const [srcNodeId, srcPortId] = splitConnector(source);
    const [dstNodeId, dstPortId] = splitConnector(target);
    if (srcNodeId === dstNodeId) return 'Un nodo no puede conectarse consigo mismo';
    const out = this.port(srcNodeId, srcPortId, 'outputs');
    const inp = this.port(dstNodeId, dstPortId, 'inputs');
    if (!out || !inp) return 'Puerto desconocido';
    if (out.dataType !== inp.dataType) return `No se puede conectar ${out.dataType} → ${inp.dataType}`;
    const id = connectionId(source, target);
    const current = this.connections();
    if (current.some((c) => c.id === id)) return 'Esa conexión ya existe';
    if (!inp.multiple && current.some((c) => c.target === target)) {
      return inp.dataType === 'tool'
        ? 'Esta herramienta ya está conectada a un agente'
        : 'Esa entrada ya tiene una conexión';
    }
    if (inp.dataType === 'flow' && createsCycle(current, srcNodeId, dstNodeId)) return 'La conexión crearía un ciclo';
    this.connections.set([...current, { id, source, target, dataType: out.dataType }]);
    this.touch();
    return null;
  }

  removeConnection(id: string): void {
    this.connections.update((cs) => cs.filter((c) => c.id !== id));
    if (this.selectedConnectionId() === id) this.selectedConnectionId.set(null);
    this.touch();
  }

  removeNode(id: string): void {
    this.nodes.update((ns) => ns.filter((n) => n.id !== id));
    this.connections.update((cs) =>
      cs.filter((c) => splitConnector(c.source)[0] !== id && splitConnector(c.target)[0] !== id),
    );
    if (this.selectedNodeId() === id) this.selectedNodeId.set(null);
    this.touch();
  }

  deleteSelection(): void {
    const conn = this.selectedConnectionId();
    const node = this.selectedNodeId();
    if (conn) this.removeConnection(conn);
    else if (node) this.removeNode(node);
  }

  select(nodeId: string | null, connId: string | null = null): void {
    this.selectedNodeId.set(nodeId);
    this.selectedConnectionId.set(connId);
  }

  clearSelection(): void {
    this.select(null, null);
  }

  private port(nodeId: string, portId: string, side: 'inputs' | 'outputs'): Port | undefined {
    const node = this.nodes().find((n) => n.id === nodeId);
    return node ? this.detailOf(node)?.[side].find((p) => p.id === portId) : undefined;
  }

  private touch(): void {
    this.dirty.set(true);
  }
}
