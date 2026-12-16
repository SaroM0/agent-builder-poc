// Wire contracts shared with the backend (camelCase JSON).

export type NodeKind = 'trigger' | 'agent' | 'tool';
export type DataType = 'flow' | 'tool';
export type JsonSchema = Record<string, any>;

export interface Port {
  id: string;
  dataType: DataType;
  multiple: boolean;
  label?: string | null;
}

export interface ToolSummary {
  type: string;
  version: number;
  kind: NodeKind;
  name: string;
  category: string;
  icon: string;
  description: string;
}

export interface ToolDetail extends ToolSummary {
  configSchema: JsonSchema;
  inputSchema: JsonSchema | null;
  inputs: Port[];
  outputs: Port[];
}

export interface ToolList {
  catalogVersion: string;
  items: ToolSummary[];
  nextCursor: string | null;
  total: number;
}

export interface NodeDef {
  id: string;
  type: string;
  version: number;
  config: Record<string, unknown>;
  tools?: string[];
}

export interface EdgeDef {
  from: string; // "nodeId:portId"
  to: string;
}

export interface AgentDefinition {
  schemaVersion: 1;
  id?: string;
  name: string;
  nodes: NodeDef[];
  edges: EdgeDef[];
  ui: { positions: Record<string, [number, number]> };
}

export interface AgentSummary {
  id: string;
  name: string;
  updatedAt: string;
}

export interface ValidationIssue {
  nodeId?: string | null;
  message: string;
}

export interface RunRecord {
  id: string;
  status: string;
  input: string;
  output: string | null;
  toolCalls: Record<string, unknown>[];
  error: string | null;
  createdAt: string;
}

export type RunEvent =
  | { event: 'run'; data: { runId: string; kind: 'single' | 'graph' } }
  | { event: 'agent_start' | 'agent_end'; data: { nodeId: string } }
  | { event: 'text'; data: { nodeId: string; text: string } }
  | {
      event: 'tool_call';
      data: { nodeId: string | null; agentNodeId: string; name: string; toolUseId: string; input: unknown };
    }
  | {
      event: 'tool_result';
      data: {
        nodeId: string | null;
        agentNodeId: string;
        name: string;
        toolUseId: string;
        status: string;
        output: unknown;
      };
    }
  | { event: 'done'; data: { output: string; outputs?: Record<string, string> } }
  | { event: 'error'; data: { message: string } };

export const ref = (type: string, version: number) => `${type}@${version}`;
