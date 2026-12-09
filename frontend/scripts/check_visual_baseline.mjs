import fs from 'node:fs';
import path from 'node:path';

const projectRoot = path.resolve('..', '..');
const dirs = [
  path.join(projectRoot, 'docs', 'test-evidence', 'ui_audit_after'),
  path.join(projectRoot, 'shots'),
];

const required = [
  '01_knowledge_bases_1440.png',
  '01_knowledge_bases_390.png',
  '02_knowledge_items_1440.png',
  '02_knowledge_items_390.png',
  '03_monitoring_1440.png',
  '03_monitoring_390.png',
  '04_retrieval_logs_1440.png',
  '04_retrieval_logs_390.png',
  '05_admin_users_1440.png',
  '05_admin_users_390.png',
];

const evidenceDir = dirs[0];
const missing = required.filter(
  (name) => !fs.existsSync(path.join(evidenceDir, name)),
);

if (missing.length > 0) {
  console.error('Missing visual baselines:');
  for (const name of missing) console.error(`- ${name}`);
  process.exit(1);
}

const inventory = required.map((name) => {
  const file = path.join(evidenceDir, name);
  const stat = fs.statSync(file);
  return { name, bytes: stat.size, modifiedAt: stat.mtime.toISOString() };
});

const metricsFile = path.join(evidenceDir, 'metrics.json');
const overflowFile = path.join(evidenceDir, 'overflow_375.json');
if (!fs.existsSync(metricsFile) || !fs.existsSync(overflowFile)) {
  console.error('Missing metrics.json / overflow_375.json evidence.');
  process.exit(1);
}

console.log('Visual baseline inventory OK');
console.log(JSON.stringify({ inventory, metricsFile, overflowFile }, null, 2));
