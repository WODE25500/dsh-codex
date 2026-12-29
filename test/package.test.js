import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

function walkFiles(directory, prefix = '') {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name
    return entry.isDirectory()
      ? walkFiles(join(directory, entry.name), relative)
      : [relative]
  })
}

function packDryRun() {
  const args = ['pack', '--dry-run', '--json']
  const output = process.env.npm_execpath
    ? execFileSync(process.execPath, [process.env.npm_execpath, ...args], { cwd: root, encoding: 'utf8' })
    : process.platform === 'win32'
      ? execFileSync(process.env.ComSpec, ['/d', '/s', '/c', `npm ${args.join(' ')}`], { cwd: root, encoding: 'utf8' })
      : execFileSync('npm', args, { cwd: root, encoding: 'utf8' })
  return JSON.parse(output)[0]
}

const packed = packDryRun()
const packedPaths = new Set(packed.files.map(({ path }) => path.replaceAll('\\', '/')))
const runtimeFiles = walkFiles(join(root, 'src'))

test('packed artifact includes the bundle patch and every runtime source file', () => {
  assert.equal(manifest.name, 'dsh-codex')
  for (const path of [
    'cordis.patch.yml',
    'skills/codex/SKILL.md',
    manifest.main,
    ...runtimeFiles.map((file) => `src/${file}`),
  ]) {
    assert.ok(packedPaths.has(path), `missing from package: ${path}`)
  }
})

test('runtime imports are declared as peer dependencies', () => {
  const imports = new Set()
  for (const file of runtimeFiles.filter((path) => path.endsWith('.js'))) {
    const source = readFileSync(join(root, 'src', file), 'utf8')
    for (const match of source.matchAll(/(?:from\s+|import\s*\(\s*)['"]([^'"]+)['"]/g)) {
      const specifier = match[1]
      if (specifier.startsWith('.') || specifier.startsWith('node:')) continue
      imports.add(specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0])
    }
  }

  for (const dependency of [
    '@deepseek-ai/cordis',
    '@deepseek-ai/dsh-tools',
    '@deepseek-ai/schemastery',
    ...imports,
  ]) {
    assert.ok(manifest.peerDependencies[dependency], `missing peer dependency: ${dependency}`)
  }
})
