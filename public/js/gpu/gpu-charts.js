/**
 * GPU Training Simulator - Pure SVG Real-time Telemetry Charts
 * Zero external dependencies. Crisp dark-theme SVG visualizations.
 */

let chartUidCounter = 0;

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function defaultFormatY(val) {
  if (!Number.isFinite(val)) return 'NaN';
  const abs = Math.abs(val);
  if (abs === 0) return '0';
  if (abs < 0.001) return val.toExponential(1);
  if (abs < 1) return val.toFixed(3);
  if (abs < 100) return val.toFixed(2);
  if (abs < 10000) return val.toFixed(1);
  return val.toExponential(1);
}

function niceStep(range, targetTicks = 4) {
  if (!Number.isFinite(range) || range <= 0) return 1;
  const rough = range / Math.max(1, targetTicks);
  const exp = Math.floor(Math.log10(rough));
  const pow10 = Math.pow(10, exp);
  const frac = rough / pow10;
  let niceFrac = 1;
  if (frac <= 1.5) niceFrac = 1;
  else if (frac <= 3) niceFrac = 2;
  else if (frac <= 7) niceFrac = 5;
  else niceFrac = 10;
  return niceFrac * pow10;
}

function normalizePoints(data) {
  if (!Array.isArray(data)) return [];
  return data.map((pt, idx) => {
    if (pt && typeof pt === 'object') {
      return {
        x: Number.isFinite(pt.x) ? pt.x : idx + 1,
        y: pt.y === null || pt.y === undefined ? NaN : Number(pt.y),
      };
    }
    return {
      x: idx + 1,
      y: pt === null || pt === undefined ? NaN : Number(pt),
    };
  });
}

/**
 * Render a responsive dark-theme SVG multi-series line chart with auto-scaled axes,
 * live latest-value legend, NaN divergence highlighting, and interactive hover crosshair.
 *
 * @param {HTMLElement} container
 * @param {object} opts
 * @param {Array<{name:string, color:string, data:Array<{x:number,y:number}|number>, dashed?:boolean}>} opts.series
 * @param {string} [opts.xLabel]
 * @param {string} [opts.yLabel]
 * @param {string} [opts.title]
 * @param {(v:number)=>string} [opts.formatY]
 * @param {string} [opts.emptyText]
 */
