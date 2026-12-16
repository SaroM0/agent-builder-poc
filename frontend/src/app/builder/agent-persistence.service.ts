import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';

import { ApiService, DefinitionInvalidError } from '../core/api.service';
import { AgentSummary } from '../core/models';
import { GraphStore } from './graph.store';

/** Save / load / list agent definitions and keep the URL in sync. */
@Injectable({ providedIn: 'root' })
export class AgentPersistenceService {
  private readonly api = inject(ApiService);
  private readonly store = inject(GraphStore);
  private readonly router = inject(Router);

  readonly saving = signal(false);
  readonly status = signal<{ kind: 'ok' | 'error'; text: string } | null>(null);
  readonly agents = signal<AgentSummary[]>([]);

  async refreshList(): Promise<void> {
    try {
      this.agents.set(await this.api.listAgents());
    } catch {
      this.agents.set([]);
    }
  }

  /** Returns the saved agent id, or null when the server rejected the definition. */
  async save(): Promise<string | null> {
    this.saving.set(true);
    this.status.set(null);
    try {
      const saved = await this.api.saveAgent(this.store.definition());
      this.store.markSaved(saved);
      this.status.set({ kind: 'ok', text: 'Guardado' });
      await this.router.navigate(['/agents', saved.id], { replaceUrl: true });
      void this.refreshList();
      return saved.id ?? null;
    } catch (err) {
      if (err instanceof DefinitionInvalidError) {
        this.store.serverIssues.set(err.issues);
        this.status.set({ kind: 'error', text: `No se pudo guardar: ${err.issues.length} problema(s)` });
      } else {
        this.status.set({ kind: 'error', text: 'Error de red al guardar' });
      }
      return null;
    } finally {
      this.saving.set(false);
    }
  }

  async open(id: string): Promise<boolean> {
    try {
      await this.store.load(await this.api.getAgent(id));
      this.status.set(null);
      return true;
    } catch {
      this.status.set({ kind: 'error', text: `No se encontró el agente ${id}` });
      return false;
    }
  }

  async remove(id: string): Promise<void> {
    await this.api.deleteAgent(id);
    if (this.store.agentId() === id) {
      this.store.reset();
      await this.router.navigate(['/']);
    }
    await this.refreshList();
  }
}
