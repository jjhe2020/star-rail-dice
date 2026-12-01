"""Render progression-curve validation and, when present, the seed-paired route check."""

import argparse
import json
from math import ceil
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
from matplotlib import font_manager, pyplot as plt
from matplotlib.ticker import MultipleLocator, PercentFormatter


STANDARD = "#11676c"
ALTERNATE = "#b54c31"


def paired_rates(standard, alternate):
    """Count each route's wins among the alternate route's exact cohort of seeds."""
    standard_by_level = {row["level"]: row for row in standard}
    cohort = None
    points = []
    for row in sorted(alternate, key=lambda row: row["level"]):
        level = row["level"]
        # Packed row: sample index, journey seed, ordered flag, completion flag, boards.
        samples = row["samples"]
        seeds = {sample[1] for sample in samples}
        main = standard_by_level[level]["samples"]
        standard_wins = {sample[1]: sample[3] for sample in main}
        if (not seeds or len(seeds) != len(samples) or len(samples) != row["runs"]
                or len(standard_wins) != len(main) or not seeds.issubset(standard_wins)):
            raise ValueError(f"难度 {level} 的两条路线缺少完整的一对一种子记录")
        if cohort is None:
            cohort = seeds
        elif seeds != cohort:
            raise ValueError(f"难度 {level} 的旅程种子与其他对照档位不同")
        n = len(seeds)
        points.append((level, sum(standard_wins[s] for s in seeds) / n,
                       sum(sample[3] for sample in samples) / n))
    return points, len(cohort or ())


def sample_size(rows):
    counts = [row["runs"] for row in rows]
    if min(counts) == max(counts):
        return f"每档 {counts[0]} 趟"
    return f"各档 {min(counts)}–{max(counts)} 趟"


def panel(ax, levels, title, subtitle):
    ax.set_title(title, loc="left", pad=26, fontsize=15, weight="bold", color="#20373d")
    ax.text(0, 1.025, subtitle, transform=ax.transAxes, ha="left", va="bottom",
            fontsize=10, color="#45595e")
    ax.set(xticks=levels, xlim=(min(levels)-.5, max(levels)+.5),
           ylim=(-.045, 1.045), ylabel="整程通关率")
    ax.yaxis.set_major_formatter(PercentFormatter(1, decimals=0))
    ax.yaxis.set_major_locator(MultipleLocator(.25))
    ax.grid(axis="y", color="#d9e0e1", lw=.8)
    ax.set_axisbelow(True)
    ax.spines[["top", "right"]].set_visible(False)
    for side in ("left", "bottom"):
        ax.spines[side].set_color("#acb8ba")
    ax.tick_params(colors="#34484e", labelsize=9)


def plot(report, output):
    fonts = ["Microsoft YaHei", "Noto Sans CJK SC", "PingFang SC", "WenQuanYi Zen Hei"]
    installed = {f.name for f in font_manager.fontManager.ttflist}
    plt.rcParams["font.sans-serif"] = [f for f in fonts if f in installed] + ["DejaVu Sans"]
    plt.rcParams["axes.unicode_minus"] = False

    phases = report["phases"]
    final = sorted(phases["final"]["levels"], key=lambda row: row["level"])
    baseline = phases["baseline"]["levels"]
    initial = sorted(phases.get("initial", {}).get("levels", []), key=lambda row: row["level"])
    alternate = phases.get("alternate", {}).get("levels", [])
    x = [row["level"] for row in final]
    y = [row["rate"] for row in final]
    intervals = [[max(0, r["rate"]-r["ci95"][0]) for r in final],
                 [max(0, r["ci95"][1]-r["rate"]) for r in final]]
    pairs, count = paired_rates(final, alternate)
    fig, axes = plt.subplots(2 if pairs else 1, 1, figsize=(10.8, 8.8 if pairs else 4.8),
                             layout="constrained", squeeze=False)
    upper = axes[0, 0]
    panel(upper, x, "标准路线的整程通关率",
          f"最终验证{sample_size(final)}，共 {sum(r['runs'] for r in final)} 趟。误差线为逐档 Wilson 95% 区间。")
    upper.plot(x, report["model"]["targets"], "--", color="#8f6535", lw=1.7,
               label="设计目标", zorder=2)
    upper.scatter([r["level"] for r in baseline], [r["rate"] for r in baseline], marker="s",
                  s=58, lw=1.1, edgecolors="#687581", facecolors="none",
                  label=f"旧曲线 v2（{sample_size(baseline)}）", zorder=3)
    if initial:
        upper.plot([r["level"] for r in initial], [r["rate"] for r in initial], "^:",
                   color="#847496", lw=1.1, ms=5.7, markerfacecolor="none",
                   markeredgewidth=.9, label=f"中段细调前（{sample_size(initial)}）", zorder=1.9)
    upper.errorbar(x, y, yerr=intervals, fmt="o-", lw=1.7, ms=4.6, capsize=3,
                   elinewidth=1.2, color=STANDARD, ecolor="#5d9e9f",
                   label="最终曲线 v3 实测", zorder=4)
    upper.legend(loc="upper center", bbox_to_anchor=(.5, -.10), ncols=4 if initial else 3,
                 frameon=False, fontsize=10, columnspacing=1.4)
    if pairs:
        lower = axes[1, 0]
        panel(lower, x, "相同旅程种子下的路线对照",
              f"每档使用同一组 {count} 枚验证种子，两条路线各 {count} 趟。")
        levels, standard_rates, alternative_rates = zip(*pairs)
        # At equal rates the larger unfilled diamond surrounds the standard dot.
        lower.plot(levels, standard_rates, "o-", color=STANDARD, lw=1.6, ms=4.2,
                   label="标准路线", zorder=3)
        lower.plot(levels, alternative_rates, "D--", color=ALTERNATE, lw=1.5,
                   ms=7.7, markerfacecolor="none", markeredgewidth=1.2,
                   label="替代路线", zorder=2)
        lower.legend(loc="upper center", bbox_to_anchor=(.5, -.18), ncols=2,
                     frameon=False, fontsize=10)
        lower.set_xlabel("难度等级")
        # Every lower-panel rate is a count out of the same denominator.
        stride = max(1, ceil(count/12))
        ticks = list(range(0, count, stride)) + [count]
        counts = lower.secondary_yaxis("right", functions=(lambda y: y*count, lambda n: n/count))
        counts.set_yticks(ticks)
        counts.set_ylabel("每档通关趟数")
        counts.spines["right"].set_visible(False)
        counts.tick_params(length=0, labelsize=8, colors="#536970")
        lower.set_yticks([n/count for n in ticks], minor=True)
        lower.tick_params(axis="y", which="minor", length=0)
        lower.grid(axis="y", which="minor", color="#eef1f2", lw=.55)
    else:
        upper.set_xlabel("难度等级")
        upper.get_legend().set_bbox_to_anchor((.5, -.18))
    fig.savefig(output, dpi=165, facecolor="white")
    plt.close(fig)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    plot(json.loads(args.report.read_text(encoding="utf-8")), args.output)
