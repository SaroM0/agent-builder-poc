import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import {
  AgentDefinition,
  AgentSummary,
  RunEvent,
  RunRecord,
  ToolDetail,
  ToolList,
  ValidationIssue,
} from './models';
import { readSse } from './sse';

export class DefinitionInvalidError extends Error {
  constructor(public readonly issues: ValidationIssue[]) {
    super(issues.map((i) => i.message).join('; '));
  }
}

const BASE = '/api';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  // The list endpoint answers with ETag + `Cache-Control: no-cache`, so the browser HTTP cache
  // revalidates with If-None-Match and serves the cached body on 304 transparently.
  listTools(params: { q?: string; category?: string; cursor?: string; limit?: number } = {}) {
    const query: Record<string, string> = {};
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') query[k] = String(v);
    return firstValueFrom(this.http.get<ToolList>(`${BASE}/tools`, { params: query }));
  }

  getTool(ref: string) {
    return firstValueFrom(this.http.get<ToolDetail>(`${BASE}/tools/${encodeURIComponent(ref)}`));
  }

  batchTools(types: string[]) {
    return firstValueFrom(
      this.http.post<{ items: ToolDetail[]; missing: string[] }>(`${BASE}/tools/batch`, { types }),
    );
  }

  listAgents() {
    return firstValueFrom(this.http.get<AgentSummary[]>(`${BASE}/agents`));
  }

  getAgent(id: string) {
    return firstValueFrom(this.http.get<AgentDefinition>(`${BASE}/agents/${id}`));
  }

  async saveAgent(defn: AgentDefinition): Promise<AgentDefinition> {
    const req = defn.id
      ? this.http.put<AgentDefinition>(`${BASE}/agents/${defn.id}`, defn)
      : this.http.post<AgentDefinition>(`${BASE}/agents`, defn);
    try {
      return await firstValueFrom(req);
    } catch (err) {
      throw toInvalid(err);
    }
  }

  deleteAgent(id: string) {
    return firstValueFrom(this.http.delete<void>(`${BASE}/agents/${id}`));
  }

  listRuns(id: string) {
    return firstValueFrom(this.http.get<RunRecord[]>(`${BASE}/agents/${id}/runs`));
  }

  async *run(agentId: string, input: string, signal?: AbortSignal): AsyncGenerator<RunEvent> {
    const res = await fetch(`${BASE}/agents/${agentId}/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify({ input }),
      signal,
    });
    if (res.status === 422) throw new DefinitionInvalidError((await res.json()).issues ?? []);
    if (!res.ok || !res.body) throw new Error(`run failed: HTTP ${res.status}`);
    for await (const { event, data } of readSse(res.body)) {
      yield { event, data: JSON.parse(data) } as RunEvent;
    }
  }
}

function toInvalid(err: unknown): unknown {
  if (err instanceof HttpErrorResponse && err.status === 422) {
    const issues: ValidationIssue[] = err.error?.issues ?? pydanticIssues(err.error?.detail);
    return new DefinitionInvalidError(issues);
  }
  return err;
}

function pydanticIssues(detail: unknown): ValidationIssue[] {
  if (!Array.isArray(detail)) return [{ message: String(detail ?? 'invalid definition') }];
  return detail.map((d: any) => ({ message: `${(d.loc ?? []).join('.')}: ${d.msg}` }));
}
