export function SimplePendingFallback() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading"
      className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 bg-[#2fd37a]/80"
    />
  );
}
