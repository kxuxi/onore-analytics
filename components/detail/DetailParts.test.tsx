import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { BattleSide } from "@/lib/parser";
import type { BattleOutcome, StatSummary } from "@/lib/stats";
import type { YearRangeFilter } from "@/components/detail/YearRangeFilter";
import { EmptyState } from "@/components/EmptyState";
import {
  DetailLayout,
  DetailBattleLogSection,
  DetailPage,
  DetailSummary,
  DetailHeader,
  StatCards,
  WinRateBar,
} from "./DetailParts";

const SUMMARY: StatSummary = {
  battles: 10,
  wins: 7,
  losses: 2,
  others: 1,
  decided: 9,
  winRate: 7 / 9,
};

function makeOutcome(
  year: number,
  leftName: string,
  rightName: string,
  side: "left" | "right" = "left"
): BattleOutcome {
  const left: BattleSide = {
    faction: "東軍",
    name: leftName,
    type: "武特",
    unit: "重騎兵",
    branch: "騎兵",
    equips: ["銀時計", "火縄銃"],
    equip1: "銀時計",
    equip2: "火縄銃",
  };
  const right: BattleSide = {
    faction: "西軍",
    name: rightName,
    type: "統特",
    unit: "長槍兵",
    branch: "歩兵",
    equips: ["軍配", "太刀"],
    equip1: "軍配",
    equip2: "太刀",
  };
  const record = {
    line: `${year}年の戦闘`,
    time: `${year}年4月 04/01 12:00`,
    term: 1,
    savedAt: year,
  };
  const card = {
    battleAt: `${year}年4月 04/01 12:00`,
    left,
    right,
    winner: "left" as const,
    resultRaw: `${leftName}の勝利`,
    url: `https://example.com/battle/${year}`,
  };

  return {
    record,
    card,
    side,
    self: side === "left" ? left : right,
    opponent: side === "left" ? right : left,
    result: side === "left" ? "win" : "loss",
  };
}

describe("DetailPage", () => {
  it("共通外枠と見出しを関連付け、childrenの順序を維持する", () => {
    const html = renderToStaticMarkup(
      <DetailPage
        kind="武将"
        title="武将甲"
        tags={<span>騎兵</span>}
        actions={<button type="button">固有操作</button>}
        onBack={vi.fn()}
      >
        <p>最初の内容</p>
        <p>次の内容</p>
      </DetailPage>
    );
    const labelledBy = html.match(
      /<section class="panel detail-panel" aria-labelledby="([^"]+)"/
    )?.[1];

    expect(labelledBy).toBeTruthy();
    expect(html).toContain(`<h2 id="${labelledBy}" tabindex="-1">武将甲</h2>`);
    expect(html).toContain("武将");
    expect(html).toContain("騎兵");
    expect(html).toContain("固有操作");
    expect(html).toContain("このページのリンクをコピー");
    expect(html.indexOf("最初の内容")).toBeLessThan(
      html.indexOf("次の内容")
    );
    expect(html.indexOf("detail-head")).toBeLessThan(
      html.indexOf("最初の内容")
    );
  });
});

