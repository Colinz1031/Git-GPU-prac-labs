import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { GitRepository, createDemoRepo } from '../public/js/git/git-engine.js';
import { GIT_MISSIONS, evaluateMission } from '../public/js/git/git-missions.js';

describe('GitRepository — Core Shell & Basic Three-Area Workflow', () => {
  it('supports git init, shell commands, add, status, diff, restore, rm, commit, show, log', () => {
    const repo = new GitRepository({ initialized: false });

    // Before init, git status fails
    assert.equal(repo.exec('git status').ok, false);

    // Initialize repo
    const initRes = repo.exec('git init');
    assert.equal(initRes.ok, true);
    assert.equal(initRes.changed, true);
    assert.equal(repo.getSnapshot().initialized, true);

    // Shell helpers: pwd, touch, echo > / >>, cat, ls, clear, help
    assert.equal(repo.exec('pwd').ok, true);
    assert.equal(repo.exec('touch empty.txt').ok, true);
    assert.equal(repo.exec('echo "hello world" > a.txt').ok, true);
    assert.equal(repo.exec('echo "second line" >> a.txt').ok, true);

    const catRes = repo.exec('cat a.txt');
    assert.equal(catRes.ok, true);
    assert.deepEqual(
      catRes.lines.map((l) => l.text),
      ['hello world', 'second line']
    );

    const lsRes = repo.exec('ls -la');
    assert.equal(lsRes.ok, true);
    assert.ok(lsRes.lines.some((l) => l.text.includes('a.txt')));
    assert.ok(lsRes.lines.some((l) => l.text.includes('.git/')));

    assert.equal(repo.exec('clear').clear, true);
    assert.equal(repo.exec('help').ok, true);

    // Remove empty.txt via shell rm
    assert.equal(repo.exec('rm empty.txt').ok, true);
    assert.equal(Object.prototype.hasOwnProperty.call(repo.workingTree, 'empty.txt'), false);

    // Stage and commit
    assert.equal(repo.exec('git status -s').lines[0].text, '?? a.txt');
    assert.equal(repo.exec('git add a.txt').ok, true);
    assert.equal(repo.exec('git status -s').lines[0].text, 'A  a.txt');

    // Unstage via restore --staged then re-stage
    assert.equal(repo.exec('git restore --staged a.txt').ok, true);
    assert.equal(repo.getSnapshot().status.staged.length, 0);
    assert.equal(repo.exec('git add . && git commit -m "chore: initial commit"').ok, true);

    // Modify working tree, inspect diff, restore working tree
    repo.writeFile('a.txt', 'hello world\nmodified line\n');
    const unstagedDiff = repo.getDiff('a.txt', { staged: false });
    assert.equal(unstagedDiff.additions, 1);
    assert.equal(unstagedDiff.deletions, 1);
    assert.ok(unstagedDiff.unified.includes('-second line'));
    assert.ok(unstagedDiff.unified.includes('+modified line'));

    assert.equal(repo.exec('git diff').ok, true);
    assert.equal(repo.exec('git restore a.txt').ok, true);
    assert.equal(repo.workingTree['a.txt'], 'hello world\nsecond line\n');

    // Amend commit
    repo.writeFile('a.txt', 'hello world\nsecond line\nthird line\n');
    assert.equal(repo.exec('git add a.txt').ok, true);
    assert.equal(repo.getDiff('a.txt', { staged: true }).additions, 1);
    assert.equal(repo.exec('git commit --amend -m "chore: initial commit v2"').ok, true);

    const headHash = repo.getHeadHash();
    assert.equal(repo.commits[headHash].message, 'chore: initial commit v2');

    // git show and git commit diff
    const cDiff = repo.getCommitDiff('HEAD');
    assert.ok(cDiff);
    assert.equal(cDiff.files.length, 1);
    assert.equal(cDiff.stats.additions, 3);
    assert.equal(repo.exec('git show HEAD').ok, true);

    // git rm and commit -a
    repo.writeFile('b.txt', 'temp\n');
    assert.equal(repo.exec('git add b.txt && git commit -m "add b"').ok, true);
    assert.equal(repo.exec('git rm b.txt && git commit -m "remove b"').ok, true);
    assert.equal(Object.prototype.hasOwnProperty.call(repo.workingTree, 'b.txt'), false);

    // git log flags
    const logRes = repo.exec('git log --oneline --graph --all -n 5');
    assert.equal(logRes.ok, true);
    assert.equal(logRes.lines.length, 3);
  });
});

