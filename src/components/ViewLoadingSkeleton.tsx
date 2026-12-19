/**
 * Lightweight theme-aware loading skeleton displayed while lazy view chunks load.
 * Matches Light / Dark / High-Contrast CSS variables.
 */
export function ViewLoadingSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading view"
      className="space-y-4 py-2"
    >
      <div
        className="h-20 animate-pulse rounded-xl border"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-color)',
        }}
      />
      <div className="grid gap-4 md:grid-cols-2">
        <div
          className="h-32 animate-pulse rounded-xl border"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-color)',
          }}
        />
        <div
          className="h-32 animate-pulse rounded-xl border"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-color)',
          }}
        />
      </div>
      <div
        className="h-48 animate-pulse rounded-xl border"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-color)',
        }}
      />
    </div>
  );
}
