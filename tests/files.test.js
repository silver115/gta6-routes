import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { FILES } from '../site/offline.js';

test('every site file except tiles is saved for offline use', () => {
  const onDisk = readdirSync('site', { recursive: true, withFileTypes: true })
    .filter(f => f.isFile()).map(f => `${f.parentPath}/${f.name}`.replaceAll('\\', '/').replace(/^site\//, ''))
    .filter(f => !f.startsWith('tiles/') && !f.startsWith('data/routes/') && !f.endsWith('LICENSE') && !['sw.js', 'index.html'].includes(f));
  assert.deepEqual([...FILES].sort(), ['./', ...onDisk].sort());
});
