import { Pipe, PipeTransform } from '@angular/core';

// Catalog icons are Material Symbol names; map them to emoji so the PoC needs no icon font / CDN.
const ICONS: Record<string, string> = {
  play_arrow: '▶️',
  smart_toy: '🤖',
  lightbulb: '💡',
  sell: '🏷️',
  summarize: '📝',
  mail: '✉️',
  calculate: '🧮',
  schedule: '🕒',
};

@Pipe({ name: 'icon' })
export class IconPipe implements PipeTransform {
  transform(name: string | undefined): string {
    return (name && ICONS[name]) || '🔧';
  }
}
