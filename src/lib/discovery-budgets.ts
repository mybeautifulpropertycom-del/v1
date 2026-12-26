export type DiscoveryBudget = readonly [min: number, max?: number];

export const discoveryBudgets = {
  sale: [
    [0, 50_000],
    [50_000, 100_000],
    [100_000, 200_000],
    [200_000, 500_000],
    [500_000, 1_000_000],
    [1_000_000],
  ],
  rent: [
    [0, 300],
    [300, 500],
    [500, 800],
    [800, 1_000],
    [1_000, 1_500],
    [1_500, 2_000],
    [2_000, 3_000],
    [3_000],
  ],
} as const satisfies Record<"sale" | "rent", readonly DiscoveryBudget[]>;
