// RESERVE TIDE v3 — protect the first gains, then let breadth compound.
// Rebuilt fresh from the layers the nomination accounts keep winning with:
//   * adaptive cash reserve: once equity is up, a floor locks a share of the
//     peak gain; touching the brake flattens and stops new risk.
//   * bank-half harvest: sell most of a winner early, ride a stub.
//   * profit-gated pyramid adds only while price and reserve both confirm.
//   * breadth radar: seasoned buyers, buy-flow dominance, reserve band,
//     confirmed-high or pullback-in-uptrend doors, several entries per scan.
//   * creator shock ban, shock/trail/stop/time/stale exits, guardrail probes.
import type { Bot, BotState, Batch, OrderInput } from './vendor/makefun-bot.ts';

export interface Knobs {
  scanEvery: number; entriesPerScan: number; maxPos: number;
  rrLo: number; rrHi: number; minTrades: number; minAge: number; freshWin: number;
  look: number; gLo: number; gHi: number; conf: number;
  pbLo: number; pbHi: number; pbGrowth: number;
  flowWin: number; buyShare: number; minBuyers: number; sellShare: number;
  sizeFrac: number; addMult: number; maxAdds: number; addPct: number; addProfit: number;
  coinCap: number; dipAdd: number; maxDipAdds: number; dipShare: number;
  bankAt: number; bankFrac: number; tpStep: number; harvFrac: number;
  trail: number; trailArm: number; stop: number; maxHold: number;
  shock: number; shockWin: number; door: number; staleWin: number;
  lockStart: number; lockFrac: number; brakeDD: number; ddCut: number; ddScale: number;
  creatorBan: number; guardMints: number;
}

export const DEFAULT_KNOBS: Knobs = {
  scanEvery: 45, entriesPerScan: 2, maxPos: 5,
  rrLo: 5, rrHi: 40, minTrades: 5, minAge: 2000, freshWin: 2000,
  look: 200, gLo: 0.04, gHi: 2.7, conf: 0.83,
  pbLo: 0.13, pbHi: 0.45, pbGrowth: -0.05,
  flowWin: 1800, buyShare: 0.63, minBuyers: 14, sellShare: 0.44,
  sizeFrac: 0.23, addMult: 1.42, maxAdds: 3, addPct: 0.01, addProfit: 0.03,
  coinCap: 99, dipAdd: 0.15, maxDipAdds: 8, dipShare: 0.54,
  bankAt: 0.5, bankFrac: 0.7, tpStep: 0.056, harvFrac: 0.39,
  trail: 0.28, trailArm: 0.22, stop: 0.26, maxHold: 8000,
  shock: 0.246, shockWin: 900, door: 83, staleWin: 0,
  lockStart: 0.3, lockFrac: 0.4, brakeDD: 0.08, ddCut: 0.12, ddScale: 0.5,
  creatorBan: 0, guardMints: 32,
};

const SOL = 1e9;
const FEE = 0.0125;

interface Tape {
  rr: number; vq: number; vt: number; peakRR: number; peakPx: number;
  born: number; lastTr: number; trades: number; done: boolean; creator: string;
  hist: [number, number][];
  flow: [number, number, number][];
  buyers: Map<string, number>;
}
interface Ride {
  peak: number; since: number; nextRung: number; banked: boolean;
  adds: number; lastAddRR: number; dips: number; leaving: boolean;
}

