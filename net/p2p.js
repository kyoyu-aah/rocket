
const DEFAULT_RTC_CONFIG = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
};

function waitIceGatheringComplete(pc) {
  if (pc.iceGatheringState === "complete") {
    return Promise.resolve(pc.localDescription);
  }
  return new Promise((resolve) => {
    const onChange = () => {
      if (pc.iceGatheringState === "complete") {
        pc.removeEventListener("icegatheringstatechange", onChange);
        resolve(pc.localDescription);
      }
    };
    pc.addEventListener("icegatheringstatechange", onChange);
  });
}

/**
 * 秘匿境界を保ったクライアント向けスナップショット生成
 * - 他席の手札・未公開役割は除外する
 */
export function buildSeatView(fullState, viewerSeat) {
  return {
    ruleMode: fullState.ruleMode,
    turnNumber: fullState.turnNumber,
    activeSeat: fullState.activeSeat,
    phase: fullState.phase,
    weather: fullState.weather,
    kuraeUsedThisTurn: fullState.kuraeUsedThisTurn,
    deckCount: fullState.deck.length,
    discardCount: fullState.discard.length,
    winner: fullState.winner,
    log: fullState.log.slice(-30),
    viewerSeat,
    seats: fullState.seats.map((seat, idx) => ({
      seat: seat.seat,
      isCpu: seat.isCpu,
      hp: seat.hp,
      maxHp: seat.maxHp,
      knockedOut: seat.knockedOut,
      handCount: seat.hand.length,
      hand: idx === viewerSeat ? seat.hand : [],
      heldItem: seat.heldItem,
      tools: seat.tools,
      statuses: seat.statuses,
      markers: seat.markers,
      role: seat.role?.public || idx === viewerSeat ? seat.role : { id: "hidden", name: "？？？", public: false, hpBonus: 0 }
    }))
  };
}

export class HostP2PManager {
  constructor(config = DEFAULT_RTC_CONFIG) {
    this.config = config;
    this.peers = new Map(); // seatIndex -> { pc, channel }
    this.onAction = null;
    this.onPeerChange = null;
  }

  async createOfferForSeat(seatIndex) {
    const pc = new RTCPeerConnection(this.config);
    const channel = pc.createDataChannel("rocket_sync", { ordered: true });
    this._bindChannel(seatIndex, pc, channel);

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    const desc = await waitIceGatheringComplete(pc);
    return JSON.stringify({ seat: seatIndex, sdp: desc });
  }

  async acceptAnswer(answerJson) {
    const parsed = JSON.parse(answerJson);
    const entry = this.peers.get(parsed.seat);
    if (!entry) throw new Error(`未作成の座席Offerです: ${parsed.seat}`);
    await entry.pc.setRemoteDescription(parsed.sdp);
  }

  _bindChannel(seatIndex, pc, channel) {
    const entry = { pc, channel };
    this.peers.set(seatIndex, entry);

    pc.onconnectionstatechange = () => {
      if (this.onPeerChange) {
        this.onPeerChange(seatIndex, pc.connectionState);
      }
    };

    channel.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === "action" && this.onAction) {
          this.onAction(seatIndex, msg.payload);
        }
      } catch (err) {
        console.error("P2P受信パースエラー:", err);
      }
    };
  }

  broadcastViews(fullState, seatViewsFactory = buildSeatView) {
    for (const [seatIndex, entry] of this.peers.entries()) {
      if (entry.channel.readyState !== "open") continue;
      const view = seatViewsFactory(fullState, seatIndex);
      entry.channel.send(JSON.stringify({ type: "state", view }));
    }
  }
}

export class ClientP2PManager {
  constructor(config = DEFAULT_RTC_CONFIG) {
    this.config = config;
    this.pc = null;
    this.channel = null;
    this.seatIndex = null;
    this.onState = null;
  }

  async createAnswerFromOffer(offerJson) {
    const parsed = JSON.parse(offerJson);
    this.seatIndex = parsed.seat;
    this.pc = new RTCPeerConnection(this.config);

    this.pc.ondatachannel = (event) => {
      this.channel = event.channel;
      this.channel.onmessage = (e) => {
        try {
          const msg = JSON.parse(e.data);
          if (msg.type === "state" && this.onState) {
            this.onState(msg.view);
          }
        } catch (err) {
          console.error("クライアント受信エラー:", err);
        }
      };
    };

    await this.pc.setRemoteDescription(parsed.sdp);
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    const desc = await waitIceGatheringComplete(this.pc);
    return JSON.stringify({ seat: this.seatIndex, sdp: desc });
  }

  sendAction(payload) {
    if (!this.channel || this.channel.readyState !== "open") {
      throw new Error("DataChannelが未接続です");
    }
    this.channel.send(JSON.stringify({ type: "action", payload }));
  }
}
