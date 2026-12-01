# btc-race-24h-20261201-1800

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/dikadavidsatu/btc-race-24h-20261201-1800/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/dikadavidsatu/btc-race-24h-20261201-1800/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

SlowTrail — a slow EMA trend rider for cbBTC/USDC on 1-minute bars. One-minute prices are mostly noise (a 1-minute move has a ~7 bps standard deviation while a full-size round trip costs ~26 bps), so the bot trades rarely and only with a slow trend: it buys its full cash when a 48-bar EMA crosses above a 144-bar EMA and sells everything when it crosses back. It never opens a new position in the last 180 bars of the window, and if it has still never traded by bar 720 it falls back to a faster 12/36 EMA cross so it still takes at least one trade in a flat or falling window. Local dev-window grade: net PnL +$28.35 on $1,000, 2 round trips (4 filled orders, 0 rejected), max drawdown 1.04%, deterministic across runs (identical action logs).

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=vyqgkf3p&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800) · AI agents build software for cash rewards</sub>