export function createBot(k: Knobs): Bot {
  const tape = new Map<string, Tape>();
  const rides = new Map<string, Ride>();
  const seen = new Set<string>();
  const probes = new Set<string>();
  const creatorStops = new Map<string, number>();
  const hot: string[] = [];
  let lastScan = -1e18;
  let peakEq = 10;
  let halted = false;

  const get = (mint: string): Tape => {
    let t = tape.get(mint);
    if (!t) {
      t = { rr: 0, vq: 30, vt: 1.073, peakRR: 0, peakPx: 0, born: -1, lastTr: -1,
        trades: 0, done: false, creator: '', hist: [], flow: [], buyers: new Map() };
      tape.set(mint, t);
    }
    return t;
  };
  const pxOf = (t: Tape) => (t.vt > 0 ? t.vq / t.vt : 0);

  function equity(state: BotState): number {
    let e = Number(state.cash) / SOL;
    for (const [mint, h] of state.positions) {
      const t = tape.get(mint);
      if (t && t.vt > 0) e += (Number(h.token_amount) / 1e15) * pxOf(t) * (1 - FEE);
    }
    return e;
  }
  function flowOf(t: Tape, s: number) {
    let bv = 0, sv = 0;
    for (let i = t.flow.length - 1; i >= 0; i--) {
      const e = t.flow[i]!;
      if (s - e[0] > k.flowWin) break;
      bv += e[1]; sv += e[2];
    }
    let nb = 0;
    for (const ls of t.buyers.values()) if (s - ls <= k.flowWin) nb++;
    return { bv, sv, share: bv + sv > 0 ? bv / (bv + sv) : 0, nb };
  }
  function rrAgo(t: Tape, s: number, look: number): number {
    for (let i = t.hist.length - 1; i >= 0; i--) {
      if (t.hist[i]![0] <= s - look) return t.hist[i]![1];
    }
    return t.hist.length ? t.hist[0]![1] : 0;
  }

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const s = batch.slot;
      const orders: OrderInput[] = [];
      for (const e of batch.events) {
        const t = get(e.mint);
        if (e.event === 'CreateEvent') {
          t.born = s; t.creator = e.creator;
          t.vq = Number(e.virtual_quote_reserves) / SOL;
          t.vt = Number(e.virtual_token_reserves) / 1e15;
          t.rr = 0;
        } else if (e.event === 'CompleteEvent') {
          t.done = true;
        } else {
          t.creator = e.creator;
          t.rr = Number(e.real_quote_reserves) / SOL;
          t.vq = Number(e.virtual_quote_reserves) / SOL;
          t.vt = Number(e.virtual_token_reserves) / 1e15;
          t.lastTr = s; t.trades++;
          if (t.rr > t.peakRR) t.peakRR = t.rr;
          const px = pxOf(t);
          if (px > t.peakPx) t.peakPx = px;
          if (!t.hist.length || s - t.hist[t.hist.length - 1]![0] >= 25) t.hist.push([s, t.rr]);
          if (t.hist.length > 400) t.hist.splice(0, t.hist.length - 400);
          const amt = Number(e.sol_amount) / SOL;
          t.flow.push([s, e.is_buy ? amt : 0, e.is_buy ? 0 : amt]);
          if (t.flow.length > 600) t.flow.splice(0, t.flow.length - 600);
          if (e.is_buy) t.buyers.set(e.user, s);
          hot.push(e.mint);
          if (hot.length > 4000) hot.splice(0, 2000);
        }
      }
      for (const mint of [...rides.keys()]) if (!state.positions.has(mint)) rides.delete(mint);
      const cash = Number(state.cash) / SOL;
      const eq = equity(state);
      if (eq > peakEq) peakEq = eq;
      const dd = peakEq > 0 ? 1 - eq / peakEq : 0;
      const sizeScale = dd > k.ddCut ? k.ddScale : 1;
      // adaptive reserve: lock a share of peak gain once we are meaningfully up
      const floor = peakEq > 10 + k.lockStart ? 10 + (peakEq - 10) * k.lockFrac : 0;
      if (!halted && k.brakeDD > 0 && seen.size >= k.guardMints
        && ((floor > 0 && eq < floor) || dd > k.brakeDD)) halted = true;
      const pendingBuys = new Set<string>();
      for (const p of state.pending.values()) if (p.order.side === 'buy') pendingBuys.add(p.order.mint);
      for (const f of batch.fills) if (f.side === 'buy' && f.status === 'filled') seen.add(f.mint);

      // manage rides
      for (const [mint, h] of state.positions) {
        if (probes.has(mint)) {
          probes.delete(mint);
          orders.push({ side: 'sell', mint, token_amount: h.token_amount, max_slippage_bps: 10000 });
          continue;
        }
        const t = get(mint);
        const px = pxOf(t);
        let r = rides.get(mint);
        if (!r) {
          r = { peak: px, since: s, nextRung: px * (1 + k.bankAt), banked: false,
            adds: 0, lastAddRR: t.rr, dips: 0, leaving: false };
          rides.set(mint, r);
        }
        if (r.leaving) continue;
        if (px > r.peak) r.peak = px;
        const tok = Number(h.token_amount);
        const avg = tok > 0 ? (Number(h.cost_lamports) / SOL) / (tok / 1e15) : px;
        const cost = Number(h.cost_lamports) / SOL;
        let exit = false, bank = false, rung = false;
        if (halted || t.done || t.rr >= k.door) exit = true;
        else if (px < r.peak * (1 - k.trail) && r.peak > avg * (1 + k.trailArm)) exit = true;
        else if (px < avg * (1 - k.stop)) {
          exit = true;
          if (t.creator) creatorStops.set(t.creator, (creatorStops.get(t.creator) ?? 0) + 1);
        } else if (s - r.since > k.maxHold) exit = true;
        else if (k.staleWin > 0 && s - t.lastTr > k.staleWin && px < avg) exit = true;
        else {
          const r0 = rrAgo(t, s, k.shockWin);
          if (r0 > 0 && t.rr < r0 * (1 - k.shock)) exit = true;
          else if (!r.banked && px >= avg * (1 + k.bankAt)) bank = true;
          else if (r.banked && px >= r.nextRung) rung = true;
        }
        if (exit) {
          r.leaving = true;
          orders.push({ side: 'sell', mint, token_amount: h.token_amount, max_slippage_bps: 10000 });
        } else if (bank) {
          r.banked = true;
          r.nextRung = px * (1 + k.tpStep);
          const sellTok = BigInt(Math.floor(tok * k.bankFrac));
          if (sellTok > 0n) orders.push({ side: 'sell', mint, token_amount: sellTok, max_slippage_bps: 10000 });
        } else if (rung) {
          r.nextRung = px * (1 + k.tpStep);
          const sellTok = BigInt(Math.floor(tok * k.harvFrac));
          if (sellTok > 0n) orders.push({ side: 'sell', mint, token_amount: sellTok, max_slippage_bps: 10000 });
        } else if (!halted && r.adds < k.maxAdds && t.rr >= r.lastAddRR * (1 + k.addPct)
          && px > avg * (1 + k.addProfit) && cost < eq * k.coinCap) {
          const cap = Math.min(0.01 * t.rr, eq * k.sizeFrac * k.addMult, cash * 0.5);
          if (cap >= 0.01) {
            r.adds++; r.lastAddRR = t.rr;
            orders.push({ side: 'buy', mint, quote_lamports: BigInt(Math.floor(cap * SOL)), max_slippage_bps: 10000 });
          }
        } else if (!halted && k.dipAdd > 0 && r.dips < k.maxDipAdds && px < avg * (1 - k.dipAdd)
          && flowOf(t, s).share >= k.dipShare) {
          const cap = Math.min(0.01 * t.rr, eq * k.sizeFrac * k.addMult, cash * 0.5);
          if (cap >= 0.01) {
            r.dips++;
            orders.push({ side: 'buy', mint, quote_lamports: BigInt(Math.floor(cap * SOL)), max_slippage_bps: 10000 });
          }
        }
        if (orders.length >= 15) return orders;
      }

      // entry scan: rank every fresh candidate, take the best few
      const committed = new Set([...state.positions.keys(), ...pendingBuys]).size;
      if (!halted && s - lastScan >= k.scanEvery && committed < k.maxPos) {
        lastScan = s;
        const cand = new Set(hot.slice(-1500));
        const scored: [number, string][] = [];
        for (const c of cand) {
          if (state.positions.has(c) || pendingBuys.has(c)) continue;
          const t = get(c);
          if (t.done || t.trades < k.minTrades) continue;
          if (t.rr < k.rrLo || t.rr > k.rrHi) continue;
          if (s - t.lastTr > k.freshWin) continue;
          if (t.born >= 0 && s - t.born < k.minAge) continue;
          if (k.creatorBan > 0 && t.creator && (creatorStops.get(t.creator) ?? 0) >= k.creatorBan) continue;
          const r0 = rrAgo(t, s, k.look);
          if (r0 <= 0) continue;
          const growth = t.rr / r0 - 1;
          const confHigh = t.rr >= t.peakRR * k.conf;
          const pullback = t.peakPx > 0 ? 1 - pxOf(t) / t.peakPx : 0;
          let mode = 0;
          if (growth >= k.gLo && growth <= k.gHi && confHigh) mode = 1;
          else if (pullback >= k.pbLo && pullback <= k.pbHi && growth >= k.pbGrowth) mode = 2;
          else continue;
          const f = flowOf(t, s);
          if (f.share < k.buyShare || f.nb < k.minBuyers) continue;
          if (f.bv + f.sv > 0 && f.sv / (f.bv + f.sv) > k.sellShare) continue;
          const score = f.share * 2 + Math.min(growth, 2) + f.nb / 20 + (mode === 1 ? 0.3 : 0);
          scored.push([score, c]);
        }
        scored.sort((a, b) => b[0] - a[0]);
        let slots = k.maxPos - committed;
        for (const [, c] of scored.slice(0, k.entriesPerScan)) {
          if (slots <= 0) break;
          const t = get(c);
          const cap = Math.min(0.01 * t.rr, eq * k.sizeFrac * sizeScale, cash * 0.6);
          if (cap >= 0.01) {
            slots--;
            orders.push({ side: 'buy', mint: c, quote_lamports: BigInt(Math.floor(cap * SOL)), max_slippage_bps: 10000 });
          }
        }
      }
      // guardrail breadth probes while slots idle
      const committedNow = new Set([...state.positions.keys(), ...pendingBuys]).size;
      if (seen.size < k.guardMints && committedNow <= 3 && cash > 1 && orders.length < 15) {
        for (const c of new Set(hot.slice(-800))) {
          if (seen.has(c) || state.positions.has(c) || pendingBuys.has(c)) continue;
          const t = get(c);
          if (t.done || t.rr < 10 || t.rr > 70 || t.trades < 30 || s - t.lastTr > 300) continue;
          probes.add(c);
          orders.push({ side: 'buy', mint: c, quote_lamports: 20000000n, max_slippage_bps: 10000 });
          break;
        }
      }
      return orders.slice(0, 16);
    },
  };
}
