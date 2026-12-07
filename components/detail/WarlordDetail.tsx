"use client";

import { WarlordIcon } from "@/components/WarlordIcon";
import { useCallback, useMemo, useState } from "react";
import type { WarlordMap } from "@/lib/types";
import type { BattleRecord } from "@/lib/types";
import { lookup } from "@/lib/storage";
import { displayWarlordType } from "@/lib/warlordType";
import { factionBadgeStyle, type FactionColorMap } from "@/lib/factionColors";
import {
  collectWarlordBattles,
  summarize,
  summarizeBySide,
  selfUnitStats,
  formatWinRate,
  latestSelfProfile,
  matchupRanking,
  winHeatmap,
  factionTimeline,
  yearlyWinRates,
  antiSummary,
  type YearRankTag,
} from "@/lib/stats";
import { useAntiIndex } from "@/lib/useAntiIndex";
import { PieChart, chartColor } from "@/components/PieChart";
import { DownloadIcon, StarIcon } from "@/components/icons";
import { useYearRangeFilter, YearRangeFilterBar } from "@/components/detail/YearRangeFilter";
import { EmptyState } from "@/components/EmptyState";
import { Section } from "@/components/detail/Section";
import {
  DetailBattleLogSection,
  DetailLayout,
  DetailSummary,
} from "@/components/detail/DetailParts";
import {
  MatchupRanking,
  UnitWinRateList,
  WinHeatmapSection,
  FactionHistory,
  WarlordComment,
  AbilityStats,
  WinRateTrend,
} from "@/components/detail/WarlordInsights";

interface Props {
  name: string;
  db: WarlordMap;
  log: BattleRecord[];
  colors: FactionColorMap;
  /** コメント欄（一言コメント）を表示するか。未ログインでは非表示。 */
  canComment: boolean;
  /** 管理者か（ウォッチリスト・戦績カード等の管理者機能の表示可否）。 */
  isAdmin?: boolean;
  /** この武将がウォッチリストに入っているか。 */
  isWatched?: boolean;
  /** ウォッチリストの追加／削除。 */
  onToggleWatch?: (name: string) => void;
  /** 年代別勝率ランキングでの入賞タグ（全期間集計）。 */
  yearRankTags?: YearRankTag[];
  onSelectWarlord: (name: string) => void;
  onSelectUnit: (name: string) => void;
  onSelectEquip?: (name: string, slot: "weapon" | "item") => void;
  onSelectFaction: (name: string) => void;
  onBack: () => void;
}

