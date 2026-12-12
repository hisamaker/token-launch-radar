# Token Launch Radar — radar-4

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/hisamaker/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/hisamaker/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Entry for the make.fun bounty
[Build the best token launch radar](https://make.fun/bounty/token-radar-01).

The program reads the sealed snapshot (758 protocols), accounts for every
protocol exactly once, and ranks the 198 pre-token protocols by implied
value: value if launched × launch odds.

- **Value model**: ensemble of a Huber size curve and gradient-boosted
  stumps, fitted on clean priced comps whose market-cap/TVL multiple sits in
  a comparable 0.01x–10x band (82 of 92 clean comps; the 10 outside are
  named on the cover and the full-set error is printed beside the band
  error). Every term is tested held-out twice — repeated 5-fold
  cross-validation and an expanding walk-forward by listing date — and a
  placebo term must fail both.
- **Token odds**: regularised logistic fit on 442 standalone peers,
  cross-validated for Brier score, AUC and calibration by quintile.
- **Uncertainty**: 200 bootstrap refits give rank ranges, implied-value
  bands and coefficient standard errors; band coverage is measured on comps.
- **Farm plans**: pro-rata expected drop, gas and transaction counts per
  step, carry, hands-on time, net per hour, break-even launch odds and a
  verdict under a stated scenario the reader can re-price in the page.

Run it with:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

Deterministic: two runs write identical bytes. No network, standard
library only, Node 22.
