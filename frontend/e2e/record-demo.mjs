// Records docs/demo.gif against running dev servers (ng serve on :4200 + backend on :8000).
//   node e2e/record-demo.mjs        (needs ffmpeg on PATH)
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = process.env.BASE_URL ?? 'http://localhost:4200';
const out = new URL('../../docs/demo.gif', import.meta.url).pathname;
const frameDir = mkdtempSync(join(tmpdir(), 'ab-frames-'));
const size = { width: 1280, height: 720 };

const browser = await chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({ viewport: size });
const page = await context.newPage();

// Screenshot loop instead of recordVideo (which needs Playwright's own ffmpeg download).
// Started after the first navigation: a screenshot of about:blank never resolves.
let capturing = true;
let frames = 0;
let started = 0;
let capture;
function startCapture() {
  started = Date.now();
  capture = (async () => {
    while (capturing) {
      const png = await page.screenshot({ type: 'png', timeout: 5000 }).catch(() => null);
      if (png) writeFileSync(join(frameDir, `f${String(frames++).padStart(5, '0')}.png`), png);
    }
  })();
}
const pause = (ms) => page.waitForTimeout(ms);

async function drag(type, x, y) {
  const src = await page.getByTestId(`palette-${type}`).boundingBox();
  await page.mouse.move(src.x + 20, src.y + 10);
  await page.mouse.down();
  await page.mouse.move(src.x + 60, src.y + 30, { steps: 5 });
  await page.mouse.move(x, y, { steps: 25 });
  await page.mouse.up();
  await pause(400);
}
async function link(n1, p1, n2, p2) {
  const a = await page.locator(`[data-testid="node-${n1}"] .${p1}`).first().boundingBox();
  const b = await page.locator(`[data-testid="node-${n2}"] .${p2}`).first().boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 25 });
  await page.mouse.up();
  await pause(400);
}

await page.goto(base);
await page.getByTestId('palette-ideas.search').waitFor();
startCapture();
await pause(800);
await drag('trigger.manual', 400, 200);
await drag('agent.llm', 680, 200);
await drag('ideas.search', 560, 430);
await drag('ideas.tag', 800, 430);
await link('n1', 'port-out.port-flow', 'n2', 'port-in.port-flow');
await link('n2', 'port-out.port-tool', 'n3', 'port-in.port-tool');
await link('n2', 'port-out.port-tool', 'n4', 'port-in.port-tool');
await page.getByTestId('node-n2').click();
await page.locator('app-config-panel textarea').pressSequentially('Clasifica ideas y detecta duplicados', { delay: 25 });
await page.getByTestId('node-n3').click();
await pause(500);
await page.locator('app-config-panel select').first().selectOption({ label: 'c9' });
await pause(700);
await page.getByTestId('tab-run').click();
await page.getByTestId('run-input').pressSequentially('Busca ideas sobre energía y etiquétalas', { delay: 30 });
await page.getByTestId('run-send').click();
await page.getByTestId('run-send').waitFor({ timeout: 30_000 });
await pause(2500);

capturing = false;
await capture;
const fps = Math.max(1, Math.round((frames / (Date.now() - started)) * 1000));
await context.close();
await browser.close();

execFileSync('ffmpeg', [
  '-y', '-loglevel', 'error', '-framerate', String(fps), '-i', join(frameDir, 'f%05d.png'),
  '-vf', 'fps=10,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer',
  out,
]);
console.log(`wrote ${out} (${frames} frames @ ${fps} fps)`);