export function WarlordDetail({
  name,
  db,
  log,
  colors,
  canComment,
  isAdmin = false,
  isWatched = false,
  onToggleWatch,
  yearRankTags,
  onSelectWarlord,
  onSelectUnit,
  onSelectEquip,
  onSelectFaction,
  onBack,
}: Props) {
  const outcomes = useMemo(
    () => collectWarlordBattles(log, name),
    [log, name]
  );
  const summary = useMemo(() => summarize(outcomes), [outcomes]);
  // 出兵（左側）と守備（右側）で分けた勝率（壁戦は戦績に含まれない）。
  const sides = useMemo(() => summarizeBySide(outcomes), [outcomes]);
  // アンチを取った・取られた戦闘の回数と戦績（兵種マスター取得後に表示）。
  const antiIndex = useAntiIndex();
  const anti = useMemo(
    () => (antiIndex.size > 0 ? antiSummary(outcomes, antiIndex) : undefined),
    [outcomes, antiIndex]
  );
  // 使用兵種の割合は戦闘ログと同じ年フィルターを共有する。
  const yearFilter = useYearRangeFilter(outcomes);
  const usage = useMemo(() => selfUnitStats(yearFilter.filtered), [yearFilter.filtered]);
  const ranking = useMemo(
    () => matchupRanking(outcomes, Number.POSITIVE_INFINITY),
    [outcomes]
  );
  const unitStats = useMemo(() => selfUnitStats(outcomes), [outcomes]);
  const heatmap = useMemo(() => winHeatmap(outcomes), [outcomes]);
  const timeline = useMemo(() => factionTimeline(outcomes), [outcomes]);
  const yearly = useMemo(() => yearlyWinRates(outcomes), [outcomes]);

  // プロフィールは DB を優先し、無ければ直近の戦闘から補完する。
  const dbInfo = lookup(db, name);
  const recent = latestSelfProfile(outcomes);
  const faction = dbInfo?.faction ?? recent?.faction;
  const type = dbInfo?.type ?? recent?.type;
  const branch = dbInfo?.branch ?? recent?.branch;
  const displayType = type
    ? displayWarlordType({
        type,
        power: dbInfo?.power,
        intelligence: dbInfo?.intelligence,
        leadership: dbInfo?.leadership,
        politics: dbInfo?.politics,
      })
    : type;

  const [cardState, setCardState] = useState<
    "idle" | "saving" | "done" | "error"
  >("idle");

  // 戦績カード画像を生成してダウンロード＋クリップボードへコピーする。
  const handleSaveCard = useCallback(async () => {
    setCardState("saving");
    try {
      const {
        renderWarlordCardBlob,
        downloadBlob,
        copyImageBlob,
      } = await import("@/lib/warlordCard");
      const blob = await renderWarlordCardBlob({
        name,
        faction,
        type: displayType,
        branch,
        battles: summary.battles,
        wins: summary.wins,
        losses: summary.losses,
        winRate: summary.winRate,
        decided: summary.decided,
      });
      if (!blob) {
        setCardState("error");
        return;
      }
      downloadBlob(blob, `${name}_戦績カード.png`);
      await copyImageBlob(blob);
      setCardState("done");
      window.setTimeout(() => setCardState("idle"), 2000);
    } catch {
      setCardState("error");
    }
  }, [name, faction, displayType, branch, summary]);

  const pieData = useMemo(
    () =>
      usage.map((u, i) => ({
        label: u.unit,
        value: u.battles,
        color: chartColor(i),
      })),
    [usage]
  );
  const usageTotal = usage.reduce((s, u) => s + u.battles, 0);

  const tags = (
    <>
      {faction && (
        <button
          type="button"
          className="tag faction faction-link"
          style={factionBadgeStyle(faction, colors)}
          onClick={() => onSelectFaction(faction)}
          title={`${faction} の成績を見る`}
        >
          {faction}
        </button>
      )}
      {displayType && <span className="tag type">{displayType}</span>}
      {branch && <span className="tag branch">{branch}</span>}
      {yearRankTags?.map((t) => (
        <span
          key={t.bucketKey}
          className={`tag year-rank rank-${t.rank}`}
          title={`${t.label}の勝率ランキング 第${t.rank}位（勝率 ${Math.round(
            t.winRate * 100
          )}% / ${t.wins}勝${t.losses}敗）`}
        >
          {t.label} #{t.rank}
        </span>
      ))}
    </>
  );

  const emptyState = outcomes.length === 0 ? (
    !dbInfo ? (
      <EmptyState
        title="武将が見つかりません"
        hint={
          <>
            「{name}」は現在のDB・戦闘履歴のどちらにも見つかりませんでした。
            名前が変更・削除されたか、共有リンクが古い可能性があります。
          </>
        }
      />
    ) : (
      <>
        <EmptyState>
          この武将が登場する戦闘履歴がまだありません。
        </EmptyState>
        {canComment && <WarlordComment name={name} />}
      </>
    )
  ) : undefined;
  const sections = outcomes.length > 0 ? (
    <>
      <FactionHistory stints={timeline} colors={colors} />
      <MatchupRanking
        ranking={ranking}
        colors={colors}
        onSelectWarlord={onSelectWarlord}
      />
      <UnitWinRateList units={unitStats} onSelectUnit={onSelectUnit} />
      <WinHeatmapSection heatmap={heatmap} />
      {isAdmin && <WinRateTrend data={yearly} />}
      {canComment && <WarlordComment name={name} />}
      <Section title="使用兵種の割合" mobileCollapsed>
        {yearFilter.years.length >= 2 && (
          <YearRangeFilterBar {...yearFilter} />
        )}
        <div className="pie-block">
          <PieChart data={pieData} />
          <ul className="pie-legend">
            {usage.map((u, i) => {
              const pct =
                usageTotal > 0
                  ? Math.round((u.battles / usageTotal) * 100)
                  : 0;
              return (
                <li key={u.unit} className="pie-legend-item">
                  <span
                    className="pie-dot"
                    style={{ background: chartColor(i) }}
                  />
                  {u.unit === "不明" ? (
                    <span className="pie-legend-name muted">不明</span>
                  ) : (
                    <button
                      type="button"
                      className="pie-legend-name link-like"
                      onClick={() => onSelectUnit(u.unit)}
                      title={`${u.unit} の戦績を見る`}
                    >
                      {u.unit}
                    </button>
                  )}
                  <span className="pie-legend-val">
                    {u.battles.toLocaleString("ja-JP")}戦 ({pct}%)・勝率{" "}
                    {formatWinRate(u.winRate, u.decided)}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </Section>
    </>
  ) : undefined;
  const battleLog = outcomes.length > 0 ? (
    <DetailBattleLogSection
      count={`${yearFilter.filtered.length}件`}
      outcomes={outcomes}
      factionColors={colors}
      onSelectWarlord={onSelectWarlord}
      onSelectUnit={onSelectUnit}
      onSelectEquip={onSelectEquip}
      yearFilter={yearFilter}
    />
  ) : undefined;

  return (
    <DetailLayout
      kind="武将"
      title={name}
      icon={
        <WarlordIcon url={dbInfo?.iconUrl} size={64} className="detail-icon" />
      }
      tags={tags}
      actions={
        isAdmin ? (
          <>
            <button
              type="button"
              className="btn detail-card-btn"
              onClick={handleSaveCard}
              disabled={cardState === "saving" || summary.battles === 0}
              aria-label={
                cardState === "saving"
                  ? "戦績カードを生成中"
                  : cardState === "done"
                    ? "戦績カードを保存しました"
                    : cardState === "error"
                      ? "戦績カードの保存に失敗しました"
                      : "戦績カードを画像として保存"
              }
              title="戦績カードを画像として保存（クリップボードにもコピー）"
            >
              <DownloadIcon />
              <span>
                {cardState === "saving"
                  ? "生成中…"
                  : cardState === "done"
                    ? "保存しました"
                    : cardState === "error"
                      ? "失敗しました"
                      : "カード保存"}
              </span>
            </button>
            {onToggleWatch && (
              <button
                type="button"
                className={"btn detail-watch" + (isWatched ? " active" : "")}
                onClick={() => onToggleWatch(name)}
                aria-pressed={isWatched}
                aria-label={
                  isWatched
                    ? "ウォッチリストから外す"
                    : "ウォッチリストに追加"
                }
                title={
                  isWatched
                    ? "ウォッチリストから外す"
                    : "ウォッチリストに追加"
                }
              >
                <StarIcon filled={isWatched} />
                <span>{isWatched ? "ウォッチ中" : "ウォッチ"}</span>
              </button>
            )}
          </>
        ) : undefined
      }
      onBack={onBack}
      profile={<AbilityStats warlord={dbInfo} />}
      summary={
        outcomes.length > 0 ? <DetailSummary summary={summary} sides={sides} antiSummary={anti} /> : undefined
      }
      emptyState={emptyState}
      sections={sections}
      battleLog={battleLog}
    />
  );
}
