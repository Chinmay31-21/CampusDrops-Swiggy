import type { DropPreview } from "@/modules/drops/types";

export function DropStatus({ joined, minimum, capacity }: Pick<DropPreview, "joined" | "minimum" | "capacity">) {
  const confirmed = joined >= minimum;
  return (
    <div className={confirmed ? "progress confirmed" : "progress"}>
      <strong>{confirmed ? "Confirmed" : `${joined} of ${minimum} needed`}</strong>
      <span>{confirmed ? `${joined} of ${capacity} places filled` : `${capacity} places total`}</span>
      <div aria-hidden="true"><i style={{ width: Math.min(100, joined / minimum * 100) + "%" }} /></div>
    </div>
  );
}
