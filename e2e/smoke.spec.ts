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
  test('critical offline-first multi-page journeys work with zero console/page errors', async ({ page }) => {
    const errors: string[] = [];
    attachErrorGuards(page, errors);

    // 1. Onboarding empty state -> Try with Sample Data -> Dashboard KPIs render
    await page.goto('/');
    const sampleBtn = page.getByRole('button', { name: /try with sample data/i });
    await expect(sampleBtn).toBeVisible();
    await sampleBtn.click();

    await expect(page.getByTestId('page-dashboard')).toBeVisible();
    await expect(page.getByText('Active Staff')).toBeVisible();
    await expect(page.getByText('Total Output Value')).toBeVisible();

    // 2. Navigate to Employees -> add new employee -> persists across reload (with hash route)
    await page.getByRole('button', { name: /^employees$/i }).first().click();
    await expect(page).toHaveURL(/#\/employees/);
    await expect(page.getByTestId('page-employees')).toBeVisible();
    await page.getByRole('button', { name: /add employee/i }).click();

    const uniqueName = `Smoke Tester ${Date.now()}`;
    await page.getByLabel(/full name/i).fill(uniqueName);
    await page.getByLabel(/employee code/i).fill(`SMK-${Math.floor(Math.random() * 9000 + 1000)}`);
    await page.getByRole('button', { name: /save employee/i }).click();
    await expect(page.getByText(uniqueName)).toBeVisible();

    // Reload stays on #/employees and keeps IndexedDB data
    await page.reload();
    await expect(page).toHaveURL(/#\/employees/);
    await expect(page.getByText(uniqueName)).toBeVisible();

    // 3. Dedicated Rates & Units page
    await page.getByRole('button', { name: /rates & units/i }).first().click();
    await expect(page).toHaveURL(/#\/rates/);
    await expect(page.getByTestId('page-rates')).toBeVisible();
    await expect(page.getByText('Live Rate Precedence Tester')).toBeVisible();

    // 4. Dedicated Work Logs & Attendance pages
    await page.getByRole('button', { name: /work logs/i }).first().click();
    await expect(page).toHaveURL(/#\/work-log/);
    await expect(page.getByTestId('page-work-log')).toBeVisible();

    await page.getByRole('button', { name: /attendance & shifts/i }).first().click();
    await expect(page).toHaveURL(/#\/attendance/);
    await expect(page.getByTestId('page-attendance')).toBeVisible();

    // 5. Dedicated Payroll & Advances pages
    await page.getByRole('button', { name: /advances & loans/i }).first().click();
    await expect(page).toHaveURL(/#\/advances/);
    await expect(page.getByTestId('page-advances')).toBeVisible();
    await expect(page.getByText(/strict deduction priority order/i)).toBeVisible();

    await page.getByRole('button', { name: /payroll & cycles/i }).first().click();
    await expect(page).toHaveURL(/#\/payroll/);
    await expect(page.getByTestId('page-payroll')).toBeVisible();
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

    // 6. Open Ctrl+K Global Search -> jump to Settings -> verify personalization card
    await page.keyboard.press('Control+k');
    const searchInput = page.getByPlaceholder(/search/i).first();
    await expect(searchInput).toBeVisible();
    await searchInput.fill('Settings');
    await searchInput.press('Enter');
    await expect(page).toHaveURL(/#\/settings/);
    await expect(page.getByTestId('page-settings')).toBeVisible();
    await expect(page.getByText(/navigation & workspace personalization/i)).toBeVisible();

    // Theme toggles
    for (const themeLabel of [/dark/i, /high contrast/i, /light/i]) {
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
