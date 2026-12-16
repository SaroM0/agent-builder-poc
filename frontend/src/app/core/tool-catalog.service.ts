import { Injectable, computed, inject, signal } from '@angular/core';

import { ApiService } from './api.service';
import { ToolDetail, ToolSummary, ref } from './models';

/**
 * Catalog state: the light list for the palette + a cache of details keyed by `type@version`.
 * Details are immutable per version, so the cache never needs invalidation within a session.
 */
@Injectable({ providedIn: 'root' })
export class ToolCatalogService {
  private readonly api = inject(ApiService);

  readonly items = signal<ToolSummary[]>([]);
  readonly catalogVersion = signal<string | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly query = signal('');

  private readonly details = signal<ReadonlyMap<string, ToolDetail>>(new Map());
  private readonly inflight = new Map<string, Promise<ToolDetail>>();

  readonly filtered = computed(() => {
    const q = normalize(this.query());
    const items = q
      ? this.items().filter((i) => normalize(`${i.name} ${i.description} ${i.type} ${i.category}`).includes(q))
      : this.items();
    const groups = new Map<string, ToolSummary[]>();
    for (const item of items) groups.set(item.category, [...(groups.get(item.category) ?? []), item]);
    return [...groups.entries()].map(([category, tools]) => ({ category, tools }));
  });

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const all: ToolSummary[] = [];
      let cursor: string | undefined;
      do {
        const page = await this.api.listTools({ cursor, limit: 200 });
        this.catalogVersion.set(page.catalogVersion);
        all.push(...page.items);
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      this.items.set(all);
    } catch (e) {
      this.error.set('No se pudo cargar el catálogo. ¿Está el backend en marcha?');
      console.error(e);
    } finally {
      this.loading.set(false);
    }
  }

  /** Synchronous, signal-tracked lookup (undefined until fetched). */
  detail(key: string): ToolDetail | undefined {
    return this.details().get(key);
  }

  async ensureDetail(type: string, version: number): Promise<ToolDetail> {
    const key = ref(type, version);
    const cached = this.details().get(key);
    if (cached) return cached;
    let pending = this.inflight.get(key);
    if (!pending) {
      pending = this.api.getTool(key).then((d) => {
        this.put([d]);
        return d;
      });
      const done = () => this.inflight.delete(key);
      pending.then(done, done);
      this.inflight.set(key, pending);
    }
    return pending;
  }

  /** One request for every missing detail, e.g. when opening a saved agent. */
  async ensureDetails(keys: string[]): Promise<string[]> {
    const missing = [...new Set(keys)].filter((k) => !this.details().has(k));
    if (!missing.length) return [];
    const res = await this.api.batchTools(missing);
    this.put(res.items);
    return res.missing;
  }

  private put(items: ToolDetail[]) {
    const next = new Map(this.details());
    for (const d of items) next.set(ref(d.type, d.version), d);
    this.details.set(next);
  }
}

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}
