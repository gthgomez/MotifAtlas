import { test, expect } from '@playwright/test';

test('generate with an arc and review the arrangement', async ({ page }) => {
  await page.goto('/');
  const arc = page.getByRole('combobox', { name: 'Musical arc', exact: true });
  await expect(arc).toHaveValue('');
  await arc.selectOption('surge');
  await page.getByRole('button', { name: 'Generate music' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Generated' })).toBeVisible();
  await expect(arc).toHaveValue('surge');
  await page.getByText('Score review', { exact: false }).first().click();
  await expect(page.getByText(/Section activity includes/)).toBeVisible();
  await expect(page.getByText(/bar 1 · .* parts/).first()).toBeVisible();
});
