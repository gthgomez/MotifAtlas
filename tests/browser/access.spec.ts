import { test, expect, type Page, type TestInfo } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { writeFile } from 'node:fs/promises';

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' });
async function checkPage(page: Page, info: TestInfo, label: string) {
  await page.evaluate(() => document.fonts.ready);
  const scan = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const relevant = (items: typeof scan.violations) =>
    items.map((v) => ({
      id: v.id,
      description: v.help,
      url: v.helpUrl,
      nodes: v.nodes.map((n) => ({ target: n.target, detail: n.failureSummary })),
    }));
  await writeFile(
    info.outputPath(label + '-access.json'),
    JSON.stringify(
      {
        name: label,
        engine: scan.testEngine,
        passed: scan.passes.map((p) => p.id),
        violations: relevant(scan.violations),
        needsManualReview: relevant(scan.incomplete),
      },
      null,
      2
    )
  );
  expect
    .soft(
      scan.violations.map((v) => [v.id, v.nodes.length, v.nodes[0]?.target]),
      label
    )
    .toEqual([]);
}

async function reflow(
  page: Page,
  info: TestInfo,
  label: string,
  widths = [320, 390, 768, 960, 1100, 1280, 1440, 1920]
) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: width <= 390 ? 810 : 940 });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
    const problems = await page.evaluate(() => {
      const matches = [
        ...document.querySelectorAll<HTMLElement>(
          'main,header,.panel,button,select,input,textarea,.row,.stack,dialog[open],.asset,.grid'
        ),
      ];
      const result = matches
        .filter((el) => {
          if (!el.offsetWidth || el.closest('.roll-wrap,.preset-list,.project-list,.atlas-map')) return false;
          const rect = el.getBoundingClientRect();
          if (rect.width < 1 || rect.height < 1) return false;
          return (
            rect.left < -1 ||
            rect.right > innerWidth + 1 ||
            (!el.matches('select,input,textarea') &&
              el.scrollWidth > el.clientWidth + 2 &&
              getComputedStyle(el).overflowX === 'visible')
          );
        })
        .map((el) => [el.className || el.tagName, el.getAttribute('aria-label'), el.offsetWidth, el.scrollWidth]);
      return {
        overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth),
        issues: result.slice(0, 10),
      };
    });
    expect.soft(problems, label + ' at ' + width).toEqual({ overflow: 0, issues: [] });
    if ([390, 768, 1440].includes(width)) {
      await page.screenshot({
        path: info.outputPath(label + '-' + width + '.png'),
        animations: 'disabled',
        fullPage: true,
      });
    }
  }
  await page.setViewportSize({ width: 1440, height: 960 });
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(button(page, 'Music')).toBeVisible({ timeout: 40000 });
});

test('keyboard opens and dismisses the project picker and reaches the notes and transport', async ({
  page,
}, info) => {
  const picker = button(page, /Game projects/);
  await picker.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(button(page, 'Close projects')).toBeFocused();
  await checkPage(page, info, 'picker');
  await reflow(page, info, 'projects', [320, 390, 768, 1440]);
  for (let n = 0; n < 15; n++) {
    await page.keyboard.press('Tab');
    const onPage = await page.evaluate(
      () => document.activeElement === document.body || !!document.activeElement?.closest('dialog')
    );
    expect(onPage).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect.soft(picker).toBeFocused({ timeout: 1000 });
  await button(page, 'Play').focus();
  await page.keyboard.press('Space');
  await expect(button(page, 'Pause')).toBeVisible();
  await page.keyboard.press('Space');
  await expect(button(page, 'Play')).toBeVisible();
  await button(page, 'Edit Lead notes').focus();
  await page.keyboard.press('Enter');
  await expect(button(page, 'Apply note')).toBeVisible();
  await expect(page.getByRole('form', { name: /Lead/ })).toBeFocused();
  await button(page, 'Next note').focus();
  await page.keyboard.press('Enter');
  await expect(button(page, 'Previous note')).toBeEnabled();
  await button(page, 'Close note editor').focus();
  await page.keyboard.press('Enter');
  await expect(button(page, 'Apply note')).toHaveCount(0);
  await expect(button(page, 'Edit Lead notes')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(button(page, 'Edit Lead notes')).toBeFocused();
});

test('music takes, note editing and effect layers reflow and retain accessible labels', async ({ page }, info) => {
  await page.getByLabel('Starting point').selectOption('battle');
  await page.getByText('Structure options', { exact: true }).click();
  await page.getByLabel('Drum fills').selectOption('turn');
  await button(page, 'Generate music').click();
  await button(page, 'Create Variation').click();
  await page.getByText('Structure options', { exact: true }).click();
  await expect(page.getByLabel('Drum fills')).toHaveValue('turn');
  await button(page, 'Edit Lead notes').click();
  const bars = page.getByText('Choose edited bars', { exact: true });
  await bars.focus();
  await page.keyboard.press('Enter');
  await expect(button(page, 'Use selected bars')).toBeVisible();
  await checkPage(page, info, 'music');
  await reflow(page, info, 'music');
  await button(page, 'Sound FX').click();
  await button(page, 'Vary effect').click();
  await button(page, 'Vary effect').click();
  await expect(button(page, 'Preview effect')).toBeVisible();
  await checkPage(page, info, 'effect');
  await reflow(page, info, 'effect');
  await button(page, 'Dark theme').click();
  await page.waitForTimeout(250);
  await checkPage(page, info, 'effect-dark');
  await reflow(page, info, 'effect-dark', [390, 1440]);
  await button(page, 'Music').click();
  await checkPage(page, info, 'music-dark');
  await reflow(page, info, 'music-dark', [390, 1440]);
});

test('long names, a processed revision, library filters and playtest reflow', async ({ page }, info) => {
  await button(page, 'Sound FX').click();
  const name = 'Footsteps' + 'on-Stone'.repeat(10);
  await page.getByRole('textbox', { name: 'Asset name' }).fill(name);
  await button(page, 'Save to library').click();
  await expect(page.getByRole('status')).toContainText('version 1');
  await button(page, 'Vary effect').click();
  await button(page, /Switch to take/).click();
  await button(page, 'Save version').click();
  await expect(page.getByRole('status')).toContainText('version 2');
  await button(page, 'Library').click();
  await button(page, /^Footsteps/).click();
  await button(page, /Listen to Footsteps/).click();
  await expect(page.getByLabel('Seek preview')).toBeVisible();
  await page.getByLabel(/Tags · comma/).fill('forest, outdoors, surface');
  await button(page, 'Save details').click();
  await expect(page.getByRole('status')).toContainText('Details saved');
  await page.getByLabel('Select ' + name, { exact: true }).check();
  await expect(button(page, 'Back up selection')).toBeEnabled();
  await checkPage(page, info, 'library');
  await reflow(page, info, 'library');
  await button(page, 'Open').click();
  await expect(button(page, 'Preview audio')).toBeVisible();
  await checkPage(page, info, 'editor');
  await reflow(page, info, 'editor');
  await button(page, 'Playtest').click();
  await checkPage(page, info, 'live');
  await reflow(page, info, 'live');
  await button(page, 'Game with stems').click();
  await checkPage(page, info, 'playtest');
  await reflow(page, info, 'playtest');
});
