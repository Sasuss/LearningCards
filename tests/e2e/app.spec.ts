import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FIXTURES = fileURLToPath(new URL('./.generated', import.meta.url));
const CHAPTER_1 = ['gold', 'silver', 'žlutá', 'good morning'];

async function importZip(page: Page, file: string) {
  await page.goto('/#/import');
  await page.locator('input[type=file][accept*="zip"]').setInputFiles(join(FIXTURES, file));
  await expect(page.getByRole('heading', { name: 'Check before importing' })).toBeVisible();
}

async function cardTitles(page: Page) {
  return page.locator('main li input.field').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
}

test.beforeEach(async ({ page }) => {
  // Each test starts with an empty database and English UI.
  await page.goto('/');
  await page.evaluate(async () => {
    localStorage.setItem('lc-lang', 'en');
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase('learning-cards');
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
  });
  await page.reload();
});

test('import a zip of chapters, study one chapter, review, back up and restore', async ({ page }) => {
  await expect(page.getByRole('heading', { name: 'Start with your videos' })).toBeVisible();

  // --- Import: one deck per subfolder, titles from file names -------------------
  await importZip(page, 'signs.zip');
  await expect(page.getByLabel('Deck name').nth(0)).toHaveValue('Lekce 1');
  await expect(page.getByLabel('Deck name').nth(1)).toHaveValue('Lekce 2');
  await expect(page.getByLabel('Group').nth(0)).toHaveValue('Znaky');
  expect(await cardTitles(page)).toEqual(['gold', 'good morning', 'silver', 'žlutá', 'blue', 'kůň', 'red']);
  await page.getByRole('button', { name: 'Import 7 cards' }).click();
  await expect(page.getByText('7 cards added.')).toBeVisible();

  // --- Library ----------------------------------------------------------------------
  await page.getByRole('link', { name: 'Library' }).first().click();
  await expect(page.getByRole('heading', { name: 'Znaky' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Lekce 1\s*4 cards/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Lekce 2\s*3 cards/ })).toBeVisible();

  // --- Practice only chapter 1, shuffled ------------------------------------------
  await page.getByRole('link', { name: 'Study Lekce 1' }).click();
  await expect(page.getByRole('checkbox', { name: /Lekce 1/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: /Lekce 2/ })).not.toBeChecked();
  await page.getByText('Practice', { exact: true }).click();
  await page.getByText('Sign → word', { exact: true }).click();
  await page.getByRole('button', { name: 'Start' }).click();

  const seen: string[] = [];
  for (let i = 0; i < 4; i++) {
    await expect(page.getByText(`${i + 1} / 4`)).toBeVisible();
    // Sign → word: the video is the question, the title stays hidden until revealed.
    const video = page.locator('main video');
    await expect(video).toBeVisible();
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThanOrEqual(2);
    await expect(page.locator('main p.font-display')).toHaveCount(0);
    await page.keyboard.press('Space');
    const title = (await page.locator('main p.font-display').textContent())!.trim();
    expect(CHAPTER_1).toContain(title);
    seen.push(title);
    await page.getByRole('button', { name: 'Knew it' }).click();
  }
  expect(seen.sort()).toEqual([...CHAPTER_1].sort());
  await expect(page.getByRole('heading', { name: 'Session complete' })).toBeVisible();
  await expect(page.getByText('6 more cards to reach today')).toBeVisible();

  // --- Review (spaced repetition) both chapters ----------------------------------------
  await page.goto('/#/study/setup');
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await page.getByText('Review', { exact: true }).click();
  await page.getByText('Word → sign', { exact: true }).click();
  await expect(page.getByText('About 7 cards in this session.')).toBeVisible();
  await page.getByRole('button', { name: 'Start' }).click();
  for (let i = 0; i < 7; i++) {
    await expect(page.getByText(`${i + 1} / 7`)).toBeVisible();
    await page.getByRole('button', { name: 'Show answer' }).click();
    await expect(page.locator('main video')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Easy/ })).toContainText('day');
    await page.keyboard.press('4');
  }
  await expect(page.getByRole('heading', { name: 'Daily goal reached!' })).toBeVisible();

  // --- Data survives a reload; streak is 1 -----------------------------------------------
  await page.goto('/');
  await page.reload();
  await expect(page.getByText('Daily goal reached. See you tomorrow!')).toBeVisible();
  await expect(page.getByText('day streak')).toBeVisible();
  await expect(page.getByRole('link', { name: /Lekce 1\s*4 cards/ })).toBeVisible();

  // --- Stats --------------------------------------------------------------------------------
  await page.getByRole('link', { name: 'Stats' }).first().click();
  await expect(page.getByText('Cards studied')).toBeVisible();
  await expect(page.locator('section').filter({ hasText: 'Cards studied' }).getByText('11')).toBeVisible();

  // --- Backup, wipe, restore -----------------------------------------------------------
  await page.getByRole('link', { name: 'Settings' }).first().click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download backup' }).click();
  const download = await downloadPromise;
  const backupPath = join(FIXTURES, 'backup-test.zip');
  await download.saveAs(backupPath);

  await page.getByRole('button', { name: 'Delete all data' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete all data' }).click();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Start with your videos' })).toBeVisible();

  await page.goto('/#/settings');
  await page.locator('input[type=file][accept*="zip"]').setInputFiles(backupPath);
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(page.getByText('Restored 2 deck(s) with 7 cards.')).toBeVisible();
  await page.goto('/');
  await expect(page.getByRole('link', { name: /Lekce 1\s*4 cards/ })).toBeVisible();
  await expect(page.getByText('Daily goal reached. See you tomorrow!')).toBeVisible();

  // Restored videos play.
  await page.getByRole('link', { name: /^Lekce 2/ }).click();
  await page.getByRole('button', { name: /kůň/ }).click();
  const restoredVideo = page.getByRole('dialog').locator('video');
  await expect.poll(() => restoredVideo.evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThanOrEqual(2);
  await page.keyboard.press('Escape');

  // --- Czech ---------------------------------------------------------------------------------
  await page.goto('/#/settings');
  await page.getByText('Čeština').click();
  await expect(page.getByRole('heading', { name: 'Nastavení' })).toBeVisible();
  await page.getByRole('link', { name: 'Knihovna' }).first().click();
  await expect(page.getByText('Denní cíl splněn. Zítra zase!')).toBeVisible();
  await expect(page.getByRole('link', { name: /Lekce 1\s*4 karty/ })).toBeVisible();
});