export function renderLineChart(container, opts = {}) {
  if (!container) return;

  const {
    series = [],
    xLabel = 'Step',
    yLabel = '',
    title = '',
    formatY = defaultFormatY,
    emptyText = '等待训练指标数据...',
  } = opts;

  const normalized = series.map((s, idx) => ({
    name: s.name || `Series ${idx + 1}`,
    color: s.color || '#76b900',
    dashed: Boolean(s.dashed),
    points: normalizePoints(s.data),
  }));

  const allPoints = normalized.flatMap((s) => s.points);
  const finitePoints = allPoints.filter((p) => Number.isFinite(p.y));
  const hasAnyData = allPoints.length > 0;

  // Build legend with latest value for each series
  const legendHtml = normalized
    .map((s) => {
      const last = s.points.length > 0 ? s.points[s.points.length - 1] : null;
      let valText = '--';
      let isNan = false;
      if (last) {
        if (!Number.isFinite(last.y)) {
          valText = 'NaN!';
          isNan = true;
        } else {
          valText = formatY(last.y);
        }
      }
      return `
        <span class="gpu-lab-chart-legend-item ${isNan ? 'is-nan' : ''}">
          <span class="gpu-lab-chart-dot" style="background:${escapeHtml(s.color)};${s.dashed ? 'border:1px dashed #fff;' : ''}"></span>
          <span class="gpu-lab-chart-legend-name">${escapeHtml(s.name)}</span>
          <strong class="gpu-lab-chart-legend-val">${escapeHtml(valText)}</strong>
        </span>
      `;
    })
    .join('');

  const headerHtml = `
    <div class="gpu-lab-chart-head">
      <div class="gpu-lab-chart-title">${escapeHtml(title)}</div>
      <div class="gpu-lab-chart-legend">${legendHtml}</div>
    </div>
  `;

  const W = 460;
  const H = 186;
  const pad = { top: 14, right: 16, bottom: 28, left: 50 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  if (!hasAnyData) {
    container.innerHTML = `
      <div class="gpu-lab-chart-card">
        ${headerHtml}
        <div class="gpu-lab-chart-body">
          <svg class="gpu-lab-chart-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${escapeHtml(title)}">
            <rect x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" rx="4" fill="rgba(11,15,23,0.45)" stroke="rgba(148,163,184,0.14)" />
            <line x1="${pad.left}" y1="${pad.top + plotH * 0.33}" x2="${pad.left + plotW}" y2="${pad.top + plotH * 0.33}" stroke="rgba(148,163,184,0.08)" stroke-dasharray="3 3" />
            <line x1="${pad.left}" y1="${pad.top + plotH * 0.66}" x2="${pad.left + plotW}" y2="${pad.top + plotH * 0.66}" stroke="rgba(148,163,184,0.08)" stroke-dasharray="3 3" />
            <text x="${pad.left + plotW / 2}" y="${pad.top + plotH / 2 + 4}" text-anchor="middle" fill="#64748b" font-size="11.5" font-family="inherit">${escapeHtml(emptyText)}</text>
          </svg>
        </div>
      </div>
    `;
    return;
  }

  // Compute X domain
  let xMin = Infinity;
  let xMax = -Infinity;
  for (const p of allPoints) {
    if (p.x < xMin) xMin = p.x;
    if (p.x > xMax) xMax = p.x;
  }
  if (!Number.isFinite(xMin) || !Number.isFinite(xMax)) {
    xMin = 0;
    xMax = 1;
  }
  if (xMax === xMin) {
    xMin = Math.max(0, xMin - 1);
    xMax = xMax + 1;
  }

  // Compute Y domain from finite points
  let yMin = Infinity;
  let yMax = -Infinity;
  for (const p of finitePoints) {
    if (p.y < yMin) yMin = p.y;
    if (p.y > yMax) yMax = p.y;
  }
  if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) {
    yMin = 0;
    yMax = 1;
  }
  if (Math.abs(yMax - yMin) < 1e-12) {
    const delta = Math.abs(yMin) > 0 ? Math.abs(yMin) * 0.2 : 1;
    yMin = yMin - delta;
    yMax = yMax + delta;
  } else {
    const padY = (yMax - yMin) * 0.1;
    yMin = yMin >= 0 ? Math.max(0, yMin - padY) : yMin - padY;
    yMax = yMax + padY;
  }

  const yStep = niceStep(yMax - yMin, 4);
  const yAxisMin = Math.floor(yMin / yStep) * yStep;
  const yAxisMax = Math.ceil(yMax / yStep) * yStep;
  const ySpan = Math.max(1e-12, yAxisMax - yAxisMin);

  const scaleX = (x) => pad.left + ((x - xMin) / (xMax - xMin)) * plotW;
  const scaleY = (y) => pad.top + plotH - ((y - yAxisMin) / ySpan) * plotH;

  // Generate Y grid ticks
  const yTicks = [];
  for (let i = 0; i <= 6; i++) {
    const v = yAxisMin + i * yStep;
    if (v > yAxisMax + yStep * 0.01) break;
    yTicks.push(v);
  }

  // Generate X ticks (4-5 ticks)
  const xTickCount = 4;
  const xTicks = [];
  for (let i = 0; i <= xTickCount; i++) {
    const v = xMin + ((xMax - xMin) * i) / xTickCount;
    xTicks.push(v);
  }

  const gridSvg = yTicks
    .map((v) => {
      const y = scaleY(v);
      return `
        <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${pad.left + plotW}" y2="${y.toFixed(1)}" stroke="rgba(148,163,184,0.12)" stroke-width="1" />
        <text x="${pad.left - 7}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="#8b9ab5" font-size="10" font-family="var(--font-mono, monospace)">${escapeHtml(formatY(v))}</text>
      `;
    })
    .join('');

  const xTicksSvg = xTicks
    .map((v) => {
      const x = scaleX(v);
      const label = Number.isInteger(v) ? String(v) : v >= 10 ? String(Math.round(v)) : v.toFixed(1);
      return `
        <line x1="${x.toFixed(1)}" y1="${pad.top + plotH}" x2="${x.toFixed(1)}" y2="${pad.top + plotH + 4}" stroke="rgba(148,163,184,0.28)" />
        <text x="${x.toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="#8b9ab5" font-size="10" font-family="var(--font-mono, monospace)">${escapeHtml(label)}</text>
      `;
    })
    .join('');

  // Build SVG paths, subtle fill for first series, and NaN divergence markers
  const uid = `gpu-chart-${++chartUidCounter}`;
  let defsSvg = '';
  let seriesSvg = '';
  let nanMarkersSvg = '';

  normalized.forEach((s, sIdx) => {
    const segments = [];
    let currentSeg = [];
    let lastValid = null;
    const nanEvents = [];

    for (const pt of s.points) {
      if (Number.isFinite(pt.y)) {
        currentSeg.push(pt);
        lastValid = pt;
      } else {
        if (currentSeg.length > 0) {
          segments.push(currentSeg);
          currentSeg = [];
        }
        nanEvents.push({ x: pt.x, anchorY: lastValid ? lastValid.y : yAxisMax });
      }
    }
    if (currentSeg.length > 0) {
      segments.push(currentSeg);
    }

    if (sIdx === 0 && segments.length > 0) {
      const gradId = `${uid}-grad`;
      defsSvg += `
        <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${escapeHtml(s.color)}" stop-opacity="0.24" />
          <stop offset="100%" stop-color="${escapeHtml(s.color)}" stop-opacity="0.01" />
        </linearGradient>
      `;
      for (const seg of segments) {
        if (seg.length >= 2) {
          const lineParts = seg.map((p) => `${scaleX(p.x).toFixed(1)},${scaleY(p.y).toFixed(1)}`);
          const firstX = scaleX(seg[0].x).toFixed(1);
          const lastX = scaleX(seg[seg.length - 1].x).toFixed(1);
          const baseY = (pad.top + plotH).toFixed(1);
          seriesSvg += `<path d="M ${lineParts.join(' L ')} L ${lastX},${baseY} L ${firstX},${baseY} Z" fill="url(#${gradId})" />`;
        }
      }
    }

    for (const seg of segments) {
      if (seg.length >= 2) {
        const d = seg
          .map((p, i) => `${i === 0 ? 'M' : 'L'} ${scaleX(p.x).toFixed(1)},${scaleY(p.y).toFixed(1)}`)
          .join(' ');
        seriesSvg += `
          <path d="${d}" fill="none" stroke="${escapeHtml(s.color)}" stroke-width="2"
            stroke-linecap="round" stroke-linejoin="round"
            ${s.dashed ? 'stroke-dasharray="5 3"' : ''} />
        `;
      } else if (seg.length === 1) {
        const cx = scaleX(seg[0].x).toFixed(1);
        const cy = scaleY(seg[0].y).toFixed(1);
        seriesSvg += `<circle cx="${cx}" cy="${cy}" r="3" fill="${escapeHtml(s.color)}" />`;
      }
    }

    // Highlight latest finite point
    if (lastValid) {
      const lx = scaleX(lastValid.x).toFixed(1);
      const ly = scaleY(lastValid.y).toFixed(1);
      seriesSvg += `<circle cx="${lx}" cy="${ly}" r="3.2" fill="${escapeHtml(s.color)}" stroke="#0b0f17" stroke-width="1.4" />`;
    }

    // Mark first NaN divergence prominently in red
    if (nanEvents.length > 0) {
      const firstNan = nanEvents[0];
      const nx = scaleX(firstNan.x);
      const ny = Math.max(pad.top + 12, Math.min(pad.top + plotH - 12, scaleY(firstNan.anchorY)));
      const labelX = nx > pad.left + plotW - 62 ? nx - 46 : nx + 8;
      nanMarkersSvg += `
        <line x1="${nx.toFixed(1)}" y1="${pad.top}" x2="${nx.toFixed(1)}" y2="${pad.top + plotH}" stroke="#ef4444" stroke-width="1.4" stroke-dasharray="3 2" opacity="0.85" />
        <circle cx="${nx.toFixed(1)}" cy="${ny.toFixed(1)}" r="6" fill="rgba(239,68,68,0.22)" stroke="#ef4444" stroke-width="1.6" />
        <path d="M ${(nx - 3).toFixed(1)},${(ny - 3).toFixed(1)} L ${(nx + 3).toFixed(1)},${(ny + 3).toFixed(1)} M ${(nx + 3).toFixed(1)},${(ny - 3).toFixed(1)} L ${(nx - 3).toFixed(1)},${(ny + 3).toFixed(1)}" stroke="#fca5a5" stroke-width="1.6" stroke-linecap="round" />
        <rect x="${labelX.toFixed(1)}" y="${(pad.top + 4).toFixed(1)}" width="40" height="16" rx="3" fill="#dc2626" />
        <text x="${(labelX + 20).toFixed(1)}" y="${(pad.top + 15).toFixed(1)}" text-anchor="middle" fill="#fff" font-size="9.5" font-weight="700" font-family="var(--font-mono, monospace)">NaN!</text>
      `;
    }
  });

  const axisLabelsSvg = `
    ${yLabel ? `<text x="12" y="${(pad.top + plotH / 2).toFixed(1)}" transform="rotate(-90 12 ${(pad.top + plotH / 2).toFixed(1)})" text-anchor="middle" fill="#64748b" font-size="9.5">${escapeHtml(yLabel)}</text>` : ''}
    ${xLabel ? `<text x="${pad.left + plotW}" y="${H - 2}" text-anchor="end" fill="#64748b" font-size="9">${escapeHtml(xLabel)}</text>` : ''}
  `;

  container.innerHTML = `
    <div class="gpu-lab-chart-card">
      ${headerHtml}
      <div class="gpu-lab-chart-body">
        <svg class="gpu-lab-chart-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${escapeHtml(title)}">
          <defs>${defsSvg}</defs>
          <rect x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" rx="3" fill="rgba(11,15,23,0.45)" stroke="rgba(148,163,184,0.12)" />
          ${gridSvg}
          ${xTicksSvg}
          ${seriesSvg}
          ${nanMarkersSvg}
          ${axisLabelsSvg}
          <g class="gpu-lab-chart-hover-layer" style="display:none;pointer-events:none;">
            <line class="gpu-lab-hover-line" x1="0" y1="${pad.top}" x2="0" y2="${pad.top + plotH}" stroke="rgba(226,232,240,0.4)" stroke-width="1" stroke-dasharray="3 2" />
            <g class="gpu-lab-hover-dots"></g>
          </g>
          <rect class="gpu-lab-chart-hit" x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="transparent" style="cursor:crosshair;" />
        </svg>
        <div class="gpu-lab-chart-tooltip" hidden></div>
      </div>
    </div>
  `;

  // Wire lightweight hover crosshair + tooltip
  const svg = container.querySelector('.gpu-lab-chart-svg');
  const hitRect = container.querySelector('.gpu-lab-chart-hit');
  const hoverLayer = container.querySelector('.gpu-lab-chart-hover-layer');
  const hoverLine = container.querySelector('.gpu-lab-hover-line');
  const hoverDots = container.querySelector('.gpu-lab-hover-dots');
  const tooltip = container.querySelector('.gpu-lab-chart-tooltip');

  if (!svg || !hitRect || !hoverLayer || !tooltip) return;

  // Build sorted unique x values for snapping
  const xValues = Array.from(new Set(allPoints.map((p) => p.x))).sort((a, b) => a - b);
  if (xValues.length === 0) return;

  const findNearestPoint = (pts, targetX) => {
    if (!pts.length) return null;
    let best = pts[0];
    let bestDist = Math.abs(pts[0].x - targetX);
    for (let i = 1; i < pts.length; i++) {
      const d = Math.abs(pts[i].x - targetX);
      if (d < bestDist) {
        best = pts[i];
        bestDist = d;
      }
    }
    return best;
  };

  const updateHover = (clientX) => {
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return;
    const svgX = ((clientX - rect.left) / rect.width) * W;
    const clampedX = Math.max(pad.left, Math.min(pad.left + plotW, svgX));
    const dataX = xMin + ((clampedX - pad.left) / plotW) * (xMax - xMin);

    let snapX = xValues[0];
    let minDist = Math.abs(xValues[0] - dataX);
    for (let i = 1; i < xValues.length; i++) {
      const d = Math.abs(xValues[i] - dataX);
      if (d < minDist) {
        snapX = xValues[i];
        minDist = d;
      }
    }

    const sx = scaleX(snapX);
    hoverLayer.style.display = '';
    hoverLine.setAttribute('x1', sx.toFixed(1));
    hoverLine.setAttribute('x2', sx.toFixed(1));

    let dotsSvg = '';
    const rows = [];
    for (const s of normalized) {
      const pt = findNearestPoint(s.points, snapX);
      if (!pt) continue;
      if (Number.isFinite(pt.y)) {
        const sy = scaleY(pt.y);
        dotsSvg += `<circle cx="${scaleX(pt.x).toFixed(1)}" cy="${sy.toFixed(1)}" r="4" fill="${escapeHtml(s.color)}" stroke="#0b0f17" stroke-width="1.5" />`;
        rows.push(
          `<div class="gpu-lab-tt-row"><span class="gpu-lab-chart-dot" style="background:${escapeHtml(s.color)}"></span><span>${escapeHtml(s.name)}</span><strong>${escapeHtml(formatY(pt.y))}</strong></div>`
        );
      } else {
        rows.push(
          `<div class="gpu-lab-tt-row is-nan"><span class="gpu-lab-chart-dot" style="background:#ef4444"></span><span>${escapeHtml(s.name)}</span><strong>NaN (Diverged)</strong></div>`
        );
      }
    }
    hoverDots.innerHTML = dotsSvg;

    const xText = Number.isInteger(snapX) ? String(snapX) : snapX.toFixed(1);
    tooltip.innerHTML = `<div class="gpu-lab-tt-head">${escapeHtml(xLabel)} ${escapeHtml(xText)}</div>${rows.join('')}`;
    tooltip.hidden = false;

    const pct = (sx / W) * 100;
    if (pct > 62) {
      tooltip.style.left = 'auto';
      tooltip.style.right = `${Math.max(4, 100 - pct + 3)}%`;
    } else {
      tooltip.style.right = 'auto';
      tooltip.style.left = `${Math.max(4, pct + 3)}%`;
    }
  };

  hitRect.addEventListener('mousemove', (e) => {
    container.__hoverClientX = e.clientX;
    updateHover(e.clientX);
  });

  hitRect.addEventListener('mouseleave', () => {
    container.__hoverClientX = null;
    hoverLayer.style.display = 'none';
    tooltip.hidden = true;
  });
}

