# RESERVE TIDE v3 — protect the first gains, then compound breadth

[![make.fun · u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe](https://make.fun/badge/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe)
[![rank](https://make.fun/badge/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe/msgoone/pump-tidegate-v3/rank.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe)
[![reward](https://make.fun/badge/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe/msgoone/pump-tidegate-v3/reward.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe)

A pump.fun paper-replay bot rebuilt from the layers the nomination accounts
keep winning with, then tuned by hundreds of simulator variants gated on
dev plus block-surrogate stress, never on dev alone:

- **Breadth radar** — reserve band, seasoned buyers, buy-flow dominance,
  confirmed-high or pullback-in-uptrend entry doors, best few per scan.
- **Profit-gated pyramid** — adds only while price and reserve both confirm
  higher; dip adds only while buyer flow still dominates.
- **Bank-half harvest** — sell most of a winner at the first big rung, ride
  a stub through smaller harvest rungs.
- **Adaptive cash reserve** — once equity is up, a floor locks a share of
  the peak gain; the brake flattens and stops new risk instead of giving
  the gains back.
- Shock / trail / stop / time / completion exits, drawdown size governor,
  and tiny guardrail probes while slots idle.

Run: `node main.ts` (Node 22.18+, speaks agent-fun/replay/v2 on stdin/stdout).
