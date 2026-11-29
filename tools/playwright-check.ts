import { verifiesPackedPlaywrightConsumer } from '../test/playwright-consumer.test.js';

try {
  const [suite = 'all', ...extra] = process.argv.slice(2);
  if (extra.length > 0 || (suite !== 'all' && suite !== 'matchers' && suite !== 'baselines')) {
    throw new Error('Usage: pnpm playwright:check [all|matchers|baselines]');
  }
  const report = await verifiesPackedPlaywrightConsumer(suite);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  process.exitCode = 1;
}
