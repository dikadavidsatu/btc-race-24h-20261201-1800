// SlowTrail: a slow EMA trend rider for cbBTC/USDC on 1-minute bars.
//
// The idea, in one paragraph: one-minute cbBTC prices are mostly noise — a
// 1-minute return has a ~7 bps standard deviation while a full-size round
// trip costs ~26 bps in fees, slippage and price impact — so any system that
// trades often bleeds out on costs. This bot trades rarely and only with a
// slow trend: it buys when a 48-bar EMA crosses above a 144-bar EMA and
// sells when it crosses back, holding for hours and letting the trend pay
// for the round trip. Two guardrails keep it honest: it never opens a new
// position in the last 180 bars of the window (a slow trade needs time to
// develop, and a position opened at the end is just a forced flatten at a
// loss), and if it has still never traded by bar 720 it falls back to a
// faster 12/36 EMA cross, so that in a flat or falling window it still
// takes at least one trade instead of sitting on cash for the whole race.
//
// Every decision is a pure function of the bars seen so far: float64 EMA
// arithmetic only, no randomness, no wall clock, no environment, no files
// outside the repository. The same bars always give the same orders.
//
// Entry and exit signals are persistent, not one-bar events: while the
// cross state holds and the bot is flat (or holding), it keeps sending the
// order, so a fill the market rejects for slippage is retried on the next
// bar instead of being lost. A buy spends all cash; a sell sells the whole
// position. At most one order per reply, one open position, long only.

import { runBars, type Bar, type BarsState, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';

/** Primary trend: EMA spans in 1-minute bars. */
const FAST_SPAN = 48;
const SLOW_SPAN = 144;
/** Fallback trend, used only when the bot has never filled an order. */
const FALLBACK_FAST_SPAN = 12;
const FALLBACK_SLOW_SPAN = 36;
/** The window is 1,440 bars; no new position once this many scored bars passed. */
const NO_ENTRY_AFTER_BARS = 1260;
/** Fallback may only start once this many scored bars have passed. */
const FALLBACK_AFTER_BARS = 720;
/** Max slippage, in bps from the latest close, on every order. */
const MAX_SLIPPAGE_BPS = 150;

/** One EMA: the closes it has seen until it starts, then its value. */
interface Ema {
  span: number;
  warm: number[];
  value: number | null;
}

function newEma(span: number): Ema {
  return { span, warm: [], value: null };
}

/** Step an EMA with a new close (float64, deterministic). */
function stepEma(e: Ema, close: number): void {
  if (e.value !== null) {
    e.value += (2 / (e.span + 1)) * (close - e.value);
    return;
  }
  e.warm.push(close);
  if (e.warm.length === e.span) {
    e.value = e.warm.reduce((a, x) => a + x, 0) / e.span;
  }
}

interface Trend {
  fast: Ema;
  slow: Ema;
  /** fast - slow after the previous bar, once both EMAs are set. */
  prevGap: number | null;
  /** fast - slow after the latest bar, once both EMAs are set. */
  gap: number | null;
}

function newTrend(fastSpan: number, slowSpan: number): Trend {
  return { fast: newEma(fastSpan), slow: newEma(slowSpan), prevGap: null, gap: null };
}

function stepTrend(t: Trend, close: number): void {
  t.prevGap = t.gap;
  stepEma(t.fast, close);
  stepEma(t.slow, close);
  t.gap =
    t.fast.value !== null && t.slow.value !== null ? t.fast.value - t.slow.value : null;
}

/** True on the bar where the fast EMA crosses above the slow one. */
function crossedUp(t: Trend): boolean {
  return (
    t.gap !== null &&
    t.prevGap !== null &&
    t.gap > 0 &&
    t.prevGap <= 0
  );
}

/** True on the bar where the fast EMA crosses back below the slow one. */
function crossedDown(t: Trend): boolean {
  return (
    t.gap !== null &&
    t.prevGap !== null &&
    t.gap < 0 &&
    t.prevGap >= 0
  );
}

const trend = newTrend(FAST_SPAN, SLOW_SPAN);
const fallback = newTrend(FALLBACK_FAST_SPAN, FALLBACK_SLOW_SPAN);

/** Scored (non-warm-up) batches seen so far, including the current one. */
let scoredBars = 0;
/** Whether any of this bot's orders has ever filled. */
let everFilled = false;
/** Which trend the open position was entered on, if any. */
let openMode: 'trend' | 'fallback' | null = null;
/** An entry armed on a cross-up, kept until it fills or the cross reverses:
//  a buy the market rejects for slippage is retried on the next bar. */
let pendingEntry: 'trend' | 'fallback' | null = null;
/** The cross state the open position is waiting to exit on is persistent:
//  once a cross-down has happened the exit keeps being sent until filled. */
let exitArmed = false;

await runBars({
  onBatch(state: BarsState, batch) {
    // Count fills first: they decide whether the fallback may fire.
    for (const f of batch.fills) {
      if (f.status === 'filled') everFilled = true;
    }
    if (!state.warmingUp) scoredBars += 1;

    const bar: Bar | undefined = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar === undefined) return []; // CBBTC absent this minute: decide nothing.
    const close = Number(bar.c);

    stepTrend(trend, close);
    stepTrend(fallback, close);

    const held = state.positions.get(SYMBOL)?.qty ?? 0n;
    const holding = held > 0n;

    // A fill lands the position: an armed entry that filled becomes the
    // open position; a fill of any kind retires the armed entry.
    if (holding && pendingEntry !== null) {
      openMode = pendingEntry;
      pendingEntry = null;
    }
    // If the armed entry's cross has reversed before it filled, drop it.
    if (pendingEntry !== null) {
      const t = pendingEntry === 'trend' ? trend : fallback;
      if (t.gap !== null && t.gap <= 0) pendingEntry = null;
    }

    // Track the exit: arm it on the cross-down of the trend the position
    // was entered on, and keep it armed until the position is gone.
    if (holding && openMode !== null) {
      const t = openMode === 'trend' ? trend : fallback;
      if (crossedDown(t)) exitArmed = true;
    }
    if (!holding) {
      openMode = null;
      exitArmed = false;
    }

    // Sell the whole position while the exit is armed.
    if (holding && exitArmed) {
      return [
        {
          side: 'sell',
          symbol: SYMBOL,
          qty: held,
          max_slippage_bps: MAX_SLIPPAGE_BPS,
        } satisfies SellInput,
      ];
    }

    // No new position in the last stretch of the window, and never while
    // warming up (the replay would reject the order anyway).
    if (state.warmingUp || holding || scoredBars > NO_ENTRY_AFTER_BARS) {
      return [];
    }

    // Arm a new entry on a cross-up (primary first, fallback second).
    if (pendingEntry === null) {
      if (crossedUp(trend)) {
        pendingEntry = 'trend';
      } else if (
        !everFilled &&
        scoredBars >= FALLBACK_AFTER_BARS &&
        crossedUp(fallback)
      ) {
        pendingEntry = 'fallback';
      }
    }

    // Send the armed entry: full cash on the trend that armed it.
    if (pendingEntry !== null) {
      return [
        {
          side: 'buy',
          symbol: SYMBOL,
          notional_quote_units: state.cash,
          max_slippage_bps: MAX_SLIPPAGE_BPS,
        } satisfies BuyInput,
      ];
    }

    return [];
  },
});
