import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DIRTY_DOZEN_PAYLOADS } from '../firestore.rules.test.ts';

const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');
const SPEC_PATH = path.resolve(process.cwd(), 'security_spec.md');

describe('Firestore security rules & Dirty Dozen specification invariants', () => {
  const rulesText = fs.readFileSync(RULES_PATH, 'utf-8');
  const specText = fs.readFileSync(SPEC_PATH, 'utf-8');

  it('defines all 12 unique Dirty Dozen adversarial cases expecting PERMISSION_DENIED', () => {
    assert.equal(DIRTY_DOZEN_PAYLOADS.length, 12);
    const ids = new Set(DIRTY_DOZEN_PAYLOADS.map((c) => c.id));
    assert.equal(ids.size, 12);
    for (const c of DIRTY_DOZEN_PAYLOADS) {
      assert.equal(c.expected, 'PERMISSION_DENIED');
      assert.ok(c.path.startsWith('/users/'), `Unexpected path in case #${c.id}: ${c.path}`);
    }
  });

  it('enforces core security_spec invariants in firestore.rules', () => {
    assert.ok(specText.includes('Dirty Dozen'));
    // Verified email identity gate
    assert.match(rulesText, /email_verified\s*==\s*true/);
    // Master anchor ownership check
    assert.match(rulesText, /ownerId\s*==\s*request\.auth\.uid/);
    // Server timestamp integrity
    assert.match(rulesText, /request\.time/);
    // Root /users collection explicitly denies listing (PII / tenant enumeration protection)
    assert.match(rulesText, /match\s+\/users\/\{userId\}\s*\{[\s\S]{0,200}allow\s+list:\s*if\s+false;/);
    // Append-only aiUsage: in-place mutation (update) is strictly denied
    assert.match(rulesText, /match\s+\/aiUsage\/\{[\s\S]{0,600}allow\s+update:\s*if\s+false;/);
    // Revision increment & reviewStatus reset on human edits to runs
    assert.match(rulesText, /revision\s*==\s*existing\(\)\.revision\s*\+\s*1/);
  });
});
