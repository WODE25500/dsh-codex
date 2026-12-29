import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve, sep } from 'node:path'

const root = process.cwd()
const npmCli = process.env.npm_execpath

if (!npmCli) {
  throw new Error('Run this check with `npm run test:pack`')
}

function runNode(args, cwd, env = {}) {
  const result = spawnSync(process.execPath, args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...env, NO_COLOR: '1' },
  })
  if (result.status !== 0) {
    throw new Error(
      `node ${args.join(' ')} failed (exit ${result.status})\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
    )
  }
  return result.stdout
}

function runNpm(args, cwd) {
  return runNode([npmCli, ...args], cwd)
}

function removeTemporaryDirectory(directory) {
  const allowedRoot = `${resolve(tmpdir())}${sep}`
  const target = resolve(directory)
  if (!target.startsWith(allowedRoot) || !basename(target).startsWith('dsh-codex-pack-')) {
    throw new Error(`refusing to remove unexpected temporary path: ${target}`)
  }
  rmSync(target, { recursive: true, force: true })
}

const consumerSmoke = `
import assert from 'node:assert/strict'
import { Config, apply, inject, name } from 'dsh-codex'

assert.ok(Config)
assert.deepEqual(inject, ['tools', 'shell'])
assert.equal(name, 'codex')

const registered = []
const calls = []
const shell = {
  resolve(request) {
    calls.push({ kind: 'resolve', request })
    return {
      ...request,
      workdir: process.cwd(),
      timeoutMs: 500,
      onExpiry: 'kill',
      stdoutMaxBytes: 4096,
      sandboxPolicy: undefined,
    }
  },
  async execute(spec) {
    calls.push({ kind: 'execute', spec })
    return {
      async result() {
        return {
          exitCode: 0,
          stdout: { text: 'codex-cli smoke 0.2', truncated: false },
          stderr: { text: '', truncated: false },
        }
      },
    }
  },
}

apply(
  {
    shell,
    tools: {
      register(tool) {
        registered.push(tool)
      },
    },
    logger: { info() {} },
  },
  { timeoutMs: 500 },
)

assert.deepEqual(
  registered.map((tool) => tool.name),
  ['codex_status', 'codex_exec', 'codex_review', 'codex_resume'],
)

const statusResult = await registered[0].execute({}, {})
assert.match(statusResult, /codex CLI: codex-cli smoke 0\\.2/)
assert.match(statusResult, /config: not found/)

const prompt = "O'Brien says \\"hello\\"; use \`codex\` and $HOME"
await registered[1].execute({ prompt }, {})

assert.deepEqual(calls.slice(0, 2).map((call) => call.kind), ['resolve', 'execute'])
assert.match(calls[0].request.command, /--version/)
assert.equal(calls[1].spec.workdir, process.cwd())

const execCalls = calls.slice(-2)
assert.deepEqual(execCalls.map((call) => call.kind), ['resolve', 'execute'])
assert.equal(execCalls[1].spec.workdir, process.cwd())
assert.ok(execCalls[0].request.command.includes('\`codex\`'))
assert.ok(execCalls[0].request.command.includes('"hello"'))
assert.ok(execCalls[0].request.command.includes('$HOME'))

process.stdout.write(JSON.stringify({
  name,
  registered: registered.map((tool) => tool.name),
  statusLine: statusResult.split('\\n')[0],
}))
`

const temporary = mkdtempSync(join(tmpdir(), 'dsh-codex-pack-'))

try {
  const packed = JSON.parse(runNpm(['pack', '--json', '--pack-destination', temporary], root))
  assert.equal(packed.length, 1)
  const tarball = join(temporary, packed[0].filename)

  writeFileSync(
    join(temporary, 'package.json'),
    JSON.stringify({ name: 'dsh-codex-packed-consumer', private: true, type: 'module' }, null, 2),
  )

  runNpm(
    [
      'install',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      tarball,
      '@deepseek-ai/dsh-tools@0.2.0-rc.2',
      '@deepseek-ai/cordis@4.0.4',
      '@deepseek-ai/schemastery@3.18.5',
    ],
    temporary,
  )

  const installed = join(temporary, 'node_modules', 'dsh-codex')
  const manifest = JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8'))
  assert.equal(manifest.name, 'dsh-codex')
  assert.equal(manifest.peerDependencies['@deepseek-ai/schemastery'], '*')

  for (const file of packed[0].files) {
    const path = join(installed, ...file.path.split('/'))
    assert.ok(existsSync(path), `packed file was not installed: ${file.path}`)
  }
  for (const path of [manifest.main, manifest.dsh.bundle.patch]) {
    assert.ok(existsSync(join(installed, path)), `runtime file was not installed: ${path}`)
  }

  writeFileSync(join(temporary, 'consumer-smoke.mjs'), consumerSmoke)
  const output = runNode(['consumer-smoke.mjs'], temporary, { CODEX_HOME: join(temporary, 'codex-home') })
  const smoke = JSON.parse(output)
  assert.deepEqual(smoke.registered, ['codex_status', 'codex_exec', 'codex_review', 'codex_resume'])
  assert.match(smoke.statusLine, /codex-cli smoke 0\.2/)
  process.stdout.write(
    `packed install smoke passed: ${manifest.name}@${manifest.version}, ${smoke.registered.length} tools, DSH 0.2 shell API\n`,
  )
} finally {
  removeTemporaryDirectory(temporary)
}
