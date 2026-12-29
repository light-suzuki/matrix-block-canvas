import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { makeThesisProject } from './fixtures/thesis.mjs';

test.use({ channel: 'chrome' });

const collectRuntimeErrors = (page) => {
  const errors = [];

  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));

  // Chrome may emit a generic console 404 for an optional favicon without
  // including the URL. Track HTTP failures via the response event instead so
  // real same-origin asset failures remain visible while harmless noise does not.
  page.on('response', (response) => {
    if (response.status() < 400) return;
    const url = response.url();
    if (/\/favicon\.ico(?:\?|$)/i.test(url)) return;
    if (/fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(url)) return;
    errors.push(`http ${response.status()}: ${url}`);
  });

  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    if (/Failed to load resource/i.test(text)) return;
    if (/fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(text)) return;
    errors.push(`console: ${text}`);
  });

  return errors;
};

const assertNoRuntimeErrors = (errors) => {
  expect(errors, errors.join('\n')).toEqual([]);
};

const readDownload = async (download) => {
  const downloadPath = await download.path();
  expect(downloadPath).toBeTruthy();
  return fs.readFileSync(downloadPath);
};

const downloadTable = async (page, name = 'TSV（処理済）保存') => {
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name, exact: true }).click();
  return (await readDownload(await downloading)).toString('utf8').trimEnd().split(/\r?\n/);
};

test('Flapjack analysis and direct import use the same parents and preserve explicit selection', async ({ page }) => {
  const button = name => page.getByRole('button', { name, exact: true }).click();
  await page.goto(pathToFileURL(path.resolve('dist', 'MatrixBlockCanvas-portable.html')).href);
  await button('Flapjack');
  const fields = page.locator('textarea.seq-textarea');
  await fields.nth(0).fill('m1\t1\t10\nm2\t1\t20\nm3\t1\t30');
  await fields.nth(1).fill('sample\tm3\tm1\tm2\nLine1\tG\tG\tG\nLine2\tT\tT\tT\nAlpha\tT\tT\tT\nBeta\tG\tG\tG\nS\tG\tG\tT');
  const generate = async () => {
    await button('生成（ABH）');
    await button('操作');
    const data = await downloadTable(page);
    await button('Flapjack');
    return data;
  };
  const direct = await generate();
  expect(direct.at(-1)).toEqual('S\tA\tB\tA');
  await page.getByLabel('Reference A').selectOption('');
  await page.getByLabel('Reference B').selectOption('');
  await button('解析');
  expect(await generate()).toEqual(direct);
  await page.getByLabel('Reference A').selectOption('Alpha');
  await page.getByLabel('Reference B').selectOption('Beta');
  await button('解析');
  expect((await generate()).at(-1)).toEqual('S\tB\tA\tB');
  await fields.nth(1).fill((await fields.nth(1).inputValue()).replace('S\tG\tG\tT', 'S\tG\tG\tG'));
  await button('解析');
  expect((await generate()).at(-1)).toEqual('S\tB\tB\tB');
});

test('sorted TSV retains reserved names, including when read again and when importing older files', async ({ page }) => {
  const process = async (text, count) => {
    await page.getByRole('button', { name: 'TSV', exact: true }).click();
    await page.locator('textarea.seq-textarea').fill(text);
    if (count !== undefined) await page.getByLabel('染色体・位置として読む行').selectOption(count);
    await page.getByRole('button', { name: 'TSV から生成', exact: true }).click();
    await page.getByRole('button', { name: '操作', exact: true }).click();
    await page.getByLabel('行の並び').selectOption('id');
    return downloadTable(page);
  };
  await page.goto('/');
  for (const sample of ['Group', 'BP']) {
    const row = sample + '\tA\tB';
    const sorted = await process('sample\tm1\tm2\nZ01\tB\tA\n' + row);
    expect(sorted.slice(-2)).toEqual([row, 'Z01\tB\tA']);
    expect(await process(sorted.join('\n'))).toEqual(sorted);
    expect(await process('sample\tm1\tm2\n' + row + '\nZ01\tB\tA', '0')).toEqual(sorted);
  }
  expect(await process('sample\tm1\tm2\nchr\t3\t3\nBP\tA\tB\nZ01\tB\tA', '1'))
    .toEqual(['sample\tm1\tm2','chr\t3\t3','pos\t\t','BP\tA\tB','Z01\tB\tA']);
});

test('Builder samples, codes and annotations stay together when sorted in operations', async ({ page }) => {
  const project = makeThesisProject();
  project.rows[0].sample = 'S02';
  project.rows[1].sample = 'S01';
  await page.goto('/');
  await page.getByRole('button', { name: 'Builder', exact: true }).click();
  await page.getByLabel('Project(.json) 読み込み', { exact: true }).setInputFiles({
    name: 'synthetic.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.locator('.ggt-canvas-card svg').last()).toContainText('S02');
  const direct = await downloadTable(page, 'TSV 保存');
  await page.getByRole('button', { name: '操作', exact: true }).click();
  await page.getByRole('button', { name: 'Builder を取り込む' }).click();
  expect(await downloadTable(page)).toEqual(direct);
  await page.getByLabel('行の並び').selectOption('id');
  const sorted = await downloadTable(page);
  expect(sorted.slice(3, 5)).toEqual([direct[4], direct[3]]);
  await expect(page.locator('.ggt-canvas-card svg').last()).toContainText('S01');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: '図設定JSONを保存', exact: true }).click();
  const { config } = JSON.parse((await readDownload(await downloading)).toString('utf8'));
  expect(config.tracks.slice(0, 2).map(t => [t.leftText.text, t.rightText.text]))
    .toEqual([1, 0].map(i => [project.rows[i].sample, project.rows[i].annotations.join(' | ')]));
});

