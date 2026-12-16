import { Page, expect, test } from '@playwright/test';

async function dragFromPalette(page: Page, type: string, x: number, y: number) {
  const src = (await page.getByTestId(`palette-${type}`).boundingBox())!;
  await page.mouse.move(src.x + 20, src.y + 10);
  await page.mouse.down();
  await page.mouse.move(src.x + 60, src.y + 30, { steps: 5 });
  await page.mouse.move(x, y, { steps: 15 });
  await page.mouse.up();
}

async function link(page: Page, fromNode: string, fromPort: string, toNode: string, toPort: string) {
  const a = (await page.locator(`[data-testid="node-${fromNode}"] .${fromPort}`).first().boundingBox())!;
  const b = (await page.locator(`[data-testid="node-${toNode}"] .${toPort}`).first().boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + 30, a.y + 30, { steps: 5 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 15 });
  await page.mouse.up();
}

const definitionJson = async (page: Page) => {
  await page.getByRole('button', { name: 'JSON' }).click();
  return JSON.parse((await page.getByTestId('definition-json').textContent()) ?? '{}');
};

test('build, configure, save, reload and run an agent', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('palette-ideas.search')).toBeVisible();

  await dragFromPalette(page, 'trigger.manual', 420, 220);
  await dragFromPalette(page, 'agent.llm', 720, 220);
  await dragFromPalette(page, 'ideas.search', 620, 470);
  await dragFromPalette(page, 'ideas.tag', 860, 470);
  await expect(page.locator('.f-node')).toHaveCount(4);

  await link(page, 'n1', 'port-out.port-flow', 'n2', 'port-in.port-flow');
  await link(page, 'n2', 'port-out.port-tool', 'n3', 'port-in.port-tool');
  await link(page, 'n2', 'port-out.port-tool', 'n4', 'port-in.port-tool');
  // flow -> tool is not allowed by dataType: no connection is created
  await link(page, 'n1', 'port-out.port-flow', 'n4', 'port-in.port-tool');
  await expect(page.locator('f-connection')).toHaveCount(3);

  // Missing required config -> red border until filled.
  await expect(page.getByTestId('node-n2')).toHaveClass(/invalid/);
  await expect(page.getByTestId('node-n3')).toHaveClass(/invalid/);
  await page.getByTestId('node-n2').click();
  await page.locator('app-config-panel textarea').fill('Clasifica ideas');
  await page.getByTestId('node-n3').click();
  await page.locator('app-config-panel select').first().selectOption({ label: 'c9' });
  await expect(page.getByTestId('node-n2')).not.toHaveClass(/invalid/);
  await expect(page.getByTestId('node-n3')).not.toHaveClass(/invalid/);

  await page.getByTestId('agent-name').fill('E2E agente');
  await page.getByTestId('save').click();
  await page.waitForURL(/\/agents\/agt_/);

  const saved = await definitionJson(page);
  expect(saved.nodes.find((n: any) => n.id === 'n2').tools).toEqual(['n3', 'n4']);
  expect(saved.edges).toEqual([{ from: 'n1:out', to: 'n2:in' }]);

  await page.reload();
  await expect(page.getByTestId('node-n4')).toBeVisible();
  expect(await definitionJson(page)).toEqual(saved); // round-trip

  await page.getByTestId('tab-run').click();
  await page.getByTestId('run-input').fill('Busca ideas sobre energía y etiquétalas');
  await page.getByTestId('run-send').click();
  await expect(page.locator('app-run-panel .msg.tool')).toHaveCount(2, { timeout: 20_000 });
  await expect(page.getByTestId('run-send')).toBeVisible({ timeout: 20_000 }); // run finished
  await expect(page.getByTestId('node-n3')).toHaveClass(/run-done/);
  await expect(page.getByTestId('node-n4')).toHaveClass(/run-done/);
  await expect(page.locator('app-run-panel .msg.agent').last()).toContainText('Usé 2 herramienta');
});

test('multi-agent example runs agents in order', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Cargar ejemplo').selectOption({ index: 2 });
  await expect(page.getByTestId('node-n7')).toBeVisible();
  await page.getByTestId('tab-run').click();
  await page.getByTestId('run-input').fill('Busca ideas sobre energía, etiquétalas y envía un email');
  await page.getByTestId('run-send').click();
  await expect(page.getByTestId('run-send')).toBeVisible({ timeout: 30_000 });
  for (const id of ['n2', 'n3', 'n4', 'n5', 'n6', 'n7']) {
    await expect(page.getByTestId(`node-${id}`)).toHaveClass(/run-done/);
  }
  const who = await page.locator('app-run-panel .msg.agent .who').allTextContents();
  expect(who.map((w) => w.trim())).toEqual(['🤖 n2', '🤖 n4', '🤖 n6']);
});
