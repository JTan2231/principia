interface QuotaLimit {
  readonly id: string;
  readonly name: string | null;
  readonly windows: readonly {
    readonly kind: "primary" | "secondary";
    readonly usedPercent: number;
    readonly windowDurationMins: number | null;
    readonly resetsAt: number | null;
  }[];
}

export type { QuotaLimit };