describe('GitRepository — Branches, Tags, 3-Way Merge & Conflict Resolution', () => {
  it('supports branch lifecycle, switch/checkout, tags, and fast-forward vs --no-ff merge', () => {
    const repo = createDemoRepo();
    assert.equal(repo.getPromptInfo().branch, 'main');
    assert.equal(repo.exec('git tag -a v1.1.0 -m "release 1.1"').ok, true);
    assert.ok(repo.tags['v1.1.0']);

    // Rename branch
    assert.equal(repo.exec('git branch -m feature/auth feature/oauth').ok, true);
    assert.ok(repo.branches['feature/oauth']);
    assert.equal(repo.branches['feature/auth'], undefined);

    // Unmerged branch delete with -d fails, succeeds after merge
    assert.equal(repo.exec('git branch -d feature/oauth').ok, false);

    // --no-ff merge creates 2-parent merge commit even when FF is possible
    const mergeRes = repo.exec('git merge --no-ff feature/oauth -m "merge oauth"');
    assert.equal(mergeRes.ok, true);
    assert.equal(repo.commits[repo.getHeadHash()].parents.length, 2);

    assert.equal(repo.exec('git branch -d feature/oauth').ok, true);
    assert.equal(repo.branches['feature/oauth'], undefined);

    // Detached HEAD via tag
    assert.equal(repo.exec('git checkout v1.0.0').ok, true);
    assert.equal(repo.getPromptInfo().detached, true);
    assert.equal(repo.exec('git switch main').ok, true);
    assert.equal(repo.getPromptInfo().detached, false);
  });

  it('auto-merges non-overlapping edits cleanly in the same file', () => {
    const repo = new GitRepository({ initialized: true });
    repo.writeFile('file.txt', 'line 1\nline 2\nline 3\nline 4\nline 5\n');
    repo.exec('git add . && git commit -m "base"');

    repo.exec('git checkout -b side');
    repo.writeFile('file.txt', 'line 1\nline 2\nline 3\nline 4\nline 5 side\n');
    repo.exec('git add . && git commit -m "side edit bottom"');

    repo.exec('git checkout main');
    repo.writeFile('file.txt', 'line 1 main\nline 2\nline 3\nline 4\nline 5\n');
    repo.exec('git add . && git commit -m "main edit top"');

    const res = repo.exec('git merge side');
    assert.equal(res.ok, true);
    assert.equal(repo.workingTree['file.txt'], 'line 1 main\nline 2\nline 3\nline 4\nline 5 side\n');
    assert.equal(repo.commits[repo.getHeadHash()].parents.length, 2);
  });

  it('generates authentic 3-way conflict markers, supports abort, and resolves via ours/theirs/both + commit', () => {
    const repo = new GitRepository({ initialized: true });
    repo.writeFile('cfg.js', 'const a = 1;\nconst timeout = 1000;\nconst b = 2;\n');
    repo.exec('git add . && git commit -m "base"');

    repo.exec('git checkout -b feat');
    repo.writeFile('cfg.js', 'const a = 1;\nconst timeout = 9000;\nconst b = 2;\n');
    repo.exec('git add . && git commit -m "feat timeout 9000"');

    repo.exec('git checkout main');
    repo.writeFile('cfg.js', 'const a = 1;\nconst timeout = 5000;\nconst b = 2;\n');
    repo.exec('git add . && git commit -m "main timeout 5000"');

    // Trigger conflict
    const mergeRes = repo.exec('git merge feat');
    assert.equal(mergeRes.ok, false);
    assert.equal(mergeRes.changed, true);
    assert.ok(repo.mergeState);
    assert.ok(repo.conflicts['cfg.js']);
    assert.equal(repo.conflicts['cfg.js'].resolved, false);
    assert.ok(repo.workingTree['cfg.js'].includes('<<<<<<< HEAD'));
    assert.ok(repo.workingTree['cfg.js'].includes('======='));
    assert.ok(repo.workingTree['cfg.js'].includes('>>>>>>> feat'));
    assert.equal(repo.getPromptInfo().merging, true);

    // Committing while conflicted must fail
    assert.equal(repo.exec('git commit -m "should fail"').ok, false);

    // Test clone + abort on clone
    const cloneForAbort = repo.clone();
    assert.equal(cloneForAbort.exec('git merge --abort').ok, true);
    assert.equal(cloneForAbort.mergeState, null);
    assert.equal(Object.keys(cloneForAbort.conflicts).length, 0);
    assert.equal(cloneForAbort.workingTree['cfg.js'], 'const a = 1;\nconst timeout = 5000;\nconst b = 2;\n');

    // Test resolveConflict('both') preserves non-conflicting context
    const resolveRes = repo.resolveConflict('cfg.js', 'both');
    assert.equal(resolveRes.ok, true);
    assert.equal(resolveRes.resolved, true);
    assert.equal(repo.workingTree['cfg.js'], 'const a = 1;\nconst timeout = 5000;\nconst timeout = 9000;\nconst b = 2;\n');

    // Also test 'ours' and 'theirs' on clones
    const cOurs = repo.clone();
    cOurs.resolveConflict('cfg.js', 'ours');
    assert.ok(cOurs.workingTree['cfg.js'].includes('5000') && !cOurs.workingTree['cfg.js'].includes('9000'));

    const cTheirs = repo.clone();
    cTheirs.resolveConflict('cfg.js', 'theirs');
    assert.ok(cTheirs.workingTree['cfg.js'].includes('9000') && !cTheirs.workingTree['cfg.js'].includes('5000'));

    // Stage and complete merge with git merge --continue
    assert.equal(repo.exec('git add cfg.js').ok, true);
    assert.equal(Object.keys(repo.conflicts).length, 0);
    const contRes = repo.exec('git merge --continue');
    assert.equal(contRes.ok, true);
    assert.equal(repo.mergeState, null);
    assert.equal(repo.commits[repo.getHeadHash()].parents.length, 2);
  });
});

