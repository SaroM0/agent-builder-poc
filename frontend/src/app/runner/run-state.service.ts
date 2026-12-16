import { Injectable, computed, signal } from '@angular/core';

import { RunEvent } from '../core/models';
import { AGENT_TOOLS_PORT, TOOL_AGENT_PORT, connectionId, connectorId } from '../builder/graph';

export type NodeRunStatus = 'running' | 'done' | 'error';

export interface ChatEntry {
  role: 'user' | 'agent' | 'tool' | 'error';
  nodeId?: string | null;
  text: string;
  detail?: unknown;
  toolUseId?: string;
  status?: string;
}

/** Live run state shared by the chat panel and the canvas highlighting. */
@Injectable({ providedIn: 'root' })
export class RunStateService {
  readonly running = signal(false);
  readonly nodeStatus = signal<ReadonlyMap<string, NodeRunStatus>>(new Map());
  readonly activeConnections = signal<ReadonlySet<string>>(new Set());
  readonly callCounts = signal<ReadonlyMap<string, number>>(new Map());
  readonly entries = signal<ChatEntry[]>([]);
  readonly lastRunId = signal<string | null>(null);

  readonly hasActivity = computed(() => this.nodeStatus().size > 0);

  start(input: string): void {
    this.running.set(true);
    this.nodeStatus.set(new Map());
    this.activeConnections.set(new Set());
    this.callCounts.set(new Map());
    this.entries.update((e) => [...e, { role: 'user', text: input }]);
  }

  finish(): void {
    this.running.set(false);
    this.activeConnections.set(new Set());
  }

  clear(): void {
    this.entries.set([]);
    this.nodeStatus.set(new Map());
    this.callCounts.set(new Map());
  }

  apply(ev: RunEvent): void {
    switch (ev.event) {
      case 'run':
        this.lastRunId.set(ev.data.runId);
        break;
      case 'agent_start':
        this.setStatus(ev.data.nodeId, 'running');
        this.entries.update((e) => [...e, { role: 'agent', nodeId: ev.data.nodeId, text: '' }]);
        break;
      case 'agent_end':
        this.setStatus(ev.data.nodeId, 'done');
        break;
      case 'text':
        this.appendText(ev.data.nodeId, ev.data.text);
        break;
      case 'tool_call': {
        const { nodeId, agentNodeId } = ev.data;
        if (nodeId) {
          this.setStatus(nodeId, 'running');
          this.callCounts.update((m) => new Map(m).set(nodeId, (m.get(nodeId) ?? 0) + 1));
          this.activeConnections.update((s) => new Set(s).add(toolConnection(agentNodeId, nodeId)));
        }
        this.entries.update((e) => [
          ...e,
          { role: 'tool', nodeId, text: ev.data.name, detail: { input: ev.data.input }, toolUseId: ev.data.toolUseId },
        ]);
        break;
      }
      case 'tool_result': {
        const { nodeId, agentNodeId } = ev.data;
        if (nodeId) {
          this.setStatus(nodeId, ev.data.status === 'success' ? 'done' : 'error');
          this.activeConnections.update((s) => {
            const next = new Set(s);
            next.delete(toolConnection(agentNodeId, nodeId));
            return next;
          });
        }
        this.entries.update((e) =>
          e.map((x) =>
            x.toolUseId === ev.data.toolUseId
              ? { ...x, status: ev.data.status, detail: { ...(x.detail as object), output: ev.data.output } }
              : x,
          ),
        );
        // The agent's next text goes into a new bubble, after the tool call.
        this.entries.update((e) => [...e, { role: 'agent', nodeId: agentNodeId, text: '' }]);
        break;
      }
      case 'done':
        this.entries.update((e) => e.filter((x) => !(x.role === 'agent' && !x.text.trim())));
        break;
      case 'error':
        this.entries.update((e) => [...e, { role: 'error', text: ev.data.message }]);
        for (const [id, s] of this.nodeStatus()) if (s === 'running') this.setStatus(id, 'error');
        break;
    }
  }

  private setStatus(nodeId: string, status: NodeRunStatus): void {
    this.nodeStatus.update((m) => new Map(m).set(nodeId, status));
  }

  private appendText(nodeId: string, text: string): void {
    this.entries.update((entries) => {
      const last = entries.at(-1);
      if (last?.role === 'agent' && last.nodeId === nodeId) {
        return [...entries.slice(0, -1), { ...last, text: last.text + text }];
      }
      return [...entries, { role: 'agent', nodeId, text }];
    });
  }
}

export const toolConnection = (agentNodeId: string, toolNodeId: string) =>
  connectionId(connectorId(agentNodeId, AGENT_TOOLS_PORT), connectorId(toolNodeId, TOOL_AGENT_PORT));
