/**
 * Client-side Export Utilities (docs/SCOPE.md Pass 10)
 * - Zero paid APIs: HTML/PDF print layouts (A4, A5, 80mm thermal), URL-encoded wa.me links, CSV.
 */

export type PayslipLayout = 'a4' | 'a5' | 'thermal-80mm';

export interface WhatsAppTemplateVars {
  name: string;
  cycle: string;
  gross: string;
  advances: string;
  net_due: string;
  balance: string;
}

export const DEFAULT_WHATSAPP_TEMPLATE =
  'Hello {name}, your SalTrack payslip summary for {cycle}: Gross {gross}, Advances/Deductions {advances}, Net Payable {net_due}, Carry-Forward Balance {balance}.';

export function renderWhatsAppMessage(template: string, vars: WhatsAppTemplateVars): string {
  return template
    .replaceAll('{name}', vars.name)
    .replaceAll('{cycle}', vars.cycle)
    .replaceAll('{gross}', vars.gross)
    .replaceAll('{advances}', vars.advances)
    .replaceAll('{net_due}', vars.net_due)
    .replaceAll('{balance}', vars.balance);
}

/** Builds a URL-encoded `wa.me` deep link (zero WhatsApp Business API cost). */
export function buildWhatsAppUrl(
  phone: string | null | undefined,
  template: string,
  vars: WhatsAppTemplateVars,
): string {
  const digits = (phone ?? '').replace(/[^\d]/g, '');
  const text = encodeURIComponent(renderWhatsAppMessage(template, vars));
  return digits ? `https://wa.me/${digits}?text=${text}` : `https://wa.me/?text=${text}`;
}

export function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface PrintablePayslipData {
  companyName: string;
  employeeCode: string;
  employeeName: string;
  roleName: string;
  cycleLabel: string;
  fiscalYearLabel: string;
  generatedAt: string;
  lines: readonly { label: string; amount: string; kind?: 'earning' | 'deduction' | 'summary' }[];
  netPayable: string;
  carryForward: string;
  paidBreakdown?: readonly { method: string; amount: string; reference?: string | null }[];
}

