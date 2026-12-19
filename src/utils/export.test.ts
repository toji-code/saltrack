import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WHATSAPP_TEMPLATE,
  buildPayslipPrintHtml,
  buildWhatsAppUrl,
  toCsv,
} from './export';

describe('Export utilities (WhatsApp wa.me, Print HTML, CSV)', () => {
  it('builds URL-encoded wa.me links with placeholder substitution', () => {
    const url = buildWhatsAppUrl('+91 98765-43210', DEFAULT_WHATSAPP_TEMPLATE, {
      name: 'Aarav & Co',
      cycle: 'Apr 2026',
      gross: '₹12,000.00',
      advances: '₹2,000.00',
      net_due: '₹10,000.00',
      balance: '₹0.00',
    });
    expect(url.startsWith('https://wa.me/919876543210?text=')).toBe(true);
    expect(url).toContain(encodeURIComponent('Aarav & Co'));
    expect(url).toContain(encodeURIComponent('₹10,000.00'));
  });

  it('generates safe escaped HTML for A4, A5, and 80mm thermal layouts', () => {
    const html = buildPayslipPrintHtml(
      {
        companyName: 'Saltrix <Demo>',
        employeeCode: 'EMP-01',
        employeeName: 'Priya Nair',
        roleName: 'Operator',
        cycleLabel: 'Apr 2026',
        fiscalYearLabel: 'FY 2026-27',
        generatedAt: '10/04/2026',
        lines: [{ label: 'Piece Earnings', amount: '₹5,000.00' }],
        netPayable: '₹5,000.00',
        carryForward: '₹0.00',
      },
      'thermal-80mm',
    );
    expect(html).toContain('size: 80mm auto');
    expect(html).toContain('Saltrix &lt;Demo&gt;');
    expect(html).not.toContain('Saltrix <Demo>');
  });

  it('escapes CSV cells with commas and quotes properly', () => {
    const csv = toCsv(['Code', 'Notes'], [['EMP-1', 'Cash, "advance"']]);
    expect(csv).toBe('Code,Notes\r\nEMP-1,"Cash, ""advance"""');
  });
});
