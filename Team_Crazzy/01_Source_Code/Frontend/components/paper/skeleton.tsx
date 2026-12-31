export type PaperSkeletonVariant = "default" | "auth" | "overview" | "queue";

export function PaperSkeleton({
  label = "Loading",
  variant = "default",
}: {
  label?: string;
  variant?: PaperSkeletonVariant;
}) {
  if (variant === "auth") {
    return (
      <div
        role="status"
        aria-label={label}
        className="pc-skeleton min-h-[248px] max-w-md mx-auto mt-6"
      >
        <i style={{ height: 22, width: "58%" }} />
        <i style={{ height: 16, width: "86%" }} />
        <i style={{ height: 44, width: "100%" }} />
        <i style={{ height: 44, width: "100%" }} />
      </div>
    );
  }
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
