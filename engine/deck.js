export const WEATHERS = ["sunny", "sunny_cloudy", "rain", "thunderstorm"];

function shuffle(list) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function buildBalancedWeathers(totalCards) {
  if (totalCards % 4 !== 0) {
    throw new Error(`デッキ合計は4の倍数である必要があります: ${totalCards}`);
  }
  const perWeather = totalCards / 4;
  const pool = [];
  for (const w of WEATHERS) {
    for (let i = 0; i < perWeather; i += 1) {
      pool.push(w);
    }
  }
  return shuffle(pool);
}

export function generateBasicDeck(master) {
  const c = master.deckComposition;
  const cards = [];

  // くらえ / よけて（各28枚：各天気7枚ずつ）
  for (const kind of ["kurae", "yokete"]) {
    const wList = buildBalancedWeathers(c[kind]);
    for (let i = 0; i < c[kind]; i += 1) {
      cards.push({ id: `${kind}_${i + 1}`, category: kind, name: kind === "kurae" ? "くらえ！" : "よけて！", weather: wList[i] });
    }
  }

  // 4枚あるイベント（各4枚：4天気を1枚ずつ）
  for (const name of c.eventFourEach) {
    shuffle(WEATHERS).forEach((weather, idx) => {
      cards.push({ id: `ev4_${name}_${idx + 1}`, category: "event", name, weather });
    });
  }

  // どうぐ（5種×4枚＝20枚：各4天気を1枚ずつ）
  for (const name of c.toolFourEach) {
    shuffle(WEATHERS).forEach((weather, idx) => {
      cards.push({ id: `tool_${name}_${idx + 1}`, category: "tool", name, weather });
    });
  }

  // 残り20枚（もちもの12枚 + 残りイベント8枚）を4天気×5枚で均等割当
  const remTotal = c.heldItemsTotal + c.eventRemainingTotal;
  const remWeathers = buildBalancedWeathers(remTotal);
  for (let i = 0; i < c.heldItemsTotal; i += 1) {
    cards.push({
      id: `held_${i + 1}`,
      category: "held",
      name: i < 2 ? "おんみつマント" : `もちもの_${i + 1}`,
      weather: remWeathers[i]
    });
  }
  for (let i = 0; i < c.eventRemainingTotal; i += 1) {
    cards.push({
      id: `ev_rem_${i + 1}`,
      category: "event",
      name: `イベント枠_${i + 1}`,
      weather: remWeathers[c.heldItemsTotal + i]
    });
  }

  // ポケモン60枚（基本ルール用：4天気×15枚で均等割当）
  const pokeWeathers = buildBalancedWeathers(c.pokemonTotal);
  for (let i = 0; i < c.pokemonTotal; i += 1) {
    cards.push({ id: `poke_${i + 1}`, category: "pokemon", name: `ポケモン_${i + 1}`, weather: pokeWeathers[i] });
  }

  const deck = shuffle(cards);
  const summary = { total: deck.length, byWeather: {} };
  for (const w of WEATHERS) {
    summary.byWeather[w] = deck.filter((x) => x.weather === w).length;
  }
  return { deck, summary };
}

export function dealRoles(roles) {
  const pool = [];
  for (const r of roles) {
    for (let i = 0; i < r.count; i += 1) {
      pool.push({ id: r.id, name: r.name, public: r.public, hpBonus: r.hpBonus });
    }
  }
  return shuffle(pool).map((role, seat) => ({ seat, isCpu: false, role }));
}
