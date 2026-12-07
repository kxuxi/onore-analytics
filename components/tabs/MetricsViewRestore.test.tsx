import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BattleRecord } from "@/lib/types";
import { resetMetricsView, saveMetricsView } from "@/lib/metricsViewMemory";
import { MetricsTab } from "./MetricsTab";

const LOG: BattleRecord[] = [
  {
    line: "【1戦目】 1600年4月 06/01 10:00 京都 織田 信長 織田家 武特 騎馬隊 騎兵 金の腕輪 鬼丸 V.S. 武田 勝頼 武田家 統特 足軽隊 歩兵 金の兜 カルバリン砲 信長の勝利 12",
    time: "1600年4月 06/01 10:00",
    term: 145,
    savedAt: 1,
  },
];

const render = () =>
  renderToStaticMarkup(<MetricsTab log={LOG} onSelectWarlord={vi.fn()} />);

describe("武将ランキングの表示状態の復元", () => {
  afterEach(() => resetMetricsView());

  it("武将詳細へ移る前に開いていた指標の詳細と絞り込みを復元する", () => {
    saveMetricsView({
      activeMetric: "winRate",
      minContacts: 1,
      query: "信長",
      faction: "",
      branch: "",
      warlordTypes: [],
      excludePoliticians: false,
      showFilter: true,
      periodKey: "all",
      scrollY: 640,
    });
    const html = render();
    expect(html).toContain('aria-label="パンくずリスト"');
    expect(html).toContain('class="metric-crumb-current">勝率');
    expect(html).toContain('value="信長"');
  });

  it("控えがない（別のタブから開いた）ときはサマリーから表示する", () => {
    saveMetricsView({
      activeMetric: "winRate",
      minContacts: 1,
      query: "",
      faction: "",
      branch: "",
      warlordTypes: [],
      excludePoliticians: false,
      showFilter: true,
      periodKey: "all",
      scrollY: 0,
    });
    resetMetricsView();
    const html = render();
    expect(html).not.toContain('aria-label="パンくずリスト"');
    expect(html).toContain("詳細を見る");
  });

  it("知らない指標が控えにあればサマリーから表示する", () => {
    saveMetricsView({
      activeMetric: "removed-metric",
      minContacts: 1,
      query: "",
      faction: "",
      branch: "",
      warlordTypes: [],
      excludePoliticians: false,
      showFilter: true,
      periodKey: "all",
      scrollY: 0,
    });
    expect(render()).not.toContain('aria-label="パンくずリスト"');
  });
});
