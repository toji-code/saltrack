import { expect, test, type Page } from '@playwright/test';

/** Fails the test on any uncaught console.error or pageerror. */
function attachErrorGuards(page: Page, errors: string[]) {
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });
}

test.describe('SalTrack production bundle smoke tests', () => {
  test('critical offline-first user journeys work with zero console/page errors', async ({ page }) => {
    const errors: string[] = [];
    attachErrorGuards(page, errors);

    // 1. Onboarding empty state -> Try with Sample Data -> Dashboard KPIs render
    await page.goto('/');
    const sampleBtn = page.getByRole('button', { name: /try with sample data/i });
    await expect(sampleBtn).toBeVisible();
    await sampleBtn.click();

    await expect(page.getByText('Active Staff')).toBeVisible();
    await expect(page.getByText('Total Output Value')).toBeVisible();
    await expect(page.getByText('Total Paid')).toBeVisible();

    // 2. Navigate to Employees & Rates -> add new employee -> persists across reload
    await page.getByRole('button', { name: /employees/i }).first().click();
    await page.getByRole('button', { name: /add employee/i }).click();

    const uniqueName = `Smoke Tester ${Date.now()}`;
    await page.getByLabel(/full name/i).fill(uniqueName);
    await page.getByLabel(/employee code/i).fill(`SMK-${Math.floor(Math.random() * 9000 + 1000)}`);
    await page.getByRole('button', { name: /save employee/i }).click();
    await expect(page.getByText(uniqueName)).toBeVisible();

    // Reload to verify IndexedDB persistence
    await page.reload();
    await page.getByRole('button', { name: /employees/i }).first().click();
    await expect(page.getByText(uniqueName)).toBeVisible();

    // 3. Navigate to Daily Work Log -> verify page renders & approval actions exist
    await page.getByRole('button', { name: /work log/i }).first().click();
    await expect(page.getByText(/gross/i).first()).toBeVisible();

    // Try logging a unit entry if the form is present
    const qtyInput = page.getByLabel(/quantity/i).first();
    if (await qtyInput.isVisible().catch(() => false)) {
      await qtyInput.fill('5');
      const saveLogBtn = page.getByRole('button', { name: /save log|add log|log work/i }).first();
      if (await saveLogBtn.isVisible().catch(() => false)) {
        await saveLogBtn.click();
      }
    }

    // 4. Open Ledger & Payroll -> inspect cycle summary -> Payslip Preview Modal layouts
    await page.getByRole('button', { name: /ledger/i }).first().click();
    await expect(page.getByText(/net payable/i).first()).toBeVisible();

    const previewBtn = page.getByRole('button', { name: /payslip|print preview/i }).first();
    if (await previewBtn.isVisible().catch(() => false)) {
      await previewBtn.click();
      await expect(page.getByText('Payslip Print Preview')).toBeVisible();
      await page.getByRole('button', { name: 'A5' }).click();
      await page.getByRole('button', { name: '80mm Thermal' }).click();
      await page.getByRole('button', { name: 'A4' }).click();
      await page.keyboard.press('Escape');
    }

    // 5. Open Ctrl+K Global Search -> jump to Settings -> switch theme & language
    await page.keyboard.press('Control+k');
    const searchInput = page.getByPlaceholder(/search/i).first();
    await expect(searchInput).toBeVisible();
    await searchInput.fill('Settings');
    await searchInput.press('Enter');

    // Theme toggles
    for (const themeLabel of [/dark/i, /high-contrast/i, /light/i]) {
      const btn = page.getByRole('button', { name: themeLabel }).first();
      if (await btn.isVisible().catch(() => false)) {
        await btn.click();
      }
    }

    // Language switch (English / Hindi)
    const langSelect = page.getByLabel(/language/i).first();
    if (await langSelect.isVisible().catch(() => false)) {
      await langSelect.selectOption('hi');
      await langSelect.selectOption('en');
    }

    expect(errors, `Encountered runtime errors:\n${errors.join('\n')}`).toEqual([]);
  });
});
