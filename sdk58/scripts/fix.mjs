#!/usr/bin/env node
/**
 * Turns the suggested expo-modules-core fix on or off.
 *
 *   pnpm fix on      apply patches/expo-modules-core@58.2.3.patch
 *   pnpm fix off     use expo-modules-core as published
 *   pnpm fix status  show which one node_modules has
 *
 * Rebuild the native app after switching.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const workspaceFile = join(root, 'pnpm-workspace.yaml');
const patchedFile = join(
  root,
  'node_modules/expo-modules-core/android/src/main/cpp/fabric/FabricComponentsRegistry.cpp',
);
const block =
  'patchedDependencies:\n  expo-modules-core@58.2.3: patches/expo-modules-core@58.2.3.patch\n';

const mode = process.argv[2] ?? 'status';
const workspace = readFileSync(workspaceFile, 'utf8');
const withoutBlock = workspace.replace(/\n?patchedDependencies:\n(  .*\n)*/, '');

if (mode === 'on') {
  writeFileSync(workspaceFile, `${withoutBlock.trimEnd()}\n\n${block}`);
} else if (mode === 'off') {
  writeFileSync(workspaceFile, `${withoutBlock.trimEnd()}\n`);
} else if (mode !== 'status') {
  console.error('Usage: pnpm fix on|off|status');
  process.exit(1);
}

if (mode !== 'status') {
  execFileSync('pnpm', ['install'], { cwd: root, stdio: 'inherit' });
}

const applied = readFileSync(patchedFile, 'utf8').includes('internFlavor');
console.log(`expo-modules-core fix: ${applied ? 'ON' : 'OFF'}`);
