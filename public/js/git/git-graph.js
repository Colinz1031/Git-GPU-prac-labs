// Pure ES Module — Interactive SVG Commit DAG Renderer (VS Code GitGraph style)
// Zero external dependencies.

const ROW_H = 38;
const LANE_W = 20;
const PAD_X = 18;
const MAX_DANGLING = 10;

const LANE_PALETTE = [
  '#38bdf8', // sky (main)
  '#a78bfa', // purple
  '#34d399', // emerald
  '#fbbf24', // amber
  '#f472b6', // pink
  '#fb923c', // orange
  '#2dd4bf', // teal
  '#f87171', // coral
];

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseTimestamp(ts) {
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function formatShortTime(ts) {
  const ms = parseTimestamp(ts);
  if (!ms) return '';
  const diff = Math.max(0, Date.now() - ms);
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return '刚刚';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m 前`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h 前`;
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function resolveHeadHash(snapshot) {
  const head = snapshot?.HEAD;
  if (!head) return null;
  if (head.type === 'detached') return head.hash || null;
  if (head.type === 'branch') return snapshot.branches?.[head.ref] || null;
  return null;
}

function collectReachable(startHashes, commitStores) {
  const visited = new Set();
  const queue = [];
  for (const h of startHashes) {
    if (h && !visited.has(h)) {
      visited.add(h);
      queue.push(h);
    }
  }
  while (queue.length > 0) {
    const hash = queue.shift();
    let commit = null;
    for (const store of commitStores) {
      if (store && store[hash]) {
        commit = store[hash];
        break;
      }
    }
    if (!commit || !Array.isArray(commit.parents)) continue;
    for (const p of commit.parents) {
      if (p && !visited.has(p)) {
        visited.add(p);
        queue.push(p);
      }
    }
  }
  return visited;
}

function collectFirstParentSpine(startHash, commitMap) {
  const spine = new Set();
  let cur = startHash;
  while (cur && !spine.has(cur) && commitMap.has(cur)) {
    spine.add(cur);
    const c = commitMap.get(cur);
    cur = Array.isArray(c.parents) && c.parents.length > 0 ? c.parents[0] : null;
  }
  return spine;
}

function buildGraphModel(snapshot) {
  const localCommits = snapshot?.commits || {};
  const remoteCommits = snapshot?.remoteCommits || {};
  const branches = snapshot?.branches || {};
  const remoteBranches = snapshot?.remoteBranches || {};
  const remoteRefs = snapshot?.remoteRefs || {};
  const tags = snapshot?.tags || {};
  const headHash = resolveHeadHash(snapshot);

  const localSeeds = [
    headHash,
    ...Object.values(branches),
    ...Object.values(remoteBranches),
    ...Object.values(tags),
  ].filter(Boolean);

  const localReachable = collectReachable(localSeeds, [localCommits]);

  // Collect commits reachable from remote server refs (detect un-fetched remote commits)
  const remoteSeeds = Object.values(remoteRefs).filter(Boolean);
  const remoteReachable = collectReachable(remoteSeeds, [remoteCommits, localCommits]);

  const included = new Map();
  let orderCounter = 0;

  // 1. Add all locally reachable commits
  for (const [hash, commit] of Object.entries(localCommits)) {
    if (localReachable.has(hash)) {
      included.set(hash, {
        ...commit,
        hash: commit.hash || hash,
        shortHash: commit.shortHash || hash.slice(0, 7),
        parents: Array.isArray(commit.parents) ? commit.parents : [],
        _unfetched: false,
        _dangling: false,
        _order: orderCounter++,
      });
    }
  }

  // 2. Add un-fetched remote commits (present on remote server but not in local commits yet)
  for (const hash of remoteReachable) {
    if (!included.has(hash) && !localCommits[hash] && remoteCommits[hash]) {
      const commit = remoteCommits[hash];
      included.set(hash, {
        ...commit,
        hash: commit.hash || hash,
        shortHash: commit.shortHash || hash.slice(0, 7),
        parents: Array.isArray(commit.parents) ? commit.parents : [],
        _unfetched: true,
        _dangling: false,
        _order: orderCounter++,
      });
    }
  }

  // 3. Add dangling local commits (e.g. lost after reset --hard / amend / rebase) for reflog visibility
  const danglingCandidates = [];
  for (const [hash, commit] of Object.entries(localCommits)) {
    if (!included.has(hash)) {
      danglingCandidates.push({ hash, commit, idx: orderCounter++ });
    }
  }
  danglingCandidates.sort((a, b) => {
    const dt = parseTimestamp(b.commit.timestamp) - parseTimestamp(a.commit.timestamp);
    return dt !== 0 ? dt : b.idx - a.idx;
  });
  for (const item of danglingCandidates.slice(0, MAX_DANGLING)) {
    included.set(item.hash, {
      ...item.commit,
      hash: item.commit.hash || item.hash,
      shortHash: item.commit.shortHash || item.hash.slice(0, 7),
      parents: Array.isArray(item.commit.parents) ? item.commit.parents : [],
      _unfetched: false,
      _dangling: true,
      _order: item.idx,
    });
  }

  // Build ref badges map per commit hash
  const refsByHash = new Map();
  const addRef = (hash, ref) => {
    if (!hash || !included.has(hash)) return;
    if (!refsByHash.has(hash)) refsByHash.set(hash, []);
    refsByHash.get(hash).push(ref);
  };

  if (snapshot?.HEAD?.type === 'branch') {
    const h = branches[snapshot.HEAD.ref];
    if (h) {
      addRef(h, { kind: 'head-branch', label: snapshot.HEAD.ref, isHead: true });
    }
  } else if (snapshot?.HEAD?.type === 'detached' && snapshot.HEAD.hash) {
    addRef(snapshot.HEAD.hash, { kind: 'head-detached', label: 'HEAD', isHead: true });
  }

  for (const [name, hash] of Object.entries(branches)) {
    if (snapshot?.HEAD?.type === 'branch' && snapshot.HEAD.ref === name) continue;
    addRef(hash, { kind: 'branch', label: name });
  }

  for (const [name, hash] of Object.entries(remoteBranches)) {
    addRef(hash, { kind: 'remote', label: name });
  }

  // Show actual remote server tip if ahead/diverged from local tracking ref
  for (const [name, hash] of Object.entries(remoteRefs)) {
    const normalized = name.startsWith('origin/') ? name : `origin/${name}`;
    const trackedHash = remoteBranches[normalized] ?? remoteBranches[name];
    if (trackedHash !== hash) {
      addRef(hash, { kind: 'remote-unfetched', label: `${normalized} (未拉取)` });
    }
  }

  for (const [name, hash] of Object.entries(tags)) {
    addRef(hash, { kind: 'tag', label: name });
  }

  // Build main branch spine so main stays cleanly anchored on lane 0
  const mainTip = branches.main || branches.master || headHash;
  const mainSpine = collectFirstParentSpine(mainTip, included);

  // Topological sort (children above parents) with Kahn's algorithm + cycle guard
  const inDegree = new Map();
  for (const hash of included.keys()) inDegree.set(hash, 0);

  for (const commit of included.values()) {
    const seenParents = new Set();
    for (const p of commit.parents) {
      if (p && p !== commit.hash && included.has(p) && !seenParents.has(p)) {
        seenParents.add(p);
        inDegree.set(p, (inDegree.get(p) || 0) + 1);
      }
    }
  }

  const ready = [];
  for (const [hash, deg] of inDegree.entries()) {
    if (deg === 0) ready.push(hash);
  }

  const priorityScore = (hash) => {
    const c = included.get(hash);
    if (c._unfetched) return 4;
    if (hash === headHash) return 3;
    if (!c._dangling && mainSpine.has(hash)) return 2;
    if (!c._dangling) return 1;
    return 0;
  };

  const compareReady = (a, b) => {
    const ca = included.get(a);
    const cb = included.get(b);
    const ta = parseTimestamp(ca.timestamp);
    const tb = parseTimestamp(cb.timestamp);
    if (ta !== tb) return tb - ta;
    const pa = priorityScore(a);
    const pb = priorityScore(b);
    if (pa !== pb) return pb - pa;
    if (ca._order !== cb._order) return cb._order - ca._order;
    return a.localeCompare(b);
  };

  const ordered = [];
  const emitted = new Set();

  while (ready.length > 0) {
    ready.sort(compareReady);
    const hash = ready.shift();
    if (emitted.has(hash)) continue;
    emitted.add(hash);
    const commit = included.get(hash);
    ordered.push(commit);

    const seenParents = new Set();
    for (const p of commit.parents) {
      if (p && p !== hash && included.has(p) && !seenParents.has(p)) {
        seenParents.add(p);
        const nextDeg = (inDegree.get(p) || 0) - 1;
        inDegree.set(p, nextDeg);
        if (nextDeg === 0 && !emitted.has(p)) {
          ready.push(p);
        }
      }
    }
  }

  // Cycle fallback guard: append any remaining unvisited commits cleanly
  if (ordered.length < included.size) {
    for (const commit of included.values()) {
      if (!emitted.has(commit.hash)) {
        emitted.add(commit.hash);
        ordered.push(commit);
      }
    }
  }

  // Swimlane layout (VS Code GitGraph rail algorithm)
  const activeLanes = []; // Array<string | null> holding expected parent hash per lane
  const laneColors = []; // Array<string> hex color per lane
  let nextColorCursor = 1; // Reserve palette[0] for main spine
  const pickColor = (isMain, isUnfetched, isDangling, avoidColor = null) => {
    if (isUnfetched) return '#fbbf24';
    if (isDangling) return '#64748b';
    if (isMain) return LANE_PALETTE[0];
    let tries = 0;
    while (tries < LANE_PALETTE.length) {
      const idx = 1 + (nextColorCursor++ % (LANE_PALETTE.length - 1));
      const col = LANE_PALETTE[idx];
      if (col !== avoidColor) return col;
      tries++;
    }
    return LANE_PALETTE[1];
  };

  const allocateFreeLane = (preferredMin = 0) => {
    for (let i = preferredMin; i < activeLanes.length; i++) {
      if (activeLanes[i] === null) return i;
    }
    activeLanes.push(null);
    laneColors.push(LANE_PALETTE[0]);
    return activeLanes.length - 1;
  };

  const nodePos = new Map();
  const edges = [];
  let maxLane = 0;

  for (let row = 0; row < ordered.length; row++) {
    const commit = ordered[row];
    const matchingLanes = [];
    for (let l = 0; l < activeLanes.length; l++) {
      if (activeLanes[l] === commit.hash) matchingLanes.push(l);
    }

    let lane;
    let color;
    const onMain = mainSpine.has(commit.hash) && !commit._unfetched && !commit._dangling;

    if (matchingLanes.length > 0) {
      lane = matchingLanes[0];
      color = onMain ? LANE_PALETTE[0] : laneColors[lane];
      for (const ml of matchingLanes) {
        activeLanes[ml] = null;
      }
    } else {
      // Anchor main tips on lane 0 if free
      if (onMain && (activeLanes.length === 0 || activeLanes[0] === null)) {
        if (activeLanes.length === 0) {
          activeLanes.push(null);
          laneColors.push(LANE_PALETTE[0]);
        }
        lane = 0;
      } else {
        lane = allocateFreeLane(onMain ? 0 : activeLanes.length > 0 && activeLanes[0] === null ? 0 : 0);
      }
      color = pickColor(onMain, commit._unfetched, commit._dangling);
      laneColors[lane] = color;
    }

    if (lane > maxLane) maxLane = lane;
    nodePos.set(commit.hash, {
      row,
      lane,
      color,
      x: PAD_X + lane * LANE_W,
      y: row * ROW_H + ROW_H / 2,
    });

    const validParents = commit.parents.filter((p) => p && p !== commit.hash && included.has(p));

    validParents.forEach((pHash, pIdx) => {
      const parentCommit = included.get(pHash);
      const isDashed = !!(commit._unfetched || commit._dangling || parentCommit?._dangling);

      if (pIdx === 0) {
        activeLanes[lane] = pHash;
        laneColors[lane] = color;
        edges.push({
          from: commit.hash,
          to: pHash,
          startLane: lane,
          routeLane: lane,
          color,
          dashed: isDashed,
          isMerge: false,
        });
      } else {
        // Merge secondary parent: reuse existing lane expecting pHash or fork a new lane
        let targetLane = -1;
        for (let l = 0; l < activeLanes.length; l++) {
          if (l !== lane && activeLanes[l] === pHash) {
            targetLane = l;
            break;
          }
        }
        let edgeColor;
        if (targetLane !== -1) {
          edgeColor = laneColors[targetLane];
        } else {
          targetLane = allocateFreeLane(0);
          if (targetLane === lane) {
            activeLanes.push(null);
            laneColors.push(LANE_PALETTE[1]);
            targetLane = activeLanes.length - 1;
          }
          const parentOnMain = mainSpine.has(pHash) && !parentCommit?._dangling;
          edgeColor = pickColor(parentOnMain, parentCommit?._unfetched, parentCommit?._dangling, color);
          activeLanes[targetLane] = pHash;
          laneColors[targetLane] = edgeColor;
        }
        if (targetLane > maxLane) maxLane = targetLane;
        edges.push({
          from: commit.hash,
          to: pHash,
          startLane: lane,
          routeLane: targetLane,
          color: edgeColor,
          dashed: isDashed,
          isMerge: true,
        });
      }
    });
  }

  return {
    ordered,
    nodePos,
    edges,
    refsByHash,
    headHash,
    laneCount: maxLane + 1,
  };
}

function laneX(lane) {
  return PAD_X + lane * LANE_W;
}

function rowY(row) {
  return row * ROW_H + ROW_H / 2;
}

function buildEdgePath(edge, nodePos) {
  const from = nodePos.get(edge.from);
  const to = nodePos.get(edge.to);
  if (!from || !to) return '';

  const x1 = laneX(edge.startLane);
  const y1 = rowY(from.row);
  const xR = laneX(edge.routeLane);
  const x2 = laneX(to.lane);
  const y2 = rowY(to.row);
  const dr = to.row - from.row;

  if (dr <= 0) {
    // Safety guard if cycle caused upward edge
    return `M ${x1} ${y1} L ${x2} ${y2}`;
  }

  // Case 1: Pure straight vertical rail
  if (edge.startLane === edge.routeLane && edge.routeLane === to.lane) {
    return `M ${x1} ${y1} L ${x2} ${y2}`;
  }

  // Case 2: Adjacent row transition (single smooth S-curve)
  if (dr === 1) {
    const cy1 = y1 + ROW_H * 0.58;
    const cy2 = y2 - ROW_H * 0.58;
    return `M ${x1} ${y1} C ${x1} ${cy1}, ${x2} ${cy2}, ${x2} ${y2}`;
  }

  // Case 3: Branch-out immediately from startLane -> routeLane, ride down routeLane, curve into to.lane
  let d = `M ${x1} ${y1}`;
  let curY = y1;

  if (edge.startLane !== edge.routeLane) {
    const nextY = rowY(from.row + 1);
    const cy1 = y1 + ROW_H * 0.62;
    const cy2 = nextY - ROW_H * 0.48;
    d += ` C ${x1} ${cy1}, ${xR} ${cy2}, ${xR} ${nextY}`;
    curY = nextY;
  }

  if (edge.routeLane !== to.lane) {
    const bendStartY = rowY(to.row - 1);
    if (bendStartY > curY) {
      d += ` L ${xR} ${bendStartY}`;
      curY = bendStartY;
    }
    const cy1 = curY + ROW_H * 0.48;
    const cy2 = y2 - ROW_H * 0.62;
    d += ` C ${xR} ${cy1}, ${x2} ${cy2}, ${x2} ${y2}`;
  } else {
    d += ` L ${x2} ${y2}`;
  }

  return d;
}

function renderRefPill(ref) {
  if (ref.kind === 'head-branch') {
    return `<span class="git-ref-pill git-ref-head" title="当前 HEAD 指向分支 ${escapeHtml(ref.label)}"><span class="git-ref-head-tag">HEAD</span><span class="git-ref-arrow">→</span><span>${escapeHtml(ref.label)}</span></span>`;
  }
  if (ref.kind === 'head-detached') {
    return `<span class="git-ref-pill git-ref-detached" title="游离 HEAD 状态 (Detached HEAD)">HEAD (detached)</span>`;
  }
  if (ref.kind === 'branch') {
    return `<span class="git-ref-pill git-ref-branch" title="本地分支 ${escapeHtml(ref.label)}">${escapeHtml(ref.label)}</span>`;
  }
  if (ref.kind === 'remote') {
    return `<span class="git-ref-pill git-ref-remote" title="远端跟踪分支 ${escapeHtml(ref.label)}">${escapeHtml(ref.label)}</span>`;
  }
  if (ref.kind === 'remote-unfetched') {
    return `<span class="git-ref-pill git-ref-remote-unfetched" title="远端服务器最新位置（尚未 git fetch）">${escapeHtml(ref.label)}</span>`;
  }
  if (ref.kind === 'tag') {
    return `<span class="git-ref-pill git-ref-tag" title="标签 ${escapeHtml(ref.label)}">⚑ ${escapeHtml(ref.label)}</span>`;
  }
  return '';
}

/**
 * Render an interactive SVG Commit DAG into `container`.
 * @param {HTMLElement} container
 * @param {object} snapshot - Result of repo.getSnapshot()
 * @param {{ selectedHash?: string|null, onSelectCommit?: (hash: string) => void }} [options]
 */
export function renderCommitGraph(container, snapshot, options = {}) {
  if (!container) return;
  const { selectedHash = null, onSelectCommit = null } = options;

  // Preserve scroll position across re-renders
  const prevScrollEl = container.querySelector('.git-graph-scroll');
  const prevScrollTop = prevScrollEl ? prevScrollEl.scrollTop : 0;
  const prevScrollLeft = prevScrollEl ? prevScrollEl.scrollLeft : 0;

  if (!snapshot || !snapshot.initialized) {
    container.innerHTML = `
      <div class="git-graph-empty">
        <svg class="git-graph-empty-icon" viewBox="0 0 48 48" width="40" height="40" aria-hidden="true">
          <circle cx="14" cy="14" r="5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-dasharray="3 2"/>
          <circle cx="34" cy="34" r="5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-dasharray="3 2"/>
          <path d="M14 19 C14 28, 34 20, 34 29" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="3 3"/>
        </svg>
        <div class="git-graph-empty-title">仓库尚未初始化</div>
        <div class="git-graph-empty-sub">在终端运行 <code>git init</code> 初始化本地仓库</div>
      </div>
    `;
    return;
  }

  const model = buildGraphModel(snapshot);

  if (model.ordered.length === 0) {
    const branchName = snapshot.HEAD?.type === 'branch' ? snapshot.HEAD.ref : 'main';
    container.innerHTML = `
      <div class="git-graph-empty">
        <svg class="git-graph-empty-icon" viewBox="0 0 48 48" width="40" height="40" aria-hidden="true">
          <circle cx="24" cy="24" r="8" fill="none" stroke="#38bdf8" stroke-width="2.4" stroke-dasharray="4 3"/>
          <circle cx="24" cy="24" r="3" fill="#38bdf8"/>
        </svg>
        <div class="git-graph-empty-title">
          <span class="git-ref-pill git-ref-head"><span class="git-ref-head-tag">HEAD</span><span class="git-ref-arrow">→</span><span>${escapeHtml(branchName)}</span></span>
          <span>尚无提交记录</span>
        </div>
        <div class="git-graph-empty-sub">修改或创建文件后，运行 <code>git add .</code> 与 <code>git commit -m "init"</code> 创建首个提交</div>
      </div>
    `;
    return;
  }

  const svgWidth = Math.max(54, PAD_X * 2 + Math.max(0, model.laneCount - 1) * LANE_W + 8);
  const svgHeight = model.ordered.length * ROW_H;

  // Build SVG edges
  const edgePaths = model.edges
    .map((edge) => {
      const d = buildEdgePath(edge, model.nodePos);
      if (!d) return '';
      const dashAttr = edge.dashed ? ' stroke-dasharray="4 3" opacity="0.58"' : ' opacity="0.88"';
      return `<path d="${d}" fill="none" stroke="${edge.color}" stroke-width="2.2" stroke-linecap="round"${dashAttr} />`;
    })
    .join('');

  // Build SVG commit nodes
  const nodeShapes = model.ordered
    .map((commit) => {
      const pos = model.nodePos.get(commit.hash);
      const isHead = commit.hash === model.headHash;
      const isSelected = commit.hash === selectedHash;
      const isMerge = commit.parents.length > 1;
      const isGhost = commit._unfetched || commit._dangling;
      const parts = [];

      if (isSelected) {
        parts.push(
          `<circle cx="${pos.x}" cy="${pos.y}" r="11" fill="${pos.color}" opacity="0.22" />`
        );
      }

      if (isHead) {
        parts.push(
          `<circle cx="${pos.x}" cy="${pos.y}" r="9.2" fill="none" stroke="#38bdf8" stroke-width="1.8" opacity="0.9" />`
        );
      }

      if (commit._unfetched) {
        parts.push(
          `<circle cx="${pos.x}" cy="${pos.y}" r="5.5" fill="#0b0f17" stroke="#fbbf24" stroke-width="2" stroke-dasharray="2.6 2" />`
        );
      } else if (commit._dangling) {
        parts.push(
          `<circle cx="${pos.x}" cy="${pos.y}" r="5" fill="#0b0f17" stroke="#94a3b8" stroke-width="1.8" stroke-dasharray="2.4 2" opacity="0.72" />`
        );
      } else if (isMerge) {
        // Double-ring merge commit node
        parts.push(
          `<circle cx="${pos.x}" cy="${pos.y}" r="6.5" fill="#0b0f17" stroke="${pos.color}" stroke-width="2.3" />` +
            `<circle cx="${pos.x}" cy="${pos.y}" r="2.6" fill="${pos.color}" />`
        );
      } else {
        parts.push(
          `<circle cx="${pos.x}" cy="${pos.y}" r="5.2" fill="${pos.color}" stroke="#0b0f17" stroke-width="2" />`
        );
      }

      return `<g class="git-graph-node${isGhost ? ' is-ghost' : ''}${isSelected ? ' is-selected' : ''}" data-commit-hash="${escapeHtml(commit.hash)}">${parts.join('')}</g>`;
    })
    .join('');

  // Build synchronized commit rows
  const rowsHtml = model.ordered
    .map((commit) => {
      const isHead = commit.hash === model.headHash;
      const isSelected = commit.hash === selectedHash;
      const isMerge = commit.parents.length > 1;
      const refs = model.refsByHash.get(commit.hash) || [];
      const refHtml = refs.map(renderRefPill).join('');
      const extraBadges = [
        commit._unfetched ? '<span class="git-ref-pill git-ref-ghost">远端新提交</span>' : '',
        commit._dangling ? '<span class="git-ref-pill git-ref-dangling" title="当前无分支指向，可通过 git reflog 找回">悬空 · reflog</span>' : '',
        isMerge ? '<span class="git-merge-chip" title="合并提交 (2 个父提交)">MERGE</span>' : '',
      ].join('');

      const rowClasses = [
        'git-graph-row',
        isSelected ? 'is-selected' : '',
        isHead ? 'is-head' : '',
        commit._unfetched ? 'is-unfetched' : '',
        commit._dangling ? 'is-dangling' : '',
      ]
        .filter(Boolean)
        .join(' ');

      const timeLabel = formatShortTime(commit.timestamp);

      return `
        <div class="${rowClasses}" data-commit-hash="${escapeHtml(commit.hash)}" role="button" tabindex="0" title="${escapeHtml(commit.shortHash)} — ${escapeHtml(commit.message)}">
          <div class="git-graph-row-main">
            ${refHtml}${extraBadges}
            <span class="git-graph-msg">${escapeHtml(commit.message || '(无提交说明)')}</span>
          </div>
          <div class="git-graph-row-meta">
            ${timeLabel ? `<span class="git-graph-time">${escapeHtml(timeLabel)}</span>` : ''}
            <code class="git-graph-hash">${escapeHtml(commit.shortHash)}</code>
          </div>
        </div>
      `;
    })
    .join('');

  container.innerHTML = `
    <div class="git-graph-scroll">
      <div class="git-graph-canvas" style="min-height:${svgHeight}px">
        <svg class="git-graph-svg" width="${svgWidth}" height="${svgHeight}" viewBox="0 0 ${svgWidth} ${svgHeight}" aria-label="Git Commit DAG">
          <g class="git-graph-edges">${edgePaths}</g>
          <g class="git-graph-nodes">${nodeShapes}</g>
        </svg>
        <div class="git-graph-rows" style="padding-left:${svgWidth}px">
          ${rowsHtml}
        </div>
      </div>
    </div>
  `;

  // Restore scroll offsets
  const newScrollEl = container.querySelector('.git-graph-scroll');
  if (newScrollEl) {
    newScrollEl.scrollTop = prevScrollTop;
    newScrollEl.scrollLeft = prevScrollLeft;
  }

  // Bind single delegated listener on the freshly rendered wrapper (auto-GC'd on next render)
  const canvasEl = container.querySelector('.git-graph-canvas');
  if (canvasEl && typeof onSelectCommit === 'function') {
    const handlePick = (target) => {
      const el = target?.closest?.('[data-commit-hash]');
      if (!el) return;
      const hash = el.getAttribute('data-commit-hash');
      if (hash) onSelectCommit(hash);
    };

    canvasEl.addEventListener('click', (e) => handlePick(e.target));
    canvasEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        const el = e.target?.closest?.('[data-commit-hash]');
        if (el) {
          e.preventDefault();
          handlePick(el);
        }
      }
    });
  }
}