/**
 * Render an authentic stacked horizontal VRAM usage breakdown bar with exact GB & %,
 * capacity limit indicator, and red OOM overflow alert when memory.oom === true.
 *
 * @param {HTMLElement} container
 * @param {object} memory
 */
export function renderVramBreakdown(container, memory) {
  if (!container) return;

  if (!memory) {
    container.innerHTML = '<div class="gpu-lab-empty">暂无显存估算数据</div>';
    return;
  }

  const capacityGB = Math.max(0.1, Number(memory.capacityGB ?? 24));
  const totalGB = Math.max(0, Number(memory.totalGB ?? 0));
  const oom = Boolean(memory.oom || totalGB > capacityGB);
  const headroomGB = Number.isFinite(memory.headroomGB) ? memory.headroomGB : capacityGB - totalGB;
  const b = memory.breakdown || {};

  const segments = [
    { key: 'cudaContextGB', label: 'CUDA Context', short: 'CUDA', gb: Math.max(0, Number(b.cudaContextGB ?? 0)), color: '#64748b' },
    { key: 'weightsGB', label: 'Model Weights', short: 'Weights', gb: Math.max(0, Number(b.weightsGB ?? 0)), color: '#3b82f6' },
    { key: 'gradientsGB', label: 'Gradients', short: 'Grads', gb: Math.max(0, Number(b.gradientsGB ?? 0)), color: '#a855f7' },
    { key: 'optimizerGB', label: 'Optimizer States', short: 'Optim', gb: Math.max(0, Number(b.optimizerGB ?? 0)), color: '#f59e0b' },
    { key: 'activationsGB', label: 'Activations', short: 'Activations', gb: Math.max(0, Number(b.activationsGB ?? 0)), color: '#06b6d4' },
  ];

  const denom = oom ? Math.max(totalGB, capacityGB) : capacityGB;
  const usedPctOfCap = (totalGB / capacityGB) * 100;
  const limitMarkerLeft = oom ? (capacityGB / denom) * 100 : 100;

  // Render SVG stacked horizontal bar for razor-sharp rendering & overflow hatching
  const uid = `vram-${++chartUidCounter}`;
  let offsetPct = 0;
  const barSegsSvg = segments
    .filter((s) => s.gb > 0.001)
    .map((s) => {
      const wPct = (s.gb / denom) * 100;
      const x = offsetPct;
      offsetPct += wPct;
      const pctOfCap = ((s.gb / capacityGB) * 100).toFixed(1);
      const showLabel = wPct >= 11;
      return `
        <g>
          <rect x="${x.toFixed(2)}%" y="0" width="${wPct.toFixed(2)}%" height="26" fill="${s.color}">
            <title>${escapeHtml(s.label)}: ${s.gb.toFixed(2)} GB (${pctOfCap}% of ${capacityGB} GB)</title>
          </rect>
          ${
            showLabel
              ? `<text x="${(x + wPct / 2).toFixed(2)}%" y="16.5" text-anchor="middle" fill="#0b0f17" font-size="10" font-weight="700" font-family="var(--font-mono, monospace)">${s.gb.toFixed(1)}G</text>`
              : ''
          }
        </g>
      `;
    })
    .join('');

  const overflowSvg = oom
    ? `
      <rect x="${limitMarkerLeft.toFixed(2)}%" y="0" width="${Math.max(0, 100 - limitMarkerLeft).toFixed(2)}%" height="26" fill="url(#${uid}-hatch)" />
      <line x1="${limitMarkerLeft.toFixed(2)}%" y1="-4" x2="${limitMarkerLeft.toFixed(2)}%" y2="30" stroke="#ef4444" stroke-width="2" stroke-dasharray="3 2" />
    `
    : '';

  const defsVramSvg = `
    <defs>
      <clipPath id="${uid}-clip">
        <rect x="0" y="0" width="100%" height="26" rx="5" />
      </clipPath>
      ${
        oom
          ? `<pattern id="${uid}-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="8" stroke="rgba(239,68,68,0.55)" stroke-width="3" />
            </pattern>`
          : ''
      }
    </defs>
  `;

  const statusText = oom
    ? `${totalGB.toFixed(1)} / ${capacityGB.toFixed(1)} GB — CUDA OOM! (+${(totalGB - capacityGB).toFixed(1)} GB)`
    : `${totalGB.toFixed(2)} / ${capacityGB.toFixed(1)} GB (${usedPctOfCap.toFixed(1)}%)`;

  const statusClass = oom ? 'is-oom' : usedPctOfCap >= 88 ? 'is-tight' : 'is-ok';

  const legendItemsHtml = segments
    .map((s) => {
      const pctOfCap = ((s.gb / capacityGB) * 100).toFixed(1);
      return `
        <div class="gpu-lab-vram-item">
          <span class="gpu-lab-vram-swatch" style="background:${s.color}"></span>
          <span class="gpu-lab-vram-name">${escapeHtml(s.label)}</span>
          <span class="gpu-lab-vram-val">${s.gb.toFixed(2)} GB</span>
          <span class="gpu-lab-vram-pct">${pctOfCap}%</span>
        </div>
      `;
    })
    .join('');

  const metaBits = [];
  if (Number.isFinite(memory.effectiveBatchSize)) {
    metaBits.push(`<span>Effective Batch: <strong>${memory.effectiveBatchSize}</strong></span>`);
  }
  if (Number.isFinite(memory.trainableParamsM)) {
    const pText =
      memory.trainableParamsM >= 1000
        ? `${(memory.trainableParamsM / 1000).toFixed(2)}B`
        : `${memory.trainableParamsM.toFixed(1)}M`;
    metaBits.push(`<span>可训练参数: <strong>${pText}</strong></span>`);
  }
  metaBits.push(
    oom
      ? `<span class="text-danger">显存超限: <strong>+${Math.abs(headroomGB).toFixed(2)} GB</strong></span>`
      : `<span>剩余显存: <strong>${Math.max(0, headroomGB).toFixed(2)} GB</strong></span>`
  );

  container.innerHTML = `
    <div class="gpu-lab-vram-panel ${statusClass}">
      <div class="gpu-lab-panel-header">
        <div class="gpu-lab-panel-title">
          <span class="gpu-lab-panel-icon">VRAM</span>
          <span>单卡显存占用分解 (Per-GPU Memory Accounting)</span>
        </div>
        <div class="gpu-lab-vram-badge ${statusClass}">${escapeHtml(statusText)}</div>
      </div>

      <div class="gpu-lab-vram-bar-wrap">
        <svg class="gpu-lab-vram-svg" width="100%" height="30" role="img" aria-label="VRAM Usage Breakdown">
          ${defsVramSvg}
          <rect x="0" y="2" width="100%" height="26" rx="5" fill="#0b0f17" stroke="${oom ? '#ef4444' : 'rgba(148,163,184,0.22)'}" />
          <g transform="translate(0, 2)" clip-path="url(#${uid}-clip)">
            ${barSegsSvg}
            ${overflowSvg}
          </g>
        </svg>
        ${
          oom
            ? `<div class="gpu-lab-vram-limit-tag" style="left:${Math.min(82, Math.max(8, limitMarkerLeft)).toFixed(1)}%">显存上限 ${capacityGB.toFixed(0)} GB</div>`
            : ''
        }
      </div>

      <div class="gpu-lab-vram-legend">
        ${legendItemsHtml}
      </div>

      <div class="gpu-lab-vram-meta">
        ${metaBits.join('')}
      </div>
    </div>
  `;
}

