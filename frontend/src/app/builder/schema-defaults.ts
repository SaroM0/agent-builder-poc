import { JsonSchema } from '../core/models';

/** Top-level `default` values of a config schema (mirrors backend registry.apply_defaults). */
export function applySchemaDefaults(schema: JsonSchema | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const props: Record<string, JsonSchema> = schema?.['properties'] ?? {};
  for (const [key, prop] of Object.entries(props)) {
    if ('default' in prop) out[key] = structuredClone(prop['default']);
  }
  return out;
}
