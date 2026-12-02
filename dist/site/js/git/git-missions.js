// Pure ES Module — 10 Progressive Git Training Missions + Free Sandbox
// Zero external dependencies. Compatible with Browser ES Modules and Node.js v24.

import { GitRepository, createDemoRepo } from './git-engine.js';

function getReachableCommits(repo, startHash) {
  if (!startHash) return [];
  const visited = new Set();
  const queue = [startHash];
  const list = [];
  visited.add(startHash);
  while (queue.length > 0) {
    const h = queue.shift();
    const c = repo.commits[h];
    if (!c) continue;
    list.push(c);
    for (const p of c.parents || []) {
      if (p && !visited.has(p)) {
        visited.add(p);
        queue.push(p);
      }
    }
  }
  return list;
}

function isLinearBetween(repo, ancestorHash, descendantHash) {
  if (!ancestorHash || !descendantHash) return false;
  let cur = descendantHash;
  const visited = new Set();
  while (cur && cur !== ancestorHash) {
    if (visited.has(cur)) return false;
    visited.add(cur);
    const c = repo.commits[cur];
    if (!c || c.parents.length !== 1) return false;
    cur = c.parents[0];
  }
  return cur === ancestorHash;
}

function hasConflictMarkers(text) {
  return /^<<<<<<< |^=======$|^>>>>>>> /m.test(String(text || ''));
}

