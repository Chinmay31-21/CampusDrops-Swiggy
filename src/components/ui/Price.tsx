import { formatPaise } from "@/lib/money";

export function Price({ paise }: { paise: number }) {
  return <span className="tabular-nums whitespace-nowrap">{formatPaise(paise)}</span>;
}
