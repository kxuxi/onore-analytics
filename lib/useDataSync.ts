"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { BattleRecord, WarlordMap } from "./types";
import type { FactionColorMap } from "./factionColors";
import {
  fetchState,
  fetchStateVersions,
  fetchTerms,
  fetchFactionColors,
  type StateResponse,
} from "./api";

/** 全期を順に読み集めた武将と戦闘履歴（武将詳細の入賞タグ＝全期間集計用）。 */
export interface AllTermsState {
  db: WarlordMap;
  log: BattleRecord[];
}

export interface DataSyncState {
  db: WarlordMap;
  setDb: Dispatch<SetStateAction<WarlordMap>>;
  battleLog: BattleRecord[];
  setBattleLog: Dispatch<SetStateAction<BattleRecord[]>>;
  /** 戦闘履歴に存在する期番号の一覧（新しい順）。期セレクタ用。 */
  terms: number[];
  factionColors: FactionColorMap;
  setFactionColors: Dispatch<SetStateAction<FactionColorMap>>;
  /** 期一覧・国カラーの初回取得が完了したか（画面の初期化が可能になる）。 */
  hydrated: boolean;
  /** 選択中の期の戦闘履歴を取得中か（期切り替え時のスピナー用）。 */
  logLoading: boolean;
  loadError: boolean;
  refreshing: boolean;
  reload: () => void;
  refresh: () => Promise<void>;
  /**
   * 全期の武将と戦闘履歴を、期ごとのキャッシュから1期ずつ順に読み集める
   * （武将詳細の入賞タグ＝全期間集計用）。初回だけ読み、結果をキャッシュする。
   */
  loadAllTerms: () => Promise<AllTermsState>;
}

/**
 * 共有DBと戦闘履歴の取得・更新を管理するフック。
 * 起動時は「期一覧」と「国カラー」だけを取得し、武将と戦闘履歴は selectedTerm に追従して
 * その期の分だけを取得する（全期間を一度に取得する手段はない）。
 */
export function useDataSync(
  selectedTerm: number | "all" | null,
  pushToast: (kind: "success" | "error", message: string) => void
): DataSyncState {
  const [db, setDb] = useState<WarlordMap>({});
  const [battleLog, setBattleLog] = useState<BattleRecord[]>([]);
  const [terms, setTerms] = useState<number[]>([]);
  const [factionColors, setFactionColors] = useState<FactionColorMap>({});
  const [hydrated, setHydrated] = useState(false);
  const [logLoading, setLogLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  // 全期を読み集めた結果のキャッシュ（手動更新のたびに無効化する）。
  const allTermsCache = useRef<Promise<AllTermsState> | null>(null);

  // 初回・再試行時: 期一覧と国カラー（いずれも軽量）を取得する。
  useEffect(() => {
    let active = true;
    setLoadError(false);
    setHydrated(false);
    Promise.all([fetchTerms(), fetchFactionColors()])
      .then(([termList, colors]) => {
        if (!active) return;
        setTerms(termList);
        setFactionColors(colors);
      })
      .catch(() => {
        if (!active) return;
        setLoadError(true);
        pushToast("error", "データの読み込みに失敗しました");
      })
      .finally(() => {
        if (active) setHydrated(true);
      });
    return () => {
      active = false;
    };
  }, [reloadKey, pushToast]);

  // 選択中の期に追従して、その期の武将と戦闘履歴を取得する。
  useEffect(() => {
    if (typeof selectedTerm !== "number") return;
    let active = true;
    setLogLoading(true);
    fetchState(selectedTerm)
      .then((state) => {
        if (!active) return;
        setDb(state.db);
        setBattleLog(state.log);
      })
      .catch(() => {
        if (!active) return;
        setLoadError(true);
        pushToast("error", "戦闘履歴の読み込みに失敗しました");
      })
      .finally(() => {
        if (active) setLogLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedTerm, reloadKey, pushToast]);

  /** 読み込み失敗時の再試行（期一覧から取り直す）。 */
  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  /** 現在の期の状態を手動で再取得して最新化する（登録・削除後にも使う）。 */
  const refresh = useCallback(async () => {
    if (typeof selectedTerm !== "number") return;
    setRefreshing(true);
    try {
      const [state, colors] = await Promise.all([
        fetchState(selectedTerm),
        fetchFactionColors(),
      ]);
      setDb(state.db);
      setBattleLog(state.log);
      setFactionColors(colors);
      allTermsCache.current = null;
      pushToast("success", "最新の状態に更新しました");
    } catch {
      pushToast("error", "更新に失敗しました");
    } finally {
      setRefreshing(false);
    }
  }, [selectedTerm, pushToast]);

  /** 全期の武将と戦闘履歴（武将詳細の入賞タグ用）。期ごとのキャッシュから順に読む。 */
  const loadAllTerms = useCallback(() => {
    if (!allTermsCache.current) {
      const pending = (async (): Promise<AllTermsState> => {
        // 版は戦闘履歴か武将のある期すべてに付くので、その期を新しい順に読む。
        const versions = await fetchStateVersions();
        const terms = Array.from(versions.keys()).sort((a, b) => b - a);
        const states: { term: number; state: StateResponse }[] = [];
        // 1期ずつ順に読む。各期は版つき URL なので CDN／ブラウザのキャッシュから返る。
        for (const term of terms) {
          states.push({ term, state: await fetchState(term, versions.get(term)) });
        }
        // 古い期から順に並べる。名寄せ（normalizationMap）は同名の武将を後に出た方で
        // 上書きするため、新しい期の家名が優先される（並び順で結果が揺れないよう固定する）。
        const db: WarlordMap = {};
        const log: BattleRecord[] = [];
        for (const { state } of states.sort((a, b) => a.term - b.term)) {
          Object.assign(db, state.db);
          for (const record of state.log) log.push(record);
        }
        return { db, log };
      })();
      allTermsCache.current = pending;
      // 失敗したら次回やり直せるようにキャッシュを捨てる。
      pending.catch(() => {
        if (allTermsCache.current === pending) allTermsCache.current = null;
      });
    }
    return allTermsCache.current;
  }, []);

  return {
    db,
    setDb,
    battleLog,
    setBattleLog,
    terms,
    factionColors,
    setFactionColors,
    hydrated,
    logLoading,
    loadError,
    refreshing,
    reload,
    refresh,
    loadAllTerms,
  };
}