test('decodes Czech file names from a Windows (CP852) zip', async ({ page }) => {
  await importZip(page, 'cp852.zip');
  expect(await cardTitles(page)).toEqual(['gold', 'good morning', 'silver', 'žlutá']);
  await expect(page.getByLabel('Deck name')).toHaveValue('cp852');
});

test('imports a folder and merges into an existing deck', async ({ page }) => {
  await page.goto('/#/import');
  await page.locator('input[webkitdirectory]').setInputFiles(join(FIXTURES, 'videos', 'Lekce 1'));
  await expect(page.getByLabel('Deck name')).toHaveValue('Lekce 1');
  await page.getByRole('button', { name: 'Import 4 cards' }).click();
  await expect(page.getByText('4 cards added.')).toBeVisible();

  // Same folder again, merged: existing cards are matched by name.
  await page.getByRole('button', { name: 'Import more' }).click();
  await page.locator('input[webkitdirectory]').setInputFiles(join(FIXTURES, 'videos', 'Lekce 1'));
  await page.getByText('An existing deck', { exact: true }).click();
  await page.getByText('Skip it', { exact: true }).click();
  await page.getByRole('button', { name: 'Import 4 cards' }).click();
  await expect(page.getByText('4 existing cards skipped.')).toBeVisible();
  await page.goto('/');
  await expect(page.getByRole('link', { name: /Lekce 1\s*4 cards/ })).toBeVisible();
});

test('works at phone width without horizontal scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await importZip(page, 'signs.zip');
  await page.getByRole('button', { name: 'Import 7 cards' }).click();
  await expect(page.getByText('7 cards added.')).toBeVisible();
  for (const path of ['/', '/#/study/setup', '/#/stats', '/#/settings']) {
    await page.goto(path);
    await page.waitForTimeout(300);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
  await page.goto('/#/study/setup');
  await page.getByRole('button', { name: 'Start' }).click();
  await page.getByRole('button', { name: 'Show answer' }).click();
  await expect(page.locator('main video')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});