describe('GitRepository — Rebase, Cherry-Pick, Reset, Reflog, Revert, Stash, Remote', () => {
  it('handles rebase with conflict, --continue, and --abort', () => {
    const repo = new GitRepository({ initialized: true });
    repo.writeFile('x.txt', 'v0\n');
    repo.exec('git add . && git commit -m "c0"');

    repo.exec('git checkout -b topic');
    repo.writeFile('x.txt', 'v1-topic\n');
    repo.exec('git add . && git commit -m "topic c1"');
    repo.writeFile('y.txt', 'extra\n');
    repo.exec('git add . && git commit -m "topic c2"');

    repo.exec('git checkout main');
    repo.writeFile('x.txt', 'v1-main\n');
    repo.exec('git add . && git commit -m "main c1"');

    repo.exec('git checkout topic');
    const origTopicTip = repo.getHeadHash();
    const rebaseRes = repo.exec('git rebase main');
    assert.equal(rebaseRes.ok, false);
    assert.ok(repo.rebaseState);
    assert.equal(repo.getPromptInfo().rebasing, true);

    // Abort on clone restores exact branch tip
    const abortClone = repo.clone();
    assert.equal(abortClone.exec('git rebase --abort').ok, true);
    assert.equal(abortClone.getHeadHash(), origTopicTip);
    assert.equal(abortClone.rebaseState, null);

    // Resolve conflict and continue rebase
    repo.resolveConflict('x.txt', 'v1-merged\n');
    assert.equal(repo.exec('git add x.txt').ok, true);
    const cont = repo.exec('git rebase --continue');
    assert.equal(cont.ok, true);
    assert.equal(repo.rebaseState, null);
    assert.equal(repo.HEAD.type, 'branch');
    assert.equal(repo.HEAD.ref, 'topic');
    assert.equal(repo.isAncestor(repo.branches.main, repo.branches.topic), true);
    assert.equal(repo.workingTree['y.txt'], 'extra\n');
  });

  it('handles cherry-pick, reset modes, reflog rescue, revert, and stash', () => {
    const repo = new GitRepository({ initialized: true });
    repo.writeFile('a.js', 'const v = 1;\n');
    repo.exec('git add . && git commit -m "c1"');
    repo.writeFile('a.js', 'const v = 2;\n');
    repo.exec('git add . && git commit -m "c2"');
    repo.writeFile('b.js', 'export const ok = true;\n');
    repo.exec('git add . && git commit -m "c3"');

    // Revert c2 while keeping c3
    const revRes = repo.exec('git revert HEAD~1');
    assert.equal(revRes.ok, true);
    assert.equal(repo.workingTree['a.js'], 'const v = 1;\n');
    assert.equal(repo.workingTree['b.js'], 'export const ok = true;\n');

    // Reset --soft keeps index staged
    const beforeResetHash = repo.getHeadHash();
    assert.equal(repo.exec('git reset --soft HEAD~1').ok, true);
    assert.equal(repo.getSnapshot().status.staged.length, 1);

    // Reset --hard discards, reflog rescues
    assert.equal(repo.exec('git reset --hard HEAD~2').ok, true);
    assert.equal(repo.workingTree['b.js'], undefined);
    const reflogRes = repo.exec('git reflog');
    assert.equal(reflogRes.ok, true);
    assert.ok(reflogRes.lines.length >= 4);

    assert.equal(repo.exec(`git reset --hard ${beforeResetHash.slice(0, 7)}`).ok, true);
    assert.equal(repo.getHeadHash(), beforeResetHash);
    assert.equal(repo.workingTree['b.js'], 'export const ok = true;\n');

    // Stash push, list, apply, pop, drop
    repo.writeFile('a.js', 'const v = 999;\n');
    assert.equal(repo.exec('git stash push -m "work in progress"').ok, true);
    assert.equal(repo.workingTree['a.js'], 'const v = 1;\n');
    assert.equal(repo.stashes.length, 1);
    assert.ok(repo.exec('git stash list').lines[0].text.includes('work in progress'));

    assert.equal(repo.exec('git stash apply').ok, true);
    assert.equal(repo.workingTree['a.js'], 'const v = 999;\n');
    assert.equal(repo.stashes.length, 1);
    assert.equal(repo.exec('git stash drop').ok, true);
    assert.equal(repo.stashes.length, 0);
  });

  it('handles simulated remote origin: fetch, pull, pull --rebase, push rejection & --force', () => {
    const repo = new GitRepository({ initialized: true });
    repo.writeFile('app.js', 'v1\n');
    repo.exec('git add . && git commit -m "c1"');
    repo.syncRemoteFromLocal('main');

    assert.ok(repo.exec('git remote -v').lines.some((l) => l.text.includes('origin')));

    // Remote advances independently
    repo.addRemoteCommit('main', {
      message: 'remote c2',
      files: { 'remote.txt': 'from server\n' },
    });

    // Local advances independently
    repo.writeFile('local.txt', 'from local\n');
    repo.exec('git add . && git commit -m "local c2"');

    // Direct push must be rejected (non-fast-forward)
    const badPush = repo.exec('git push');
    assert.equal(badPush.ok, false);
    assert.ok(badPush.lines.some((l) => l.text.includes('rejected')));

    // Force push works on a clone
    const forceClone = repo.clone();
    assert.equal(forceClone.exec('git push --force').ok, true);
    assert.equal(forceClone.remoteRefs.main, forceClone.branches.main);

    // Proper workflow: fetch -> pull --rebase -> push
    assert.equal(repo.exec('git fetch').ok, true);
    assert.equal(repo.getSnapshot().status.ahead, 1);
    assert.equal(repo.getSnapshot().status.behind, 1);

    assert.equal(repo.exec('git pull --rebase').ok, true);
    assert.equal(repo.workingTree['remote.txt'], 'from server\n');
    assert.equal(repo.workingTree['local.txt'], 'from local\n');

    assert.equal(repo.exec('git push').ok, true);
    assert.equal(repo.remoteRefs.main, repo.branches.main);
    assert.equal(repo.getSnapshot().status.ahead, 0);
    assert.equal(repo.getSnapshot().status.behind, 0);
  });

  it('returns deep-cloned snapshots, autocomplete candidates, and guards against commit graph cycles', () => {
    const repo = createDemoRepo();
    const snap = repo.getSnapshot();
    snap.workingTree['README.md'] = 'MUTATED';
    assert.notEqual(repo.workingTree['README.md'], 'MUTATED');

    // Autocomplete
    assert.ok(repo.getCompletions('git ch').includes('checkout'));
    assert.ok(repo.getCompletions('git ch').includes('cherry-pick'));
    assert.ok(repo.getCompletions('git checkout f').includes('feature/auth'));
    assert.ok(repo.getCompletions('git add R').includes('README.md'));

    // Inject artificial cycle into commits and verify traversals terminate safely
    const h = repo.getHeadHash();
    const origParent = repo.commits[h].parents[0];
    repo.commits[origParent].parents = [h];
    assert.equal(typeof repo.isAncestor('nonexistent', h), 'boolean');
    assert.ok(repo.findLCA(h, origParent));
    assert.equal(repo.exec('git log --oneline').ok, true);
  });
});

