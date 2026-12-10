import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const scriptPath = fileURLToPath(
  new URL('../check_ui_guardrails.mjs', import.meta.url),
);

function makeFixture(t, { baseline, files }) {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-guard-'));
  const frontend = path.join(tempRoot, 'workspace', 'frontend');
  const baselinePath = path.join(frontend, 'design', 'ui-guard-baseline.json');
  fs.mkdirSync(path.join(frontend, 'src', 'components'), { recursive: true });
  fs.writeFileSync(path.join(frontend, 'src', 'styles.css'), '.fixture {}\n');
  fs.mkdirSync(path.join(frontend, 'design'), { recursive: true });
  fs.mkdirSync(path.join(tempRoot, 'docs', 'test-evidence', 'ui_audit_after'), {
    recursive: true,
  });

  for (const [file, lines] of Object.entries(files)) {
    const target = path.join(frontend, 'src', file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, 'x\n'.repeat(lines - 1));
  }
  if (baseline) {
    fs.writeFileSync(baselinePath, `${JSON.stringify(baseline, null, 2)}\n`);
  }

  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));

  return {
    baselinePath,
    run(args = []) {
      return spawnSync(process.execPath, [scriptPath, ...args], {
        cwd: frontend,
        encoding: 'utf8',
      });
    },
  };
}

function baselineFor(files) {
  return {
    $comment: 'fixture',
    largeTsxCount: Object.keys(files).length,
    files,
  };
}

test('accepts an unchanged file-level baseline', (t) => {
  const files = {
    'components/A.tsx': 501,
    'components/B.tsx': 620,
  };
  const fixture = makeFixture(t, { baseline: baselineFor(files), files });
  const result = fixture.run();
  assert.equal(result.status, 0, result.stderr);
});

test('rejects a new large TSX even when the total count stays flat', (t) => {
  const baselineFiles = { 'components/A.tsx': 501 };
  const files = { ...baselineFiles, 'components/B.tsx': 501 };
  const fixture = makeFixture(t, {
    baseline: baselineFor(baselineFiles),
    files,
  });
  const result = fixture.run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /new large TSX components\/B\.tsx/);
});

test('rejects growth in an already registered large TSX', (t) => {
  const fixture = makeFixture(t, {
    baseline: baselineFor({ 'components/A.tsx': 501 }),
    files: { 'components/A.tsx': 502 },
  });
  const result = fixture.run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /grew 501 -> 502/);
});

test('passes after a split and asks for an explicit baseline update', (t) => {
  const baselineFiles = {
    'components/A.tsx': 501,
    'components/B.tsx': 501,
  };
  const fixture = makeFixture(t, {
    baseline: baselineFor(baselineFiles),
    files: { 'components/A.tsx': 501 },
  });
  const result = fixture.run();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /ui:guard:update-baseline/);
});

test('--update-baseline tightens the committed baseline after a split', (t) => {
  const baselineFiles = {
    'components/A.tsx': 501,
    'components/B.tsx': 501,
  };
  const fixture = makeFixture(t, {
    baseline: baselineFor(baselineFiles),
    files: { 'components/A.tsx': 501 },
  });
  const updated = fixture.run(['--update-baseline']);
  assert.equal(updated.status, 0, updated.stderr);
  const saved = JSON.parse(fs.readFileSync(fixture.baselinePath, 'utf8'));
  assert.equal(saved.largeTsxCount, 1);
  assert.deepEqual(saved.files, { 'components/A.tsx': 501 });
  assert.equal(fixture.run().status, 0);
});

test('--update-baseline cannot silently accept new debt', (t) => {
  const baselineFiles = { 'components/A.tsx': 501 };
  const fixture = makeFixture(t, {
    baseline: baselineFor(baselineFiles),
    files: { ...baselineFiles, 'components/B.tsx': 501 },
  });
  const before = fs.readFileSync(fixture.baselinePath, 'utf8');
  const result = fixture.run(['--update-baseline']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /new large TSX/);
  assert.equal(fs.readFileSync(fixture.baselinePath, 'utf8'), before);
});
