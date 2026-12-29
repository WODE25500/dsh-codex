function outputText(value) {
  if (typeof value === 'string') return value
  if (typeof value?.text === 'string') return value.text
  return ''
}

export function quoteShellArg(value, platform = process.platform) {
  if (value === undefined || value === null || value === '') return ''
  const text = String(value)
  if (platform === 'win32') return `'${text.replace(/'/g, "''")}'`
  return `'${text.replace(/'/g, "'\\''")}'`
}

export function quoteShellExecutable(value, platform = process.platform) {
  const quoted = quoteShellArg(value, platform)
  return platform === 'win32' && quoted ? `& ${quoted}` : quoted
}

// dsh 0.2 exposes resolve() + execute() + result(), while dsh 0.1 exposes
// resolve() + run(). Both return CollectedOutput objects or legacy strings.
export async function runShell(shell, request) {
  const spec = typeof shell.resolve === 'function' ? shell.resolve(request) : request
  let result
  if (typeof shell.execute === 'function') {
    const execution = await shell.execute(spec)
    result = await execution.result()
  } else if (typeof shell.run === 'function') {
    result = await shell.run(spec)
  } else {
    throw new TypeError('dsh shell service exposes neither execute() nor run()')
  }
  return {
    ...result,
    stdout: outputText(result?.stdout),
    stderr: outputText(result?.stderr),
  }
}
