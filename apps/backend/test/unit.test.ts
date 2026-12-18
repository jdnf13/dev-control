import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePorcelainV2 } from '../src/modules/git/service.ts';
import { makeLanCheck, parseCidr } from '../src/security/lanGuard.ts';
import { parseCookies } from '../src/security/sessions.ts';
import { sameOrigin } from '../src/security/auth.ts';

test('git porcelain v2: rama, upstream, ahead/behind y contadores', () => {
  const out = [
    '# branch.oid abc',
    '# branch.head feature/x',
    '# branch.upstream origin/feature/x',
    '# branch.ab +2 -3',
    '1 M. N... 100644 100644 100644 aaa bbb src/a.ts',
    '1 .M N... 100644 100644 100644 aaa bbb src/b c.ts',
    '1 MM N... 100644 100644 100644 aaa bbb src/c.ts',
    'u UU N... 100644 100644 100644 100644 aaa bbb ccc conflict.ts',
    '? nuevo.txt',
  ].join('\n');
  const r = parsePorcelainV2(out);
  assert.equal(r.branch, 'feature/x');
  assert.equal(r.upstream, 'origin/feature/x');
  assert.equal(r.ahead, 2);
  assert.equal(r.behind, 3);
  assert.deepEqual(r.dirty, { staged: 2, unstaged: 2, untracked: 1, conflicts: 1 });
  assert.equal(r.files[1]!.path, 'src/b c.ts');
  assert.equal(r.files[3]!.path, 'conflict.ts');
});

test('git porcelain v2: HEAD separado', () => {
  assert.equal(parsePorcelainV2('# branch.head (detached)\n').branch, null);
});

test('LAN guard: CIDR e IPv4 mapeada', () => {
  const ok = makeLanCheck(['192.168.20.0/24']);
  assert.equal(ok('192.168.20.50'), true);
  assert.equal(ok('::ffff:192.168.20.50'), true);
  assert.equal(ok('192.168.21.1'), false);
  assert.equal(ok('2800:484::1'), false);
  assert.equal(ok('127.0.0.1'), false);
  assert.equal(ok(undefined), false);
  assert.equal(makeLanCheck(['192.168.20.77'])('192.168.20.77'), true);
  assert.throws(() => parseCidr('0.0.0.0/0'));
});

test('cookies y origen', () => {
  assert.deepEqual(parseCookies('a=1; dc_sid=xyz; a=2'), { a: '1', dc_sid: 'xyz' });
  assert.equal(sameOrigin('https://192.168.20.98:7443', '192.168.20.98:7443'), true);
  assert.equal(sameOrigin('https://evil.example', '192.168.20.98:7443'), false);
  assert.equal(sameOrigin('http://192.168.20.98:7443', '192.168.20.98:7443'), false);
});
