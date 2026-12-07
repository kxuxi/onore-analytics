/**
 * 武将ランキングの表示状態（開いている指標・絞り込み・スクロール位置）の控え。
 *
 * ランキングから武将詳細へ移るとランキングの画面は破棄されるため、
 * 戻ったときに直前の画面を復元できるよう、ページ内のメモリに控えておく。
 * 別のタブへ移ったときは {@link resetMetricsView} で忘れ、次はサマリーから開く。
 * 再読み込みでは消える（保存はしない）。
 */
export interface MetricsViewState {
  /** null = サマリー（各指標の上位）、それ以外 = その指標の詳細。 */
  activeMetric: string | null;
  minContacts: number;
  query: string;
  faction: string;
  branch: string;
  warlordTypes: string[];
  excludePoliticians: boolean;
  showFilter: boolean;
  periodKey: string;
  /** 武将詳細へ移る直前のスクロール位置。 */
  scrollY: number;
}

let saved: MetricsViewState | null = null;

export function readMetricsView(): MetricsViewState | null {
  return saved;
}

export function saveMetricsView(state: MetricsViewState): void {
  saved = state;
}

export function resetMetricsView(): void {
  saved = null;
}
