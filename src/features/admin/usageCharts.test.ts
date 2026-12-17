import { describe, it, expect } from "vitest";
import { dailyChartData, dailyChartOptions, trailingMean } from "./usageCharts";

const day = (n: number, v: number) => ({ date: `2026-09-${String(n).padStart(2, "0")}`, v });
const zero = (date: string) => ({ date, v: 0 });
const METRICS = [{ label: "V", rgb: "0, 0, 0", value: (d: { v: number }) => d.v }];

describe("trailingMean", () => {
  it("averages the last seven values, and fewer at the start", () => {
    expect(trailingMean([7, 1, 1, 1, 1, 1, 2, 14])).toEqual([7, 4, 3, 2.5, 2.2, 2, 2, 3]);
  });
});

describe("dailyChartData", () => {
  it("averages over the lead-in without plotting it, counting quiet days as zero", () => {
    const leadIn = [1, 2, 3, 4, 5, 6].map((n) => day(n, 7));
    const { labels, datasets } = dailyChartData(leadIn, [day(8, 14), day(10, 7)], zero, METRICS);
    expect(labels).toEqual(["2026-09-08", "2026-09-09", "2026-09-10"]);
    expect(datasets[0].data).toEqual([14, 0, 7]);
    // 2..8 Sep = five 7s, a quiet 7 Sep and 14; then the window slides
    expect(datasets[1].data).toEqual([49 / 7, 42 / 7, 42 / 7]);
  });

  it("draws no points, except for a lone day that no line could show", () => {
    expect(dailyChartData([], [day(1, 1), day(2, 2)], zero, METRICS).datasets.map((d) => d.pointRadius)).toEqual([0, 0]);
    expect(dailyChartData([], [day(1, 1)], zero, METRICS).datasets[0].pointRadius).toBeGreaterThan(0);
  });

  it("is empty when the period is, whatever preceded it", () => {
    expect(dailyChartData([day(1, 5)], [], zero, METRICS).labels).toEqual([]);
  });
});

describe("dailyChartOptions", () => {
  const label = (decimals: number, whole: boolean, y: number) =>
    dailyChartOptions(decimals, whole).plugins.tooltip.callbacks.label({
      parsed: { x: 0, y },
      dataset: { label: "V" },
    } as any);

  it("shows counts whole, and averages and money to fixed decimals", () => {
    expect(label(1, true, 12)).toBe("V: 12");
    expect(label(1, true, 12.345)).toBe("V: 12.3");
    expect(label(2, false, 12)).toBe("V: 12.00");
  });
});