const BOTTLENECK_META = {
  dataloader: {
    label: 'CPU DataLoader 瓶颈',
    cls: 'is-warn',
    hint: 'GPU 大量时间在等待 CPU 读取/拷贝 Batch，建议调高 num_workers、开启 pin_memory 或增大 batch_size',
  },
  compute: {
    label: '计算密集 (健康)',
    cls: 'is-healthy',
    hint: 'Tensor Core 算力充分饱和，前向/反向传播占主导，训练效率理想',
  },
  healthy: {
    label: '计算密集 (健康)',
    cls: 'is-healthy',
    hint: 'Tensor Core 算力充分饱和，前向/反向传播占主导，训练效率理想',
  },
  comm: {
    label: '多卡通信开销',
    cls: 'is-comm',
    hint: 'All-Reduce / ZeRO 参数聚合占比较高，可增大单卡 micro-batch / grad_accum 或切换 NVLink 集群',
  },
  communication: {
    label: '多卡通信开销',
    cls: 'is-comm',
    hint: 'All-Reduce / ZeRO 参数聚合占比较高，可增大单卡 micro-batch / grad_accum 或切换 NVLink 集群',
  },
  memory: {
    label: '显存带宽受限',
    cls: 'is-mem',
    hint: '算子受限于 HBM 访存带宽，可开启 BF16/FP16 混合精度或增大 batch_size 提升算术强度',
  },
  memory_bound: {
    label: '显存带宽受限',
    cls: 'is-mem',
    hint: '算子受限于 HBM 访存带宽，可开启 BF16/FP16 混合精度或增大 batch_size 提升算术强度',
  },
  memory_bandwidth: {
    label: '显存带宽受限',
    cls: 'is-mem',
    hint: '算子受限于 HBM 访存带宽，可开启 BF16/FP16 混合精度或增大 batch_size 提升算术强度',
  },
  bandwidth: {
    label: '显存带宽受限',
    cls: 'is-mem',
    hint: '算子受限于 HBM 访存带宽，可开启 BF16/FP16 混合精度或增大 batch_size 提升算术强度',
  },
};

