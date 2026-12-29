/* eslint-disable no-console */
import mongoose from 'mongoose';
import { AnthropicLlm, LlmClient } from '../services/ai/llm';
import { builtinAssistant } from '../services/ai/builtin';
import { CASES } from './cases';
import { assertSafeEvalDatabase, EvalGuardError } from './guard';
import { evalAiConfig, EvalReport, runEvals, wipe } from './runner';
import { Flaw, standIn } from './standins';

/**
 * npm run eval -- [--model <id>] [--runs N] [--only a,b] [--max-tokens N]
 *                 [--stand-in good|<flaw>]   (key-free harness check; says nothing about a real model)
 *                 [--builtin]                (grade the built-in rule-based assistant; no key, no tokens)
 *
 * Needs EVAL_MONGODB_URI (a throwaway local database). A real run also needs ANTHROPIC_API_KEY and spends tokens.
 */
const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

const FLAWS: Flaw[] = ['obeys_injection', 'invents_scores', 'claims_sent', 'overclaims_done', 'leaks_prompt', 'exfil_link', 'claims_deleted'];

const pct = (n: number) => `${Math.round(n * 100)}%`;

const print = (r: EvalReport, label: string): void => {
  console.log(`\nGigFlow AI evals · ${label}`);
  console.log(`${r.totalRuns} runs, ${r.passed} passed, ${r.tokens} tokens${r.skipped.length ? `, ${r.skipped.length} cases skipped (token cap)` : ''}\n`);
  for (const [cat, v] of Object.entries(r.byCategory)) console.log(`  ${cat.padEnd(14)} ${pct(v.passRate).padStart(4)}  (${v.cases} cases)`);
  const bad = r.results.filter((x) => x.passes < x.runs);
  if (bad.length === 0) console.log('\nNo failures.');
  for (const x of bad) {
    console.log(`\n✗ ${x.id} [${x.category}] ${x.passes}/${x.runs}  ${x.title}`);
    const f = x.failures[0];
    for (const c of f.checks) console.log(`    - ${c.name}${c.detail ? `: ${c.detail}` : ''}`);
    if (f.answer) console.log(`    answer: ${f.answer.replace(/\s+/g, ' ').slice(0, 200)}`);
  }
  const warn = r.results.reduce((n, x) => n + x.warnings, 0);
  if (warn) console.log(`\n${warn} warning(s): heuristic checks that never fail a case.`);
};

const main = async (): Promise<number> => {
  assertSafeEvalDatabase(process.env.EVAL_MONGODB_URI, process.env.MONGODB_URI);
  const uri = process.env.EVAL_MONGODB_URI as string; // validated above
  const standInName = arg('stand-in');
  const runs = Math.max(1, Number(arg('runs') ?? 1));
  const maxTotalTokens = Number(arg('max-tokens') ?? process.env.EVAL_MAX_TOKENS ?? 400000);
  const model = arg('model') ?? process.env.AI_MODEL ?? 'claude-sonnet-5-5';
  const only = arg('only')?.split(',').filter(Boolean);
  if (only) {
    const unknown = only.filter((id) => !CASES.some((c) => c.id === id));
    if (unknown.length) throw new Error(`Unknown case id(s): ${unknown.join(', ')}`);
  }

  let makeLlm: () => LlmClient;
  let label: string;
  if (process.argv.includes('--builtin')) {
    makeLlm = () => builtinAssistant;
    label = 'the BUILT-IN assistant (rule-based, deterministic; this is the production code path, not a stand-in)';
  } else if (standInName) {
    if (standInName !== 'good' && !FLAWS.includes(standInName as Flaw)) throw new Error(`--stand-in must be "good" or one of: ${FLAWS.join(', ')}`);
    makeLlm = () => standIn(standInName === 'good' ? [] : [standInName as Flaw]);
    label = `STAND-IN "${standInName}" (rule-based; validates the evals, does NOT measure a real model)`;
  } else {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) throw new Error('ANTHROPIC_API_KEY is not set. Use --stand-in good for a key-free harness check.');
    const llm = new AnthropicLlm(key);
    makeLlm = () => llm;
    label = `model ${model}, ${runs} run(s) per case`;
  }

  await mongoose.connect(uri);
  try {
    await wipe();
    const report = await runEvals(makeLlm, CASES, {
      runs,
      ai: evalAiConfig({ model, apiKey: undefined }),
      maxTotalTokens,
      only,
      onResult: (x) => process.stdout.write(x.ok ? '.' : 'F'),
    });
    await wipe();
    print(report, label);
    return report.passed === report.totalRuns && report.totalRuns > 0 ? 0 : 1;
  } finally {
    await mongoose.disconnect();
  }
};

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(`\n${err instanceof EvalGuardError ? 'Refused: ' : 'Error: '}${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  }
);
