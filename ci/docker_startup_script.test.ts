// @vitest-environment node
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// How the image's start-up script builds the CSP connect-src from VITE_CONFIG_SERVICE_URL and
// CSP_CONNECT_SRC. It runs against a temporary folder, with a fake nginx that records it was started.

const SCRIPT = join(__dirname, 'docker_startup_script.sh');
const POLICY = readFileSync(join(__dirname, '..', 'nginx-security-headers.conf'), 'utf8');
const BASE_SOURCES =
  'blob: data: https://*.red5.net wss://*.red5.net https://*.pndsn.com https://*.amazonaws.com https://cdn.jsdelivr.net/npm/@mediapipe/ https://accounts.google.com/gsi/';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'startup-script-'));
  mkdirSync(join(dir, 'html', 'assets'), { recursive: true });
  mkdirSync(join(dir, 'snippets'));
  mkdirSync(join(dir, 'bin'));
  writeFileSync(join(dir, 'snippets', 'security-headers.conf.template'), POLICY);
  const nginx = join(dir, 'bin', 'nginx');
  writeFileSync(nginx, `#!/bin/sh\necho "$@" > "${join(dir, 'nginx-started')}"\n`);
  chmodSync(nginx, 0o755);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const run = (env: Record<string, string | undefined>) => {
  const result = spawnSync('sh', [SCRIPT], {
    encoding: 'utf8',
    env: {
      PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
      STARTUP_HTML_DIR: join(dir, 'html'),
      STARTUP_SNIPPETS_DIR: join(dir, 'snippets'),
      ...env,
    },
  });
  return { status: result.status, output: result.stdout + result.stderr };
};

const policyFile = () => join(dir, 'snippets', 'security-headers.conf');
const connectSrc = () => readFileSync(policyFile(), 'utf8').match(/connect-src [^;]*/)?.[0];
const nginxStarted = () => existsSync(join(dir, 'nginx-started'));

describe('docker_startup_script.sh connect-src', () => {
  it('adds the config service origin and CSP_CONNECT_SRC after self, then starts nginx', () => {
    const { status } = run({
      VITE_CONFIG_SERVICE_URL: 'https://meet.example.com/config',
      CSP_CONNECT_SRC: 'https://red5.example.com wss://red5.example.com',
    });

    expect(status).toBe(0);
    expect(connectSrc()).toBe(
      `connect-src 'self' https://meet.example.com https://red5.example.com wss://red5.example.com ${BASE_SOURCES}`,
    );
    expect(readFileSync(join(dir, 'nginx-started'), 'utf8').trim()).toBe('-g daemon off;');
  });

  it('adds only the config service origin when CSP_CONNECT_SRC is unset', () => {
    expect(run({ VITE_CONFIG_SERVICE_URL: 'https://meet.example.com/config' }).status).toBe(0);
    expect(connectSrc()?.split(/\s+/)).toEqual([
      'connect-src',
      "'self'",
      'https://meet.example.com',
      ...BASE_SOURCES.split(' '),
    ]);
  });

  it.each([
    ['http://localhost:3001', 'http://localhost:3001'],
    ['https://config.example.com:8443/api/?x=1#top', 'https://config.example.com:8443'],
    ['https://config.example.com', 'https://config.example.com'],
  ])('takes the origin of %s', (url, origin) => {
    expect(run({ VITE_CONFIG_SERVICE_URL: url }).status).toBe(0);
    expect(connectSrc()?.split(/\s+/).slice(0, 3)).toEqual(['connect-src', "'self'", origin]);
  });

  it('adds nothing for a config service on the same origin as a path', () => {
    expect(run({ VITE_CONFIG_SERVICE_URL: '/config' }).status).toBe(0);
    expect(connectSrc()?.split(/\s+/)).toEqual([
      'connect-src',
      "'self'",
      ...BASE_SOURCES.split(' '),
    ]);
  });

  it('leaves the rest of the policy file as it is', () => {
    run({
      VITE_CONFIG_SERVICE_URL: 'https://meet.example.com/config',
      CSP_CONNECT_SRC: 'https://red5.example.com',
    });
    const written = readFileSync(policyFile(), 'utf8');
    expect(written.replace(/connect-src [^;]*/, '')).toBe(POLICY.replace(/connect-src [^;]*/, ''));
  });

  it('builds from the template on every start, so a restart does not add the sources twice', () => {
    const env = {
      VITE_CONFIG_SERVICE_URL: 'https://meet.example.com/config',
      CSP_CONNECT_SRC: 'https://red5.example.com',
    };
    run(env);
    const first = connectSrc();
    run(env);
    expect(connectSrc()).toBe(first);
  });

  it.each([
    ['a quote', 'https://red5.example.com" always; add_header X-Evil 1'],
    ['a semicolon', "https://red5.example.com; script-src 'unsafe-inline'"],
    ['a hash', 'https://red5.example.com#'],
    ['an ampersand', 'https://red5.example.com&'],
    ['a backslash', 'https://red5.example.com\\'],
  ])('refuses CSP_CONNECT_SRC with %s and does not start nginx', (_, value) => {
    const { status, output } = run({
      VITE_CONFIG_SERVICE_URL: 'https://meet.example.com/config',
      CSP_CONNECT_SRC: value,
    });

    expect(status).toBe(1);
    expect(output).toContain('CSP_CONNECT_SRC may only hold space-separated sources');
    expect(existsSync(policyFile())).toBe(false);
    expect(nginxStarted()).toBe(false);
  });

  it('refuses to start without VITE_CONFIG_SERVICE_URL', () => {
    const { status, output } = run({ CSP_CONNECT_SRC: 'https://red5.example.com' });

    expect(status).toBe(1);
    expect(output).toContain('VITE_CONFIG_SERVICE_URL is not set');
    expect(nginxStarted()).toBe(false);
  });
});