/**
 * Render a PyTorch Profiler / Chrome Trace style horizontal stacked step-time breakdown
 * with bottleneck badge, MFU, GPU Utilization, and throughput stats.
 *
 * @param {HTMLElement} container
 * @param {object} profile
 */
export function renderStepProfiler(container, profile) {
  if (!container) return;

  if (!profile) {
    container.innerHTML = '<div class="gpu-lab-empty">暂无 Step Profiler 数据</div>';
    return;
  }

  const dataLoadMs = Math.max(0, Number(profile.dataLoadMs ?? 0));
  const forwardMs = Math.max(0, Number(profile.forwardMs ?? 0));
  const backwardMs = Math.max(0, Number(profile.backwardMs ?? 0));
  const commMs = Math.max(0, Number(profile.commMs ?? 0));
  const optimMs = Math.max(0, Number(profile.optimMs ?? 0));

  const sumMs = dataLoadMs + forwardMs + backwardMs + commMs + optimMs;
  const totalStepMs = Math.max(0.01, Number(profile.totalStepMs ?? sumMs) || sumMs || 1);
  const denomMs = Math.max(totalStepMs, sumMs, 0.01);

  const gpuUtilPct = Math.max(0, Math.min(100, Number(profile.gpuUtilPct ?? 0)));
  const mfuPct = Math.max(0, Math.min(100, Number(profile.mfuPct ?? 0)));
  const throughput = Math.max(0, Number(profile.throughputSamplesPerSec ?? 0));

  const bottleneckKey = String(profile.bottleneck || 'compute').toLowerCase();
  const bn = BOTTLENECK_META[bottleneckKey] || {
    label: profile.bottleneck || '计算密集 (健康)',
    cls: 'is-healthy',
    hint: '单步执行耗时分布',
  };

  const stages = [
    { name: 'DataLoader I/O', short: 'Data', ms: dataLoadMs, color: '#f59e0b' },
    { name: 'Forward', short: 'Fwd', ms: forwardMs, color: '#76b900' },
    { name: 'Backward', short: 'Bwd', ms: backwardMs, color: '#10b981' },
    { name: 'All-Reduce Comm', short: 'Comm', ms: commMs, color: '#a855f7' },
    { name: 'Optimizer', short: 'Opt', ms: optimMs, color: '#38bdf8' },
  ];

  let offset = 0;
  const trackSegsSvg = stages
    .filter((st) => st.ms > 0.001)
    .map((st) => {
      const wPct = (st.ms / denomMs) * 100;
      const x = offset;
      offset += wPct;
      const pct = ((st.ms / denomMs) * 100).toFixed(1);
      const textLabel = wPct >= 14 ? `${st.short} ${st.ms.toFixed(1)}ms` : wPct >= 8 ? `${st.ms.toFixed(0)}ms` : '';
      return `
        <g>
          <rect x="${x.toFixed(2)}%" y="0" width="${wPct.toFixed(2)}%" height="26" fill="${st.color}" stroke="#0b0f17" stroke-width="0.8">
            <title>${escapeHtml(st.name)}: ${st.ms.toFixed(2)} ms (${pct}%)</title>
          </rect>
          ${
            textLabel
              ? `<text x="${(x + wPct / 2).toFixed(2)}%" y="16.5" text-anchor="middle" fill="#0b0f17" font-size="9.8" font-weight="700" font-family="var(--font-mono, monospace)">${escapeHtml(textLabel)}</text>`
              : ''
          }
        </g>
      `;
    })
    .join('');

  const rulerTicks = [0, 0.25, 0.5, 0.75, 1].map((frac) => {
    const val = (totalStepMs * frac).toFixed(frac === 0 ? 0 : 1);
    return `<span>${val} ms</span>`;
  });

  const stagePillsHtml = stages
    .map((st) => {
      const pct = ((st.ms / denomMs) * 100).toFixed(1);
      return `
        <div class="gpu-lab-prof-item">
          <span class="gpu-lab-vram-swatch" style="background:${st.color}"></span>
          <span class="gpu-lab-vram-name">${escapeHtml(st.name)}</span>
          <span class="gpu-lab-vram-val">${st.ms.toFixed(1)} ms</span>
          <span class="gpu-lab-vram-pct">${pct}%</span>
        </div>
      `;
    })
    .join('');

  const profUid = `prof-${++chartUidCounter}`;
  const utilCls = gpuUtilPct < 45 ? 'is-bad' : gpuUtilPct < 75 ? 'is-mid' : 'is-good';

  container.innerHTML = `
    <div class="gpu-lab-prof-panel">
      <div class="gpu-lab-panel-header">
        <div class="gpu-lab-panel-title">
          <span class="gpu-lab-panel-icon is-cyan">TRACE</span>
          <span>PyTorch Profiler 单步耗时轨迹 (Step Timeline)</span>
        </div>
        <span class="gpu-lab-bottleneck-badge ${bn.cls}" title="${escapeHtml(bn.hint)}">${escapeHtml(bn.label)}</span>
      </div>

      <div class="gpu-lab-prof-ruler">${rulerTicks.join('')}</div>

      <div class="gpu-lab-prof-track-wrap">
        <svg class="gpu-lab-prof-svg" width="100%" height="28" role="img" aria-label="Step Time Profiler">
          <defs>
            <clipPath id="${profUid}-clip">
              <rect x="0" y="0" width="100%" height="26" rx="4" />
            </clipPath>
          </defs>
          <rect x="0" y="1" width="100%" height="26" rx="4" fill="#0b0f17" stroke="rgba(148,163,184,0.22)" />
          <g transform="translate(0, 1)" clip-path="url(#${profUid}-clip)">
            ${trackSegsSvg}
          </g>
        </svg>
      </div>

      <div class="gpu-lab-prof-legend">
        ${stagePillsHtml}
      </div>

      <div class="gpu-lab-prof-kpis">
        <div class="gpu-lab-kpi">
          <span class="gpu-lab-kpi-label">Step Time</span>
          <strong class="gpu-lab-kpi-val">${totalStepMs.toFixed(1)} <small>ms</small></strong>
        </div>
        <div class="gpu-lab-kpi ${utilCls}">
          <span class="gpu-lab-kpi-label">GPU Util</span>
          <strong class="gpu-lab-kpi-val">${gpuUtilPct.toFixed(1)}<small>%</small></strong>
        </div>
        <div class="gpu-lab-kpi">
          <span class="gpu-lab-kpi-label">MFU</span>
          <strong class="gpu-lab-kpi-val">${mfuPct.toFixed(1)}<small>%</small></strong>
        </div>
        <div class="gpu-lab-kpi">
          <span class="gpu-lab-kpi-label">Throughput</span>
          <strong class="gpu-lab-kpi-val">${throughput >= 100 ? throughput.toFixed(0) : throughput.toFixed(1)} <small>samples/s</small></strong>
        </div>
      </div>

      <div class="gpu-lab-prof-hint">${escapeHtml(bn.hint)}</div>
    </div>
  `;
}
