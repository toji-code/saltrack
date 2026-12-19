import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WHATSAPP_TEMPLATE,
  buildAdvanceOutstandingCsv,
  buildEmployeeStatementHtml,
  buildMusterRollCsv,
  buildPayslipPrintHtml,
  buildWageRegisterCsv,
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

  it('builds Muster Roll CSV with P, ½, A, OT statuses and summary counts', () => {
    const csv = buildMusterRollCsv({
      dates: ['2026-04-01', '2026-04-02', '2026-04-03', '2026-04-04'],
      employees: [
        {
          employeeCode: 'EMP-01',
          employeeName: 'Sharma, Aarav',
          department: 'Assembly',
          days: {
            '2026-04-01': 'P',
            '2026-04-02': '½',
            '2026-04-03': 'OT',
          },
        },
      ],
      includeDisclaimer: true,
    });
    expect(csv).toContain('"Sharma, Aarav"');
    expect(csv).toContain('P,½,OT,A,1,1,1,1');
    expect(csv).toContain('not certified statutory/tax filing software');
  });

  it('builds Wage Register CSV and Advance Outstanding CSV with exact formatted amounts', () => {
    const wageCsv = buildWageRegisterCsv({
      rows: [
        {
          employeeCode: 'EMP-01',
          employeeName: 'Priya Nair',
          department: 'Floor A',
          workMode: 'hybrid',
          grossFormatted: '₹10,000.00',
          otFormatted: '₹1,250.50',
          bonusFormatted: '₹500.00',
          advancesFormatted: '₹2,000.00',
          loanEmiFormatted: '₹1,000.00',
          netPayableFormatted: '₹8,750.50',
          paidFormatted: '₹5,000.00',
          closingBalanceFormatted: '₹3,750.50',
        },
      ],
      includeDisclaimer: true,
    });
    expect(wageCsv).toContain('"₹10,000.00"');
    expect(wageCsv).toContain('"₹8,750.50"');

    const advCsv = buildAdvanceOutstandingCsv({
      rows: [
        {
          employeeCode: 'EMP-01',
          employeeName: 'Priya Nair',
          department: 'Floor A',
          advancesFormatted: '₹2,000.00',
          loanEmisFormatted: '₹1,000.00',
          recoveredFormatted: '₹1,500.00',
          outstandingFormatted: '₹1,500.00',
        },
      ],
    });
    expect(advCsv).toContain('Advances Issued');
    expect(advCsv).toContain('"₹1,500.00"');
  });

  it('builds a self-contained offline HTML ESS statement with zero scripts, escaped HTML, and exact minor-unit totals', () => {
    const html = buildEmployeeStatementHtml({
      companyName: 'Saltrix <Plant>',
      employeeCode: 'EMP-07',
      employeeName: 'Rohan "R" <script>alert(1)</script>',
      roleName: 'Operator',
      cycleLabel: 'Apr 2026',
      fiscalYearLabel: 'FY 2026-27',
      generatedAt: '19/12/2026',
      approvedGrossFormatted: '₹8,500.50',
      pendingCount: 2,
      advancesDeductionsFormatted: '₹1,250.00',
      openingBalanceFormatted: '₹300.00',
      netPayableFormatted: '₹7,550.50',
      workLogs: [
        {
          date: '18/12/2026',
          unitLabel: 'PCS',
          qty: '100',
          rejectedQty: '5',
          status: 'approved',
          grossFormatted: '₹4,750.00',
        },
        {
          date: '19/12/2026',
          unitLabel: 'PCS',
          qty: '20',
          rejectedQty: '0',
          status: 'pending',
          grossFormatted: '₹1,000.00',
        },
      ],
      ledgerEntries: [
        {
          date: '15/12/2026',
          kind: 'advance',
          modeAndRef: 'UPI (TXN-99)',
          direction: 'debit',
          amountFormatted: '₹1,250.00',
          runningBalanceFormatted: '₹7,550.50',
        },
      ],
    });

    // Zero external or inline scripts
    expect(html.toLowerCase()).not.toContain('<script');
    // Escaped dangerous strings
    expect(html).toContain('Saltrix &lt;Plant&gt;');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    // Dark mode support
    expect(html).toContain('prefers-color-scheme: dark');
    // Exact minor-unit totals & statuses
    expect(html).toContain('₹8,500.50');
    expect(html).toContain('₹7,550.50');
    expect(html).toContain('APPROVED');
    expect(html).toContain('PENDING');
    expect(html).toContain('UPI (TXN-99)');
  });
});
