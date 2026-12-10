import type { Warlord } from "./types";

/**
 * テキストを 1 戦闘ごとのセグメントに分割する。
 * 区切りは「【N戦目】」「【壁戦】」マーカー。改行の有無に依存せず、マーカーの
 * 直前で分割するため、マークダウン形式で複数戦が 1 行に連結されていても対応できる。
 */
export function splitBattleSegments(text: string): string[] {
  return text
    .replace(/\r/g, "")
    .split(/(?=【(?:[^】]*戦目|壁戦)】)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/**
 * 全角の数字・日時区切りを半角へ正規化する。
 * gameYear や時刻の読み取りなど、数値を扱う側で全角（例: `１７００年４月`、
 * `０４／１２ １２：００`）で貼られた履歴からも値を取り出せるようにするヘルパー。
 * 全角数字（０-９）・スラッシュ（／）・コロン（：）のみを対象とし、それ以外の文字は変えない。
 */
export function normalizeWidth(s: string): string {
  return s.replace(/[０-９／：]/g, (ch) => {
    const code = ch.charCodeAt(0);
    if (code === 0xff0f) return "/"; // 全角スラッシュ ／
    if (code === 0xff1a) return ":"; // 全角コロン ：
    return String.fromCharCode(code - 0xfee0); // ０-９ → 0-9
  });
}

/**
 * 戦闘履歴 1 行を解析しやすい形へ正規化し、含まれていれば URL を取り出す。
 *
 * ゲーム履歴をリンク付き（PC でコピー）で貼ると
 *   【N戦目】年月MM/DD HH:mm都市[出兵側 V.S. 守備側](URL)勝敗Nターンで終了
 * のように日時・都市・勝敗が詰まった形になる。`[本文](URL)` を検出した場合は
 * URL を取り出し、リンク本文を前後にスペースを足して展開する（都市と勢力名、
 * 装備と勝敗の境界がここで切れる）。
 *
 * スマホ等でコピーするとリンク記法が失われ、プレーンテキストとして
 *   【N戦目】年月MM/DD HH:mm都市勢力名 … V.S. … 武将の持つ武器勝敗Nターン
 * のように詰まって貼られる。この場合でも解析できるよう、リンクの有無に
 * 関わらずメタ部（【N戦目】/年月/月日 時刻）と勝敗・ターン数の境界を
 * 区切り直す。従来のタブ区切り形式は空白がもともと入っているため影響を受けない。
 */
export function extractBattleUrl(line: string): { line: string; url?: string } {
  const m = line.match(/\[([\s\S]*?)\]\((https?:\/\/[^)\s]+)\)/);
  let url: string | undefined;
  let work = line;
  if (m) {
    url = m[2];
    const start = m.index ?? 0;
    // リンク記法を本文に置換し、前後にスペースを補って 1 行に均す。
    work =
      line.slice(0, start) + " " + m[1] + " " + line.slice(start + m[0].length);
  }

  const normalized = work
    // 【N戦目】/【壁戦】 と直後の年月の境界（マーカーの 】 のみ。武将名に含まれる
    // 【大空】 のような 】 まで区切ると名前が割れてしまうため、戦闘マーカーに限定する。
    .replace(/((?:戦目|壁戦)】)/g, "$1 ")
    // 年月 と 月日 の境界
    .replace(/(\d+年\d+月)/g, "$1 ")
    // 時刻(HH:mm) と 都市 の境界
    .replace(/(\d{1,2}:\d{2})(?=\S)/g, "$1 ")
    // 勝敗(◯◯の勝利 / 撤退 / 敗北 / 引分) と ターン数の境界
    .replace(/(勝利|撤退|敗北|引分)(?=\d)/g, "$1 ")
    // 「Nターン」表記の境界
    .replace(/(\d+)\s*ターン/g, " $1 ターン")
    .replace(/[\s\u3000]+/g, " ")
    .trim();
  return { line: normalized, url };
}

/**
 * オリジナル兵の括弧付き表記（`*名前(兵種)` / `オリジナル兵(兵種)`）は、命名部分
 * （マーカー〜開き括弧の直前）に半角空白が含まれることがある。そのまま空白で
 * 分割すると 1 項目が複数トークンに割れて以降の項目がずれてしまう。分割前に
 * この構文内の空白を取り除いて 1 トークンにまとめることで項目ずれを防ぐ。
 *
 * 反対側の武将（V.S. の先）の括弧まで巻き込まないよう、V.S. 区切りは跨がない。
 * マーカーは項目の先頭にあるものだけを対象にし、命名部分に閉じ括弧を含めない。
 * 家名「(*^^*)家」のように項目の途中にある * から、後ろの装備「オリジナル(対人武器)」
 * までを 1 トークンに巻き込んで項目が足りなくなるのを防ぐ。
 * 命名部分は次の目印（* / オリジナル兵 で始まる項目）を跨がない。名前「*信長」と
 * オリジナル兵「*天翔 龍騎兵(カノン砲)」が並んでも、後者だけをまとめる。
 */
function collapseOriginalUnitSpaces(line: string): string {
  return line.replace(
    /(?<=^|[\s\u3000])(?:\*|オリジナル兵)(?:(?!v\.?s\.?|[\s\u3000](?:\*|オリジナル兵))[^（()）])*?[（(][^（()）]*[）)](?:[ \t\u3000]*[（(][^（()）]*[）)])*/gi,
    (matched) => matched.replace(/[\s\u3000]+/g, "")
  );
}

/**
 * 戦闘行を空白（タブ/半角/全角）区切りのトークンに分解する。
 * 分割前に collapseOriginalUnitSpaces でオリジナル兵の括弧付き表記を 1 トークンへ寄せ、
 * 命名に半角空白が含まれていても以降の項目がずれないようにする。
 */
function tokenizeBattleLine(raw: string): string[] {
  // \u307e\u305a\u306f\u305d\u306e\u307e\u307e\u5206\u5272\u3057\u3001\u4e21\u5074\u306e\u9805\u76ee\u304c\u6b63\u3057\u3044\u4f4d\u7f6e\u306b\u53ce\u307e\u308c\u3070\u305d\u308c\u3092\u4f7f\u3046\u3002
  // \u540d\u524d\u30fb\u5bb6\u540d\u30fb\u56fd\u540d\u304c\u300c*\u300d\u3067\u59cb\u307e\u308b\u6b66\u5c06\uff08\u4f8b: \u300c*\u304f\u307e\u30e2\u30f3\u300d\uff09\u3092\u3001\u5f8c\u308d\u306e\u62ec\u5f27\u3064\u304d\u306e
  // \u88c5\u5099\u307e\u3067\u30aa\u30ea\u30b8\u30ca\u30eb\u5175\u306e\u547d\u540d\u3068\u8aa4\u8a8d\u3057\u3066\u307e\u3068\u3081\u306a\u3044\u305f\u3081\u3002
  const plain = splitTokens(raw);
  if (sidesAligned(plain)) return plain;
  // \u53ce\u307e\u3089\u306a\u3044\u3068\u304d\u3060\u3051\u3001\u547d\u540d\u306b\u7a7a\u767d\u3092\u542b\u3080\u30aa\u30ea\u30b8\u30ca\u30eb\u5175\u3092 1 \u30c8\u30fc\u30af\u30f3\u3078\u307e\u3068\u3081\u3066\u5206\u5272\u3057\u76f4\u3059\u3002
  return splitTokens(collapseOriginalUnitSpaces(raw));
}

function splitTokens(raw: string): string[] {
  return raw
    .split(/[\s\u3000]+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
}

/**
 * V.S. \u306e\u524d\u5f8c 8 \u9805\u76ee\uff08\u3010\u58c1\u6226\u3011\u306e\u5b88\u5099\u5074\u306f 6 \u9805\u76ee\uff09\u306e \u30bf\u30a4\u30d7\u30fb\u5175\u7a2e \u304c\u65e2\u77e5\u306e\u5024\u304b\u3002
 * \u547d\u540d\u306b\u7a7a\u767d\u3092\u542b\u3080\u30aa\u30ea\u30b8\u30ca\u30eb\u5175\u3092\u305d\u306e\u307e\u307e\u5206\u5272\u3059\u308b\u3068\u9805\u76ee\u304c\u305a\u308c\u3001\u3053\u3053\u304c\u65e2\u77e5\u306e\u5024\u3067\u306a\u304f\u306a\u308b\u3002
 */
function sidesAligned(tokens: string[]): boolean {
  const vsIndex = tokens.findIndex((t) => /^v\.?s\.?$/i.test(t));
  if (vsIndex < 8) return false;
  const left = tokens.slice(vsIndex - 8, vsIndex);
  if (!KNOWN_WARLORD_TYPES.has(left[3]) || !KNOWN_BRANCHES.has(left[5])) return false;
  if (/^\u3010\u58c1\u6226\u3011/.test(tokens[0] ?? "")) return tokens[vsIndex + 4] === "\u58c1";
  const right = tokens.slice(vsIndex + 1, vsIndex + 9);
  return (
    right.length === 8 &&
    KNOWN_WARLORD_TYPES.has(right[3]) &&
    KNOWN_BRANCHES.has(right[5])
  );
}

/**
 * 戦闘履歴 1 行を解析して出兵側・守備側の武将情報を取り出す。
 *
 * 実データはタブと半角スペースが混在しており、戦闘部分は 1 つのフィールド内で
 * スペース区切りになっている:
 *   【N戦目】<TAB>年月<TAB>月日 時刻<TAB>都市<TAB>
 *   勢力名 武将名 家名 タイプ 兵種名 兵種 武将の持つ品物 武将の持つ武器 V.S. 勢力名 武将名 家名 タイプ 兵種名 兵種 武将の持つ品物 武将の持つ武器<TAB>
 *   勝敗<TAB>ターン数
 *
 * そのため区切りの種類に依存せず、行全体を空白（タブ/半角/全角）でまとめて分割し、
 * V.S. の前後 8 トークンずつを出兵側・守備側として取り出す。
 */
export function parseBattleLine(line: string): Warlord[] {
  const { line: raw } = extractBattleUrl(line.replace(/\r/g, "").trim());
  if (!raw) return [];

  // タブ・半角スペース・全角スペースをまとめて区切りにする。
  // 先にオリジナル兵の括弧付き表記を 1 トークンへ寄せてから分割する。
  const tokens = tokenizeBattleLine(raw);

  // 【N戦目】 で始まる行のみ対象
  if (tokens.length === 0 || !/^【.*戦目】/.test(tokens[0])) {
    return [];
  }

  // V.S. の位置を見つける
  const vsIndex = tokens.findIndex((t) => /^v\.?s\.?$/i.test(t));
  if (vsIndex < 0) return [];

  // 出兵側: V.S. の直前 8 トークン
  //   = 勢力名 武将名 家名 タイプ 兵種名 兵種 武将の持つ品物 武将の持つ武器
  if (vsIndex < 8) return [];
  const attacker = sliceWarlord(tokens.slice(vsIndex - 8, vsIndex));

  // 守備側: V.S. の直後 8 トークン（以降に 勝敗 / ターン数 が続く）
  if (tokens.length < vsIndex + 9) return [];
  const defender = sliceWarlord(tokens.slice(vsIndex + 1, vsIndex + 9));

  // 戦闘日時: 先頭の【N戦目】と出兵側ブロックの間にあるメタ情報のうち
  // 末尾（都市）を除いたもの（年月 月日 時刻）を最終戦闘時刻として扱う。
  const meta = tokens.slice(1, vsIndex - 8);
  const { battleAt } = splitMeta(meta);
  // 実時刻部分（例: 06/15 09:30）を行動時刻として抽出。
  const actionAt = extractActionTime(battleAt);

  const now = Date.now();
  const shared = { battleAt, lastActionAt: actionAt, updatedAt: now } as const;
  const result: Warlord[] = [];
  // 出兵側のみ actions を付ける。固定バッジは出兵の連続行動パターンにのみ適用する。
  // 守備側は lastActionAt のみ記録し、被弾表には表示されるがバッジは付かない。
  if (attacker)
    result.push({ ...attacker, ...shared, actions: actionAt ? [actionAt] : undefined });
  if (defender) result.push({ ...defender, ...shared });
  return result;
}

export interface WallAttackProfile {
  /** 壁へ出兵した武将名。 */
  name: string;
  household?: string;
  faction?: string;
  type: string;
  branch: string;
  unit?: string;
}

export interface WallAttackEvent extends WallAttackProfile {
  /** 在ゲーム年月を含む戦闘時刻。 */
  battleAt?: string;
  /** 被弾表の時間判定に使う実時刻。 */
  actionAt?: string;
}

/**
 * `【壁戦】` セグメント 1 件から出兵した武将と時刻を取り出す。
 *
 * 壁側（守備側）は通常の武将より項目が2つ少ないため、通常戦用の
 * parseBattleCard / parseBattleLine では解析できない。出兵側（攻撃側）は
 * 通常の武将と同じ8項目を持つため、そこだけを専用に読み取る。
 */
function parseWallAttackSegment(segment: string): WallAttackEvent | null {
  const { line: raw } = extractBattleUrl(segment);
  const tokens = tokenizeBattleLine(raw);
  const vsIndex = tokens.findIndex((token) => /^v\.?s\.?$/i.test(token));
  if (vsIndex < 8) return null;

  const attacker = sliceWarlord(tokens.slice(vsIndex - 8, vsIndex));
  if (!attacker) return null;

  const meta = tokens.slice(1, vsIndex - 8);
  const { battleAt } = splitMeta(meta);
  return {
    name: attacker.name,
    household: attacker.household,
    faction: attacker.faction,
    type: attacker.type,
    branch: attacker.branch,
    unit: attacker.unit,
    battleAt: battleAt || undefined,
    actionAt: extractActionTime(battleAt),
  };
}

/**
 * 通常戦の末尾へ連結保存される `【壁戦】`（複数可）から、出兵した武将と時刻を
 * すべて取り出す。被弾表では勝敗にかかわらず出兵済みとして扱うため、壁側の
 * 情報や勝敗が欠けていても出兵側だけで判定できるようにする。
 */
export function parseWallAttackEvents(line: string): WallAttackEvent[] {
  const segments = line
    .replace(/\r/g, "")
    .split(/(?=【(?:[^】]*戦目|壁戦)】)/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.startsWith("【壁戦】"));

  const events: WallAttackEvent[] = [];
  for (const segment of segments) {
    const event = parseWallAttackSegment(segment);
    if (event) events.push(event);
  }
  return events;
}

/** "1687年5月 06/15 09:30" などから "06/15 09:30" を抽出する。 */
function extractActionTime(s: string): string | undefined {
  const m = s.match(/\d{1,2}\/\d{1,2}\s+\d{1,2}:\d{2}/);
  return m ? m[0].replace(/\s+/, " ") : undefined;
}

/** トークンが日時要素（年月 / 月日 / 時刻）に見えるか。 */
function looksLikeDateTime(token: string): boolean {
  return (
    /^\d{1,2}:\d{2}$/.test(token) ||
    /^\d{1,2}\/\d{1,2}$/.test(token) ||
    /^\d+年\d+月$/.test(token)
  );
}

/**
 * 【N戦目】と出兵側ブロックの間のメタ情報を「都市」と「戦闘日時」に分ける。
 *
 * 通常は [年月, 月日, 時刻, 都市] の並びで末尾が都市だが、スマホ等で
 * リンクが失われると都市が勢力名に連結し、メタは [年月, 月日, 時刻] だけになる。
 * その場合に末尾の時刻を都市と誤認しないよう、末尾が日時要素なら都市なしとみなし
 * 全体を戦闘日時として扱う（行動時刻の抽出が効くようにする）。
 *
 * 遠征先での海戦（例: 「平戸への遠征 海戦」）は都市欄自体に空白を含み、
 * 末尾 2 トークン（「〇〇への遠征」「海戦」）に分かれる。これを 1 トークン
 * だけ都市として拾うと「への遠征」側が戦闘日時に混ざってしまうため、
 * このパターンのみ末尾 2 トークンをまとめて都市として扱う。
 */
function splitMeta(meta: string[]): { place?: string; battleAt: string } {
  if (
    meta.length > 2 &&
    meta[meta.length - 1] === "海戦" &&
    /への遠征$/.test(meta[meta.length - 2])
  ) {
    return {
      place: meta.slice(-2).join(" "),
      battleAt: meta.slice(0, -2).join(" "),
    };
  }
  if (meta.length > 1 && !looksLikeDateTime(meta[meta.length - 1])) {
    return { place: meta[meta.length - 1], battleAt: meta.slice(0, -1).join(" ") };
  }
  return { battleAt: meta.join(" ") };
}

/**
 * 末尾 8 トークン: [勢力名, 武将名, 家名, タイプ, 兵種名, 兵種, 武将の持つ品物, 武将の持つ武器]
 */
function sliceWarlord(
  block: string[]
): Omit<Warlord, "updatedAt" | "battleAt"> | null {
  if (block.length !== 8) return null;
  const [faction, name, household, type, unit, branch] = block;
  if (!name || !type || !branch) return null;
  return {
    name: name.trim(),
    household: household?.trim() || undefined,
    // 国名のプレースホルダー（なし/-/ー）は除去する。
    // 戦闘カード表示（sideFromBlock）と正規化を揃え、DBに偽の国名が残らないようにする。
    faction: cleanToken(faction),
    type: type.trim(),
    branch: branch.trim(),
    unit: normalizeUnit(unit),
  };
}

/**
 * 兵種名を整形する。
 * 先頭に `*` が付く場合（例: `*ノクスミーティア(カノン砲)`）や
 * 「オリジナル兵」と書かれている場合（例: `オリジナル兵(ドラグーン)`）は、
 * 最後の括弧（半角/全角）内のテキストを採用する（例: `カノン砲` / `ドラグーン`）。
 */
function lastParenthesizedUnit(token: string): string | undefined {
  const matches = Array.from(token.matchAll(/[（(]([^（()）]*)[）)]/g));
  return matches[matches.length - 1]?.[1].trim() || undefined;
}

function normalizeUnit(unit: string | undefined): string | undefined {
  const u = unit?.trim();
  if (!u) return undefined;
  if (u.startsWith("*") || u.includes("オリジナル兵")) {
    const baseUnit = lastParenthesizedUnit(u);
    if (baseUnit) return baseUnit;
  }
  return u;
}

/**
 * 複数行をまとめてパース。
 * 返り値は「最新が後勝ち」になるよう順序通り並んだ Warlord 配列。
 */
export function parseBattleLog(text: string): Warlord[] {
  const out: Warlord[] = [];
  for (const seg of splitBattleSegments(text)) {
    out.push(...parseBattleLine(seg));
  }
  return out;
}

export interface BattleEntry {
  /** 生の行テキスト（前後空白除去済み） */
  line: string;
  /** 戦闘時刻（例: 1687年5月 06/15 09:30） */
  time?: string;
  /** この行から取り出した武将 */
  warlords: Warlord[];
}

/** 取り込めなかった（項目の過不足がある）戦闘セグメント。 */
export interface RejectedBattle {
  /** 該当セグメントの生テキスト。 */
  segment: string;
  /** 例: "1戦目"。判別できなければ undefined。 */
  battleNo?: string;
  /** 取り込めなかった理由（利用者向けメッセージ）。 */
  reason: string;
}

/** 解析結果（取り込めた行と、項目の過不足で弾いた行）。 */
export interface BattleParseResult {
  entries: BattleEntry[];
  /** 項目数が想定と合わず取り込めなかった戦闘。 */
  rejected: RejectedBattle[];
}

/** セグメントが戦闘エントリの体裁（【N戦目】または【壁戦】で始まる）かどうか。 */
function looksLikeBattleSegment(seg: string): boolean {
  return /^【(?:[^】]*戦目|壁戦)】/.test(seg.trim());
}

/** 【N戦目】/【壁戦】 から戦目番号（例: "1戦目" / "壁戦"）を取り出す。 */
function battleNoOf(seg: string): string | undefined {
  const m = seg.trim().match(/^【([^】]*(?:戦目|壁戦))】/);
  return m ? m[1] : undefined;
}

/**
 * 戦闘エントリの体裁だが取り込めなかった理由を、項目（トークン）数から判定する。
 * 出兵側・守備側はそれぞれ 8 項目（勢力名 武将名 家名 タイプ 兵種名 兵種 武将の持つ品物 武将の持つ武器）
 * が必要で、これに過不足があると登録できない。
 */
function battleRejectReason(seg: string): string {
  const { line: raw } = extractBattleUrl(seg.replace(/\r/g, "").trim());
  const tokens = tokenizeBattleLine(raw);
  const vsIndex = tokens.findIndex((t) => /^v\.?s\.?$/i.test(t));
  if (vsIndex < 0) return "「V.S.」の区切りが見つかりません";
  if (vsIndex < 8) return "出兵側の項目数が不足しています";
  if (tokens.length < vsIndex + 9) return "守備側の項目数が不足しています";
  return "必須項目（武将名・タイプ・兵種）が空です";
}

/**
 * 複数行をパースし、取り込めた行と「項目の過不足で取り込めなかった行」を
 * 分けて返す。戦闘エントリの体裁（【N戦目】/【壁戦】で始まる）でない断片は対象外。
 *
 * 【壁戦】は通常戦と違って守備側（壁）が8項目に満たないため、通常戦と同じ
 * parseBattleLine では出兵側ごと弾かれてしまう。城への遠征などで【壁戦】が
 * 直前の【N戦目】と連結せず単独のセグメントになった場合でも取りこぼさない
 * よう、出兵側だけを読み取る専用ルートを使う。
 */
export function parseBattleEntriesChecked(text: string): BattleParseResult {
  const entries: BattleEntry[] = [];
  const rejected: RejectedBattle[] = [];
  for (const seg of splitBattleSegments(text)) {
    // 前置きのメモ等、戦闘エントリの体裁でない断片は検証対象にしない。
    if (!looksLikeBattleSegment(seg)) continue;

    if (/^【壁戦】/.test(seg.trim())) {
      const event = parseWallAttackSegment(seg);
      if (!event) {
        rejected.push({
          segment: seg,
          battleNo: battleNoOf(seg),
          reason: battleRejectReason(seg),
        });
        continue;
      }
      const warlord: Warlord = {
        name: event.name,
        household: event.household,
        faction: event.faction,
        type: event.type,
        branch: event.branch,
        unit: event.unit,
        battleAt: event.battleAt,
        lastActionAt: event.actionAt,
        actions: event.actionAt ? [event.actionAt] : undefined,
        updatedAt: Date.now(),
      };
      entries.push({ line: seg, time: event.battleAt, warlords: [warlord] });
      continue;
    }

    const warlords = parseBattleLine(seg);
    if (warlords.length === 0) {
      // 戦闘の体裁だが出兵側／守備側の項目数が想定と合わない（過不足）。
      rejected.push({
        segment: seg,
        battleNo: battleNoOf(seg),
        reason: battleRejectReason(seg),
      });
      continue;
    }
    // seg はマークダウンのリンク（URL）を含む原文のまま保持し、
    // 保存・表示時に URL を取り出せるようにする。
    entries.push({
      line: seg,
      time: warlords[0]?.battleAt,
      warlords,
    });
  }
  return { entries, rejected };
}

/**
 * 複数行をパースし、解析できた行ごとに
 * 生テキスト・戦闘時刻・武将情報をまとめて返す。
 */
export function parseBattleEntries(text: string): BattleEntry[] {
  return parseBattleEntriesChecked(text).entries;
}

/** 勝者側 */
export type BattleWinner = "left" | "right" | "draw" | "retreat" | "unknown";

/** カード表示用の片側（出兵側 / 守備側）情報 */
export interface BattleSide {
  faction?: string;
  name: string;
  family?: string;
  type: string;
  /** 兵種名（`*` 付きの特殊兵種を含む生テキスト） */
  unit?: string;
  branch: string;
  /** 装備（空・プレースホルダーは除去済み。[武将の持つ品物, 武将の持つ武器] の順） */
  equips: string[];
  /** 武将の持つ品物（ゲームの武将の持つ品物列）。空・プレースホルダーは undefined。 */
  equip1?: string;
  /** 武将の持つ武器（ゲームの武将の持つ武器列）。空・プレースホルダーは undefined。 */
  equip2?: string;
}

/**
 * 【壁戦】の守備側（壁）かどうか。壁は国を守るNPC的な城壁で、プレイヤーの
 * 武将ではないため、武将単位の集計（ランキング等）からは除外する対象。
 *
 * 注意: branch === "壁" だけでは判定できない。「ぬりかべ」等、branch が
 * "壁" になる実在武将の兵種も存在するため、片側だけでは NPC の壁か実在
 * 武将かを区別できない。武将単位の集計から除外したい場合は、カード全体が
 * 【壁戦】かどうかを見る `isWallBattle` を使うこと。
 */
export function isWallSide(side: BattleSide): boolean {
  return side.branch === "壁";
}

/**
 * カード全体が【壁戦】（国の城壁への攻撃）かどうか。
 * 【壁戦】は守備側が常にNPCの守備隊であり、実在武将同士の通常戦とは
 * 区別できる唯一の確実な手掛かりが battleNo（"壁戦"）そのもの。
 * 武将個人の勝敗集計からはこの単位で除外する。
 */
export function isWallBattle(card: BattleCard): boolean {
  return card.battleNo === "壁戦";
}

/** 既知の武将タイプ。これ以外が type に入っていたらトークンずれの疑い。 */
export const KNOWN_WARLORD_TYPES = new Set([
  "武特", "知特", "統特",
  "武統", "統武", "武知", "知武", "武政", "政武",
  "統知", "知統", "統政", "政統", "知政", "政知",
  "政治家", "謎", "戦闘狂",
]);

/** 既知の兵種。これ以外が branch に入っていたらトークンずれの疑い。 */
export const KNOWN_BRANCHES = new Set([
  "万能", "騎兵", "歩兵", "弓兵", "妖怪", "壁", "小型船", "特殊船", "軍艦",
]);

/**
 * 戦闘カードの片側がトークンずれ（項目ずれ）を起こしているか判定する。
 * type が既知タイプでない、または branch が既知兵種でない場合にずれと見なす。
 * オリジナル兵名や装備名にスペースが混じると項目が 1 つずれ、type に兵種名・
 * branch に装備名が入り込む（例: type="イェニチェリ" / branch="銀の腕輪"）。
 *
 * 壁（isWallSide）は【壁戦】の守備側で、type には「下級城壁兵」等の
 * 城壁ランクが入り武将タイプとは別概念のため、type の既知チェックは対象外にする。
 */
export function isSkewedSide(side: BattleSide): boolean {
  if (isWallSide(side)) return false;
  return !KNOWN_WARLORD_TYPES.has(side.type) || !KNOWN_BRANCHES.has(side.branch);
}

/** 1 戦闘行をカード表示用に構造化したもの */
export interface BattleCard {
  /** 例: "1戦目" */
  battleNo?: string;
  /** 都市 */
  place?: string;
  /** 戦闘時刻（例: 1583年4月 10:23） */
  battleAt?: string;
  /** ターン数 */
  turns?: string;
  left: BattleSide;
  right: BattleSide;
  /** どちらが勝ったか */
  winner: BattleWinner;
  /** 勝敗の生テキスト（例: 勝利 / 敗北 / 引分） */
  resultRaw: string;
  /** 戦闘ログ詳細ページの URL（マークダウン形式で貼られた場合のみ） */
  url?: string;
}

/** トークンが特殊アイテム（`*` 始まり）かどうか */
export function isSpecialToken(token: string): boolean {
  return token.trim().startsWith("*");
}

/**
 * 表示用にトークンを整形する。
 * `*` 始まり、または「オリジナル兵」を含む場合は最後の括弧内テキストを採用する。
 * `*` 始まりで括弧が無ければ `*` を取り除く。
 */
export function normalizeDisplayToken(token: string): string {
  const t = token.trim();
  if (t.startsWith("*") || t.includes("オリジナル兵")) {
    const baseUnit = lastParenthesizedUnit(t);
    if (baseUnit) return baseUnit;
    if (t.startsWith("*")) return t.slice(1).trim();
  }
  return t;
}

function cleanToken(s: string | undefined): string | undefined {
  const t = s?.trim();
  return t && t !== "なし" && t !== "-" && t !== "ー" ? t : undefined;
}

function sideFromBlock(block: string[]): BattleSide {
  const [faction, name, family, type, unit, branch, e1, e2] = block;
  // 武将の持つ品物 / 武将の持つ武器 は枠の位置を保持したいので個別に取り出す。
  // （どちらが武器/品物かは集計・表示側で振り分ける。）
  const equip1 = cleanToken(e1);
  const equip2 = cleanToken(e2);
  return {
    faction: cleanToken(faction),
    name: name?.trim() ?? "",
    family: cleanToken(family),
    type: type?.trim() ?? "",
    unit: unit?.trim() || undefined,
    branch: branch?.trim() ?? "",
    // 既存利用箇所のため、空枠を除いた配列表現も維持する（[武将の持つ品物, 武将の持つ武器] の順）。
    equips: [equip1, equip2].filter((e): e is string => !!e),
    equip1,
    equip2,
  };
}

/**
 * 【壁戦】の守備側（壁）ブロック用。壁は家名・兵種名を持たず、通常の武将より
 * 項目が2つ少ない（[勢力名, 名前, タイプ, 兵種, 武将の持つ品物, 武将の持つ武器]）。
 */
function wallSideFromBlock(block: string[]): BattleSide {
  const [faction, name, type, branch, e1, e2] = block;
  const equip1 = cleanToken(e1);
  const equip2 = cleanToken(e2);
  return {
    faction: cleanToken(faction),
    name: name?.trim() ?? "",
    family: undefined,
    type: type?.trim() ?? "",
    unit: undefined,
    branch: branch?.trim() ?? "",
    equips: [equip1, equip2].filter((e): e is string => !!e),
    equip1,
    equip2,
  };
}

/**
 * 守備側ブロックの武将の持つ武器と勝敗が連結している場合（スマホ等でリンクが失われ
 * 「…武将の持つ武器◯◯の勝利」のように詰まったケース）に、既知の武将名を手掛かりに
 * 切り離す。連結が無ければ素直に従来通り（resultRaw=次トークン）を返す。
 * blockSize は守備側ブロックの項目数（通常戦は8、壁戦は壁を表す6）。
 */
function splitGluedResult(
  tokens: string[],
  vsIndex: number,
  leftName: string,
  rightName: string,
  blockSize: number = 8
): { rightBlock: string[]; resultRaw: string; turns?: string } {
  const rightBlock = tokens.slice(vsIndex + 1, vsIndex + 1 + blockSize);
  let resultRaw = tokens[vsIndex + 1 + blockSize] ?? "";
  let turnsRaw = tokens[vsIndex + 2 + blockSize];

  const equip2 = rightBlock[rightBlock.length - 1] ?? "";
  const suffixes = [
    leftName && `${leftName}の勝利`,
    rightName && `${rightName}の勝利`,
    "撤退",
    "敗北",
    "引分",
  ].filter((s): s is string => !!s);
  for (const suf of suffixes) {
    if (equip2.length > suf.length && equip2.endsWith(suf)) {
      rightBlock[rightBlock.length - 1] = equip2.slice(0, -suf.length);
      // 連結を解いた勝敗を結果に採用。元の結果トークン（数字なら）はターン数へ。
      if (turnsRaw === undefined && /^\d+$/.test(resultRaw)) turnsRaw = resultRaw;
      resultRaw = suf;
      break;
    }
  }

  const turns = turnsRaw && /^\d+$/.test(turnsRaw) ? turnsRaw : undefined;
  return { rightBlock, resultRaw, turns };
}

/**
 * パース結果のメモ化キャッシュ。`parseBattleCard` は行テキストに対して純粋なため、
 * 同じ行の再解析（統計関数の繰り返し呼び出し・再描画）を避けてコストを下げる。
 * 返すカードは読み取り専用前提で共有する（呼び出し側で変更しないこと）。
 */
const battleCardCache = new Map<string, BattleCard | null>();
// 実データ（数万件）を丸ごと保持できる上限。実際に使うメモリはキャッシュした
// 行数（≒戦闘ログ総数）に比例し、上限に達するまでは余分に消費しない。
const BATTLE_CARD_CACHE_MAX = 100000;

/**
 * 1 戦闘行をカード表示用に解析する。解析できない行は null。
 * トークン構造は parseBattleLine と同じ規則に従う。結果はメモ化される。
 */
export function parseBattleCard(line: string): BattleCard | null {
  const cached = battleCardCache.get(line);
  if (cached !== undefined) return cached;
  const result = computeBattleCard(line);
  // 上限に達したら最古のエントリを 1 件だけ削除する（全消しによる再解析の連鎖を防ぐ）。
  if (battleCardCache.size >= BATTLE_CARD_CACHE_MAX) {
    const oldest = battleCardCache.keys().next().value;
    if (oldest !== undefined) battleCardCache.delete(oldest);
  }
  battleCardCache.set(line, result);
  return result;
}

function computeBattleCard(line: string): BattleCard | null {
  const { line: raw, url } = extractBattleUrl(line.replace(/\r/g, "").trim());
  if (!raw) return null;

  const tokens = tokenizeBattleLine(raw);
  if (tokens.length === 0) return null;

  // 【壁戦】は守備側（壁）が通常の武将より2項目少ない
  // （[勢力名, 名前, タイプ, 兵種, 武将の持つ品物, 武将の持つ武器]）。
  const isWallBattle = /^【壁戦】/.test(tokens[0]);
  if (!isWallBattle && !/^【.*戦目】/.test(tokens[0])) return null;

  const vsIndex = tokens.findIndex((t) => /^v\.?s\.?$/i.test(t));
  if (vsIndex < 8) return null;
  const rightBlockSize = isWallBattle ? 6 : 8;
  if (tokens.length < vsIndex + 1 + rightBlockSize + 1) return null;

  const leftBlock = tokens.slice(vsIndex - 8, vsIndex);
  const rightBlockRaw = tokens.slice(vsIndex + 1, vsIndex + 1 + rightBlockSize);
  const leftName = leftBlock[1]?.trim() ?? "";
  const rightName = rightBlockRaw[1]?.trim() ?? "";
  // 守備側の武将の持つ武器に勝敗が連結している場合は切り離す（スマホ貼り付け対策）。
  const { rightBlock, resultRaw, turns } = splitGluedResult(
    tokens,
    vsIndex,
    leftName,
    rightName,
    rightBlockSize
  );

  const left = sideFromBlock(leftBlock);
  const right = isWallBattle ? wallSideFromBlock(rightBlock) : sideFromBlock(rightBlock);
  if (!left.name || !right.name) return null;

  // 先頭【N戦目】〜出兵側ブロックの間が [年月, 月日, 時刻, 都市]。
  const meta = tokens.slice(1, vsIndex - 8);
  const { place, battleAt } = splitMeta(meta);

  // 勝敗カラムは「{勝者名}の勝利」または「撤退」の形式。
  // 勝者名は左右いずれかの武将名と一致するため、名前で勝者側を判定する。
  let winner: BattleWinner = "unknown";
  const winMatch = resultRaw.match(/^(.+?)の勝利$/);
  if (winMatch) {
    const w = winMatch[1].trim();
    if (w === left.name) winner = "left";
    else if (w === right.name) winner = "right";
    else winner = "unknown";
  } else if (/撤退/.test(resultRaw)) {
    winner = "retreat";
  } else if (/分/.test(resultRaw)) {
    winner = "draw";
  }

  const battleNo = tokens[0].replace(/[【】[\]]/g, "").trim() || undefined;

  return {
    battleNo,
    place: cleanToken(place),
    battleAt: battleAt || undefined,
    turns,
    left,
    right,
    winner,
    resultRaw: resultRaw || "不明",
    url,
  };
}

/**
 * 戦闘の重複判定に使う正規化キー。
 *
 * 同じ戦闘でも「ターン数」や「URL リンク」の有無など表記が異なると
 * 行テキストが変わってしまうため、行全体ではなく戦闘の同一性を表す
 * 情報（戦闘時刻・都市・両者の武将名と勢力・勝敗）からキーを組み立てる。
 * これによりターン数や URL の差異だけが違う同一戦闘は 1 件にまとまる。
 *
 * カードとして解析できない行は、従来どおり空白を圧縮した行全体をキーにする。
 */
export function battleKey(line: string): string {
  const card = parseBattleCard(line);
  if (!card) {
    return line
      .replace(/\r/g, "")
      .replace(/[\s\u3000]+/g, " ")
      .trim();
  }
  return [
    card.battleAt ?? "",
    card.place ?? "",
    card.left.faction ?? "",
    card.left.name,
    card.right.faction ?? "",
    card.right.name,
    card.winner,
  ].join("|");
}
