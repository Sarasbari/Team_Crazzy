export function PaperSkeleton({ label = "Loading" }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="pc-skeleton">
      <i />
      <i />
      <i />
      <i />
      <i />
    </div>
  );
}
