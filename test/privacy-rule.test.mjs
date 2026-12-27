// The privacy check lets through the approved identity pairs only in their roles, and the publisher's own branch names.
// (review 1142 P2-2: the rule wanted only neutral "... contributors" addresses and was red on every history with the publishing identity).
// Each case runs dev/privacy-check.sh on a throw-away repository; names are put together here so that this file does not match the check.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const P = 'Life' + 'Good'
const AT = '@'
const MAIL = '278775939+' + P + '-acc' + AT + 'users.noreply.github.com'
const OTHER = 'Man' + 'uel'
const CONNECTOR = P + '.acc'
const SERVICE = 'GitHub'
const SERVICE_MAIL = 'noreply' + AT + 'github.com'
const ORCA_MAIL = 'checkpoints' + AT + 'orca.local'
const ORCA_ID = 'Orca <' + ORCA_MAIL + '>'

function check ({ name = P, mail = MAIL, committerName = name, committerMail = mail, message = 'Add a file', text = 'hello\n', branch = P + '/feature', merge = false, mergeMessage = null, words = true }) {
  const dir = mkdtempSync(join(tmpdir(), 'privacy-rule-'))
  try {
    mkdirSync(join(dir, 'dev'))
    copyFileSync(join(root, 'dev/privacy-check.sh'), join(dir, 'dev/privacy-check.sh'))
    writeFileSync(join(dir, '.gitignore'), 'dev/privacy-words.local\n')
    if (words) writeFileSync(join(dir, 'dev/privacy-words.local'), [OTHER, P.toLowerCase()].join('\n') + '\n')
    const env = { ...process.env, GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: mail, GIT_COMMITTER_NAME: committerName, GIT_COMMITTER_EMAIL: committerMail, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }
    const git = (...a) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...a], { cwd: dir, env, stdio: 'pipe' })
    git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'Start')
    git('switch', '-qc', branch); writeFileSync(join(dir, 'a.txt'), text); git('add', '-A'); git('commit', '-qm', message)
    if (merge) { git('switch', '-q', 'main'); git('merge', '-q', '--no-ff', '-m', mergeMessage ?? `Merge branch '${branch}' into ${P}/release`, branch) }
    const r = spawnSync('sh', ['dev/privacy-check.sh'], { cwd: dir, encoding: 'utf8' })
    return { code: r.status, out: r.stdout }
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

test('the publishing identity, a branch under its name and a merge message naming such branches pass', () => {
  const r = check({ merge: true })
  assert.equal(r.code, 0, r.out)
})

test('another person with the publishing address, or the publishing name with another address, is a finding', () => {
  assert.equal(check({ name: OTHER }).code, 1)
  assert.equal(check({ mail: 'someone' + AT + 'users.noreply.github.com' }).code, 1)
  assert.equal(check({ name: 'Someone', mail: 'someone' + AT + 'users.noreply.github.com', branch: 'feature', words: false }).code, 1)
})

test('the public profile and service identities are allowed only as exact pairs in their approved roles', () => {
  const valid = { name: CONNECTOR, mail: MAIL, committerName: SERVICE, committerMail: SERVICE_MAIL }
  const r = check(valid)
  assert.equal(r.code, 0, r.out)
  assert.equal(check({ ...valid, name: CONNECTOR + 'x' }).code, 1)
  assert.equal(check({ ...valid, mail: 'sample' + AT + 'invalid.example' }).code, 1)
  assert.equal(check({ ...valid, committerName: 'Someone' }).code, 1)
  assert.equal(check({ ...valid, committerMail: MAIL }).code, 1)
  assert.equal(check({ ...valid, name: SERVICE, mail: SERVICE_MAIL }).code, 1, 'service identity is not an allowed author')
  const release = { ...valid, committerName: CONNECTOR, committerMail: MAIL }
  const releaseResult = check(release)
  assert.equal(releaseResult.code, 0, releaseResult.out)
  assert.equal(check({ ...release, committerName: CONNECTOR + 'x' }).code, 1)
  assert.equal(check({ ...release, committerMail: 'sample' + AT + 'invalid.example' }).code, 1)
})

test('an allowed author identity is still a private-word finding in a message, file or diff', () => {
  const original = P + ' <' + MAIL + '>'
  const connector = CONNECTOR + ' <' + MAIL + '>'
  for (const id of [original, connector]) {
    assert.equal(check({ message: id }).code, 1)
    assert.equal(check({ text: id + '\n' }).code, 1)
  }
})

test('the name stays a private word everywhere else: in a file, a commit message and a branch of another person', () => {
  assert.equal(check({ text: `made by ${P}\n` }).code, 1)
  assert.equal(check({ message: `${P} did this` }).code, 1)
  assert.equal(check({ branch: OTHER + '/feature' }).code, 1)
  assert.equal(check({ branch: 'x' + P + '/feature' }).code, 1)
})

