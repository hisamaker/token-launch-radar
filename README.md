# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/hisamaker/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/hisamaker/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar: it reads a sealed DefiLlama snapshot of every protocol at or above
$5M of TVL, works out which ones still record no token and are not a wrapped, staked,
bridged or versioned product of one that trades, and ranks them by what their launch
would be worth. The value model (radar-2, "Comps x Odds") is fitted on the snapshot's
own live set on every run: a log-log comps regression of market cap on TVL with a
per-category adjustment, the protocol's own 7-day growth, and empirical launch odds
from its age and category cohorts. Every board row carries a farm plan with costs and
times, and the dashboard shows the board, a detail view for each protocol, filters,
the model's validation against the live set, and the already-trading protocols kept
apart as the evidence.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to-snapshot.json>
```

Node.js 22.18 or later, standard library only. The run writes `out/board.json`,
`out/data.js`, `out/dashboard/`, `out/screenshots/` and `out/dossier.json`, and is
deterministic: two runs over the same snapshot write the same bytes.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