export const GIT_MISSIONS = [
  // =========================================================================
  // Mission 1: 初识三区 (Working Tree / Staging Index / Repository)
  // =========================================================================
  {
    id: 'm1-three-areas',
    number: 1,
    category: '基础工作流',
    difficulty: '入门',
    title: '初识三区：暂存与精准提交',
    summary: '掌握工作区、暂存区与版本库的关系，精准暂存所需文件并排除临时垃圾文件。',
    scenario:
      '你修改了 `app.js` 并新建了开发笔记 `notes.txt`，但目录里还混入了一个不该入库的临时文件 `debug.tmp`。请检查仓库状态，只将 `app.js` 和 `notes.txt` 暂存并提交到 `main` 分支（不要把 `debug.tmp` 提交进去）。',
    objectives: [
      {
        id: 'new-commit',
        text: '在 main 分支创建 1 个新的提交（总提交数 ≥ 2）',
        check(repo) {
          const tip = repo.branches.main;
          return repo.HEAD.type === 'branch' && repo.HEAD.ref === 'main' && getReachableCommits(repo, tip).length >= 2;
        },
      },
      {
        id: 'files-included',
        text: '最新提交包含已更新的 app.js（含 v1.1）与新建的 notes.txt',
        check(repo) {
          const c = repo.commits[repo.branches.main];
          if (!c) return false;
          return (
            typeof c.tree['app.js'] === 'string' &&
            c.tree['app.js'].includes('1.1') &&
            Object.prototype.hasOwnProperty.call(c.tree, 'notes.txt')
          );
        },
      },
      {
        id: 'debug-excluded',
        text: '临时文件 debug.tmp 未被提交到版本库中',
        check(repo) {
          const c = repo.commits[repo.branches.main];
          if (!c) return false;
          return !Object.prototype.hasOwnProperty.call(c.tree, 'debug.tmp');
        },
      },
    ],
    hints: [
      '先运行 `git status` 查看哪些文件已修改（modified）、哪些文件未跟踪（Untracked）。',
      '使用 `git add app.js notes.txt` 精准暂存目标文件，避免直接 `git add .` 把 `debug.tmp` 一起加进去。',
      '如果不小心暂存了 `debug.tmp`，可用 `git restore --staged debug.tmp` 移出暂存区，再执行 `git commit -m "feat: update app and notes"`。',
    ],
    quickCommands: [
      'git status',
      'git diff',
      'git add app.js notes.txt',
      'git commit -m "feat: upgrade app to v1.1 and add notes"',
    ],
    createRepo() {
      const repo = new GitRepository({ initialized: true, _lastTimestamp: Date.now() - 15 * 60 * 1000 });
      repo.writeFile('README.md', '# Starter App\n\n基础 Git 三区练习项目。\n');
      repo.writeFile('app.js', 'export const VERSION = "1.0.0";\nexport function run() {\n  return `Starter ${VERSION}`;\n}\n');
      repo.exec('git add .');
      repo.exec('git commit -m "chore: initial commit"');

      // Working tree changes for the trainee
      repo.writeFile('app.js', 'export const VERSION = "1.1.0";\nexport function run() {\n  return `Starter ${VERSION}`;\n}\n');
      repo.writeFile('notes.txt', 'Release Checklist:\n- Verify version bump\n- Run unit tests\n');
      repo.writeFile('debug.tmp', 'LOCAL_TEMP_TRACE=99281\n');
      return repo;
    },
  },

  // =========================================================================
  // Mission 2: 分支开发与快进合并 (Branch & Fast-Forward Merge)
  // =========================================================================
  {
    id: 'm2-branch-ff',
    number: 2,
    category: '分支管理',
    difficulty: '入门',
    title: '分支开发与快进合并',
    summary: '在独立功能分支完成开发，切回主分支执行 Fast-Forward 合并并清理分支。',
    scenario:
      '团队规范禁止直接在 `main` 上开发新功能。请先创建并切换到 `feature/login` 分支，在其中创建 `auth.js` 文件并提交；然后切回 `main` 分支执行快进合并（Fast-Forward），最后删除已合并的 `feature/login` 分支。',
    objectives: [
      {
        id: 'used-feature-branch',
        text: '曾创建并切换到 feature/login 分支进行开发',
        check(repo) {
          const inReflog = repo.reflog.some((r) => r.message.includes('feature/login'));
          const existsNow = Object.prototype.hasOwnProperty.call(repo.branches, 'feature/login');
          return inReflog || existsNow;
        },
      },
      {
        id: 'main-has-auth',
        text: '切回 main 分支且已合入 auth.js 提交（工作区干净）',
        check(repo) {
          const st = repo.getStatus();
          const c = repo.commits[repo.branches.main];
          return (
            st.branch === 'main' &&
            st.staged.length === 0 &&
            st.unstaged.length === 0 &&
            Boolean(c && Object.prototype.hasOwnProperty.call(c.tree, 'auth.js'))
          );
        },
      },
      {
        id: 'linear-ff',
        text: 'main 分支保持纯线性快进历史（无双亲合并提交）',
        check(repo) {
          const commits = getReachableCommits(repo, repo.branches.main);
          return commits.length >= 3 && commits.every((c) => c.parents.length <= 1);
        },
      },
      {
        id: 'branch-deleted',
        text: '合并完成后删除临时分支 feature/login',
        check(repo) {
          return (
            !Object.prototype.hasOwnProperty.call(repo.branches, 'feature/login') &&
            repo.reflog.some((r) => r.message.includes('feature/login'))
          );
        },
      },
    ],
    hints: [
      '运行 `git switch -c feature/login`（或 `git checkout -b feature/login`）创建并切换分支。',
      '用编辑器新建 `auth.js` 或执行 `echo "export const login = () => true;" > auth.js`，再 `git add auth.js && git commit -m "feat: add login module"`。',
      '切回主分支：`git switch main`，执行 `git merge feature/login`（此时会自动 Fast-Forward），再用 `git branch -d feature/login` 清理分支。',
    ],
    quickCommands: [
      'git switch -c feature/login',
      'echo "export function login(user) { return Boolean(user); }" > auth.js',
      'git add auth.js && git commit -m "feat: add auth module"',
      'git switch main',
      'git merge feature/login',
      'git branch -d feature/login',
    ],
    createRepo() {
      const repo = new GitRepository({ initialized: true, _lastTimestamp: Date.now() - 20 * 60 * 1000 });
      repo.writeFile('README.md', '# WebAuth Service\n');
      repo.writeFile('server.js', 'export const PORT = 3000;\n');
      repo.exec('git add .');
      repo.exec('git commit -m "chore: bootstrap server"');
      repo.writeFile('server.js', 'export const PORT = 3000;\nexport function start() { return PORT; }\n');
      repo.exec('git add server.js');
      repo.exec('git commit -m "feat: add server start entry"');
      return repo;
    },
  },

  // =========================================================================
  // Mission 3: 三方合并冲突解决 (3-Way Merge Conflict)
  // =========================================================================
  {
    id: 'm3-merge-conflict',
    number: 3,
    category: '冲突处理',
    difficulty: '进阶',
    title: '三方合并与冲突解决',
    summary: '体验真实的三方合并冲突标记，解决冲突并生成双亲 Merge Commit。',
    scenario:
      '`main` 与 `feature/perf` 基于同一个祖先修改了 `config.js` 的相同配置项。现在你在 `main` 分支，请合并 `feature/perf`：处理冲突（可直接在右侧「冲突解决器」选择或手动编辑移除冲突标记），然后 `git add config.js` 并提交完成合并。',
    objectives: [
      {
        id: 'merged-feature',
        text: '将 feature/perf 合并到 main 分支（形成双亲合并提交）',
        check(repo) {
          const mainTip = repo.branches.main;
          const perfTip = repo.branches['feature/perf'];
          const mainCommit = repo.commits[mainTip];
          return (
            repo.HEAD.type === 'branch' &&
            repo.HEAD.ref === 'main' &&
            Boolean(mainCommit && mainCommit.parents.length === 2) &&
            repo.isAncestor(perfTip, mainTip)
          );
        },
      },
      {
        id: 'no-conflict-markers',
        text: 'config.js 已清除全部冲突标记（<<<<<<< / ======= / >>>>>>>）',
        check(repo) {
          const c = repo.commits[repo.branches.main];
          if (!c || typeof c.tree['config.js'] !== 'string') return false;
          return !hasConflictMarkers(c.tree['config.js']) && Object.keys(repo.conflicts).length === 0;
        },
      },
      {
        id: 'merge-completed-clean',
        text: '合并状态已结束且工作区干净',
        check(repo) {
          const st = repo.getStatus();
          return !repo.mergeState && st.conflicted.length === 0 && st.staged.length === 0 && st.unstaged.length === 0;
        },
      },
    ],
    hints: [
      '先执行 `git merge feature/perf`，观察终端报出的 `CONFLICT (content): Merge conflict in config.js`。',
      '打开右侧面板的「冲突解决器」点击「采用当前 / 采用传入 / 保留双方」，或直接编辑 `config.js` 删掉 `<<<<<<<`、`=======`、`>>>>>>>` 行。',
      '解决后执行 `git add config.js`，最后执行 `git commit -m "merge: integrate feature/perf"`（或 `git merge --continue`）。',
    ],
    quickCommands: [
      'git merge feature/perf',
      'git status',
      'cat config.js',
      'git add config.js',
      'git merge --continue',
    ],
    createRepo() {
      const repo = new GitRepository({ initialized: true, _lastTimestamp: Date.now() - 25 * 60 * 1000 });
      repo.writeFile(
        'config.js',
        'export const CONFIG = {\n  service: "gateway",\n  timeoutMs: 3000,\n  retries: 2,\n};\n'
      );
      repo.writeFile('README.md', '# API Gateway\n');
      repo.exec('git add .');
      repo.exec('git commit -m "chore: initial gateway config"');

      // Branch feature/perf from base
      repo.exec('git checkout -b feature/perf');
      repo.writeFile(
        'config.js',
        'export const CONFIG = {\n  service: "gateway",\n  timeoutMs: 8000,\n  maxConnections: 128,\n  retries: 2,\n};\n'
      );
      repo.exec('git add config.js');
      repo.exec('git commit -m "perf: raise timeout and connection pool"');

      // Diverging commit on main
      repo.exec('git checkout main');
      repo.writeFile(
        'config.js',
        'export const CONFIG = {\n  service: "gateway",\n  timeoutMs: 5000,\n  enableCache: true,\n  retries: 2,\n};\n'
      );
      repo.exec('git add config.js');
      repo.exec('git commit -m "feat: enable gateway cache with 5s timeout"');
      return repo;
    },
  },

  // =========================================================================
  // Mission 4: 变基整理线性历史 (Rebase)
  // =========================================================================
  {
    id: 'm4-rebase-linear',
    number: 4,
    category: '历史整理',
    difficulty: '进阶',
    title: '变基整理线性历史 (Rebase)',
    summary: '使用 git rebase 将分叉的功能分支重放到最新主分支顶端，获得整洁的线性提交图。',
    scenario:
      '你在 `feature/search` 上完成了 2 个提交，期间 `main` 也向前推进了 2 个提交。为了让 PR 提交历史保持纯线性，请不要使用 `merge`，而是直接将当前分支 `feature/search` 变基（rebase）到 `main` 之上。',
    objectives: [
      {
        id: 'on-feature-search',
        text: '当前停留在 feature/search 分支且无进行中的 rebase',
        check(repo) {
          return repo.HEAD.type === 'branch' && repo.HEAD.ref === 'feature/search' && !repo.rebaseState;
        },
      },
      {
        id: 'based-on-latest-main',
        text: 'main 的最新提交已成为 feature/search 的祖先',
        check(repo) {
          return repo.isAncestor(repo.branches.main, repo.branches['feature/search']);
        },
      },
      {
        id: 'strictly-linear-history',
        text: 'feature/search 到 main 之间为纯线性提交（无合并节点）且保留 search.js',
        check(repo) {
          const mainTip = repo.branches.main;
          const featTip = repo.branches['feature/search'];
          const tipCommit = repo.commits[featTip];
          return (
            featTip !== mainTip &&
            isLinearBetween(repo, mainTip, featTip) &&
            Boolean(tipCommit && tipCommit.tree['search.js'] && tipCommit.tree['search.js'].includes('rankResults'))
          );
        },
      },
    ],
    hints: [
      '先运行 `git log --oneline --graph --all` 观察 `main` 与 `feature/search` 的分叉关系。',
      '确保当前在 `feature/search` 分支，直接执行 `git rebase main`。',
      '观察提交图：`feature/search` 的 2 个提交会被赋予新哈希并整洁地接在 `main` 顶端！',
    ],
    quickCommands: [
      'git log --oneline --graph --all',
      'git rebase main',
      'git log --oneline --graph',
    ],
    createRepo() {
      const repo = new GitRepository({ initialized: true, _lastTimestamp: Date.now() - 30 * 60 * 1000 });
      repo.writeFile('README.md', '# Search Engine\n');
      repo.writeFile('index.js', 'export const APP = "search-svc";\n');
      repo.exec('git add .');
      repo.exec('git commit -m "chore: init search service"');

      // Feature branch commits
      repo.exec('git checkout -b feature/search');
      repo.writeFile('search.js', 'export function tokenize(q) {\n  return q.trim().toLowerCase().split(/\\s+/);\n}\n');
      repo.exec('git add search.js');
      repo.exec('git commit -m "feat(search): add query tokenizer"');

      repo.writeFile(
        'search.js',
        'export function tokenize(q) {\n  return q.trim().toLowerCase().split(/\\s+/);\n}\n\nexport function rankResults(items) {\n  return [...items].sort((a, b) => b.score - a.score);\n}\n'
      );
      repo.exec('git add search.js');
      repo.exec('git commit -m "feat(search): add score-based ranking"');

      // Advance main with non-conflicting commits
      repo.exec('git checkout main');
      repo.writeFile('README.md', '# Search Engine\n\n## API Docs\nGET /search?q=keyword\n');
      repo.exec('git add README.md');
      repo.exec('git commit -m "docs: add search API documentation"');

      repo.writeFile('version.txt', '2.0.0\n');
      repo.exec('git add version.txt');
      repo.exec('git commit -m "chore: bump version to 2.0.0"');

      // Put trainee on feature/search
      repo.exec('git checkout feature/search');
      return repo;
    },
  },

  // =========================================================================
  // Mission 5: 精准热修复移植 (Cherry-Pick)
  // =========================================================================
  {
    id: 'm5-cherry-pick',
    number: 5,
    category: '精准移植',
    difficulty: '进阶',
    title: '精准热修复移植 (Cherry-Pick)',
    summary: '从实验分支中精准挑选单个 Bug 修复提交到生产分支，避免引入未完成功能。',
    scenario:
      '生产分支 `main` 的支付计算出现负数金额 Bug，该修复已在 `develop` 分支中提交（`fix(payment): prevent negative order total`），但 `develop` 上还夹杂着未就绪的暗黑主题和数据分析草稿。请用 `git cherry-pick` 仅将支付修复提交移植到 `main`！',
    objectives: [
      {
        id: 'on-main-clean',
        text: '保持在 main 分支且工作区干净',
        check(repo) {
          const st = repo.getStatus();
          return st.branch === 'main' && st.staged.length === 0 && st.unstaged.length === 0;
        },
      },
      {
        id: 'payment-fix-picked',
        text: 'main 分支已精准合入支付修复（payment.js 含 Math.max(0,）',
        check(repo) {
          const tip = repo.commits[repo.branches.main];
          if (!tip) return false;
          const reachable = getReachableCommits(repo, repo.branches.main);
          const hasFixMsg = reachable.some((c) => c.message.includes('fix(payment)'));
          return hasFixMsg && typeof tip.tree['payment.js'] === 'string' && tip.tree['payment.js'].includes('Math.max(0,');
        },
      },
      {
        id: 'no-experimental-leaked',
        text: '未将 develop 的未就绪文件（theme.js / analytics.js）带入 main',
        check(repo) {
          const tip = repo.commits[repo.branches.main];
          if (!tip) return false;
          return (
            !Object.prototype.hasOwnProperty.call(tip.tree, 'theme.js') &&
            !Object.prototype.hasOwnProperty.call(tip.tree, 'analytics.js')
          );
        },
      },
    ],
    hints: [
      '运行 `git log --oneline develop` 查看 `develop` 分支的提交列表，找到 `fix(payment): prevent negative order total` 对应的短哈希（也可以直接用 `develop~1`）。',
      '确保当前位于 `main` 分支，运行 `git cherry-pick <修复提交哈希>`（或 `git cherry-pick develop~1`）。',
      '完成后执行 `ls` 与 `git log --oneline` 确认没有混入 `theme.js` 或 `analytics.js`。',
    ],
    quickCommands: [
      'git log --oneline --all',
      'git cherry-pick develop~1',
      'cat payment.js',
      'ls',
    ],
    createRepo() {
      const repo = new GitRepository({ initialized: true, _lastTimestamp: Date.now() - 28 * 60 * 1000 });
      repo.writeFile('README.md', '# PayCore v1.2\n');
      repo.writeFile('payment.js', 'export function calcTotal(subtotal, discount) {\n  return subtotal - discount;\n}\n');
      repo.exec('git add .');
      repo.exec('git commit -m "release: v1.2.0 payment baseline"');
      repo.exec('git tag v1.2.0');

      repo.exec('git checkout -b develop');
      repo.writeFile('theme.js', 'export const DARK_THEME = { bg: "#000", experimental: true };\n');
      repo.exec('git add theme.js');
      repo.exec('git commit -m "feat: experimental dark mode"');

      repo.writeFile(
        'payment.js',
        'export function calcTotal(subtotal, discount) {\n  return Math.max(0, subtotal - discount);\n}\n'
      );
      repo.exec('git add payment.js');
      repo.exec('git commit -m "fix(payment): prevent negative order total"');

      repo.writeFile('analytics.js', '// WIP: incomplete funnel tracker\nexport const draft = true;\n');
      repo.exec('git add analytics.js');
      repo.exec('git commit -m "wip: draft analytics widget"');

      repo.exec('git checkout main');
      return repo;
    },
  },

  // =========================================================================
  // Mission 6: 暂存现场紧急切换 (Stash & Hotfix)
  // =========================================================================
  {
    id: 'm6-stash-hotfix',
    number: 6,
    category: '日常救援',
    difficulty: '进阶',
    title: '暂存现场与紧急热修 (Stash)',
    summary: '用 git stash 封存半成品修改，切回主分支紧急修复线上 Bug 后再无损恢复开发现场。',
    scenario:
      '你正在 `feature/profile` 开发头像上传（`profile.js` 有未提交的半成品修改），突然线上 `main` 分支的税率配置出错（`billing.js` 里误写成了 `0.8` 而不是 `0.08`）。请先用 `git stash` 封存现场，切到 `main` 修复并提交 `billing.js`，最后切回 `feature/profile` 用 `git stash pop` 恢复现场！',
    objectives: [
      {
        id: 'main-hotfix-committed',
        text: '在 main 分支提交修复：billing.js 中 TAX_RATE 更正为 0.08',
        check(repo) {
          const mainCommit = repo.commits[repo.branches.main];
          if (!mainCommit || typeof mainCommit.tree['billing.js'] !== 'string') return false;
          const txt = mainCommit.tree['billing.js'];
          return txt.includes('0.08') && !/TAX_RATE\s*=\s*0\.8\b/.test(txt);
        },
      },
      {
        id: 'back-on-feature',
        text: '修复完成后切回 feature/profile 分支',
        check(repo) {
          return repo.HEAD.type === 'branch' && repo.HEAD.ref === 'feature/profile';
        },
      },
      {
        id: 'stash-popped-restored',
        text: '已恢复 profile.js 中的半成品代码且 stash 栈已弹出清空',
        check(repo) {
          const profileText = repo.workingTree['profile.js'] || '';
          return profileText.includes('WIP: avatar uploader') && repo.stashes.length === 0;
        },
      },
    ],
    hints: [
      '先执行 `git stash push -m "profile wip"`（或 `git stash`）把当前修改安全存起来。',
      '执行 `git switch main`，在右侧编辑器把 `billing.js` 中的 `0.8` 改为 `0.08`（或用 `echo` 覆盖），再 `git add billing.js && git commit -m "hotfix: fix tax rate to 0.08"`。',
      '最后执行 `git switch feature/profile` 并运行 `git stash pop` 恢复之前写到一半的 `profile.js`！',
    ],
    quickCommands: [
      'git stash push -m "wip: avatar uploader"',
      'git switch main',
      'echo "export const TAX_RATE = 0.08;" > billing.js',
      'git add billing.js && git commit -m "hotfix: correct tax rate to 0.08"',
      'git switch feature/profile',
      'git stash pop',
    ],
    createRepo() {
      const repo = new GitRepository({ initialized: true, _lastTimestamp: Date.now() - 22 * 60 * 1000 });
      repo.writeFile('billing.js', 'export const TAX_RATE = 0.8;\n');
      repo.writeFile('profile.js', 'export function getProfile(id) {\n  return { id, avatar: null };\n}\n');
      repo.exec('git add .');
      repo.exec('git commit -m "chore: initial billing and profile"');

      repo.exec('git checkout -b feature/profile');
      // Leave uncommitted WIP changes in working tree
      repo.writeFile(
        'profile.js',
        '// WIP: avatar uploader\nexport function getProfile(id) {\n  return { id, avatar: "/cdn/default.png" };\n}\n'
      );
      return repo;
    },
  },

  // =========================================================================
  // Mission 7: Reset 模式与提交修正 (Reset & Amend)
  // =========================================================================
  {
    id: 'm7-reset-amend',
    number: 7,
    category: '历史修正',
    difficulty: '进阶',
    title: 'Reset 撤销与 Amend 修正提交',
    summary: '利用 git reset --soft / git commit --amend 清理误提交的敏感文件并修正提交说明。',
    scenario:
      '你刚刚在本地 `main` 提交了一个有问题的提交 `wip: typo mesage`：不仅拼错了提交信息，还把敏感密钥文件 `secrets.env` 误提交进了版本库！请撤回或修正这个提交（使用 `git reset --soft HEAD~1` + `git restore --staged secrets.env` + 重新提交，或 `git rm --cached secrets.env` + `git commit --amend -m "..."`），确保最新提交保留 `cache.js` 更新、移除了 `secrets.env` 且提交信息规范。',
    objectives: [
      {
        id: 'no-secrets-in-history',
        text: 'main 分支可达历史中彻底不含 secrets.env',
        check(repo) {
          const commits = getReachableCommits(repo, repo.branches.main);
          return commits.length >= 2 && commits.every((c) => !Object.prototype.hasOwnProperty.call(c.tree, 'secrets.env'));
        },
      },
      {
        id: 'cache-update-kept',
        text: '最新提交保留了 cache.js 的容量限制更新（含 maxEntries）',
        check(repo) {
          const tip = repo.commits[repo.branches.main];
          return Boolean(tip && typeof tip.tree['cache.js'] === 'string' && tip.tree['cache.js'].includes('maxEntries'));
        },
      },
      {
        id: 'clean-commit-message',
        text: '最新提交说明已修正（不再包含 typo 或 wip）',
        check(repo) {
          const tip = repo.commits[repo.branches.main];
          if (!tip) return false;
          const lower = tip.message.toLowerCase();
          return !lower.includes('typo') && !lower.includes('wip') && tip.message.trim().length >= 5;
        },
      },
    ],
    hints: [
      '方案 A（推荐练习 reset）：执行 `git reset --soft HEAD~1`，然后 `git restore --staged secrets.env`，再 `git commit -m "feat(cache): enforce maxEntries limit"`。',
      '方案 B（推荐练习 amend）：执行 `git rm --cached secrets.env`，再执行 `git commit --amend -m "feat(cache): enforce maxEntries limit"`。',
      '执行 `git show --stat HEAD` 可检查最新提交的文件清单是否已经干净。',
    ],
    quickCommands: [
      'git show --stat HEAD',
      'git reset --soft HEAD~1',
      'git restore --staged secrets.env',
      'git commit -m "feat(cache): enforce maxEntries limit"',
    ],
    createRepo() {
      const repo = new GitRepository({ initialized: true, _lastTimestamp: Date.now() - 18 * 60 * 1000 });
      repo.writeFile('service.js', 'export const SERVICE = "user-api";\n');
      repo.writeFile('cache.js', 'export const cache = new Map();\n');
      repo.exec('git add .');
      repo.exec('git commit -m "chore: init user-api service"');

      // Bad commit containing secrets.env and typo message
      repo.writeFile('cache.js', 'export const maxEntries = 500;\nexport const cache = new Map();\n');
      repo.writeFile('secrets.env', 'API_SECRET_KEY=sk-live-DO-NOT-COMMIT\n');
      repo.exec('git add .');
      repo.exec('git commit -m "wip: typo mesage"');
      return repo;
    },
  },

  // =========================================================================
  // Mission 8: 公共分支安全回滚 (Revert)
  // =========================================================================
  {
    id: 'm8-revert-safe',
    number: 8,
    category: '团队协作',
    difficulty: '中级',
    title: '公共分支安全回滚 (Revert)',
    summary: '在不改写已推送公共历史的前提下，用 git revert 精准撤销历史中的故障提交。',
    scenario:
      '共享分支 `origin/main` 上，`HEAD~1` 提交（`feat: aggressive rate limit (BUG)`）把限流阈值错改成 `1` 导致服务雪崩，但之后同事已经提交了 `feat: add prometheus metrics`。严禁使用 `reset` 强推破坏公共历史！请使用 `git revert` 安全生成新提交来撤销限流故障，同时完好保留同事的监控代码。',
    objectives: [
      {
        id: 'public-history-intact',
        text: '保留已推送的公共提交历史（未用 reset 删除 origin/main 上的提交）',
        check(repo) {
          const originMain = repo.remoteBranches['origin/main'];
          const localMain = repo.branches.main;
          return Boolean(originMain && localMain && localMain !== originMain && repo.isAncestor(originMain, localMain));
        },
      },
      {
        id: 'rate-limit-restored',
        text: '通过 Revert 新提交恢复 api.js 中的 RATE_LIMIT = 100',
        check(repo) {
          const tip = repo.commits[repo.branches.main];
          if (!tip) return false;
          return (
            tip.message.startsWith('Revert') &&
            typeof tip.tree['api.js'] === 'string' &&
            tip.tree['api.js'].includes('RATE_LIMIT = 100')
          );
        },
      },
      {
        id: 'metrics-preserved',
        text: '同事新增的 metrics.js 监控代码完好保留',
        check(repo) {
          const tip = repo.commits[repo.branches.main];
          return Boolean(tip && typeof tip.tree['metrics.js'] === 'string' && tip.tree['metrics.js'].includes('recordMetric'));
        },
      },
    ],
    hints: [
      '先运行 `git log --oneline` 定位引发故障的提交 `feat: aggressive rate limit (BUG)`（即 `HEAD~1`）。',
      '执行 `git revert HEAD~1`（或指定其 7 位哈希），Git 会自动计算逆向补丁并生成新的 `Revert "..."` 提交。',
      '用 `cat api.js` 和 `ls` 确认限流值已恢复且 `metrics.js` 完好无损。',
    ],
    quickCommands: [
      'git log --oneline',
      'git revert HEAD~1',
      'cat api.js',
      'git log --oneline',
    ],
    createRepo() {
      const repo = new GitRepository({ initialized: true, _lastTimestamp: Date.now() - 25 * 60 * 1000 });
      repo.writeFile('api.js', 'export const RATE_LIMIT = 100;\nexport function handleRequest() { return 200; }\n');
      repo.exec('git add api.js');
      repo.exec('git commit -m "chore: init api with rate limit 100"');

      repo.writeFile('api.js', 'export const RATE_LIMIT = 1;\nexport function handleRequest() { return 200; }\n');
      repo.exec('git add api.js');
      repo.exec('git commit -m "feat: aggressive rate limit (BUG)"');

      repo.writeFile('metrics.js', 'export function recordMetric(name, value) {\n  return { name, value };\n}\n');
      repo.exec('git add metrics.js');
      repo.exec('git commit -m "feat: add prometheus metrics"');

      repo.syncRemoteFromLocal('main');
      return repo;
    },
  },

  // =========================================================================
  // Mission 9: Reflog 时光机救援 (Hard Reset Rescue)
  // =========================================================================
  {
    id: 'm9-reflog-rescue',
    number: 9,
    category: '灾难恢复',
    difficulty: '高级',
    title: 'Reflog 时光机救援',
    summary: '利用 git reflog 找回被 git reset --hard 误删的悬空提交。',
    scenario:
      '灾难发生！你刚才手滑执行了 `git reset --hard HEAD~2`，刚写完并通过基准测试的核心算法（`optimizer.js`）从当前分支和工作区彻底消失了！别慌——Git 的引用日志依然记得它（提交图中灰色虚线悬空节点就是线索）。请用 `git reflog` 找到丢失前的提交并完整恢复 `main` 分支！',
    objectives: [
      {
        id: 'on-main',
        text: '当前位于 main 分支',
        check(repo) {
          return repo.HEAD.type === 'branch' && repo.HEAD.ref === 'main';
        },
      },
      {
        id: 'commit-recovered',
        text: 'main 已找回 "feat: pass all benchmark tests" 提交',
        check(repo) {
          const tip = repo.commits[repo.branches.main];
          return Boolean(tip && tip.message.includes('pass all benchmark tests'));
        },
      },
      {
        id: 'optimizer-restored',
        text: '工作区已恢复 optimizer.js（包含 BENCHMARK_PASSED = true）',
        check(repo) {
          const content = repo.workingTree['optimizer.js'] || '';
          return content.includes('BENCHMARK_PASSED = true');
        },
      },
    ],
    hints: [
      '运行 `git reflog` 查看 HEAD 的所有移动记录，找到 `reset: moving to HEAD~2` 之前的 `HEAD@{1}` 提交哈希。',
      '执行 `git reset --hard HEAD@{1}`（或 `git reset --hard <该提交的7位哈希>`）即可瞬间穿越回误删前的状态！',
      '最后用 `ls` 和 `cat optimizer.js` 验证代码已完好无损地回到工作区。',
    ],
    quickCommands: [
      'git reflog',
      'git reset --hard HEAD@{1}',
      'git log --oneline',
      'cat optimizer.js',
    ],
    createRepo() {
      const repo = new GitRepository({ initialized: true, _lastTimestamp: Date.now() - 20 * 60 * 1000 });
      repo.writeFile('engine.js', 'export const ENGINE = "core-v1";\n');
      repo.exec('git add engine.js');
      repo.exec('git commit -m "chore: init core engine"');

      repo.writeFile('optimizer.js', 'export function optimize(x) { return x * 0.9; }\n');
      repo.exec('git add optimizer.js');
      repo.exec('git commit -m "feat: implement quantum optimizer"');

      repo.writeFile(
        'optimizer.js',
        'export const BENCHMARK_PASSED = true;\nexport function optimize(x) { return x * 0.95; }\n'
      );
      repo.exec('git add optimizer.js');
      repo.exec('git commit -m "feat: pass all benchmark tests"');

      // Simulate accidental hard reset
      repo.exec('git reset --hard HEAD~2');
      return repo;
    },
  },

  // =========================================================================
  // Mission 10: 远程协作同步 (Fetch / Pull --rebase / Push)
  // =========================================================================
  {
    id: 'm10-remote-sync',
    number: 10,
    category: '远程协作',
    difficulty: '高级',
    title: '远程协作：同步变基与推送',
    summary: '处理远端 non-fast-forward 推送冲突：先 fetch 观察，再 pull --rebase 线性整合，最后 push。',
    scenario:
      '你在本地 `main` 提交了导出工具 `export.js`，但与此同时同事已经向远端 `origin/main` 推送了发布日志更新（提交图中可见琥珀色虚线「远端新提交」）。直接 `git push` 会被远端拒绝！请先 `git fetch` 拉取远端元数据，再通过 `git pull --rebase`（或 `git rebase origin/main`）将你的本地提交线性变基到远端之上，最后成功 `git push`！',
    objectives: [
      {
        id: 'synced-teammate-commit',
        text: '本地 main 已整合远端同事的 changelog.md 提交',
        check(repo) {
          const tip = repo.commits[repo.branches.main];
          return Boolean(tip && typeof tip.tree['changelog.md'] === 'string' && tip.tree['changelog.md'].includes('v2.1'));
        },
      },
      {
        id: 'linear-rebased-local',
        text: '保持线性历史（无多余 merge commit）且保留本地 export.js',
        check(repo) {
          const commits = getReachableCommits(repo, repo.branches.main);
          const tip = repo.commits[repo.branches.main];
          return (
            commits.length >= 3 &&
            commits.every((c) => c.parents.length <= 1) &&
            Boolean(tip && Object.prototype.hasOwnProperty.call(tip.tree, 'export.js'))
          );
        },
      },
      {
        id: 'pushed-to-origin',
        text: '已成功推送至远端 origin/main（ahead 0 / behind 0）',
        check(repo) {
          const st = repo.getStatus();
          return (
            Boolean(repo.branches.main) &&
            repo.remoteRefs.main === repo.branches.main &&
            repo.remoteBranches['origin/main'] === repo.branches.main &&
            st.ahead === 0 &&
            st.behind === 0
          );
        },
      },
    ],
    hints: [
      '可以先试试 `git push`，亲眼看看远端为什么报 `rejected (non-fast-forward)`。',
      '运行 `git fetch` 获取远端提交，再用 `git log --oneline --graph --all` 查看本地与 `origin/main` 的分叉。',
      '运行 `git pull --rebase`（或 `git rebase origin/main`）将本地提交变基到远端顶部，最后运行 `git push` 完成同步！',
    ],
    quickCommands: [
      'git push',
      'git fetch',
      'git pull --rebase',
      'git push',
    ],
    createRepo() {
      const repo = new GitRepository({ initialized: true, _lastTimestamp: Date.now() - 24 * 60 * 1000 });
      repo.writeFile('README.md', '# Team Sync Repo\n');
      repo.writeFile('changelog.md', '# Changelog\n- v2.0: initial release\n');
      repo.exec('git add .');
      repo.exec('git commit -m "chore: v2.0 baseline"');
      repo.syncRemoteFromLocal('main');

      // Teammate pushes a new commit to remote origin (not fetched locally yet)
      repo.addRemoteCommit('main', {
        message: 'docs: add v2.1 release notes',
        files: {
          'changelog.md': '# Changelog\n- v2.0: initial release\n- v2.1: security hardening by Alice\n',
        },
        author: 'Alice <alice@git-lab.local>',
      });

      // Local developer makes a diverging commit on main
      repo.writeFile('export.js', 'export function exportCsv(rows) {\n  return rows.map((r) => r.join(",")).join("\\n");\n}\n');
      repo.exec('git add export.js');
      repo.exec('git commit -m "feat: add CSV export helper"');
      return repo;
    },
  },

  // =========================================================================
  // Mission 11: 自由沙盒模式 (Sandbox)
  // =========================================================================
  {
    id: 'sandbox',
    number: 11,
    category: '自由探索',
    difficulty: '自由',
    title: '自由沙盒：完整 Git 实验场',
    summary: '无目标限制的完整 Git 沙盒仓库，自带多分支、标签与模拟远端，随心演练任意命令。',
    scenario:
      '这里是一个预置了 `main`、`feature/auth`、`origin/main` 与标签 `v1.0.0` 的完整 Git 练习仓库。你可以自由编辑代码、制造合并冲突、练习 `rebase`、`cherry-pick`、`stash`、`reset`、`reflog`、`revert` 或远程推送。',
    objectives: [],
    hints: [
      '输入 `help` 查看本终端支持的全部 Git 命令与 Shell 工具。',
      '点击提交图中的任意节点可查看该提交的完整 Unified Diff 详情。',
      '按 `Tab` 键可触发智能命令/分支/文件补全，按 `↑ / ↓` 可回溯历史命令。',
    ],
    quickCommands: [
      'git status',
      'git log --oneline --graph --all',
      'git branch -a',
      'git remote -v',
      'help',
    ],
    createRepo() {
      return createDemoRepo();
    },
  },
];

/**
 * Evaluate a mission's objectives against the current repository state.
 * @param {object} mission
 * @param {GitRepository} repo
 * @returns {{ completed: boolean, results: Array<{ id: string, text: string, passed: boolean }> }}
 */
export function evaluateMission(mission, repo) {
  if (!mission || !Array.isArray(mission.objectives) || mission.objectives.length === 0) {
    return { completed: false, results: [] };
  }
  const results = mission.objectives.map((obj) => {
    let passed = false;
    try {
      passed = Boolean(obj.check(repo));
    } catch {
      passed = false;
    }
    return {
      id: obj.id,
      text: obj.text,
      passed,
    };
  });
  return {
    completed: results.every((r) => r.passed),
    results,
  };
}