describe("DetailLayout", () => {
  it("名前付きスロットを共通順序で描画する", () => {
    const html = renderToStaticMarkup(
      <DetailLayout
        kind="兵種"
        title="重騎兵"
        onBack={vi.fn()}
        profile={<p>プロフィール</p>}
        summary={<p>サマリー</p>}
        sections={<p>固有セクション</p>}
        battleLog={<p>戦闘ログ</p>}
        footer={<p>フッター</p>}
      />
    );
    const positions = ["プロフィール", "サマリー", "固有セクション", "戦闘ログ", "フッター"]
      .map((text) => html.indexOf(text));

    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it("空状態ではサマリー・セクション・戦闘ログを置き換える", () => {
    const html = renderToStaticMarkup(
      <DetailLayout
        kind="武器"
        title="村雨"
        onBack={vi.fn()}
        profile={<p>プロフィール</p>}
        summary={<p>サマリー</p>}
        emptyState={<p>空状態</p>}
        sections={<p>固有セクション</p>}
        battleLog={<p>戦闘ログ</p>}
        footer={<p>フッター</p>}
      />
    );

    expect(html.indexOf("プロフィール")).toBeLessThan(html.indexOf("空状態"));
    expect(html.indexOf("空状態")).toBeLessThan(html.indexOf("フッター"));
    expect(html).not.toContain("サマリー");
    expect(html).not.toContain("固有セクション");
    expect(html).not.toContain("戦闘ログ");
  });
});

describe("DetailSummary", () => {
  it("アンチと被アンチ回数・勝率を表示する", () => {
    const html = renderToStaticMarkup(
      <DetailSummary summary={SUMMARY} antiSummary={{
        antiContacts: 1234,
        antiedContacts: 0,
        mutualContacts: 0,
        anti: { ...SUMMARY, wins: 2, losses: 1, decided: 3, winRate: 2 / 3 },
        antied: { battles: 0, wins: 0, losses: 0, others: 0, decided: 0, winRate: 0 },
        mutual: { battles: 0, wins: 0, losses: 0, others: 0, decided: 0, winRate: 0 },
      }} />
    );
    expect(html).toContain("全体勝率");
    expect(html).toContain('<caption>アンチ別戦績</caption>');
    expect(html).toContain('<th scope="row">アンチ</th>');
    expect(html).toContain('<th scope="row">被アンチ</th>');
    expect(html).toContain('<th scope="row">相互アンチ</th>');
    expect(html).toContain("<td>1,234戦</td>");
    expect(html).toContain("<td>0戦</td>");
    expect(html).toContain('class="unit-summary-table-rate">66.7%');
    expect(html).toContain('class="unit-summary-table-rate">—');
    expect(html).toContain('class="stat-win-text">2勝');
    expect(html).toContain('class="stat-loss-text">1敗');
    expect(html).toContain("相互アンチは取り合った戦闘です");
    expect(html).not.toContain('class="stat-grid detail-stats"');
    expect(html.indexOf("detail-summary-overview")).toBeLessThan(html.indexOf("wr-bar"));
    expect(html.indexOf("wr-bar")).toBeLessThan(html.indexOf("unit-summary-table"));
  });

  it("見出し・既存StatCards・既存WinRateBarを同じ順序で表示する", () => {
    const html = renderToStaticMarkup(<DetailSummary summary={SUMMARY} />);
    const labelledBy = html.match(
      /<section class="detail-summary" aria-labelledby="([^"]+)"/
    )?.[1];

    expect(labelledBy).toBeTruthy();
    expect(html).toContain(
      `<h3 id="${labelledBy}" class="detail-summary-title">戦績サマリー</h3>`
    );
    expect(html).toContain("戦闘数");
    expect(html).toContain("勝利");
    expect(html).toContain("敗北");
    expect(html).toContain("77.8%");
    expect(html).toContain("撤退・引分");
    expect(html).not.toContain("アンチ回数");
    expect(html).toContain("全体勝率");
    expect(html).toContain('class="detail-summary-totals"');
    expect(html).not.toContain('class="stat-grid detail-stats"');
    expect(html.indexOf("戦績サマリー")).toBeLessThan(
      html.indexOf("detail-summary-overview")
    );
    expect(html.indexOf("detail-summary-overview")).toBeLessThan(
      html.indexOf("wr-bar")
    );
  });

  it("既存の公開部品を単独でも利用できる", () => {
    const html = renderToStaticMarkup(
      <>
        <DetailHeader kind="兵種" title="重騎兵" onBack={vi.fn()} />
        <StatCards summary={SUMMARY} />
        <WinRateBar summary={SUMMARY} />
      </>
    );

    expect(html).toContain(">兵種</span>");
    expect(html).toContain(">重騎兵</h2>");
    expect(html).toContain('class="detail-summary-overview"');
    expect(html).toContain('class="wr-bar"');
  });
});

describe("EmptyState", () => {
  it("現行クラスとtitle・hint・任意childrenの順序を維持する", () => {
    const html = renderToStaticMarkup(
      <EmptyState title="データがありません" hint="条件を確認してください">
        <button type="button">一覧へ戻る</button>
      </EmptyState>
    );

    expect(html).toContain('class="empty"');
    expect(html).toContain(
      '<p class="empty-title">データがありません</p>'
    );
    expect(html).toContain(
      '<p class="empty-hint">条件を確認してください</p>'
    );
    expect(html.indexOf("データがありません")).toBeLessThan(
      html.indexOf("条件を確認してください")
    );
    expect(html.indexOf("条件を確認してください")).toBeLessThan(
      html.indexOf("一覧へ戻る")
    );
  });

  it("titleとhintがない既存の簡易空状態も表現できる", () => {
    const html = renderToStaticMarkup(
      <EmptyState>該当する履歴がありません。</EmptyState>
    );

    expect(html).toBe(
      '<div class="empty">該当する履歴がありません。</div>'
    );
  });
});

