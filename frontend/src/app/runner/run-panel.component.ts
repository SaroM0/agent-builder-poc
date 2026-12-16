import { JsonPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';

import { ApiService, DefinitionInvalidError } from '../core/api.service';
import { AgentPersistenceService } from '../builder/agent-persistence.service';
import { GraphStore } from '../builder/graph.store';
import { RunStateService } from './run-state.service';

/** Chat-like test panel: sends the input, consumes the SSE stream, drives canvas highlighting. */
@Component({
  selector: 'app-run-panel',
  imports: [JsonPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="messages" #scroller>
      @for (e of run.entries(); track $index) {
        @switch (e.role) {
          @case ('user') {
            <div class="msg user">{{ e.text }}</div>
          }
          @case ('agent') {
            @if (e.text) {
              <div class="msg agent">
                <small class="who">🤖 {{ e.nodeId }}</small>
                <div class="text">{{ e.text }}</div>
              </div>
            }
          }
          @case ('tool') {
            <details class="msg tool" [class.ok]="e.status === 'success'" [class.err]="e.status === 'error'">
              <summary>
                🔧 <strong>{{ e.text }}</strong>
                <small>{{ e.nodeId }}</small>
                @if (!e.status) {
                  <span class="spinner-border spinner-border-sm ms-1"></span>
                }
              </summary>
              <pre>{{ e.detail | json }}</pre>
            </details>
          }
          @case ('error') {
            <div class="msg error">{{ e.text }}</div>
          }
        }
      } @empty {
        <p class="small text-body-secondary">
          Escribe una petición para probar el agente. Con el modelo <code>demo</code> (sin LLM) las herramientas
          se eligen por palabras clave, p. ej. «Busca ideas sobre energía y etiquétalas».
        </p>
      }
    </div>

    <form class="composer" (submit)="send($event)">
      <textarea
        class="form-control form-control-sm"
        rows="2"
        [value]="input()"
        (input)="input.set($any($event.target).value)"
        (keydown.enter)="send($event)"
        [placeholder]="placeholder()"
        data-testid="run-input"
      ></textarea>
      <div class="d-flex gap-1 mt-1">
        @if (run.running()) {
          <button type="button" class="btn btn-sm btn-outline-danger flex-grow-1" (click)="stop()">Detener</button>
        } @else {
          <button type="submit" class="btn btn-sm btn-primary flex-grow-1" data-testid="run-send">
            {{ store.dirty() || !store.agentId() ? 'Guardar y ejecutar' : 'Ejecutar' }}
          </button>
        }
        <button type="button" class="btn btn-sm btn-outline-secondary" (click)="run.clear()" [disabled]="run.running()">
          Limpiar
        </button>
      </div>
    </form>
  `,
  styleUrl: './run-panel.component.scss',
})
export class RunPanelComponent {
  protected readonly store = inject(GraphStore);
  protected readonly run = inject(RunStateService);
  private readonly api = inject(ApiService);
  private readonly persistence = inject(AgentPersistenceService);

  protected readonly input = signal('');
  private abort?: AbortController;
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');

  protected readonly placeholder = computed(() => {
    const trigger = this.store.nodes().find((n) => n.kind === 'trigger');
    return String(trigger?.config['placeholder'] ?? 'Escribe tu petición…');
  });

  constructor() {
    effect(() => {
      this.run.entries();
      const el = this.scroller()?.nativeElement;
      if (el) queueMicrotask(() => (el.scrollTop = el.scrollHeight));
    });
  }

  protected async send(ev: Event): Promise<void> {
    if (ev instanceof KeyboardEvent && ev.shiftKey) return;
    ev.preventDefault();
    if (this.run.running()) return;
    const text = this.input().trim() || this.placeholder();

    const agentId = await this.ensureSaved();
    if (!agentId) return;

    this.input.set('');
    this.run.start(text);
    this.abort = new AbortController();
    try {
      for await (const event of this.api.run(agentId, text, this.abort.signal)) this.run.apply(event);
    } catch (err) {
      if (err instanceof DefinitionInvalidError) {
        this.store.serverIssues.set(err.issues);
        this.run.apply({ event: 'error', data: { message: `No se puede ejecutar: ${err.message}` } });
      } else if ((err as Error).name !== 'AbortError') {
        this.run.apply({ event: 'error', data: { message: String(err) } });
      }
    } finally {
      this.run.finish();
    }
  }

  protected stop(): void {
    this.abort?.abort();
  }

  private ensureSaved(): Promise<string | null> {
    const id = this.store.agentId();
    if (id && !this.store.dirty()) return Promise.resolve(id);
    return this.persistence.save();
  }
}
