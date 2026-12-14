// RESERVE TIDE v3 entrypoint: adaptive cash reserve, bank-half harvest,
// profit-gated pyramid adds over a seasoned-buyer breadth radar.
// All trading logic lives in strategy.ts; knobs there are sweep-tuned.
import { runBot } from './vendor/makefun-bot.ts';
import { createBot, DEFAULT_KNOBS } from './strategy.ts';

await runBot(createBot({ ...DEFAULT_KNOBS }));
