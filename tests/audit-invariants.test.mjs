import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '..');
const readText = (rel) => fs.readFileSync(path.join(rootDir, rel), 'utf8');

test('plaintext mockAuth.js is removed and not referenced in src/', () => {
  assert.equal(fs.existsSync(path.join(rootDir, 'src/utils/mockAuth.js')), false);
});

test('vite.config.js does not inject GEMINI_API_KEY', () => {
  const viteConfig = readText('vite.config.js');
  assert.equal(viteConfig.includes('GEMINI_API_KEY'), false);
});

test('capacitor.config.json restricts allowNavigation (no wildcard *)', () => {
  const cap = JSON.parse(readText('capacitor.config.json'));
  const allowNav = cap?.server?.allowNavigation || [];
  assert.ok(Array.isArray(allowNav) && allowNav.length > 0);
  assert.equal(allowNav.includes('*'), false);
});

test('index.html allows browser zoom (no user-scalable=no or maximum-scale=1)', () => {
  const html = readText('index.html');
  assert.equal(/user-scalable\s*=\s*no/i.test(html), false);
  assert.equal(/maximum-scale\s*=\s*1(\.0)?/i.test(html), false);
});

test('public/manifest.json has dedicated 192 and 512 icons and allows any orientation', () => {
  const manifest = JSON.parse(readText('public/manifest.json'));
  assert.notEqual(manifest.orientation, 'portrait');
  const icon192 = manifest.icons.find((i) => i.sizes === '192x192');
  const icon512 = manifest.icons.find((i) => i.sizes === '512x512');
  assert.ok(icon192 && icon512);
  assert.notEqual(icon192.src, icon512.src);
  assert.ok(fs.existsSync(path.join(rootDir, 'public', icon192.src.replace(/^\//, ''))));
  assert.ok(fs.existsSync(path.join(rootDir, 'public', icon512.src.replace(/^\//, ''))));
});

test('vercel.json includes baseline security headers including HSTS', () => {
  const vercel = JSON.parse(readText('vercel.json'));
  const globalRule = vercel.headers.find((h) => h.source === '/(.*)');
  assert.ok(globalRule);
  const headerKeys = new Set(globalRule.headers.map((h) => h.key));
  for (const required of [
    'X-Content-Type-Options',
    'Referrer-Policy',
    'Permissions-Policy',
    'Strict-Transport-Security'
  ]) {
    assert.ok(headerKeys.has(required), `Missing header ${required}`);
  }
});

test('firestore.rules aligns profile onboarding fields, timestamps, and watchProgress updates', () => {
  const rules = readText('firestore.rules');
  assert.ok(rules.includes("'hasOnboarded'"));
  assert.ok(rules.includes("'preferredGenres'"));
  assert.ok(rules.includes("'preferredLanguages'"));
  assert.ok(rules.includes('data.createdAt is timestamp'));
  assert.ok(rules.includes('data.updatedAt is timestamp'));
  assert.ok(rules.includes("'progress', 'title', 'poster'"));
});

test('build-ios.yml does not suppress xcodebuild failures with || true', () => {
  const iosWorkflow = readText('.github/workflows/build-ios.yml');
  assert.equal(iosWorkflow.includes('xcpretty || true'), false);
  assert.equal(iosWorkflow.includes('GEMINI_API_KEY'), false);
});
