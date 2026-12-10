"use client";

import { WarlordIcon } from "@/components/WarlordIcon";
import { useId, useMemo, useState } from "react";
import type { BattleRecord, WarlordMap } from "@/lib/types";
import { copyText } from "@/lib/copyText";
import { latestUnitByWarlord, warlordNamesInLog } from "@/lib/stats";
import { parseWarlordStats, extractRankingIcons } from "@/lib/warlordStats";
import { displayWarlordType } from "@/lib/warlordType";
import { factionBadgeStyle, type FactionColorMap } from "@/lib/factionColors";
import { EmptyState } from "@/components/EmptyState";
import { FilterSelect } from "@/components/FilterSelect";
import { FilterPanel, type ActiveFilter } from "@/components/FilterPanel";
import { SearchBox } from "@/components/SearchBox";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  ImportMessage,
  ImportPreview,
  type ImportMessageValue,
} from "@/components/ImportFeedback";

interface Props {
  db: WarlordMap;
  /** 選択中の期の戦闘ログ。武将ごとの「その期で最後に使った兵種」を出すのに使う。 */
  log: BattleRecord[];
  colors: FactionColorMap;
  onSelectWarlord: (name: string) => void;
  onSelectFaction: (name: string) => void;
  /** ランキングから解析した能力値を取り込む。更新/新規件数を返す。 */
  onImportStats: (
    stats: ReturnType<typeof parseWarlordStats>["stats"],
    skipped: number
  ) => Promise<{ updated: number; created: number }>;
}

/** 並び替えできる列キー（updatedAt は既定の更新日時順）。 */
type SortKey =
  | "faction"
  | "name"
  | "type"
  | "branch"
  | "unit"
  | "lastActionAt"
  | "updatedAt";