/** Generates a self-contained print/PDF-ready HTML document for A4, A5, or 80mm thermal receipt. */
export function buildPayslipPrintHtml(
  data: PrintablePayslipData,
  layout: PayslipLayout = 'a4',
): string {
  const pageCss =
    layout === 'thermal-80mm'
      ? '@page { size: 80mm auto; margin: 4mm; } body { width: 72mm; font-size: 11px; }'
      : layout === 'a5'
        ? '@page { size: A5 portrait; margin: 10mm; } body { max-width: 128mm; font-size: 12px; }'
        : '@page { size: A4 portrait; margin: 14mm; } body { max-width: 182mm; font-size: 13px; }';

  const rowsHtml = data.lines
    .map(
      (line) => `
      <tr class="${line.kind === 'summary' ? 'summary-row' : ''}">
        <td>${escapeHtml(line.label)}</td>
        <td class="num">${escapeHtml(line.amount)}</td>
      </tr>`,
    )
    .join('');

  const splitsHtml =
    data.paidBreakdown && data.paidBreakdown.length > 0
      ? `<h3>Settlement Splits</h3>
         <table>
           ${data.paidBreakdown
             .map(
               (s) =>
                 `<tr><td>${escapeHtml(s.method.toUpperCase())}${s.reference ? ` (${escapeHtml(s.reference)})` : ''}</td><td class="num">${escapeHtml(s.amount)}</td></tr>`,
             )
             .join('')}
         </table>`
      : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Payslip - ${escapeHtml(data.employeeName)} (${escapeHtml(data.cycleLabel)})</title>
  <style>
    ${pageCss}
    body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 0 auto; }
    .header { border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 12px; }
    .header h1 { margin: 0; font-size: 1.25em; }
    .meta { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px; margin-bottom: 12px; font-size: 0.92em; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
    td, th { padding: 5px 4px; border-bottom: 1px solid #cbd5e1; text-align: left; }
    .num { text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; }
    .summary-row td { font-weight: 700; border-top: 1px solid #0f172a; }
    .net-box { border: 2px solid #0f172a; padding: 8px; display: flex; justify-content: space-between; font-weight: 800; font-size: 1.1em; }
    .footer { margin-top: 12px; font-size: 0.8em; color: #475569; text-align: center; }
    @media print { .no-print { display: none; } }
  </style>
</head>
<body>
  <div class="header">
    <h1>${escapeHtml(data.companyName)}</h1>
    <div>SalTrack Payslip · ${escapeHtml(data.fiscalYearLabel)} · ${escapeHtml(data.cycleLabel)}</div>
  </div>
  <div class="meta">
    <div><strong>${escapeHtml(data.employeeName)}</strong> (${escapeHtml(data.employeeCode)})</div>
    <div>Role: ${escapeHtml(data.roleName)}</div>
    <div>Generated: ${escapeHtml(data.generatedAt)}</div>
  </div>
  <table>
    <thead><tr><th>Component</th><th class="num">Amount</th></tr></thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <div class="net-box">
    <span>Net Payable</span>
    <span>${escapeHtml(data.netPayable)}</span>
  </div>
  <p style="font-size:0.9em;margin-top:8px;">Carry-Forward Balance: <strong>${escapeHtml(data.carryForward)}</strong></p>
  ${splitsHtml}
  <div class="footer">Generated by SalTrack (by Saltrix) · Business recordkeeping tool, not statutory tax filing software.</div>
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`;
}

export function openPrintPayslip(data: PrintablePayslipData, layout: PayslipLayout = 'a4'): void {
  const html = buildPayslipPrintHtml(data, layout);
  const win = window.open('', '_blank', 'width=900,height=700');
  if (!win) {
    return;
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
}

export function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  if (raw.includes('"') || raw.includes(',') || raw.includes('\n') || raw.includes('\r')) {
    return `"${raw.replaceAll('"', '""')}"`;
  }
  return raw;
}

export function toCsv(headers: readonly string[], rows: readonly (readonly (string | number | null | undefined)[])[]): string {
  const headerLine = headers.map((h) => escapeCsvCell(h)).join(',');
  const dataLines = rows.map((row) => row.map((cell) => escapeCsvCell(cell)).join(','));
  return [headerLine, ...dataLines].join('\r\n');
}

export function downloadTextFile(filename: string, content: string, mimeType = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// --- Factory / Workshop / Contractor Register Formatters ---

export type MusterStatus = 'P' | '½' | 'A' | 'OT';

export interface MusterRollEmployeeRow {
  employeeCode: string;
  employeeName: string;
  department: string;
  days: Record<string, MusterStatus>; // ISO YYYY-MM-DD -> status
}

/**
 * Generates an Excel-compatible Muster Roll CSV (Employee × Day matrix: P, ½, A, OT)
 * with summary totals and optional non-tax-filing disclaimer.
 */
export function buildMusterRollCsv(params: {
  dates: readonly string[];
  employees: readonly MusterRollEmployeeRow[];
  includeDisclaimer?: boolean;
}): string {
  const headers = ['Code', 'Employee', 'Department', ...params.dates, 'Present', 'Half', 'Absent', 'OT'];
  const rows = params.employees.map((emp) => {
    let pCount = 0;
    let halfCount = 0;
    let aCount = 0;
    let otCount = 0;
    const dayCells = params.dates.map((d) => {
      const status: MusterStatus = emp.days[d] ?? 'A';
      if (status === 'P') pCount += 1;
      else if (status === '½') halfCount += 1;
      else if (status === 'OT') otCount += 1;
      else aCount += 1;
      return status;
    });
    return [emp.employeeCode, emp.employeeName, emp.department, ...dayCells, pCount, halfCount, aCount, otCount];
  });

  const csv = toCsv(headers, rows);
  if (params.includeDisclaimer) {
    return `${csv}\r\n${escapeCsvCell('Disclaimer: Generated by SalTrack for business recordkeeping only — not certified statutory/tax filing software.')}`;
  }
  return csv;
}

export interface WageRegisterRow {
  employeeCode: string;
  employeeName: string;
  department: string;
  workMode: string;
  grossFormatted: string;
  otFormatted: string;
  bonusFormatted: string;
  advancesFormatted: string;
  loanEmiFormatted: string;
  netPayableFormatted: string;
  paidFormatted: string;
  closingBalanceFormatted: string;
}

/** Generates an Excel-compatible Wage Register CSV using pre-formatted exact minor-unit strings. */
export function buildWageRegisterCsv(params: {
  rows: readonly WageRegisterRow[];
  includeDisclaimer?: boolean;
}): string {
  const headers = [
    'Code',
    'Employee',
    'Department',
    'Work Mode',
    'Gross',
    'Overtime',
    'Bonus / Allowances',
    'Advances',
    'Loan EMI',
    'Net Payable',
    'Paid',
    'Closing Balance',
  ];
  const data = params.rows.map((r) => [
    r.employeeCode,
    r.employeeName,
    r.department,
    r.workMode,
    r.grossFormatted,
    r.otFormatted,
    r.bonusFormatted,
    r.advancesFormatted,
    r.loanEmiFormatted,
    r.netPayableFormatted,
    r.paidFormatted,
    r.closingBalanceFormatted,
  ]);

  const csv = toCsv(headers, data);
  if (params.includeDisclaimer) {
    return `${csv}\r\n${escapeCsvCell('Disclaimer: Generated by SalTrack for business recordkeeping only — not certified statutory/tax filing software.')}`;
  }
  return csv;
}

export interface AdvanceOutstandingRow {
  employeeCode: string;
  employeeName: string;
  department: string;
  advancesFormatted: string;
  loanEmisFormatted: string;
  recoveredFormatted: string;
  outstandingFormatted: string;
}

/** Generates an Advance / Loan Outstanding Report CSV using exact minor-unit strings. */
export function buildAdvanceOutstandingCsv(params: {
  rows: readonly AdvanceOutstandingRow[];
  includeDisclaimer?: boolean;
}): string {
  const headers = [
    'Code',
    'Employee',
    'Department',
    'Advances Issued',
    'Loan EMIs',
    'Recovered / Settled',
    'Outstanding Balance',
  ];
  const data = params.rows.map((r) => [
    r.employeeCode,
    r.employeeName,
    r.department,
    r.advancesFormatted,
    r.loanEmisFormatted,
    r.recoveredFormatted,
    r.outstandingFormatted,
  ]);

  const csv = toCsv(headers, data);
  if (params.includeDisclaimer) {
    return `${csv}\r\n${escapeCsvCell('Disclaimer: Generated by SalTrack for business recordkeeping only — not certified statutory/tax filing software.')}`;
  }
  return csv;
}
