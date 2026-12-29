# Changelog

## 0.1.1 (2026-12-30)

- Publish the `cordis.patch.yml` bundle file.
- Declare the required `@deepseek-ai/schemastery` peer dependency.
- Resolve and execute dsh 0.2 shell requests, including `CollectedOutput` results,
  while retaining the dsh 0.1 `run()` fallback.
- Quote executable paths and arguments with platform-aware PowerShell/POSIX syntax.
- Cover the packed artifact, fresh DSH 0.2 consumer install and real-shell quoting
  round trips in tests.

## 0.1.0 (2026-08-19)

- Initial release: dsh-codex for DeepSeek Harness.