/** ローカル登録時刻（ミリ秒）を「YY/MM/DD HH:mm」形式に整形する。 */
function formatUpdatedAt(ms: number): string {
  if (!ms) return "-";
  return new Date(ms).toLocaleString("ja-JP", {
    year: "2-digit",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function DbTab({ db, log, colors, onSelectWarlord, onSelectFaction, onImportStats }: Props) {
  const [keyword, setKeyword] = useState("");
  const [faction, setFaction] = useState("");
  const [type, setType] = useState("");
  const [branch, setBranch] = useState("");
  const [unit, setUnit] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("updatedAt");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [copied, setCopied] = useState(false);
  const [showFilter, setShowFilter] = useState(true);
  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState("");
  // 貼り付け時のクリップボード HTML から拾った 武将名 → アイコンURL。
  const [importIcons, setImportIcons] = useState<Map<string, string>>(
    () => new Map()
  );
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState<ImportMessageValue | null>(null);
  const importId = useId();
  const importIds = {
    toggle: `${importId}-toggle`,
    body: `${importId}-body`,
    input: `${importId}-input`,
    hint: `${importId}-hint`,
    preview: `${importId}-preview`,
    result: `${importId}-result`,
  };

  // 選択中の期のログから、武将ごとの「その期で最後に使った兵種」を求める。
  const latestUnits = useMemo(() => latestUnitByWarlord(log, db), [log, db]);
  // その期に一度でも戦闘した武将。能力値の取り込みだけで登録された武将は一覧に出さない。
  const fought = useMemo(() => warlordNamesInLog(log), [log]);

  const all = useMemo(() => {
    // 同じ household を持つ武将をグループ化して、最新の武将だけを表示する。
    const byHousehold = new Map<string, typeof db[string]>();
    const noHousehold: typeof db[string][] = [];
    for (const w of Object.values(db)) {
      if (!fought.has(w.name)) continue;
      if (!w.household) {
        noHousehold.push(w);
      } else {
        const existing = byHousehold.get(w.household);
        if (!existing || w.updatedAt > existing.updatedAt) {
          byHousehold.set(w.household, w);
        }
      }
    }
    // 名前が同じでも前の期の兵種を引きずらないよう、その期の最新兵種で上書きする。
    return [...byHousehold.values(), ...noHousehold].map((w) => {
      const latest = latestUnits.get(w.name);
      if (!latest) return w;
      return {
        ...w,
        branch: latest.branch || w.branch,
        unit: latest.unit || w.unit,
      };
    });
  }, [db, latestUnits, fought]);

  // 各項目の選択肢（出現する値を昇順で）
  const options = useMemo(() => {
    const collect = (pick: (w: (typeof all)[number]) => string | undefined) =>
      Array.from(
        new Set(
          all
            .map((w) => pick(w)?.trim())
            .filter((v): v is string => !!v)
        )
      ).sort((a, b) => a.localeCompare(b, "ja"));
    return {
      faction: collect((w) => w.faction),
      type: collect((w) => w.type),
      branch: collect((w) => w.branch),
      unit: collect((w) => w.unit),
    };
  }, [all]);

  const filtered = useMemo(() => {
    // 武将名検索は大文字小文字を区別しない（他タブと挙動を揃える）。
    const k = keyword.trim().toLowerCase();
    const list = all.filter((w) => {
      if (k && !w.name.toLowerCase().includes(k)) return false;
      if (faction && w.faction !== faction) return false;
      if (type && w.type !== type) return false;
      if (branch && w.branch !== branch) return false;
      if (unit && w.unit !== unit) return false;
      return true;
    });
    const dir = sortDir === "asc" ? 1 : -1;
    const strOf = (w: (typeof all)[number]): string => {
      switch (sortKey) {
        case "faction":
          return w.faction ?? "";
        case "name":
          return w.name;
        case "type":
          return w.type;
        case "branch":
          return w.branch;
        case "unit":
          return w.unit ?? "";
        case "lastActionAt":
          return w.lastActionAt ?? "";
        default:
          return "";
      }
    };
    return [...list].sort((a, b) => {
      if (sortKey === "updatedAt") return (a.updatedAt - b.updatedAt) * dir;
      const av = strOf(a);
      const bv = strOf(b);
      // 空値は並び順に関わらず常に末尾へ。
      if (!av && bv) return 1;
      if (av && !bv) return -1;
      if (!av && !bv) return a.name.localeCompare(b.name, "ja");
      const c = av.localeCompare(bv, "ja");
      return c !== 0 ? c * dir : a.name.localeCompare(b.name, "ja");
    });
  }, [all, keyword, faction, type, branch, unit, sortKey, sortDir]);

  const toggleSort = (key: SortKey) => {
    if (key === sortKey) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      // 既定は文字列=昇順、更新日時=降順。
      setSortDir(key === "updatedAt" ? "desc" : "asc");
    }
  };

  const hasFilter = !!(keyword || faction || type || branch || unit);
  // 検索ボックスとは別に管理するドロップダウン系の絞り込み（フィルターボタンの強調用）。
  const hasDropdownFilter = !!(faction || type || branch || unit);

  const clearFilters = () => {
    setKeyword("");
    setFaction("");
    setType("");
    setBranch("");
    setUnit("");
  };
  const activeFilters: ActiveFilter[] = [
    ...(faction
      ? [
          {
            key: "faction",
            label: "国",
            value: faction,
            onRemove: () => setFaction(""),
          },
        ]
      : []),
    ...(type
      ? [
          {
            key: "type",
            label: "タイプ",
            value: type,
            onRemove: () => setType(""),
          },
        ]
      : []),
    ...(branch
      ? [
          {
            key: "branch",
            label: "兵種タイプ",
            value: branch,
            onRemove: () => setBranch(""),
          },
        ]
      : []),
    ...(unit
      ? [
          {
            key: "unit",
            label: "兵種名",
            value: unit,
            onRemove: () => setUnit(""),
          },
        ]
      : []),
  ];

  // 貼り付け内容を即時解析し、送信前に有効件数と除外行数を示す。
  const importPreview = useMemo(
    () => parseWarlordStats(importText),
    [importText]
  );
  // 今回の貼り付けで取り込める行のうち、アイコンが見つかった件数。
  const importIconCount = useMemo(
    () =>
      importPreview.stats.filter((s) => importIcons.has(s.name)).length,
    [importPreview, importIcons]
  );

  // ランキング表を貼り付けて能力値を取り込む。
  const handleImport = async () => {
    if (importing) return;
    const { stats, parsed, skipped } = importPreview;
    if (parsed === 0) {
      setImportMsg({
        kind: "error",
        text:
          "取り込める行がありませんでした。ランキング表をタブ区切りのままコピーして貼り付けてください。",
      });
      return;
    }
    setImporting(true);
    setImportMsg(null);
    try {
      const withIcons = stats.map((s) => {
        const iconUrl = importIcons.get(s.name);
        return iconUrl ? { ...s, iconUrl } : s;
      });
      const { updated, created } = await onImportStats(withIcons, skipped);
      const parts = [`${updated}件更新`, `${created}件新規`];
      if (skipped > 0) parts.push(`${skipped}行スキップ`);
      setImportMsg({ kind: "ok", text: `取り込み完了：${parts.join(" / ")}` });
      setImportText("");
      setImportIcons(new Map());
    } catch (e) {
      setImportMsg({
        kind: "error",
        text: e instanceof Error ? e.message : "取り込みに失敗しました",
      });
    } finally {
      setImporting(false);
    }
  };

  // 絞り込み中の一覧をタブ区切り（TSV）でクリップボードへコピーする。
  const handleCopyTsv = async () => {
    if (filtered.length === 0) return;
    const header = [
      "国",
      "武将名",
      "タイプ",
      "兵種タイプ",
      "兵種名",
      "行動時間",
      "更新日時",
    ].join("\t");
    const lines = filtered.map((w) =>
      [
        w.faction ?? "",
        w.name,
        w.type,
        w.branch,
        w.unit ?? "",
        w.lastActionAt ?? "",
        formatUpdatedAt(w.updatedAt),
      ].join("\t")
    );
    const ok = await copyText([header, ...lines].join("\n"));
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    }
  };

  return (
    <section className="panel">
      <PageHeader
        title="DB確認"
        description="登録済みの武将を検索・並べ替えし、能力値の取り込みやTSVコピーを行います。改名した武将は家督名が登録されている場合のみ同一人物として名寄せされます（家督名なしの同名は別人として扱います）。"
      />

      <div className="import-block">
        <button
          type="button"
          className={"btn import-toggle" + (showImport ? " active" : "")}
          onClick={() => setShowImport((v) => !v)}
          aria-expanded={showImport}
          aria-controls={importIds.body}
          id={importIds.toggle}
        >
          <span>ステータス取り込み</span>
        </button>
        {showImport && (
          <fieldset
            id={importIds.body}
            className="import-body"
            aria-busy={importing}
          >
            <legend className="import-legend">武将能力値の取り込み</legend>
            <p id={importIds.hint} className="import-hint">
              武将ランキング表をコピーして、そのまま貼り付けてください。武力・知力・統率力・政治力・計略・自己PR・アイコン を各武将ページへ反映します。
            </p>
            <label className="import-label" htmlFor={importIds.input}>
              武将ランキング表の貼り付け
            </label>
            <textarea
              id={importIds.input}
              className="import-box"
              value={importText}
              aria-label="武将ランキング表の貼り付け"
              aria-describedby={[
                importIds.hint,
                importText.trim() ? importIds.preview : "",
                importMsg ? importIds.result : "",
              ]
                .filter(Boolean)
                .join(" ")}
              placeholder={
                "順位\t名前\t武力\t知力\t統率力\t政治力\t計略\t資金\t兵糧\t年齢\t勝率\t仕官月数\t自己PR\t階級\t国名\n（ランキング表をタブ区切りのまま貼り付け）"
              }
              onPaste={(e) => {
                // 表をコピーすると画像は text/plain から落ちるため、HTML からアイコンを拾う。
                const html = e.clipboardData.getData("text/html");
                if (html) {
                  const found = extractRankingIcons(html);
                  setImportIcons(
                    (cur) => new Map([...Array.from(cur), ...Array.from(found)])
                  );
                }
              }}
              onChange={(e) => {
                setImportText(e.target.value);
                setImportMsg(null);
              }}
              spellCheck={false}
            />
            {importText.trim() && (
              <ImportPreview
                id={importIds.preview}
                parsed={importPreview.parsed}
                skipped={importPreview.skipped}
              />
            )}
            {importText.trim() && importIconCount > 0 && (
              <p className="import-hint">
                アイコン {importIconCount.toLocaleString("ja-JP")}件も取り込みます
              </p>
            )}
            <div className="import-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleImport}
                disabled={importing || !importText.trim()}
              >
                {importing ? "取り込み中…" : "取り込む"}
              </button>
              <ImportMessage
                id={importIds.result}
                message={importMsg}
                announceSuccess={false}
              />
            </div>
          </fieldset>
        )}
      </div>

      <div className="stat-grid">
        <div className="stat">
          <div className="label">登録武将数</div>
          <div className="value">{all.length.toLocaleString("ja-JP")}</div>
        </div>
        <div className="stat">
          <div className="label">絞り込み結果</div>
          <div className="value">{filtered.length.toLocaleString("ja-JP")}</div>
        </div>
      </div>

      <FilterPanel
        id="db-filters"
        search={
          <SearchBox
            value={keyword}
            onChange={setKeyword}
            placeholder="武将名で絞り込み"
          />
        }
        expanded={showFilter}
        onToggle={() => setShowFilter((visible) => !visible)}
        toggleActive={showFilter || hasDropdownFilter}
        hasActiveFilters={hasFilter}
        onClear={clearFilters}
        activeFilters={activeFilters}
        resultText={
          hasFilter
            ? `全${all.length.toLocaleString("ja-JP")}件中 ${filtered.length.toLocaleString("ja-JP")}件`
            : `全${all.length.toLocaleString("ja-JP")}件`
        }
      >
        <FilterSelect
          label="国"
          value={faction}
          options={options.faction}
          onChange={setFaction}
          emptyLabel="すべて"
        />
        <FilterSelect
          label="タイプ"
          value={type}
          options={options.type}
          onChange={setType}
          emptyLabel="すべて"
        />
        <FilterSelect
          label="兵種タイプ"
          value={branch}
          options={options.branch}
          onChange={setBranch}
          emptyLabel="すべて"
        />
        <FilterSelect
          label="兵種名"
          value={unit}
          options={options.unit}
          onChange={setUnit}
          emptyLabel="すべて"
        />
      </FilterPanel>

      <div className="db-sort-mobile">
        <FilterSelect
          label="並び替え"
          value={sortKey}
          options={[
            { value: "updatedAt", label: "更新日時" },
            { value: "faction", label: "国" },
            { value: "name", label: "武将名" },
            { value: "type", label: "タイプ" },
            { value: "branch", label: "兵種タイプ" },
            { value: "unit", label: "兵種名" },
            { value: "lastActionAt", label: "行動時間" },
          ]}
          onChange={(value) => {
            const key = value as SortKey;
            setSortKey(key);
            setSortDir(key === "updatedAt" ? "desc" : "asc");
          }}
        />
        <button
          type="button"
          className="btn db-sort-dir"
          onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
          aria-label={
            sortDir === "asc" ? "昇順（押すと降順）" : "降順（押すと昇順）"
          }
        >
          {sortDir === "asc" ? "昇順 ▲" : "降順 ▼"}
        </button>
      </div>

      <div className="row">
        <button
          type="button"
          className="btn"
          onClick={handleCopyTsv}
          disabled={filtered.length === 0}
        >
          {copied ? "コピーしました" : "結果をコピー(TSV)"}
        </button>
      </div>

      <div className="table-wrap">
        {filtered.length === 0 ? (
          <EmptyState>
            {all.length === 0
              ? "まだ登録された武将はありません。"
              : "条件に一致する武将がいません。"}
          </EmptyState>
        ) : (
          <table className="table-card">
            <caption className="sr-only">
              登録済み武将の所属国、タイプ、兵種、行動時間、更新日時の一覧
            </caption>
            <thead>
              <tr>
                <SortableTh label="国" field="faction" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                <SortableTh label="武将名" field="name" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                <SortableTh label="タイプ" field="type" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                <SortableTh label="兵種タイプ" field="branch" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                <SortableTh label="兵種名" field="unit" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                <SortableTh label="行動時間" field="lastActionAt" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                <SortableTh label="更新日時" field="updatedAt" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
              </tr>
            </thead>
            <tbody>
              {filtered.map((w) => (
                <tr key={w.name}>
                  <td data-label="国">
                    {w.faction ? (
                      <button
                        type="button"
                        className="tag faction faction-link"
                        style={factionBadgeStyle(w.faction, colors)}
                        onClick={() => onSelectFaction(w.faction!)}
                        title={`${w.faction} の成績を見る`}
                      >
                        {w.faction}
                      </button>
                    ) : (
                      <span className="muted">-</span>
                    )}
                  </td>
                  <td className="cell-title">
                    <button
                      type="button"
                      className="link-like db-name"
                      onClick={() => onSelectWarlord(w.name)}
                      title={`${w.name} の戦績を見る`}
                    >
                      <WarlordIcon url={w.iconUrl} size={32} />
                      {w.name}
                    </button>
                  </td>
                  <td data-label="タイプ">
                    <span className="tag type">{displayWarlordType(w)}</span>
                  </td>
                  <td data-label="兵種タイプ">
                    <span className="tag branch">{w.branch}</span>
                  </td>
                  <td data-label="兵種名">
                    {w.unit ? (
                      <span className="tag unit">{w.unit}</span>
                    ) : (
                      <span className="muted">-</span>
                    )}
                  </td>
                  <td className="muted" data-label="行動時間" style={{ fontSize: 12 }}>
                    {w.lastActionAt ?? "-"}
                  </td>
                  <td className="muted" data-label="更新日時" style={{ fontSize: 12 }}>
                    {formatUpdatedAt(w.updatedAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}

/** 並び替え可能な見出しセル。クリックで昇順／降順をトグルする。 */
function SortableTh({
  label,
  field,
  sortKey,
  sortDir,
  onSort,
}: {
  label: string;
  field: SortKey;
  sortKey: SortKey;
  sortDir: "asc" | "desc";
  onSort: (k: SortKey) => void;
}) {
  const active = sortKey === field;
  return (
    <th
      aria-sort={
        active ? (sortDir === "asc" ? "ascending" : "descending") : "none"
      }
    >
      <button type="button" className="th-sort" onClick={() => onSort(field)}>
        <span>{label}</span>
        <span className="th-sort-ind" aria-hidden>
          {active ? (sortDir === "asc" ? "▲" : "▼") : "↕"}
        </span>
      </button>
    </th>
  );
}
