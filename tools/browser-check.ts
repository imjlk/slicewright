import { verifiesPackedBrowserConsumer } from '../test/browser-e2e.test.js';

try {
  const engines = process.argv.slice(2);
  const report = await verifiesPackedBrowserConsumer(engines.length ? engines : undefined);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  process.exitCode = 1;
}