test('similarity sorting labels unscored rows and exports them after complete mismatches', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'TSV', exact: true }).click();
  await page.locator('textarea.seq-textarea').fill([
    'sample\tm1\tm2', 'ref\tA\tB', 'missing\t-\t-', 'different\tB\tA', 'same\tA\t-',
  ].join('\n'));
  await page.getByRole('button', { name: 'TSV から生成', exact: true }).click();
  await page.getByRole('button', { name: '操作', exact: true }).click();
  await page.getByLabel('行の並び').selectOption('similarity');
  await page.getByText('比較不能（末尾の1個体）', { exact: true }).click();
  await expect(page.locator('details[open]').filter({ hasText: '比較不能' })).toContainText('missing');
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'TSV（処理済）保存' }).click();
  const tsv = (await readDownload(await downloading)).toString('utf8');
  expect(tsv.trimEnd().split(/\r?\n/).slice(-4)).toEqual([
    'ref\tA\tB', 'same\tA\t-', 'different\tB\tA', 'missing\t-\t-',
  ]);
});

test('a chromosome crop preserves positions and never exports an empty range as all markers', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'TSV', exact: true }).click();
  await page.locator('textarea.seq-textarea').fill([
    'sample\tm1\tm2\tm3\tm4', 'chr\t1A\t1B\t1A\t1A', 'pos\t1\t2\t3\t', 'S\tA\tB\tH\tB',
  ].join('\n'));
  await page.getByRole('button', { name: 'TSV から生成', exact: true }).click();
  await page.getByRole('button', { name: '操作', exact: true }).click();
  await page.getByLabel('chr/pos で並べ替え').check();
  await page.getByLabel('領域指定を使う').check();
  await page.getByLabel('指定領域だけ表示').check();
  await page.getByRole('combobox', { name: 'chr', exact: true }).selectOption('1A');
  await page.getByLabel('start pos').fill('0');
  await page.getByLabel('end pos').fill('0');
  const save = page.getByRole('button', { name: 'TSV（処理済）保存' });
  await expect(save).toBeDisabled();
  await page.getByRole('button', { name: 'chr 全域にする' }).click();
  const downloading = page.waitForEvent('download');
  await save.click();
  const tsv = (await readDownload(await downloading)).toString('utf8');
  expect(tsv.trim().split(/\r?\n/)).toEqual(['sample\tm1\tm3', 'chr\t1A\t1A', 'pos\t1\t3', 'S\tA\tH']);
});

test('production web app: TSV generation, exports, and Flapjack path work', async ({ page }) => {
  const runtimeErrors = collectRuntimeErrors(page);
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });

  await expect(page.getByRole('heading', { name: 'Genotype Canvas' })).toBeVisible();

  await page.getByRole('button', { name: 'TSV', exact: true }).click();
  await page.getByRole('button', { name: '例を入れる', exact: true }).click();
  const tsv = page.locator('textarea.seq-textarea');
  await expect(tsv).toHaveValue(/row_04/);
  await page.getByRole('button', { name: 'TSV から生成', exact: true }).click();
  await expect(page.getByText(/3 markers • 4 rows/)).toBeVisible();
  await expect(page.locator('svg').first()).toBeVisible();

  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByLabel('形式').selectOption('svg');
  const svgDownloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  const svgDownload = await svgDownloadPromise;
  expect(svgDownload.suggestedFilename()).toMatch(/\.svg$/i);
  const svgBytes = await readDownload(svgDownload);
  const svgText = svgBytes.toString('utf8');
  expect(svgText).toContain('<svg');
  expect(svgText).toContain('xmlns="http://www.w3.org/2000/svg"');

  await page.getByLabel('形式').selectOption('jpeg');
  const jpegDownloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  const jpegDownload = await jpegDownloadPromise;
  expect(jpegDownload.suggestedFilename()).toMatch(/\.jpg$/i);
  const jpegBytes = await readDownload(jpegDownload);
  expect(jpegBytes.length).toBeGreaterThan(5_000);
  expect(jpegBytes[0]).toBe(0xff);
  expect(jpegBytes[1]).toBe(0xd8);

  await page.getByRole('button', { name: 'Quick', exact: true }).click();
  await page.getByRole('button', { name: 'Flapjack 例 → 生成', exact: true }).click();
  await expect(page.getByText(/3 markers • 4 rows/)).toBeVisible();
  await expect(page.locator('svg').first()).toBeVisible();

  assertNoRuntimeErrors(runtimeErrors);
});

test('portable single-file build opens directly from file:// and generates a figure', async ({ browser }) => {
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();
  const runtimeErrors = collectRuntimeErrors(page);
  const portablePath = path.resolve('dist', 'MatrixBlockCanvas-portable.html');
  expect(fs.existsSync(portablePath)).toBe(true);

  await page.goto(pathToFileURL(portablePath).href, { waitUntil: 'load' });
  const heading = page.getByRole('heading', { name: 'Genotype Canvas' });
  await expect(heading).toBeVisible();
  await page.getByRole('button', { name: 'Quick', exact: true }).click();
  await page.getByRole('button', { name: 'TSV 例 → 生成', exact: true }).click();
  await expect(page.getByText(/3 markers • 4 rows/)).toBeVisible();
  await expect(page.locator('svg').first()).toBeVisible();

  assertNoRuntimeErrors(runtimeErrors);
  await context.close();
});
