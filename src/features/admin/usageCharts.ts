// chart.js data and options for the two daily plots on the admin page: conversations/users and
// LLM spend. Each metric is a thin, faint daily line with its trailing 7-day average dashed in
// the same colour at full strength, so the averages stay readable over a year of daily peaks.

import { Chart, type ChartDataset, type TooltipItem } from "chart.js";
import { fillDateGaps } from "./utils";

const AVERAGE_DAYS = 7;

/**
 * Mean of each value and up to `days - 1` values before it. The first values average over what
 * is there, so a series whose start is also the start of the records is not pulled towards zero.
 */
export function trailingMean(values: number[], days: number = AVERAGE_DAYS): number[] {
  return values.map((_, i) => {
    const members = values.slice(Math.max(0, i - days + 1), i + 1);
    return members.reduce((sum, v) => sum + v, 0) / members.length;
  });
}

export interface DailyMetric<T> {
  label: string;
  // rgb triplet, e.g. "63, 81, 181"
  rgb: string;
  value: (point: T) => number;
}

/**
 * `leadIn` holds the days just before `data`: they feed the averages and are not plotted, so the
 * average line is a true 7-day one from the first day shown.
 */
export function dailyChartData<T extends { date: string }>(
  leadIn: T[],
  data: T[],
  zero: (date: string) => T,
  metrics: DailyMetric<T>[]
) {
  const series = data.length ? fillDateGaps([...leadIn, ...data], zero) : [];
  const shownFrom = Math.max(0, series.findIndex((d) => d.date === data[0]?.date));
  const shown = series.slice(shownFrom);
  // a line needs two points, so a lone day would otherwise draw nothing at all
  const pointRadius = shown.length === 1 ? 3 : 0;

  return {
    labels: shown.map((d) => d.date),
    datasets: metrics.flatMap(({ label, rgb, value }) => {
      const style = (alpha: number) => ({
        borderColor: `rgba(${rgb}, ${alpha})`,
        backgroundColor: `rgba(${rgb}, ${alpha})`,
        pointRadius,
        pointHoverRadius: 4,
      });
      return [
        { ...style(0.6), label, data: shown.map(value), borderWidth: 1, tension: 0 },
        {
          ...style(1),
          label: `${label}, 7-day average`,
          data: trailingMean(series.map(value)).slice(shownFrom),
          borderWidth: 2,
          borderDash: [6, 4],
          tension: 0.3,
        },
      ];
    }),
  };
}

/** `decimals` applies to the tooltip; whole numbers (daily counts) are shown without any. */
export function dailyChartOptions(decimals: number, wholeDaily: boolean) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: false as const,
    // the points are not drawn, so the pointer picks a day anywhere in the plot and the
    // tooltip lists every line at it
    interaction: { mode: "index" as const, intersect: false },
    plugins: {
      // a line sample rather than a box, which is what tells a dashed line from a solid one
      legend: {
        position: "top" as const,
        labels: {
          usePointStyle: true,
          pointStyle: "line" as const,
          pointStyleWidth: 32,
          // with usePointStyle chart.js styles each sample after the dataset's points, which
          // know nothing of the line's dash and width
          generateLabels: (chart: Chart) =>
            Chart.defaults.plugins.legend.labels.generateLabels(chart).map((item) => {
              const line = chart.data.datasets[item.datasetIndex!] as ChartDataset<"line">;
              return {
                ...item,
                strokeStyle: line.borderColor as string,
                lineWidth: line.borderWidth as number,
                lineDash: (line.borderDash as number[] | undefined) ?? [],
              };
            }),
        },
      },
      tooltip: {
        callbacks: {
          label: (item: TooltipItem<"line">) => {
            const v = item.parsed.y ?? 0;
            const text = wholeDaily && Number.isInteger(v) ? String(v) : v.toFixed(decimals);
            return `${item.dataset.label}: ${text}`;
          },
        },
      },
    },
    scales: {
      y: { beginAtZero: true, ...(wholeDaily ? { ticks: { precision: 0 } } : {}) },
    },
  };
}
