import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test } from 'vitest'

test('manual release requires a prepared version and extracts only its changelog entry', ({
  onTestFinished,
}) => {
  const cwd = mkdtempSync(join(tmpdir(), 'release-'))
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }))
  const run = (version: string) =>
    spawnSync(process.execPath, [resolve('scripts/release-notes.mjs'), version], {
      cwd,
      encoding: 'utf8',
    })
  mkdirSync(join(cwd, '.changeset'))
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ version: '0.1.0' }))
  writeFileSync(
    join(cwd, 'CHANGELOG.md'),
    '# tsumiki\n\n## 0.1.0\n\nNew release\n\n## 0.0.1\n\nOld notes',
  )
  expect(run('0.1.0').stdout).toBe('New release\n')
  expect(run('0.2.0').status).not.toBe(0)
  writeFileSync(join(cwd, '.changeset/pending.md'), 'Pending changes')
  expect(run('0.1.0').status).not.toBe(0)
})
