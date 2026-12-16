import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FExternalItem } from '@foblex/flow';

import { IconPipe } from '../core/icon';
import { ToolCatalogService } from '../core/tool-catalog.service';

@Component({
  selector: 'app-palette',
  imports: [FExternalItem, IconPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="palette-head">
      <input
        class="form-control form-control-sm"
        type="search"
        placeholder="Buscar herramientas…"
        [value]="catalog.query()"
        (input)="catalog.query.set($any($event.target).value)"
      />
      @if (catalog.catalogVersion(); as v) {
        <small class="text-body-secondary">catálogo {{ v }}</small>
      }
    </div>

    @if (catalog.loading()) {
      <p class="text-body-secondary p-2">Cargando…</p>
    }
    @if (catalog.error(); as err) {
      <div class="alert alert-danger m-2 p-2 small">{{ err }}</div>
    }

    @for (group of catalog.filtered(); track group.category) {
      <section>
        <h6>{{ group.category }}</h6>
        @for (tool of group.tools; track tool.type + '@' + tool.version) {
          <div
            class="palette-item"
            [class]="'kind-' + tool.kind"
            fExternalItem
            [fData]="tool"
            [title]="tool.description"
            [attr.data-testid]="'palette-' + tool.type"
          >
            <span class="icon">{{ tool.icon | icon }}</span>
            <span class="label">
              <strong>{{ tool.name }}</strong>
              <small>{{ tool.description }}</small>
            </span>
          </div>
        }
      </section>
    } @empty {
      @if (!catalog.loading()) {
        <p class="text-body-secondary p-2 small">Sin resultados</p>
      }
    }
    <p class="hint">Arrastra los elementos al lienzo.</p>
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: .25rem; overflow-y: auto; padding: .5rem; }
    .palette-head { display: flex; flex-direction: column; gap: .25rem; margin-bottom: .25rem; }
    h6 { font-size: .7rem; text-transform: uppercase; letter-spacing: .05em; color: var(--bs-secondary-color); margin: .75rem 0 .25rem; }
    .palette-item {
      /* Foblex leaves an inline display:block after a drag */
      display: flex !important; gap: .5rem; align-items: flex-start; padding: .4rem .5rem; margin-bottom: .3rem;
      border: 1px solid var(--bs-border-color); border-left-width: 4px; border-radius: 6px;
      background: var(--bs-body-bg); cursor: grab; user-select: none;
    }
    .palette-item:hover { background: var(--bs-tertiary-bg); }
    .kind-trigger { border-left-color: #2f9e44; }
    .kind-agent { border-left-color: #6741d9; }
    .kind-tool { border-left-color: #1c7ed6; }
    .icon { font-size: 1.1rem; line-height: 1.2; }
    .label { display: flex; flex-direction: column; min-width: 0; }
    .label strong { font-size: .85rem; }
    .label small { font-size: .72rem; color: var(--bs-secondary-color); }
    .hint { font-size: .72rem; color: var(--bs-secondary-color); margin-top: auto; padding-top: .5rem; }
  `,
})
export class PaletteComponent {
  protected readonly catalog = inject(ToolCatalogService);
}
