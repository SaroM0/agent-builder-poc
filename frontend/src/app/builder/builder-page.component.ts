import { JsonPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, effect, inject, input, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';

import { ToolCatalogService } from '../core/tool-catalog.service';
import { RunPanelComponent } from '../runner/run-panel.component';
import { RunStateService } from '../runner/run-state.service';
import { AgentPersistenceService } from './agent-persistence.service';
import { ConfigPanelComponent } from './config-panel.component';
import { EXAMPLES } from './examples';
import { FlowCanvasComponent } from './flow-canvas.component';
import { GraphStore } from './graph.store';
import { PaletteComponent } from './palette.component';

type Tab = 'config' | 'run' | 'json';

@Component({
  selector: 'app-builder-page',
  imports: [PaletteComponent, FlowCanvasComponent, ConfigPanelComponent, RunPanelComponent, JsonPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './builder-page.component.html',
  styleUrl: './builder-page.component.scss',
})
export class BuilderPageComponent {
  /** Route param (withComponentInputBinding). */
  readonly id = input<string>();

  protected readonly store = inject(GraphStore);
  protected readonly persistence = inject(AgentPersistenceService);
  protected readonly run = inject(RunStateService);
  private readonly catalog = inject(ToolCatalogService);
  private readonly router = inject(Router);
  private readonly canvas = viewChild(FlowCanvasComponent);

  protected readonly tab = signal<Tab>('config');
  protected readonly examples = EXAMPLES;

  constructor() {
    void this.catalog.load();
    void this.persistence.refreshList();

    effect(() => {
      const id = this.id();
      if (id && id !== this.store.agentId()) {
        void this.persistence.open(id).then(() => this.canvas()?.refit());
      } else if (!id && this.store.agentId()) {
        this.store.reset();
      }
    });

    // Selecting a node opens its config; starting a run opens the test panel.
    effect(() => {
      if (this.store.selectedNodeId()) this.tab.set('config');
    });
    effect(() => {
      if (this.run.running()) this.tab.set('run');
    });
  }

  protected async newAgent(): Promise<void> {
    if (this.store.dirty() && !confirm('Hay cambios sin guardar. ¿Descartarlos?')) return;
    this.store.reset();
    this.run.clear();
    await this.router.navigate(['/']);
  }

  protected async openAgent(id: string): Promise<void> {
    if (!id || id === this.store.agentId()) return;
    if (this.store.dirty() && !confirm('Hay cambios sin guardar. ¿Descartarlos?')) return;
    this.run.clear();
    await this.router.navigate(['/agents', id]);
  }

  protected async loadExample(index: number): Promise<void> {
    if (this.store.dirty() && !confirm('Hay cambios sin guardar. ¿Descartarlos?')) return;
    await this.router.navigate(['/']);
    this.run.clear();
    await this.store.load(structuredClone(this.examples[index].definition));
    this.store.dirty.set(true); // not saved yet
    this.canvas()?.refit();
  }

  protected async deleteAgent(): Promise<void> {
    const id = this.store.agentId();
    if (id && confirm('¿Eliminar este agente?')) await this.persistence.remove(id);
  }

  protected async copyJson(): Promise<void> {
    await navigator.clipboard.writeText(JSON.stringify(this.store.definition(), null, 2));
  }
}
