import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';

const output = mkdtempSync(join(tmpdir(), 'sitesathi-tests-'));
try {
  const tests = readdirSync('tests').filter(name => name.endsWith('.test.ts'));
  if (!tests.length) throw new Error('No test files found');
  await build({
    entryPoints: tests.map(name => join('tests', name)),
    outdir: output,
    outExtension: { '.js': '.mjs' },
    bundle: true,
    platform: 'node',
    format: 'esm'
  });
  const files = tests.map(name => join(output, name.replace(/\.ts$/, '.mjs')));
  const result = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(output, { recursive: true, force: true });
}
