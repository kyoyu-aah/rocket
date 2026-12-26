export const SEAT_COUNT = 6;

export function nextSeatCounterClockwise(seat) {
  return (seat + SEAT_COUNT - 1) % SEAT_COUNT;
}

export function createInitialGameState(master, seats, deck) {
  return {
    ruleMode: "basic",
    turnNumber: 1,
    activeSeat: 0,
    phase: "draw", // draw | main | interrupt | end | finished
    weather: "sunny",
    kuraeUsedThisTurn: false,
    deck,
    discard: [],
    pendingStack: [],
    winner: null,
    log: [],
    seats: seats.map((s) => ({
      ...s,
      hp: 8 + (s.role?.hpBonus || 0),
      maxHp: 8 + (s.role?.hpBonus || 0),
      knockedOut: false,
      hand: [],
      heldItem: null,
      tools: [],
      statuses: {
        sleep: false,
        burn: false,
        poison: false,
        paralysis: false,
        confusion: false,
        flinch: false
      },
      markers: {
        plusPower: 0,
        defender: 0
      },
      flags: {
        makengiActive: false,
        kanashibariExcluded: []
      }
    }))
  };
}

export function drawCards(state, seatIndex, count) {
  const player = state.seats[seatIndex];
  if (!player || player.knockedOut || count <= 0) return [];

  const drawn = [];
  for (let i = 0; i < count; i += 1) {
    if (state.deck.length === 0) {
      if (state.discard.length === 0) break;
      state.deck = shuffleArray(state.discard);
      state.discard = [];
      state.log.push("山札切れのためトラッシュをシャッフルして再構築");
    }
    const card = state.deck.pop();
    if (!card) break;
    player.hand.push(card);
    drawn.push(card);
  }
  return drawn;
}

function shuffleArray(list) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * FAQ裁定に基づく1ヒット分のダメージ計算
 * - まひ: プラスパワー無効・消費なし
 * - やけど: プラスパワーは消費するが与ダメは1固定（こんじょうは効果免除）
 * - ディフェンダー: 被ダメは1固定（こんらん・どくでは消費しない）
 */
export function resolveAttackHit(state, attackerSeat, defenderSeat, baseDamage, options = {}) {
  const attacker = state.seats[attackerSeat];
  const defender = state.seats[defenderSeat];
  const hits = Math.max(1, options.hits || 1);
  const evaded = Boolean(options.evaded);
  const abilityModifier = options.abilityModifier || 0;
  const ignoreBurnEffect = Boolean(options.ignoreBurnEffect);

  let totalDamage = 0;

  for (let h = 0; h < hits; h += 1) {
    let dmg = baseDamage + abilityModifier;

    // まひ時はプラスパワーを消費せず無効化
    if (!attacker.statuses.paralysis && attacker.markers.plusPower > 0) {
      attacker.markers.plusPower -= 1;
      state.discard.push({ category: "marker", name: "プラスパワー" });
      if (!evaded) {
        dmg += 1;
      }
    }

    if (evaded) {
      dmg = Math.max(0, dmg + (options.evadeDamageDelta || 0));
    } else {
      if (attacker.statuses.burn && !ignoreBurnEffect) {
        dmg = 1;
      }
      if (defender.markers.defender > 0) {
        dmg = 1;
        defender.markers.defender -= 1;
        state.discard.push({ category: "marker", name: "ディフェンダー" });
      }
    }

    totalDamage += Math.max(0, dmg);
  }

  applyDamage(state, defenderSeat, totalDamage, { countForDefender: false });
  return totalDamage;
}

export function applyDamage(state, targetSeat, amount, options = {}) {
  const target = state.seats[targetSeat];
  if (!target || target.knockedOut || amount <= 0) return;

  let finalAmount = amount;
  if (options.countForDefender && target.markers.defender > 0) {
    finalAmount = 1;
    target.markers.defender -= 1;
    state.discard.push({ category: "marker", name: "ディフェンダー" });
  }

  target.hp = Math.max(0, target.hp - finalAmount);
  if (target.hp === 0) {
    target.knockedOut = true;
    // かなしばり除外カードは敗北時にトラッシュへ移動
    if (target.flags.kanashibariExcluded.length > 0) {
      state.discard.push(...target.flags.kanashibariExcluded);
      target.flags.kanashibariExcluded = [];
    }
    state.winner = evaluateWinner(state);
  }
}

/**
 * 同時勝利なし（挑戦者が残存している場合、リーダー退場でもロケット団は勝利できない）
 */
export function evaluateWinner(state) {
  const leaderAlive = state.seats.some((s) => s.role?.id === "leader" && !s.knockedOut);
  const challengersAlive = state.seats.some((s) => s.role?.id === "challenger" && !s.knockedOut);
  const rocketAlive = state.seats.some((s) => s.role?.id === "rocket" && !s.knockedOut);

  if (!leaderAlive) {
    if (challengersAlive) {
      return "challengers";
    }
    return rocketAlive ? "rocket" : "leader_side";
  }

  const enemiesAlive = state.seats.some(
    (s) => (s.role?.id === "challenger" || s.role?.id === "rocket") && !s.knockedOut
  );
  if (!enemiesAlive) {
    return "leader_side";
  }
  return null;
}

export function startTurn(state, seatIndex) {
  state.activeSeat = seatIndex;
  state.kuraeUsedThisTurn = false;
  const player = state.seats[seatIndex];
  if (!player || player.knockedOut) {
    return nextSeatCounterClockwise(seatIndex);
  }

  let drawCount = 2;
  let skipAttack = false;

  if (player.statuses.sleep) {
    player.statuses.sleep = false;
    skipAttack = true;
  }
  if (player.statuses.confusion) {
    player.statuses.confusion = false;
    skipAttack = true;
    applyDamage(state, seatIndex, 1, { countForDefender: false });
  }
  if (player.statuses.flinch) {
    player.statuses.flinch = false;
    drawCount = Math.max(0, drawCount - 1);
  }
  if (player.statuses.poison && !player.knockedOut) {
    const poisonDmg = state.poisonStrength || 1;
    applyDamage(state, seatIndex, poisonDmg, { countForDefender: false });
  }

  if (!player.knockedOut) {
    drawCards(state, seatIndex, drawCount);
  }

  return { skipAttack, drawCount };
}
