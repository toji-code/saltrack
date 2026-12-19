interface TablePaginationProps {
  totalItems: number;
  pageSize: number;
  currentPage: number; // 1-based
  onPageChange: (page: number) => void;
}

export function TablePagination({
  totalItems,
  pageSize,
  currentPage,
  onPageChange,
}: TablePaginationProps) {
  if (totalItems <= pageSize) return null;

  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const start = (safePage - 1) * pageSize + 1;
  const end = Math.min(totalItems, safePage * pageSize);

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5 text-xs"
      style={{ borderColor: 'var(--border-color)', color: 'var(--text-secondary)' }}
    >
      <span className="font-mono tabular-nums">
        Showing {start}–{end} of {totalItems}
      </span>
      <div className="inline-flex items-center gap-1.5">
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
          className="rounded border px-2.5 py-1 font-medium disabled:opacity-40"
          style={{ borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}
        >
          Prev
        </button>
        <span className="px-2 font-mono tabular-nums">
          {safePage} / {totalPages}
        </span>
        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
          className="rounded border px-2.5 py-1 font-medium disabled:opacity-40"
          style={{ borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}
        >
          Next
        </button>
      </div>
    </div>
  );
}
