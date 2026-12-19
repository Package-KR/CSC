#!/usr/bin/env node
import { existsSync } from 'node:fs';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 18) || major === 23) {
  console.error('✗ Node.js ' + process.version + '  →  Node.js ^22.18.0 || >=24');
  process.exitCode = 1;
} else if (existsSync(new URL('../src/cli.ts', import.meta.url))) {
  await import('../src/cli.ts');
} else {
  await import('../dist/src/cli.js');
}
