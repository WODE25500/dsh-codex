import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { quoteShellArg, quoteShellExecutable, runShell } from '../src/shell.js'

const request = { command: "'codex' '--version'", timeoutMs: 1000 }

function findShell(candidates, args) {
  for (const command of candidates) {
    const result = spawnSync(command, args, { stdio: 'ignore' })
    if (!result.error && result.status === 0) return command
  }
  return null
}

const powerShell = findShell(
  process.platform === 'win32' ? ['pwsh', 'powershell.exe'] : ['pwsh'],
  ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', 'exit 0'],
)
const posixShell = findShell(
  process.platform === 'win32'
    ? [
        'C:\\Program Files\\Git\\bin\\bash.exe',
        'C:\\Program Files\\Git\\usr\\bin\\sh.exe',
        'bash',
        'sh',
      ]
    : ['/bin/sh'],
  ['-c', 'exit 0'],
)

function roundTripCommand(platform, prompt) {
  return [
    quoteShellExecutable(process.execPath, platform),
    quoteShellArg('-e', platform),
    quoteShellArg('process.stdout.write(process.argv[1])', platform),
    quoteShellArg(prompt, platform),
  ].join(' ')
}

test('dsh 0.2 resolves a request, executes it, awaits result(), and flattens output', async () => {
  const resolved = {
    ...request,
    workdir: '/workspace',
    timeoutMs: 500,
    onExpiry: 'kill',
    stdoutMaxBytes: 4096,
    sandboxPolicy: undefined,
  }
  const shell = {
    resolve(received) {
      assert.equal(received, request)
      return resolved
    },
    async execute(received) {
      assert.equal(received, resolved)
      return {
        async result() {
          return {
            exitCode: 0,
            stdout: { text: 'codex 1.0.0', truncated: false },
            stderr: { text: 'warning', truncated: false },
          }
        },
      }
    },
  }

  assert.deepEqual(await runShell(shell, request), {
    exitCode: 0,
    stdout: 'codex 1.0.0',
    stderr: 'warning',
  })
})

test('dsh 0.1 resolves a request and falls back to run()', async () => {
  const resolved = {
    ...request,
    workdir: '/workspace',
    timeoutMs: 500,
    onExpiry: 'kill',
    stdoutMaxBytes: 4096,
    sandboxPolicy: undefined,
  }
  const shell = {
    resolve(received) {
      assert.equal(received, request)
      return resolved
    },
    async run(received) {
      assert.equal(received, resolved)
      return {
        exitCode: 0,
        stdout: { text: 'codex 0.9.0', truncated: false },
        stderr: { text: '', truncated: false },
      }
    },
  }

  assert.deepEqual(await runShell(shell, request), {
    exitCode: 0,
    stdout: 'codex 0.9.0',
    stderr: '',
  })
})

test('execute() wins when both dsh shell APIs are present', async () => {
  const shell = {
    resolve: (received) => received,
    execute: async () => ({ result: async () => ({ exitCode: 0, stdout: 'new', stderr: '' }) }),
    run: async () => ({ exitCode: 2, stdout: 'old', stderr: '' }),
  }

  assert.deepEqual(await runShell(shell, request), {
    exitCode: 0,
    stdout: 'new',
    stderr: '',
  })
})

test('missing dsh shell execution APIs fail with a clear error', async () => {
  await assert.rejects(runShell({}, request), /neither execute\(\) nor run\(\)/)
})

test('POSIX quoting escapes apostrophes without changing shell syntax', () => {
  assert.equal(
    quoteShellArg("can't `run`; $HOME", 'linux'),
    "'can'\\''t `run`; $HOME'",
  )
  assert.equal(quoteShellArg('', 'linux'), '')
})

test('PowerShell quoting doubles apostrophes without expanding expressions', () => {
  assert.equal(
    quoteShellArg('can\'t `run`; $HOME $(exit 1)', 'win32'),
    "'can''t `run`; $HOME $(exit 1)'",
  )
})

test('PowerShell executable paths use the call operator', () => {
  assert.equal(quoteShellExecutable('codex', 'win32'), "& 'codex'")
})

test('POSIX executable paths remain directly invokable', () => {
  assert.equal(quoteShellExecutable('codex', 'linux'), "'codex'")
})

test(
  'PowerShell round-trips literal prompt characters',
  { skip: powerShell ? false : 'PowerShell is not available' },
  () => {
    const prompt = 'O\'Brien says "hello"; use `codex` and $HOME $(printf injected) & %TEMP%'
    const command = roundTripCommand('win32', prompt)
    const result = spawnSync(
      powerShell,
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command],
      { encoding: 'utf8' },
    )
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stdout, prompt)
  },
)

test(
  'POSIX shell round-trips literal prompt characters',
  { skip: posixShell ? false : 'POSIX shell is not available' },
  () => {
    const prompt = 'O\'Brien says "hello"; use `codex` and $HOME $(printf injected) & %TEMP%'
    const command = roundTripCommand('linux', prompt)
    const result = spawnSync(posixShell, ['-c', command], { encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stdout, prompt)
  },
)
