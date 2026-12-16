import { ChangeDetectionStrategy, Component, HostListener, inject, signal, viewChild } from '@angular/core';
import {
  FCanvasComponent,
  FCreateConnectionEvent,
  FCreateNodeEvent,
  FFlowModule,
  FMoveNodesEvent,
  FSelectionChangeEvent,
} from '@foblex/flow';

import { IconPipe } from '../core/icon';
import { Port, ToolSummary } from '../core/models';
import { ToolCatalogService } from '../core/tool-catalog.service';
import { RunStateService } from '../runner/run-state.service';
import { GraphNode, connectorId } from './graph';
import { GraphStore } from './graph.store';

@Component({
  selector: 'app-flow-canvas',
  imports: [FFlowModule, IconPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <f-flow
      fDraggable
      (fCreateNode)="onCreateNode($event)"
      (fCreateConnection)="onCreateConnection($event)"
      (fMoveNodes)="onMoveNodes($event)"
      (fSelectionChange)="onSelection($event)"
      (fNodesRendered)="onRendered()"
    >
      <f-background><f-circle-pattern /></f-background>
      <f-canvas fZoom>
        <f-connection-for-create fType="bezier" />

        @for (c of store.connections(); track c.id) {
          <f-connection
            [fConnectionId]="c.id"
            [fSourceId]="c.source"
            [fTargetId]="c.target"
            fType="bezier"
            fBehavior="fixed"
            [class.conn-tool]="c.dataType === 'tool'"
            [class.conn-active]="run.activeConnections().has(c.id)"
          >
            <f-connection-marker-arrow type="end" />
          </f-connection>
        }

        @for (node of store.nodes(); track node.id) {
          <div
            fNode
            fDragHandle
            [fNodeId]="node.id"
            [fNodePosition]="node.position"
            class="node"
            [class]="'node kind-' + node.kind + ' run-' + (run.nodeStatus().get(node.id) ?? 'idle')"
            [class.invalid]="store.problems().has(node.id)"
            [attr.data-testid]="'node-' + node.id"
            [title]="(store.problems().get(node.id) ?? []).join('\\n')"
          >
            @let detail = store.detailOf(node);
            <div class="node-head">
              <span class="icon">{{ detail?.icon | icon }}</span>
              <span class="title">{{ detail?.name ?? node.type }}</span>
              <span class="node-id">{{ node.id }}</span>
            </div>
            <div class="node-sub">{{ subtitle(node) }}</div>
            @if (run.callCounts().get(node.id); as count) {
              <span class="badge text-bg-primary calls">{{ count }}×</span>
            }

            @for (p of detail?.inputs ?? []; track p.id) {
              <div
                fConnector
                fConnectorType="target"
                [fConnectorId]="connId(node, p)"
                [fConnectorCategory]="p.dataType"
                [fConnectorMultiple]="p.multiple"
                [fConnectorConnectableSide]="p.dataType === 'tool' ? 'top' : 'left'"
                [class]="'port port-in port-' + p.dataType"
                [title]="p.label ?? p.id"
              ></div>
            }
            @for (p of detail?.outputs ?? []; track p.id) {
              <div
                fConnector
                fConnectorType="source"
                [fConnectorId]="connId(node, p)"
                [fConnectorCategory]="p.dataType"
                [fCanBeConnectedTo]="[p.dataType]"
                [fConnectorMultiple]="true"
                [fConnectorConnectableSide]="p.dataType === 'tool' ? 'bottom' : 'right'"
                [class]="'port port-out port-' + p.dataType"
                [title]="p.label ?? p.id"
              >
                @if (p.dataType === 'tool') {
                  <span class="port-label">herramientas</span>
                }
              </div>
            }
          </div>
        }
      </f-canvas>
    </f-flow>

    <div class="canvas-tools">
      <button class="btn btn-sm btn-light border" (click)="fit()" title="Ajustar a la pantalla">⤢</button>
      <button
        class="btn btn-sm btn-light border"
        (click)="store.deleteSelection()"
        [disabled]="!store.selectedNodeId() && !store.selectedConnectionId()"
        title="Eliminar selección (Supr)"
      >
        🗑
      </button>
    </div>

    @if (toast(); as msg) {
      <div class="toast-msg alert alert-warning py-1 px-2 small">{{ msg }}</div>
    }
    @if (!store.nodes().length) {
      <div class="empty-hint">
        Arrastra un <strong>Disparador manual</strong>, un <strong>Agente LLM</strong> y algunas herramientas.<br />
        Conecta <em>out → in</em> para el flujo y <em>herramientas → herramienta</em> para darle tools al agente.
      </div>
    }
  `,
  styleUrl: './flow-canvas.component.scss',
})
export class FlowCanvasComponent {
  protected readonly store = inject(GraphStore);
  protected readonly run = inject(RunStateService);
  private readonly catalog = inject(ToolCatalogService);
  private readonly canvas = viewChild(FCanvasComponent);

  protected readonly toast = signal<string | null>(null);
  private toastTimer?: ReturnType<typeof setTimeout>;
  private fitPending = true;

  protected connId(node: GraphNode, p: Port): string {
    return connectorId(node.id, p.id);
  }

  protected subtitle(node: GraphNode): string {
    const c = node.config;
    if (node.kind === 'agent') {
      const instr = String(c['instructions'] ?? '');
      return instr ? instr.slice(0, 60) + (instr.length > 60 ? '…' : '') : 'Sin instrucciones';
    }
    const parts = Object.entries(c)
      .filter(([, v]) => v !== '' && v !== null && v !== undefined && typeof v !== 'object')
      .map(([k, v]) => `${k}: ${v}`);
    return parts.join(' · ') || node.type;
  }

  async onCreateNode(ev: FCreateNodeEvent<ToolSummary>): Promise<void> {
    try {
      const detail = await this.catalog.ensureDetail(ev.data.type, ev.data.version);
      this.store.addNode(detail, { x: ev.rect.x, y: ev.rect.y });
    } catch {
      this.flash(`No se pudo cargar ${ev.data.type}`);
    }
  }

  onCreateConnection(ev: FCreateConnectionEvent): void {
    if (!ev.targetId) return;
    const error = this.store.connect(ev.sourceId, ev.targetId);
    if (error) this.flash(error);
  }

  onMoveNodes(ev: FMoveNodesEvent): void {
    this.store.moveNodes(ev.nodes);
  }

  onSelection(ev: FSelectionChangeEvent): void {
    this.store.select(ev.nodeIds[0] ?? null, ev.nodeIds.length ? null : (ev.connectionIds[0] ?? null));
  }

  onRendered(): void {
    if (this.fitPending) {
      this.fitPending = false;
      this.fit(false);
    }
  }

  /** Call after loading a different agent so the view recenters on its nodes. */
  refit(): void {
    this.fitPending = true;
    setTimeout(() => this.fit(false), 50);
  }

  fit(animated = true): void {
    if (this.store.nodes().length) this.canvas()?.fitToScreen({ x: 120, y: 120 }, animated, false, 1);
  }

  @HostListener('document:keydown', ['$event'])
  onKey(ev: KeyboardEvent): void {
    const target = ev.target as HTMLElement;
    if (target.closest('input, textarea, select, [contenteditable]')) return;
    if (ev.key === 'Delete' || ev.key === 'Backspace') {
      this.store.deleteSelection();
      ev.preventDefault();
    }
  }

  private flash(msg: string): void {
    this.toast.set(msg);
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toast.set(null), 3000);
  }
}
