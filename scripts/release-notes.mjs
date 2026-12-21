import { readFileSync, readdirSync } from 'node:fs'

const version = process.argv[2]
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
if (!version || !/^\d+\.\d+\.\d+$/.test(version) || version === '0.0.0' || pkg.version !== version)
  throw new Error('Enter the prepared stable package version without a v prefix.')
if (readdirSync('.changeset').some((file) => file.endsWith('.md') && file !== 'README.md'))
  throw new Error('Run pnpm release:prepare and commit all changes before releasing.')
const entries = readFileSync('CHANGELOG.md', 'utf8').split(/^## /m)
const [heading, ...lines] = (entries[1] ?? '').split('\n')
const notes = lines.join('\n').trim()
if (heading.trim() !== version || !notes)
  throw new Error('The latest changelog entry must match the release version.')
process.stdout.write(notes + '\n')
