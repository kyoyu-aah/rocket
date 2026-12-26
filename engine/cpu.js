
import { SEAT_COUNT, nextSeatCounterClockwise } from "./rules.js";

/**
 * 観測可能情報のみからCPUが選ぶ攻撃対象座席を返す
 * - 公開済みのジムリーダーは優先度を高く扱う
 * - 未公開席は生存中の他席から反時計回り順・残HP基準で評価する
 */
export function chooseCpuAttackTarget(state, cpuSeat) {
  const self = state.seats[cpuSeat];
  const candidates = [];

  for (let offset = 1; offset < SEAT_COUNT; offset += 1) {
    const targetSeat = (cpuSeat + SEAT_COUNT - offset) % SEAT_COUNT;
    const target = state.seats[targetSeat];
    if (!target || target.knockedOut) continue;

    let score = 0;
    if (self?.role?.id === "rocket") {
      // ロケット団員は公開リーダーを最優先、未公開席は残HPが少ない順
      score += target.role?.public ? 100 : 20;
      score += Math.max(0, 12 - target.hp);
    } else if (self?.role?.id === "leader" || self?.role?.id === "trainer") {
      // リーダー陣営は未公開席を優先的に削る
      score += target.role?.public ? -50 : 40;
      score += Math.max(0, 12 - target.hp);
    } else {
      // 挑戦者は公開リーダーを主目標としつつ脅威を分散
      score += target.role?.public ? 70 : 30;
      score += Math.max(0, 12 - target.hp);
    }

    candidates.push({ seat: targetSeat, score });
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0].seat;
}

/**
 * ターン中のCPU行動プランを返す
 */
export function planCpuTurn(state, cpuSeat, options = {}) {
  const player = state.seats[cpuSeat];
  if (!player || player.knockedOut) {
    return { type: "pass", nextSeat: nextSeatCounterClockwise(cpuSeat) };
  }

  const actions = [];
  const canUseMarkers = !player.statuses.paralysis;

  // まひ中でない場合のみプラスパワー使用を検討
  if (canUseMarkers && player.markers.plusPower === 0) {
    const plusIdx = player.hand.findIndex((c) => c.name === "プラスパワー");
    if (plusIdx !== -1) {
      actions.push({ type: "attach_marker", marker: "plusPower", handIndex: plusIdx });
    }
  }

  const targetSeat = chooseCpuAttackTarget(state, cpuSeat);
  if (targetSeat !== null && !options.skipAttack) {
    actions.push({ type: "attack", attackerSeat: cpuSeat, targetSeat });
  }

  return {
    type: "turn_plan",
    seat: cpuSeat,
    actions,
    nextSeat: nextSeatCounterClockwise(cpuSeat)
  };
}

/**
 * エンドステップで手札上限（4枚）を超える場合の破棄インデックス群を返す
 */
export function chooseCpuDiscards(state, cpuSeat, limit = 4) {
  const player = state.seats[cpuSeat];
  if (!player || player.flags.makengiActive) return [];
  if (player.hand.length <= limit) return [];

  const overflow = player.hand.length - limit;
  const ranked = player.hand
    .map((card, index) => {
      let priority = 0;
      if (card.category === "yokete") priority += 30;
      if (card.category === "kurae") priority += 20;
      if (card.category === "held" || card.category === "tool") priority += 10;
      return { index, priority };
    })
    .sort((a, b) => a.priority - b.priority);

  return ranked.slice(0, overflow).map((item) => item.index).sort((a, b) => b - a);
}