// review 1151 P2-1: the branch rules of the publisher's name hold only for Git metadata (ref names and "Merge …" lines of commit messages).
// Before, " into <name>/" and "branch '<name>/" were let through everywhere: in a file, in a diff and in any line of a commit message.
test('a branch-like use of the name in a file or in a commit message that is not a merge line is a finding', () => {
  assert.equal(check({ text: `copied into ${P}/private-notes\n` }).code, 1)
  assert.equal(check({ text: `Merge branch '${P}/private-notes' into main\n` }).code, 1)
  assert.equal(check({ text: `see refs/heads/${P}/private-notes\n` }).code, 1)
  assert.equal(check({ message: `Notes copied into ${P}/private-notes` }).code, 1)
  assert.equal(check({ message: `Take the branch '${P}/private-notes'` }).code, 1)
})

// review 1153: the ref form passes only in real ref names (never in a commit message), and merge lines only in real merge commits (more than one parent)
test('the ref form in a commit message and a merge line in a commit that is not a merge are findings; real merge lines still pass', () => {
  assert.equal(check({ message: `see refs/heads/${P}/private-notes` }).code, 1)
  assert.equal(check({ message: `Merge notes into ${P}/private-notes` }).code, 1)
  assert.equal(check({ message: `Merge branch '${P}/private-notes' into main` }).code, 1)
  assert.equal(check({ merge: true, mergeMessage: `Merge branch '${P}/feature' into ${P}/release\n\nsee refs/heads/${P}/private-notes` }).code, 1)
  assert.equal(check({ merge: true, mergeMessage: `Merge remote-tracking branch 'origin/${P}/feature' into ${P}/release` }).code, 0)
})

