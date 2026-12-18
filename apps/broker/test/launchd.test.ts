import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LABEL_RE, launchdStatus, parseEtime, parseLaunchctlPrint } from '../src/launchd.ts';

// Salida recortada de `launchctl print gui/501/com.devcontrol.backend` (macOS 15).
const RUNNING = `gui/501/com.devcontrol.backend = {
	active count = 1
	path = /Users/david/Library/LaunchAgents/com.devcontrol.backend.plist
	type = LaunchAgent
	state = running

	program = /Users/david/.nvm/versions/node/v26.15.0/bin/node
	arguments = {
		/Users/david/.nvm/versions/node/v26.15.0/bin/node
		/Users/david/PersonalRepos/dev-control/apps/backend/src/server.ts
	}

	working directory = /Users/david/PersonalRepos/dev-control/apps/backend

	environment = {
		PATH => /usr/bin:/bin
		state = ignored-nested
	}

	domain = gui/501 [100005]
	runs = 1
	pid = 4242
	immediate reason = speculative
	forks = 0
	execs = 1
	last exit code = (never exited)
}
`;

const FAILED = `gui/501/com.devcontrol.broker = {
	active count = 0
	path = /Users/david/Library/LaunchAgents/com.devcontrol.broker.plist
	type = LaunchAgent
	state = not running

	program = /usr/local/bin/node
	runs = 3
	last exit code = 1
}
`;

test('parseLaunchctlPrint lee solo el primer nivel', () => {
  const kv = parseLaunchctlPrint(RUNNING);
  assert.equal(kv.state, 'running');
  assert.equal(kv.pid, '4242');
  assert.equal(kv.program, '/Users/david/.nvm/versions/node/v26.15.0/bin/node');
  assert.equal(kv['last exit code'], '(never exited)');
  assert.equal(kv.PATH, undefined);
});

test('launchdStatus traduce al vocabulario de systemd', () => {
  assert.deepEqual(launchdStatus(parseLaunchctlPrint(RUNNING)), { active: 'active', sub: 'running' });
  assert.deepEqual(launchdStatus(parseLaunchctlPrint(FAILED)), { active: 'failed', sub: 'exit 1' });
  assert.deepEqual(launchdStatus({ state: 'not running', 'last exit code': '0' }), { active: 'inactive', sub: 'stopped' });
  assert.deepEqual(launchdStatus({ state: 'waiting' }), { active: 'inactive', sub: 'waiting' });
  assert.deepEqual(launchdStatus({ state: 'spawn scheduled' }), { active: 'activating', sub: 'spawn scheduled' });
});

test('parseEtime', () => {
  assert.equal(parseEtime('05:03'), 303);
  assert.equal(parseEtime('02:05:03'), 7503);
  assert.equal(parseEtime('3-02:05:03'), 3 * 86400 + 7503);
  assert.equal(parseEtime('basura'), null);
});

test('LABEL_RE rechaza opciones y caracteres raros', () => {
  assert.ok(LABEL_RE.test('com.devcontrol.backend'));
  assert.ok(LABEL_RE.test('com.openssh.sshd'));
  assert.ok(!LABEL_RE.test('-h'));
  assert.ok(!LABEL_RE.test('gui/501/x'));
  assert.ok(!LABEL_RE.test('a b'));
});
