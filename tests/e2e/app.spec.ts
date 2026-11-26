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
    // Sign → word: the video is on the front, the word only on the back of the card.
    const video = page.locator('.flip-face[aria-hidden="false"] video');
    await expect(video).toBeVisible();
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThanOrEqual(2);
    await expect(page.locator('.flip-face[aria-hidden="false"] [data-testid="card-word"]')).toHaveCount(0);
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: 'Card – click to flip' })).toHaveAttribute('aria-pressed', 'true');
    const title = (await page.locator('.flip-face[aria-hidden="false"] [data-testid="card-word"]').textContent())!.trim();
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
  await expect(page.getByText('Restored: 2 decks, 7 cards.')).toBeVisible();
  await page.goto('/');
  await expect(page.getByRole('link', { name: /Lekce 1\s*4 cards/ })).toBeVisible();
  await expect(page.getByText('Daily goal reached. See you tomorrow!')).toBeVisible();

  // Restored videos play.
  await page.getByRole('link', { name: /^Lekce 2/ }).click();
  await page.getByRole('button', { name: 'Edit kůň' }).click();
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

test('imports a OneDrive download zip without using its generic name', async ({ page }) => {
  await page.goto('/#/import');
  const onedrive = page.getByRole('region', { name: 'From OneDrive' });
  await expect(onedrive.getByRole('link', { name: 'Open OneDrive' })).toHaveAttribute('href', 'https://onedrive.live.com/');
  // The panel's buttons open the same pickers as the drop zone.
  const [folderChooser] = await Promise.all([page.waitForEvent('filechooser'), onedrive.getByRole('button', { name: 'Choose folder' }).click()]);
  expect(await folderChooser.element().getAttribute('webkitdirectory')).not.toBeNull();
  const [zipChooser] = await Promise.all([page.waitForEvent('filechooser'), onedrive.getByRole('button', { name: 'Choose zip' }).click()]);
  await zipChooser.setFiles(join(FIXTURES, 'OneDrive_1_11-26-2026.zip'));

  await expect(page.getByRole('heading', { name: 'Check before importing' })).toBeVisible();
  await expect(page.getByLabel('Deck name').nth(0)).toHaveValue('Lekce 1');
  await expect(page.getByLabel('Deck name').nth(1)).toHaveValue('Lekce 2');
  await expect(page.getByLabel('Group').nth(0)).toHaveValue('');
  await page.getByRole('button', { name: 'Import 7 cards' }).click();
  await expect(page.getByText('7 cards added.')).toBeVisible();
  await page.goto('/');
  await expect(page.getByText(/OneDrive_1/)).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Lekce 2\s*3 cards/ })).toBeVisible();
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

test('flip cards by clicking, skip without grading, and track often-missed cards', async ({ page }) => {
  await importZip(page, 'signs.zip');
  await page.getByRole('button', { name: 'Import 7 cards' }).click();
  await expect(page.getByText('7 cards added.')).toBeVisible();

  // Practice chapter 1 in deck order: gold, good morning, silver, žlutá.
  await page.goto('/');
  await page.getByRole('link', { name: 'Study Lekce 1' }).click();
  await page.getByText('Practice', { exact: true }).click();
  await page.getByText('Word → sign', { exact: true }).click();
  await page.getByText('Shuffle', { exact: true }).click();
  await expect(page.getByRole('switch', { name: /Shuffle/ })).not.toBeChecked();
  await page.getByRole('button', { name: 'Start' }).click();

  // The card flips on click, and back again.
  const card = page.getByRole('button', { name: 'Card – click to flip' });
  await expect(card).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.flip-face[aria-hidden="false"] [data-testid="card-word"]')).toHaveText('gold');
  await card.click();
  await expect(card).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.flip-face[aria-hidden="false"] video')).toBeVisible();
  await card.click();
  await expect(card).toHaveAttribute('aria-pressed', 'false');

  // Skip: next card, nothing recorded.
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(page.getByText('2 / 4')).toBeVisible();
  await expect(page.locator('.flip-face[aria-hidden="false"] [data-testid="card-word"]')).toHaveText('good morning');

  // Miss the other three twice (they come back at the end of the round), then know them.
  for (let i = 0; i < 9; i++) {
    await page.keyboard.press('Space');
    await expect(card).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press(i < 6 ? '1' : '2');
    if (i < 8) await expect(card).toHaveAttribute('aria-pressed', 'false');
  }
  await expect(page.getByRole('heading', { name: 'Session complete' })).toBeVisible();
  await expect(page.getByText('1 card skipped without grading.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Practice 3 missed cards' })).toBeVisible();

  // The library offers to practice them …
  await page.goto('/');
  await page.getByRole('button', { name: '3 cards you often miss – practice them' }).click();
  await expect(page.getByText('1 / 3')).toBeVisible();
  await page.keyboard.press('Escape');

  // … the deck marks and filters them …
  await page.getByRole('link', { name: /^Lekce 1/ }).click();
  await expect(page.getByText('Often missed', { exact: true })).toHaveCount(3);
  await page.getByText('Often missed (3)').click();
  await expect(page.getByRole('button', { name: /click to flip$/ })).toHaveCount(3);
  // Deck tiles flip too.
  const tile = page.getByRole('button', { name: 'silver – click to flip' });
  await tile.click();
  await expect(tile).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.flip-face[aria-hidden="false"] video')).toBeVisible();

  // … and Stats lists them, worst first.
  await page.getByRole('link', { name: 'Stats' }).first().click();
  const section = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Often missed' }) });
  await expect(section.locator('li')).toHaveCount(3);
  await expect(section.getByText('missed 2 of last 3')).toHaveCount(3);
  await expect(section.getByText('gold')).toHaveCount(0);
});