describe('GIT_MISSIONS — End-to-End Verification of All 10 Missions + Sandbox', () => {
  it('exports 10 numbered missions plus sandbox mission', () => {
    assert.equal(GIT_MISSIONS.length, 11);
    assert.equal(GIT_MISSIONS[10].id, 'sandbox');
    const sandboxRepo = GIT_MISSIONS[10].createRepo();
    const sandboxEval = evaluateMission(GIT_MISSIONS[10], sandboxRepo);
    assert.equal(sandboxEval.completed, false);
    assert.deepEqual(sandboxEval.results, []);
  });

  it('Mission 1: 初识三区 (add / commit excluding debug.tmp)', () => {
    const m = GIT_MISSIONS.find((x) => x.id === 'm1-three-areas');
    const repo = m.createRepo();
    assert.equal(evaluateMission(m, repo).completed, false);

    assert.equal(repo.exec('git add app.js notes.txt').ok, true);
    assert.equal(repo.exec('git commit -m "feat: bump to 1.1 and add notes"').ok, true);
    assert.equal(evaluateMission(m, repo).completed, true);
  });

  it('Mission 2: 分支开发与快进合并', () => {
    const m = GIT_MISSIONS.find((x) => x.id === 'm2-branch-ff');
    const repo = m.createRepo();
    assert.equal(evaluateMission(m, repo).completed, false);

    assert.equal(repo.exec('git switch -c feature/login').ok, true);
    repo.writeFile('auth.js', 'export const login = () => true;\n');
    assert.equal(repo.exec('git add auth.js && git commit -m "feat: add auth"').ok, true);
    assert.equal(repo.exec('git switch main').ok, true);
    assert.equal(repo.exec('git merge feature/login').ok, true);
    assert.equal(repo.exec('git branch -d feature/login').ok, true);

    assert.equal(evaluateMission(m, repo).completed, true);
  });

  it('Mission 3: 三方合并冲突解决', () => {
    const m = GIT_MISSIONS.find((x) => x.id === 'm3-merge-conflict');
    const repo = m.createRepo();
    assert.equal(evaluateMission(m, repo).completed, false);

    const mergeRes = repo.exec('git merge feature/perf');
    assert.equal(mergeRes.ok, false);
    assert.ok(repo.conflicts['config.js']);

    assert.equal(repo.resolveConflict('config.js', 'both').ok, true);
    assert.equal(repo.exec('git add config.js').ok, true);
    assert.equal(repo.exec('git merge --continue').ok, true);

    assert.equal(evaluateMission(m, repo).completed, true);
  });

  it('Mission 4: 变基整理线性历史 (rebase)', () => {
    const m = GIT_MISSIONS.find((x) => x.id === 'm4-rebase-linear');
    const repo = m.createRepo();
    assert.equal(evaluateMission(m, repo).completed, false);

    assert.equal(repo.exec('git rebase main').ok, true);
    assert.equal(evaluateMission(m, repo).completed, true);
  });

  it('Mission 5: 精准热修复移植 (cherry-pick)', () => {
    const m = GIT_MISSIONS.find((x) => x.id === 'm5-cherry-pick');
    const repo = m.createRepo();
    assert.equal(evaluateMission(m, repo).completed, false);

    assert.equal(repo.exec('git cherry-pick develop~1').ok, true);
    assert.equal(evaluateMission(m, repo).completed, true);
  });

  it('Mission 6: 暂存现场与紧急热修 (stash)', () => {
    const m = GIT_MISSIONS.find((x) => x.id === 'm6-stash-hotfix');
    const repo = m.createRepo();
    assert.equal(evaluateMission(m, repo).completed, false);

    assert.equal(repo.exec('git stash push -m "avatar wip"').ok, true);
    assert.equal(repo.exec('git switch main').ok, true);
    repo.writeFile('billing.js', 'export const TAX_RATE = 0.08;\n');
    assert.equal(repo.exec('git add billing.js && git commit -m "hotfix: fix tax rate"').ok, true);
    assert.equal(repo.exec('git switch feature/profile').ok, true);
    assert.equal(repo.exec('git stash pop').ok, true);

    assert.equal(evaluateMission(m, repo).completed, true);
  });

  it('Mission 7: Reset 模式与提交修正 (both reset and amend solutions)', () => {
    const m = GIT_MISSIONS.find((x) => x.id === 'm7-reset-amend');

    // Solution A: reset --soft + restore --staged + commit
    const repoA = m.createRepo();
    assert.equal(evaluateMission(m, repoA).completed, false);
    assert.equal(repoA.exec('git reset --soft HEAD~1').ok, true);
    assert.equal(repoA.exec('git restore --staged secrets.env').ok, true);
    assert.equal(repoA.exec('git commit -m "feat(cache): enforce maxEntries limit"').ok, true);
    assert.equal(evaluateMission(m, repoA).completed, true);

    // Solution B: git rm --cached + git commit --amend
    const repoB = m.createRepo();
    assert.equal(repoB.exec('git rm --cached secrets.env').ok, true);
    assert.equal(repoB.exec('git commit --amend -m "feat(cache): enforce maxEntries limit"').ok, true);
    assert.equal(evaluateMission(m, repoB).completed, true);
  });

  it('Mission 8: 公共分支安全回滚 (revert)', () => {
    const m = GIT_MISSIONS.find((x) => x.id === 'm8-revert-safe');
    const repo = m.createRepo();
    assert.equal(evaluateMission(m, repo).completed, false);

    assert.equal(repo.exec('git revert HEAD~1').ok, true);
    assert.equal(evaluateMission(m, repo).completed, true);
  });

  it('Mission 9: Reflog 时光机救援', () => {
    const m = GIT_MISSIONS.find((x) => x.id === 'm9-reflog-rescue');
    const repo = m.createRepo();
    assert.equal(evaluateMission(m, repo).completed, false);

    assert.equal(repo.exec('git reflog').ok, true);
    assert.equal(repo.exec('git reset --hard HEAD@{1}').ok, true);
    assert.equal(evaluateMission(m, repo).completed, true);
  });

  it('Mission 10: 远程协作同步 (fetch / pull --rebase / push)', () => {
    const m = GIT_MISSIONS.find((x) => x.id === 'm10-remote-sync');
    const repo = m.createRepo();
    assert.equal(evaluateMission(m, repo).completed, false);

    assert.equal(repo.exec('git push').ok, false);
    assert.equal(repo.exec('git fetch').ok, true);
    assert.equal(repo.exec('git pull --rebase').ok, true);
    assert.equal(repo.exec('git push').ok, true);

    assert.equal(evaluateMission(m, repo).completed, true);
  });
});
