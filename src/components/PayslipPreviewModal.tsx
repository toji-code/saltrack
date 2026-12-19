import { useState } from 'react';
import { MessageCircle, Printer, X } from 'lucide-react';
import {
  buildWhatsAppUrl,
  openPrintPayslip,
  renderWhatsAppMessage,
  type PayslipLayout,
  type PrintablePayslipData,
  type WhatsAppTemplateVars,
} from '../utils/export';

interface PayslipPreviewModalProps {
  open: boolean;
  onClose: () => void;
  data: PrintablePayslipData | null;
  phone: string | null;
  initialLayout: PayslipLayout;
  waTemplate: string;
  waVars: WhatsAppTemplateVars | null;
}

export function PayslipPreviewModal({
  open,
  onClose,
  data,
  phone,
  initialLayout,
  waTemplate,
  waVars,
}: PayslipPreviewModalProps) {
  const [layout, setLayout] = useState<PayslipLayout>(initialLayout);
  const [customTemplate, setCustomTemplate] = useState(waTemplate);

  if (!open || !data || !waVars) return null;

  const waPreviewText = renderWhatsAppMessage(customTemplate, waVars);
  const waUrl = buildWhatsAppUrl(phone, customTemplate, waVars);

  const previewWidthClass =
    layout === 'thermal-80mm'
      ? 'max-w-[300px] text-[11px]'
      : layout === 'a5'
        ? 'max-w-md text-xs'
        : 'max-w-2xl text-sm';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Payslip print preview"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border shadow-2xl"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3"
          style={{ borderColor: 'var(--border-color)' }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-bold">Payslip Print Preview</h2>
            <div
              className="inline-flex rounded-md border p-0.5 text-xs"
              style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}
            >
              {(
                [
                  ['a4', 'A4'],
                  ['a5', 'A5'],
                  ['thermal-80mm', '80mm Thermal'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setLayout(id)}
                  className="rounded px-2.5 py-1 font-semibold"
                  style={{
                    backgroundColor: layout === id ? 'var(--bg-surface)' : 'transparent',
                    color: layout === id ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openPrintPayslip(data, layout)}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
            >
              <Printer className="h-3.5 w-3.5" /> Print / Save PDF
            </button>
            <button type="button" onClick={onClose} aria-label="Close preview">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5" style={{ backgroundColor: 'var(--bg-app)' }}>
          {/* Rendered Print Card */}
          <div
            className={`mx-auto w-full rounded-lg border bg-white p-5 text-slate-900 shadow-sm ${previewWidthClass}`}
            style={{ borderColor: '#cbd5e1' }}
          >
            <div className="border-b-2 border-slate-900 pb-2">
              <h3 className="text-base font-extrabold">{data.companyName}</h3>
              <p className="text-xs text-slate-600">
                SalTrack Payslip · {data.fiscalYearLabel} · {data.cycleLabel}
              </p>
            </div>

            <div className="mt-3 flex flex-wrap justify-between gap-2 text-xs">
              <div>
                <strong>{data.employeeName}</strong> ({data.employeeCode})
              </div>
              <div>Role: {data.roleName}</div>
              <div>Date: {data.generatedAt}</div>
            </div>

            <table className="mt-3 w-full border-collapse">
              <thead>
                <tr className="border-b border-slate-300 text-left">
                  <th className="py-1.5">Component</th>
                  <th className="py-1.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {data.lines.map((line, i) => (
                  <tr
                    key={`${line.label}-${i}`}
                    className={`border-b border-slate-200 ${line.kind === 'summary' ? 'font-bold' : ''}`}
                  >
                    <td className="py-1.5">{line.label}</td>
                    <td className="py-1.5 text-right font-mono font-semibold tabular-nums">
                      {line.amount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="mt-3 flex items-center justify-between border-2 border-slate-900 px-3 py-2 font-bold">
              <span>Net Payable</span>
              <span className="font-mono tabular-nums">{data.netPayable}</span>
            </div>

            <p className="mt-2 text-xs text-slate-700">
              Carry-Forward Balance: <strong className="font-mono">{data.carryForward}</strong>
            </p>
          </div>

          {/* WhatsApp Customizable Message Preview */}
          <div
            className="mx-auto max-w-2xl rounded-lg border p-4 text-xs"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold">WhatsApp (`wa.me`) Message Template Preview</span>
              <a
                href={waUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold"
                style={{ backgroundColor: '#16a34a', color: '#ffffff' }}
              >
                <MessageCircle className="h-3.5 w-3.5" /> Share via WhatsApp
              </a>
            </div>
            <textarea
              rows={2}
              value={customTemplate}
              onChange={(e) => setCustomTemplate(e.target.value)}
              className="mt-2 w-full rounded border p-2 font-mono text-[11px]"
              style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
            />
            <p className="mt-2 rounded p-2" style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-secondary)' }}>
              {waPreviewText}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
