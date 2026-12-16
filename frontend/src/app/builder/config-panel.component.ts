import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormGroup, ReactiveFormsModule } from '@angular/forms';
import { FormlyFieldConfig, FormlyForm } from '@ngx-formly/core';
import { FormlyJsonschema } from '@ngx-formly/core/json-schema';

import { IconPipe } from '../core/icon';
import { ToolCatalogService } from '../core/tool-catalog.service';
import { GraphStore } from './graph.store';

/** Formly form generated from the selected node's `configSchema`. */
@Component({
  selector: 'app-config-panel',
  imports: [ReactiveFormsModule, FormlyForm, IconPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let node = store.selectedNode();
    @if (!node) {
      <p class="text-body-secondary small p-3">Selecciona un nodo para configurarlo.</p>
    } @else {
      @let detail = store.detailOf(node);
      <div class="p-3">
        <h6 class="mb-1">{{ detail?.icon | icon }} {{ detail?.name ?? node.type }}</h6>
        <div class="small text-body-secondary mb-3">
          <code>{{ node.type }}@{{ node.version }}</code> · {{ node.id }}
        </div>
        @if (detail?.description) {
          <p class="small">{{ detail?.description }}</p>
        }

        @if (store.problems().get(node.id); as problems) {
          <div class="alert alert-danger small py-2">
            @for (p of problems; track $index) {
              <div>{{ p }}</div>
            }
          </div>
        }

        @if (loadingDetail()) {
          <p class="small text-body-secondary">Cargando esquema…</p>
        } @else if (fields().length) {
          <form [formGroup]="form">
            <formly-form [form]="form" [fields]="fields()" [model]="model()" (modelChange)="onChange($event)" />
          </form>
        }

        @if (detail?.inputSchema; as input) {
          <details class="mt-3 small">
            <summary>Argumentos que rellena el LLM (inputSchema)</summary>
            <pre class="bg-body-tertiary p-2 rounded mt-2">{{ json(input) }}</pre>
          </details>
        }
        <button class="btn btn-sm btn-outline-danger mt-3" (click)="store.removeNode(node.id)">Eliminar nodo</button>
      </div>
    }
  `,
  styles: `
    :host { display: block; overflow-y: auto; }
    pre { font-size: .7rem; max-height: 240px; overflow: auto; }
  `,
})
export class ConfigPanelComponent {
  protected readonly store = inject(GraphStore);
  private readonly catalog = inject(ToolCatalogService);
  private readonly jsonschema = inject(FormlyJsonschema);

  protected form = new FormGroup({});
  protected readonly model = signal<Record<string, unknown>>({});
  protected readonly loadingDetail = signal(false);

  private readonly selectedKey = computed(() => {
    const n = this.store.selectedNode();
    return n ? `${n.id}|${n.type}@${n.version}` : null;
  });

  private readonly schema = computed(() => {
    const n = this.store.selectedNode();
    return n ? this.store.detailOf(n)?.configSchema : undefined;
  });

  protected readonly fields = computed<FormlyFieldConfig[]>(() => {
    this.selectedKey(); // rebuild the form whenever another node is selected
    const schema = this.schema();
    return schema ? [this.jsonschema.toFieldConfig(schema as any)] : [];
  });

  constructor() {
    // Only re-seed the form model when the selection changes, not on every keystroke.
    effect(() => {
      const key = this.selectedKey();
      untracked(() => {
        const node = this.store.selectedNode();
        this.form = new FormGroup({});
        this.model.set(node ? structuredClone(node.config) : {});
        if (node && !this.store.detailOf(node)) {
          this.loadingDetail.set(true);
          this.catalog.ensureDetail(node.type, node.version).finally(() => this.loadingDetail.set(false));
        }
      });
      return key;
    });
  }

  protected onChange(model: Record<string, unknown>): void {
    const node = this.store.selectedNode();
    if (node) this.store.updateConfig(node.id, stripEmpty(model));
  }

  protected json(v: unknown): string {
    return JSON.stringify(v, null, 2);
  }
}

/** Formly leaves `undefined`/`null` for cleared inputs; drop them so the saved JSON stays clean. */
function stripEmpty(model: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(model).filter(([, v]) => v !== undefined && v !== null && v !== ''));
}