test('a hunk header that Git cuts inside the repository URL is not a finding (item 1221)', () => {
  // Git puts a line of the file before a change into the hunk header and cuts it after 80 characters: the URL of the repository then
  // ends in the bare handle. The full line is in the diff that added it, so the check reads hunk headers without that context.
  const dir = mkdtempSync(join(tmpdir(), 'privacy-rule-'))
  try {
    mkdirSync(join(dir, 'dev'))
    copyFileSync(join(root, 'dev/privacy-check.sh'), join(dir, 'dev/privacy-check.sh'))
    writeFileSync(join(dir, '.gitignore'), 'dev/privacy-words.local\n')
    writeFileSync(join(dir, 'dev/privacy-words.local'), [OTHER, P.toLowerCase()].join('\n') + '\n')
    const env = { ...process.env, GIT_AUTHOR_NAME: P, GIT_AUTHOR_EMAIL: MAIL, GIT_COMMITTER_NAME: P, GIT_COMMITTER_EMAIL: MAIL, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }
    const git = (...a) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...a], { cwd: dir, env, stdio: 'pipe' })
    const url = 'Released versions are the Git tags `v<version>` of [https://github.com/' + P + '-acc/example-plugin](https://github.com/' + P + '-acc/example-plugin).' // the first 80 characters end in the handle
    const lines = (last) => [url, '', '1. one', '2. two', '3. three', '4. four', last, ''].join('\n')
    writeFileSync(join(dir, 'README.md'), lines('before')); git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'Start')
    writeFileSync(join(dir, 'README.md'), lines('after')); git('add', '-A'); git('commit', '-qm', 'Change a line')
    assert.match(execFileSync('git', ['log', '-p', '-1', '--no-color'], { cwd: dir, env, encoding: 'utf8' }), new RegExp('^@@ .* @@ Released .*' + P + '-$', 'm'), 'Git cuts the hunk header inside the handle')
    const r = spawnSync('sh', ['dev/privacy-check.sh'], { cwd: dir, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stdout)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

function checkCheckpoint({
  author = 'Orca', authorMail = ORCA_MAIL, committer = 'Orca', committerMail = ORCA_MAIL,
  text = 'sample\n', message = 'Save a checkpoint', expose = () => {}
} = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'privacy-checkpoint-'))
  const repo = join(dir, 'repo')
  const env = {
    ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
    CI: 'false', GITHUB_ACTIONS: 'false', // Show findings for these synthetic repositories in CI too.
    GIT_AUTHOR_NAME: 'Test contributors', GIT_AUTHOR_EMAIL: 'test' + AT + 'invalid.example',
    GIT_COMMITTER_NAME: 'Test contributors', GIT_COMMITTER_EMAIL: 'test' + AT + 'invalid.example'
  }
  const gitWith = (extraEnv, ...args) => execFileSync(
    'git', ['-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...args],
    { cwd: repo, env: { ...env, ...extraEnv }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  ).trim()
  const git = (...args) => gitWith({}, ...args)
  try {
    mkdirSync(join(repo, 'dev'), { recursive: true })
    copyFileSync(join(root, 'dev/privacy-check.sh'), join(repo, 'dev/privacy-check.sh'))
    git('init', '-q')
    git('add', '.')
    git('commit', '-qm', 'Start')
    git('switch', '-q', '--detach', 'HEAD')
    writeFileSync(join(repo, 'example.txt'), text)
    git('add', 'example.txt')
    gitWith({
      GIT_AUTHOR_NAME: author, GIT_AUTHOR_EMAIL: authorMail,
      GIT_COMMITTER_NAME: committer, GIT_COMMITTER_EMAIL: committerMail
    }, 'commit', '-qm', message)
    const checkpoint = git('rev-parse', 'HEAD')
    git('update-ref', 'refs/orca/checkpoints/probe', checkpoint)
    git('switch', '-q', 'main')
    expose({ git, checkpoint, repo, dir })
    const result = spawnSync('sh', ['dev/privacy-check.sh'], { cwd: repo, env, encoding: 'utf8' })
    assert.ifError(result.error)
    return { code: result.status, out: result.stdout + result.stderr }
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

test('the exact Orca identity is accepted in either role of a local checkpoint', () => {
  const neutral = 'Test contributors'
  const neutralMail = 'test' + AT + 'invalid.example'
  for (const options of [{}, { author: neutral, authorMail: neutralMail }, { committer: neutral, committerMail: neutralMail }]) {
    const r = checkCheckpoint(options)
    assert.equal(r.code, 0, r.out)
    assert.match(r.out, /PRIVACY CHECK PASSED: 0 findings/)
  }
})

test('the exception does not cover a similar name, a different address or the other role', () => {
  const differentName = checkCheckpoint({ author: 'Orca backup' })
  assert.equal(differentName.code, 1, differentName.out)
  assert.match(differentName.out, /author identity not allowed: Orca backup/)
  assert.doesNotMatch(differentName.out, /committer identity not allowed/)

  const differentMail = checkCheckpoint({ committerMail: 'backup' + AT + 'orca.local' })
  assert.equal(differentMail.code, 1, differentMail.out)
  assert.match(differentMail.out, /committer identity not allowed: Orca/)
  assert.doesNotMatch(differentMail.out, /author identity not allowed/)
})

test('the same identity is rejected when a non-checkpoint ref or worktree HEAD also reaches it', () => {
  const cases = {
    branch: ({ git, checkpoint }) => git('branch', 'published', checkpoint),
    'ancestor of a branch': ({ git, checkpoint }) => {
      const tree = git('rev-parse', checkpoint + '^{tree}')
      const descendant = git('commit-tree', tree, '-p', checkpoint, '-m', 'Follow the checkpoint')
      git('branch', 'published', descendant)
    },
    tag: ({ git, checkpoint }) => git('tag', '-a', 'published', '-m', 'A tag', checkpoint),
    remote: ({ git, checkpoint }) => git('update-ref', 'refs/remotes/origin/published', checkpoint),
    'other ref namespace': ({ git, checkpoint }) => git('update-ref', 'refs/orca/review/probe', checkpoint),
    'similar ref prefix': ({ git, checkpoint }) => git('update-ref', 'refs/orca/checkpoints-backup/probe', checkpoint),
    HEAD: ({ git, checkpoint }) => git('switch', '-q', '--detach', checkpoint),
    'linked worktree HEAD': ({ git, checkpoint, dir }) => git(
      'worktree', 'add', '-q', '--detach', join(dir, 'linked'), checkpoint
    )
  }
  for (const [source, expose] of Object.entries(cases)) {
    const r = checkCheckpoint({ expose })
    assert.equal(r.code, 1, source + ': ' + r.out)
    assert.ok(r.out.includes('author identity not allowed: ' + ORCA_ID), source + ': ' + r.out)
    assert.ok(r.out.includes('committer identity not allowed: ' + ORCA_ID), source + ': ' + r.out)
  }
})

test('incomplete or unreadable reachability does not allow the checkpoint identity', () => {
  const shallow = checkCheckpoint({
    expose: ({ repo, checkpoint }) => writeFileSync(join(repo, '.git', 'shallow'), checkpoint + '\n')
  })
  assert.equal(shallow.code, 1, shallow.out)
  assert.ok(shallow.out.includes('author identity not allowed: ' + ORCA_ID), shallow.out)

  const unreadable = checkCheckpoint({
    expose: ({ repo }) => writeFileSync(join(repo, '.git', 'refs', 'heads', 'broken'), '1'.repeat(40) + '\n')
  })
  assert.equal(unreadable.code, 2, unreadable.out)
  assert.match(unreadable.out, /PRIVACY CHECK FAILED: could not read Git history/)
})

test('the checkpoint exception leaves messages, historical patches and active files in scope', () => {
  const path = '/Use' + 'rs/fixture/private.txt'
  const token = 'gh' + 'p_' + 'X'.repeat(36)
  const r = checkCheckpoint({
    message: 'Keep ' + path + ' and ' + ORCA_ID,
    text: token + '\n' + ORCA_ID + '\n',
    expose: ({ repo }) => writeFileSync(join(repo, 'untracked.txt'), ORCA_ID + '\n')
  })
  assert.equal(r.code, 1, r.out)
  assert.match(r.out, /history: message: path-or-private-name:/)
  assert.match(r.out, /history: diff: token:/)
  assert.match(r.out, /untracked\.txt: e-mail:/)
  const historyMail = r.out.split('\n').filter((line) => line.startsWith('history: e-mail:'))
  assert.equal(historyMail.filter((line) => line.endsWith(ORCA_MAIL)).length, 2, r.out)
  assert.doesNotMatch(r.out, /(?:author|committer) identity not allowed/)
})