describe("DetailBattleLogSection", () => {
  it("外部年フィルターを保ち、戦闘履歴と同じカード・装備導線で表示する", () => {
    const shown = makeOutcome(1600, "武将甲", "武将乙");
    const excluded = makeOutcome(1700, "表示しない武将", "別の武将");
    const yearFilter: YearRangeFilter = {
      years: [1700, 1600],
      fromYear: 1600,
      toYear: 1600,
      setFromYear: vi.fn(),
      setToYear: vi.fn(),
      isFiltered: true,
      reset: vi.fn(),
      filtered: [shown],
    };
    const html = renderToStaticMarkup(
      <DetailBattleLogSection
        count="2件"
        outcomes={[shown, excluded]}
        currentName="武将甲"
        currentUnit="重騎兵"
        onSelectWarlord={vi.fn()}
        onSelectUnit={vi.fn()}
        onSelectEquip={vi.fn()}
        factionColors={{ 東軍: "#116611", 西軍: "#881111" }}
        yearFilter={yearFilter}
      />
    );

    expect(html).toContain('class="detail-section"');
    expect(html).toContain("戦闘ログ");
    expect(html).toContain("2件");
    expect(html).toMatch(/<ul class="[^"]*\bbattle-list\b[^"]*">/);
    expect(html.match(/<li class="bh-card\b/g)).toHaveLength(1);
    expect(html).toContain(
      'class="bh-card bh-card--link bh-card--subdued"'
    );
    expect(html).toContain("武将甲");
    expect(html).not.toContain("表示しない武将");
    expect(html).not.toContain("表示する年");
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain(
      'aria-label="出兵側：武将甲、このページの対象、勝利"'
    );
    expect(html).toContain(
      '<span class="bh-perspective bh-perspective--win">勝利</span>'
    );
    expect(html).toContain(
      'aria-label="戦闘ログのリンクをコピー：武将甲 対 武将乙"'
    );
    expect(html).toContain(
      'aria-label="戦闘ログの詳細を開く：武将甲 対 武将乙"'
    );
    expect(html).toContain(
      'aria-label="銀時計 の品物図鑑を見る"'
    );
    expect(html).toContain(
      'aria-label="火縄銃 の武器図鑑を見る"'
    );
    expect(html).toContain(
      '<span class="bh-tag bh-tag--branch" data-unit-type-label="static">騎兵</span>'
    );
    expect(html).toContain(
      "color:#116611"
    );
    expect(html).toContain(
      "border-left-color:color-mix(in srgb, #116611 38%, var(--border))"
    );
    expect(html).toContain(
      "border-color:color-mix(in srgb, #116611 26%, var(--border))"
    );
    expect(html).toContain(
      "background:color-mix(in srgb, #116611 4%, var(--surface-raised))"
    );
    expect(html).not.toContain("bh-action--delete");
    expect(html).not.toContain("戦闘履歴を削除");
  });

  it("同一戦闘の左右2視点を統合せず、対象側の勝利・敗北を区別する", () => {
    const leftOutcome = makeOutcome(1600, "武将甲", "武将乙", "left");
    const rightOutcome: BattleOutcome = {
      ...leftOutcome,
      side: "right",
      self: leftOutcome.card.right,
      opponent: leftOutcome.card.left,
      result: "loss",
    };
    const html = renderToStaticMarkup(
      <DetailBattleLogSection
        count="2件"
        outcomes={[leftOutcome, rightOutcome]}
        onSelectWarlord={vi.fn()}
        onSelectUnit={vi.fn()}
        onSelectEquip={vi.fn()}
        factionColors={{}}
      />
    );
    const cards = html.split('<li class="bh-card').slice(1);

    expect(cards).toHaveLength(2);
    expect(
      html.match(
        /<span class="bh-perspective bh-perspective--win">勝利<\/span>/g
      )
    ).toHaveLength(1);
    expect(
      html.match(
        /<span class="bh-perspective bh-perspective--loss">敗北<\/span>/g
      )
    ).toHaveLength(1);
    expect(html).toContain(
      'aria-label="出兵側：武将甲、このページの対象、勝利"'
    );
    expect(html).toContain(
      'aria-label="守備側：武将乙、このページの対象、敗北"'
    );
    for (const card of cards) {
      expect(card.indexOf("武将甲")).toBeLessThan(card.indexOf("武将乙"));
    }
  });
});

describe("DetailSummary の出兵・守備", () => {
  it("sides を渡すと出兵・守備それぞれの勝率と勝敗を出す", () => {
    const markup = renderToStaticMarkup(
      <DetailSummary
        summary={SUMMARY}
        sides={{
          attack: { battles: 6, wins: 4, losses: 1, others: 1, decided: 5, winRate: 0.8 },
          defense: { battles: 0, wins: 0, losses: 0, others: 0, decided: 0, winRate: 0 },
        }}
      />
    );
    expect(markup).toContain(">出兵</h4>");
    expect(markup).toContain("80.0%");
    expect(markup).toMatch(/4(<!-- -->)?勝/);
    expect(markup).toContain(">守備</h4>");
    expect(markup).toContain("戦闘なし");
  });

  it("sides が無ければ出兵・守備の枠は出さない", () => {
    const markup = renderToStaticMarkup(<DetailSummary summary={SUMMARY} />);
    expect(markup).not.toContain("detail-sides");
  });
});
