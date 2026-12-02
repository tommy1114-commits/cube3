(function () {
  'use strict';

  const { MOVE_META } = window.CubeEngine;
  const { STAGES, SCENARIOS, getStageById, getScenariosByStage, getScenarioById, createInitialCube, computeSnapshots } = window.CubeData;
  const Cube3D = window.Cube3D;

  let home3DController = null;
  let autoPlayTimer = null;
  let svgUid = 0;

  function cleanupHome3D() {
    if (home3DController) {
      home3DController.destroy();
      home3DController = null;
    }
  }

  function stopAutoPlay() {
    if (autoPlayTimer !== null) {
      clearInterval(autoPlayTimer);
      autoPlayTimer = null;
    }
    state.isAutoPlaying = false;
  }

  const STICKER_HEX = {
    Y: '#FACC15',
    W: '#F8FAFC',
    R: '#EF4444',
    O: '#F97316',
    B: '#2563EB',
    G: '#16A34A',
    MUTED: '#475569'
  };

  // App state
  const state = {
    view: 'home',       // 'home' | 'stage' | 'player'
    stageId: null,
    scenarioId: null,
    stepIdx: 0,         // 0 = 怎麼拿, 1..len = 執行 timeline[stepIdx-1], len+1 = 轉完看哪裡
    snapshots: [],
    supplementOpen: false,
    showSwapArrows: true,
    showSidesDuringMoves: false,
    isAutoPlaying: false
  };

  const mainEl = document.getElementById('app-main');
  const topbarTitleEl = document.getElementById('topbar-title');
  const btnHome = document.getElementById('btn-home');
  const btnLegend = document.getElementById('btn-legend');
  const legendModal = document.getElementById('legend-modal');
  const btnCloseLegend = document.getElementById('btn-close-legend');
  const legendGrid = document.getElementById('legend-grid');

  // ==================== SVG RENDERERS ====================

  /**
   * Render top-down 3x3 + outer 4 side strips SVG.
   * Supports:
   *  - Piece swap / cycle arrows overlay (`opts.swapInfo`) for all post-OLL cases!
   *  - Active 90-degree move layer highlight + directional arrow (`opts.activeStep`)
   *  - Reorient whole-cube rotation arc
   */
  function renderTopDownSVG(cube, opts) {
    const uid = ++svgUid;
    const size = (opts && opts.size) || 220;
    const viewMode = (opts && opts.viewMode) || 'oll';
    const activeStep = (opts && opts.activeStep) || null;
    const swapInfo = (opts && opts.swapInfo) || null;
    const v = cube.getTopView();

    const off = 16;
    const strip = 17;
    const gap = 4;
    const cell = 48;
    const innerStart = off + strip + gap; // 37
    const innerEnd = innerStart + cell * 3; // 181

    function topFill(col, r, c) {
      if (viewMode === 'pll') return STICKER_HEX[col] || STICKER_HEX.MUTED;
      if (viewMode === 'cross') {
        const isEdgeOrCenter = (r === 1 || c === 1);
        if (!isEdgeOrCenter) return '#334155';
        return col === 'Y' ? STICKER_HEX.Y : '#334155';
      }
      return col === 'Y' ? STICKER_HEX.Y : '#334155';
    }

    function sideFill(col, isEdgePos) {
      if (viewMode === 'pll') return STICKER_HEX[col] || STICKER_HEX.MUTED;
      if (viewMode === 'cross') {
        if (isEdgePos && col === 'Y') return STICKER_HEX.Y;
        return null;
      }
      return col === 'Y' ? STICKER_HEX.Y : null;
    }

    let svg = `<svg class="cube-svg" width="${size}" height="${size}" viewBox="0 0 220 220" role="img" aria-label="魔術方塊頂面與側邊圖示">`;

    // Dark cube base behind 3x3
    svg += `<rect x="${innerStart - 5}" y="${innerStart - 5}" width="${cell * 3 + 10}" height="${cell * 3 + 10}" rx="11" fill="#020617" stroke="rgba(255,255,255,0.12)" stroke-width="1.5"/>`;

    // Inner 3x3 cells
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const x = innerStart + c * cell + 2;
        const y = innerStart + r * cell + 2;
        const fill = topFill(v.top[r][c], r, c);
        svg += `<rect x="${x}" y="${y}" width="${cell - 4}" height="${cell - 4}" rx="7" fill="${fill}" stroke="#020617" stroke-width="2.2"/>`;
      }
    }

    // Back strip (top)
    for (let c = 0; c < 3; c++) {
      const f = sideFill(v.back[c], c === 1);
      if (f) {
        const x = innerStart + c * cell + 4;
        const y = off;
        svg += `<rect x="${x}" y="${y}" width="${cell - 8}" height="${strip}" rx="4.5" fill="${f}" stroke="#020617" stroke-width="1.8"/>`;
      }
    }
    // Front strip (bottom)
    for (let c = 0; c < 3; c++) {
      const f = sideFill(v.front[c], c === 1);
      if (f) {
        const x = innerStart + c * cell + 4;
        const y = innerEnd + gap;
        svg += `<rect x="${x}" y="${y}" width="${cell - 8}" height="${strip}" rx="4.5" fill="${f}" stroke="#020617" stroke-width="1.8"/>`;
      }
    }
    // Left strip
    for (let r = 0; r < 3; r++) {
      const f = sideFill(v.left[r], r === 1);
      if (f) {
        const x = off;
        const y = innerStart + r * cell + 4;
        svg += `<rect x="${x}" y="${y}" width="${strip}" height="${cell - 8}" rx="4.5" fill="${f}" stroke="#020617" stroke-width="1.8"/>`;
      }
    }
    // Right strip
    for (let r = 0; r < 3; r++) {
      const f = sideFill(v.right[r], r === 1);
      if (f) {
        const x = innerEnd + gap;
        const y = innerStart + r * cell + 4;
        svg += `<rect x="${x}" y="${y}" width="${strip}" height="${cell - 8}" rx="4.5" fill="${f}" stroke="#020617" stroke-width="1.8"/>`;
      }
    }

    // Piece Swap / Cycle Overlay (shown on post-OLL diagrams when not playing a move step)
    if (!activeStep && swapInfo) {
      svg += renderSwapOverlay(swapInfo, innerStart, cell, uid);
    }

    // Active move layer highlight + directional arrow overlay
    if (activeStep && activeStep.type === 'move') {
      svg += renderMoveOverlay(activeStep.move, innerStart, innerEnd, cell, uid);
    } else if (activeStep && activeStep.type === 'reorient') {
      svg += renderReorientOverlay(activeStep.rot, uid);
    }

    svg += '</svg>';
    return svg;
  }

  /**
   * Draw high-contrast piece-swap and 3-cycle arrows directly on the 3x3 top face:
   * - Purple (#7C3AED) double-headed arrows = Corner swaps
   * - Rose/Crimson (#E11D48) arrows = Edge swaps / 3-cycles
   * Adjacent corner swaps gently bow outward so they never collide with middle edge nodes.
   */
  function renderSwapOverlay(swapInfo, innerStart, cell, uid) {
    const pos = {
      BL: [innerStart + cell * 0.5, innerStart + cell * 0.5], // (61, 61)
      BR: [innerStart + cell * 2.5, innerStart + cell * 0.5], // (157, 61)
      FL: [innerStart + cell * 0.5, innerStart + cell * 2.5], // (61, 157)
      FR: [innerStart + cell * 2.5, innerStart + cell * 2.5], // (157, 157)
      B:  [innerStart + cell * 1.5, innerStart + cell * 0.5], // (109, 61)
      R:  [innerStart + cell * 2.5, innerStart + cell * 1.5], // (157, 109)
      F:  [innerStart + cell * 1.5, innerStart + cell * 2.5], // (109, 157)
      L:  [innerStart + cell * 0.5, innerStart + cell * 1.5]  // (61, 109)
    };

    const cornerColor = '#7C3AED';
    const edgeColor = '#E11D48';
    const targetColor = '#B91C1C';

    let g = `<defs>
      <marker id="sw-ce-${uid}" viewBox="0 0 12 12" refX="7.5" refY="6" markerWidth="5.4" markerHeight="5.4" orient="auto">
        <path d="M1,1.2 L11,6 L1,10.8 L3.4,6 Z" fill="${cornerColor}" stroke="#FFFFFF" stroke-width="0.9" stroke-linejoin="round"/>
      </marker>
      <marker id="sw-cs-${uid}" viewBox="0 0 12 12" refX="4.5" refY="6" markerWidth="5.4" markerHeight="5.4" orient="auto">
        <path d="M11,1.2 L1,6 L11,10.8 L8.6,6 Z" fill="${cornerColor}" stroke="#FFFFFF" stroke-width="0.9" stroke-linejoin="round"/>
      </marker>
      <marker id="sw-ee-${uid}" viewBox="0 0 12 12" refX="7.5" refY="6" markerWidth="5.4" markerHeight="5.4" orient="auto">
        <path d="M1,1.2 L11,6 L1,10.8 L3.4,6 Z" fill="${edgeColor}" stroke="#FFFFFF" stroke-width="0.9" stroke-linejoin="round"/>
      </marker>
      <marker id="sw-es-${uid}" viewBox="0 0 12 12" refX="4.5" refY="6" markerWidth="5.4" markerHeight="5.4" orient="auto">
        <path d="M11,1.2 L1,6 L11,10.8 L8.6,6 Z" fill="${edgeColor}" stroke="#FFFFFF" stroke-width="0.9" stroke-linejoin="round"/>
      </marker>
    </defs>`;

    const involvedCorners = new Set();
    const involvedEdges = new Set();

    function drawArrow(fromKey, toKey, kind, bi, highlight) {
      const p1 = pos[fromKey];
      const p2 = pos[toKey];
      if (!p1 || !p2) return '';
      const dx = p2[0] - p1[0];
      const dy = p2[1] - p1[1];
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist;
      const uy = dy / dist;

      // Trim endpoints so arrowheads sit squarely inside sticker cells
      const padStart = bi ? 11 : 10;
      const padEnd = 12;
      const x1 = p1[0] + ux * padStart;
      const y1 = p1[1] + uy * padStart;
      const x2 = p2[0] - ux * padEnd;
      const y2 = p2[1] - uy * padEnd;

      const strokeCol = kind === 'corner' ? cornerColor : (highlight ? targetColor : edgeColor);
      const strokeW = highlight ? 6.2 : 5.2;
      const haloW = highlight ? 10.5 : 9.2;
      const mEnd = kind === 'corner' ? `url(#sw-ce-${uid})` : `url(#sw-ee-${uid})`;
      const mStart = bi ? (kind === 'corner' ? `url(#sw-cs-${uid})` : `url(#sw-es-${uid})`) : '';

      // Check if adjacent corner swap (horizontal or vertical along outer ring) -> gentle outward curve to clear middle edge!
      const isAdjCorner = kind === 'corner' && (Math.abs(dx) < 1 || Math.abs(dy) < 1);
      let dPath = '';
      if (isAdjCorner) {
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        const center = innerStart + cell * 1.5; // 109
        // Push control point slightly outward away from center (109, 109)
        const outX = Math.abs(dy) < 1 ? 0 : (mx > center ? 20 : -20);
        const outY = Math.abs(dx) < 1 ? 0 : (my > center ? 20 : -20);
        dPath = `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${(mx + outX).toFixed(1)} ${(my + outY).toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
      } else {
        dPath = `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
      }

      const startAttr = mStart ? ` marker-start="${mStart}"` : '';
      return `
        <path d="${dPath}" fill="none" stroke="#FFFFFF" stroke-width="${haloW}" stroke-linecap="round" opacity="0.94"/>
        <path d="${dPath}" fill="none" stroke="${strokeCol}" stroke-width="${strokeW}" stroke-linecap="round"${startAttr} marker-end="${mEnd}"/>
      `;
    }

    // Highlight rings on participating cells first (subtle tactile target dots)
    (swapInfo.corners || []).forEach((c) => {
      involvedCorners.add(c.from);
      involvedCorners.add(c.to);
    });
    (swapInfo.edges || []).forEach((e) => {
      involvedEdges.add(e.from);
      involvedEdges.add(e.to);
    });

    involvedCorners.forEach((k) => {
      const p = pos[k];
      g += `<circle cx="${p[0]}" cy="${p[1]}" r="6.5" fill="${cornerColor}" stroke="#FFFFFF" stroke-width="2.2" opacity="0.92"/>`;
    });
    involvedEdges.forEach((k) => {
      const p = pos[k];
      g += `<circle cx="${p[0]}" cy="${p[1]}" r="5.8" fill="${edgeColor}" stroke="#FFFFFF" stroke-width="2.2" opacity="0.92"/>`;
    });

    // Draw corner arrows, then edge arrows on top (each with white halo for clean crossings)
    (swapInfo.corners || []).forEach((c) => {
      g += drawArrow(c.from, c.to, 'corner', c.bi !== false, false);
    });
    (swapInfo.edges || []).forEach((e) => {
      g += drawArrow(e.from, e.to, 'edge', !!e.bi, !!e.highlight);
    });

    return g;
  }

  function renderMoveOverlay(digit, innerStart, innerEnd, cell, uid) {
    const color = '#DC2626';
    const bandFill = 'rgba(220, 38, 38, 0.26)';
    const midX = innerStart + cell * 1.5;
    const midY = innerStart + cell * 1.5;
    const leftX = innerStart + cell * 0.5;
    const rightX = innerStart + cell * 2.5;
    const frontY = innerStart + cell * 2.5;

    let g = `<defs>
      <marker id="arr-${digit}-${uid}" viewBox="0 0 12 12" refX="7" refY="6" markerWidth="6.5" markerHeight="6.5" orient="auto">
        <path d="M1,1 L11,6 L1,11 L3.4,6 Z" fill="${color}"/>
      </marker>
    </defs>`;

    if (digit === '4' || digit === '1') {
      g += `<rect x="${innerStart + cell * 2}" y="${innerStart - 4}" width="${cell + 4}" height="${cell * 3 + 8}" rx="8" fill="${bandFill}" stroke="${color}" stroke-width="3"/>`;
      const y1 = digit === '4' ? innerEnd - 14 : innerStart + 14;
      const y2 = digit === '4' ? innerStart + 14 : innerEnd - 14;
      g += `<line x1="${rightX}" y1="${y1}" x2="${rightX}" y2="${y2}" stroke="#FFFFFF" stroke-width="9" stroke-linecap="round" opacity="0.92"/>`;
      g += `<line x1="${rightX}" y1="${y1}" x2="${rightX}" y2="${y2}" stroke="${color}" stroke-width="5" stroke-linecap="round" marker-end="url(#arr-${digit}-${uid})"/>`;
    } else if (digit === '7' || digit === '8') {
      g += `<rect x="${innerStart - 4}" y="${innerStart - 4}" width="${cell + 4}" height="${cell * 3 + 8}" rx="8" fill="${bandFill}" stroke="${color}" stroke-width="3"/>`;
      const y1 = digit === '8' ? innerEnd - 14 : innerStart + 14;
      const y2 = digit === '8' ? innerStart + 14 : innerEnd - 14;
      g += `<line x1="${leftX}" y1="${y1}" x2="${leftX}" y2="${y2}" stroke="#FFFFFF" stroke-width="9" stroke-linecap="round" opacity="0.92"/>`;
      g += `<line x1="${leftX}" y1="${y1}" x2="${leftX}" y2="${y2}" stroke="${color}" stroke-width="5" stroke-linecap="round" marker-end="url(#arr-${digit}-${uid})"/>`;
    } else if (digit === '2' || digit === '5') {
      g += `<rect x="${innerStart - 4}" y="${innerStart - 4}" width="${cell * 3 + 8}" height="${cell * 3 + 8}" rx="10" fill="${bandFill}" stroke="${color}" stroke-width="3"/>`;
      const pathD = digit === '2'
        ? `M ${midX + 44} ${midY + 26} A 50 50 0 0 1 ${midX - 42} ${midY + 28}`
        : `M ${midX - 44} ${midY + 26} A 50 50 0 0 0 ${midX + 42} ${midY + 28}`;
      const pathTop = digit === '2'
        ? `M ${midX - 42} ${midY - 26} A 50 50 0 0 1 ${midX + 40} ${midY - 28}`
        : `M ${midX + 42} ${midY - 26} A 50 50 0 0 0 ${midX - 40} ${midY - 28}`;
      g += `<path d="${pathD}" fill="none" stroke="#FFFFFF" stroke-width="9" stroke-linecap="round" opacity="0.92"/>`;
      g += `<path d="${pathD}" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round" marker-end="url(#arr-${digit}-${uid})"/>`;
      g += `<path d="${pathTop}" fill="none" stroke="#FFFFFF" stroke-width="8" stroke-linecap="round" opacity="0.88"/>`;
      g += `<path d="${pathTop}" fill="none" stroke="${color}" stroke-width="4.2" stroke-linecap="round" marker-end="url(#arr-${digit}-${uid})"/>`;
    } else if (digit === '6' || digit === '3') {
      g += `<rect x="${innerStart - 4}" y="${innerStart + cell * 2}" width="${cell * 3 + 8}" height="${cell + 4}" rx="8" fill="${bandFill}" stroke="${color}" stroke-width="3"/>`;
      const x1 = digit === '6' ? innerStart + 16 : innerEnd - 16;
      const x2 = digit === '6' ? innerEnd - 16 : innerStart + 16;
      g += `<line x1="${x1}" y1="${frontY}" x2="${x2}" y2="${frontY}" stroke="#FFFFFF" stroke-width="9" stroke-linecap="round" opacity="0.92"/>`;
      g += `<line x1="${x1}" y1="${frontY}" x2="${x2}" y2="${frontY}" stroke="${color}" stroke-width="5" stroke-linecap="round" marker-end="url(#arr-${digit}-${uid})"/>`;
    }

    g += `<g>
      <circle cx="${midX}" cy="${midY}" r="18" fill="${color}" stroke="#FFFFFF" stroke-width="3"/>
      <text x="${midX}" y="${midY + 6.5}" text-anchor="middle" fill="#FFFFFF" font-size="19" font-weight="900" font-family="sans-serif">${digit}</text>
    </g>`;

    return g;
  }

  function renderReorientOverlay(rot, uid) {
    const color = '#D97706';
    const label = rot === 'y2' ? '整顆轉 180°' : (rot === "y'" ? '整顆逆轉 90°' : '整顆順轉 90°');
    const arc = rot === "y'"
      ? 'M 176 110 A 66 66 0 0 0 110 44'
      : 'M 44 110 A 66 66 0 0 1 176 110';
    return `<defs>
      <marker id="arr-rot-${uid}" viewBox="0 0 12 12" refX="7" refY="6" markerWidth="6.5" markerHeight="6.5" orient="auto">
        <path d="M1,1 L11,6 L1,11 L3.4,6 Z" fill="${color}"/>
      </marker>
    </defs>
    <rect x="28" y="28" width="164" height="164" rx="16" fill="rgba(254, 243, 199, 0.32)" stroke="${color}" stroke-width="3" stroke-dasharray="8 5"/>
    <path d="${arc}" fill="none" stroke="#FFFFFF" stroke-width="8" stroke-linecap="round" opacity="0.92"/>
    <path d="${arc}" fill="none" stroke="${color}" stroke-width="4.5" stroke-linecap="round" marker-end="url(#arr-rot-${uid})"/>
    <rect x="52" y="96" width="116" height="28" rx="14" fill="${color}" stroke="#FFFFFF" stroke-width="2.5"/>
    <text x="110" y="114.5" text-anchor="middle" fill="#FFFFFF" font-size="13" font-weight="900" font-family="sans-serif">${label}</text>`;
  }

  /**
   * Render 4 side-face 3x3 grids (Front, Left, Right, Back) with explicit detection of:
   * - Full 3-in-a-row bar (整排完整)
   * - 2-sticker connected block on left or right (左 2 連色 / 右 2 連色)
   * - Same-color headlights (同色雙眼)
   */
  function renderSideViewsHTML(cube, opts) {
    const sides = cube.getSideViews();
    const isDark = !!(opts && opts.dark);
    const order = [
      { key: 'front', label: '正面', isFront: true },
      { key: 'left',  label: '左面', isFront: false },
      { key: 'right', label: '右面', isFront: false },
      { key: 'back',  label: '背面', isFront: false }
    ];

    function classifyTopRow(arr) {
      const a = arr[0], b = arr[1], c = arr[2];
      if (a === b && b === c) return { cls: 'full', text: '整排完整' };
      if (a === b) return { cls: 'pair', text: '左 2 連色' };
      if (b === c) return { cls: 'pair', text: '右 2 連色' };
      if (a === c) return { cls: 'hl', text: '同色雙眼' };
      return { cls: 'none', text: '無連色' };
    }

    function miniFaceSVG(arr, tag) {
      const cSize = 18;
      const gap = 2;
      const pad = 4;
      const total = pad * 2 + cSize * 3 + gap * 2; // 66
      let s = `<svg width="56" height="56" viewBox="0 0 ${total} ${total}" aria-hidden="true">`;
      s += `<rect x="0" y="0" width="${total}" height="${total}" rx="6" fill="#0F172A"/>`;
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          const x = pad + c * (cSize + gap);
          const y = pad + r * (cSize + gap);
          const fill = STICKER_HEX[arr[r * 3 + c]] || '#CBD5E1';
          const opacity = r === 0 ? '1' : '0.42';
          s += `<rect x="${x}" y="${y}" width="${cSize}" height="${cSize}" rx="3" fill="${fill}" opacity="${opacity}"/>`;
        }
      }
      if (tag.text === '整排完整') {
        s += `<rect x="${pad - 1.5}" y="${pad - 1.5}" width="${cSize * 3 + gap * 2 + 3}" height="${cSize + 3}" rx="4" fill="none" stroke="#10B981" stroke-width="2.6"/>`;
      } else if (tag.text === '左 2 連色') {
        s += `<rect x="${pad - 1.5}" y="${pad - 1.5}" width="${cSize * 2 + gap + 3}" height="${cSize + 3}" rx="4" fill="none" stroke="#F59E0B" stroke-width="2.6"/>`;
      } else if (tag.text === '右 2 連色') {
        s += `<rect x="${pad + cSize + gap - 1.5}" y="${pad - 1.5}" width="${cSize * 2 + gap + 3}" height="${cSize + 3}" rx="4" fill="none" stroke="#F59E0B" stroke-width="2.6"/>`;
      } else if (tag.text === '同色雙眼') {
        s += `<rect x="${pad - 1.5}" y="${pad - 1.5}" width="${cSize + 3}" height="${cSize + 3}" rx="4" fill="none" stroke="#38BDF8" stroke-width="2.4"/>`;
        s += `<rect x="${pad + (cSize + gap) * 2 - 1.5}" y="${pad - 1.5}" width="${cSize + 3}" height="${cSize + 3}" rx="4" fill="none" stroke="#38BDF8" stroke-width="2.4"/>`;
      }
      s += '</svg>';
      return s;
    }

    const title = (opts && opts.title) || '四面側面展開圖（亮色為第三層頂排）';
    const items = order.map((o) => {
      const arr = sides[o.key];
      const tag = classifyTopRow(arr);
      return `<div class="side-face-item ${o.isFront ? 'is-front' : ''}">
        <span class="side-face-label">${o.label}</span>
        ${miniFaceSVG(arr, tag)}
        <span class="side-face-tag ${tag.cls}">${tag.text}</span>
      </div>`;
    }).join('');

    return `<div class="side-views-box ${isDark ? 'is-dark' : ''}">
      <div class="side-views-title"><span>${title}</span></div>
      <div class="side-views-row">${items}</div>
    </div>`;
  }

  function renderSwapKeyStrip(isDark) {
    return `<div class="swap-key-strip ${isDark ? 'is-dark' : ''}">
      <div class="swap-key-item">
        <span class="swap-key-swatch is-corner"></span>
        <span><strong>紫箭頭</strong>＝角塊交換</span>
      </div>
      <div class="swap-key-item">
        <span class="swap-key-swatch is-edge"></span>
        <span><strong>紅箭頭</strong>＝邊塊交換／循環</span>
      </div>
    </div>`;
  }

  function renderSwapDetailPills(swapInfo) {
    if (!swapInfo) return '';
    const hasCorners = swapInfo.corners && swapInfo.corners.length > 0;
    const hasEdges = swapInfo.edges && swapInfo.edges.length > 0;
    return `<div class="swap-badge-stack">
      <div class="swap-row-pill ${hasCorners ? 'is-corner' : 'is-neutral'}">
        <span class="swap-dot"></span>
        <span><strong>角塊：</strong>${swapInfo.cornerText}</span>
      </div>
      <div class="swap-row-pill ${hasEdges ? 'is-edge' : 'is-neutral'}">
        <span class="swap-dot"></span>
        <span><strong>邊塊：</strong>${swapInfo.edgeText}</span>
      </div>
    </div>`;
  }

  function renderStageMiniIcon(stageId) {
    let scId = 's1-line';
    let mode = 'cross';
    if (stageId === 'stage2') { scId = 's2-headlights'; mode = 'oll'; }
    else if (stageId === 'shortcut') { scId = 'sc-y'; mode = 'pll'; }
    else if (stageId === 'stage3') { scId = 's3-one-hl'; mode = 'pll'; }
    else if (stageId === 'stage4') { scId = 's4-cw'; mode = 'pll'; }
    const sc = getScenarioById(scId);
    const cube = createInitialCube(sc);
    return `<div class="stage-mini-mat">${renderTopDownSVG(cube, {
      size: 54,
      viewMode: mode,
      swapInfo: sc.swapInfo || null
    })}</div>`;
  }

  // ==================== LEGEND MODAL ====================
  function renderLegendItems(container) {
    const order = ['1', '5', '2', '6', '3', '7', '4', '8'];
    container.innerHTML = order.map((d) => {
      const m = MOVE_META[d];
      return `<div class="legend-item">
        <div class="legend-num">${m.num}</div>
        <div class="legend-info">
          <div class="legend-desc">${m.desc}</div>
          <div class="legend-letter">${m.name}（${m.letter}）</div>
        </div>
      </div>`;
    }).join('');
  }

  function openLegend() {
    legendModal.classList.remove('hidden');
  }

  function closeLegend() {
    legendModal.classList.add('hidden');
  }

  // ==================== VIEWS ====================

  function renderHome() {
    stopAutoPlay();
    cleanupHome3D();
    topbarTitleEl.textContent = '第三層還原教學';
    mainEl.classList.remove('has-bottom-bar');

    const stageCards = STAGES.map((st) => {
      const isSc = st.id === 'shortcut';
      return `<button class="stage-card" data-stage="${st.id}" type="button" data-open-stage="${st.id}">
        ${renderStageMiniIcon(st.id)}
        <div class="stage-card-body">
          <div class="stage-card-top">
            <span class="stage-tag">${st.shortTitle}</span>
            <span class="step-count-pill">${st.countLabel}</span>
            ${isSc ? '<span class="stage-new-pill">NEW · 含 Y 型</span>' : ''}
          </div>
          <div class="stage-card-title">${st.title}</div>
          <p class="stage-card-sub">${st.subtitle}</p>
        </div>
        <svg class="stage-arrow" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
          <path d="M9 18l6-6-6-6" />
        </svg>
      </button>`;
    }).join('');

    mainEl.innerHTML = `
      <section class="hero-studio" aria-label="首頁立體方塊與簡介">
        <div class="hero-studio-top">
          <span class="hero-eyebrow">✨ 數字 1～8 · 單步跟轉 · 交換圖解</span>
          <h1>三階魔術方塊・第三層互動教學</h1>
          <p>頂面完成後每個情境皆標示「角塊／邊塊交換箭頭」，照著「下一步」逐下 90° 跟轉就能六面完成！</p>
        </div>
        <div class="hero-3d-slot">
          <div id="home-3d-mount"></div>
        </div>
      </section>

      <div class="section-heading">
        <span>直接選擇目前進度階段</span>
        <span>共 ${SCENARIOS.length} 種已驗證情境</span>
      </div>

      ${renderSwapKeyStrip(false)}

      <div class="stage-list">${stageCards}</div>

      <details class="home-legend-details">
        <summary class="home-legend-summary">
          <span>📖 數字 1～8 旋轉速查（數字為主，字母為輔）</span>
          <svg class="chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 9l6 6 6-6"/></svg>
        </summary>
        <div class="home-legend-body">
          <div id="home-legend-grid" class="legend-grid"></div>
        </div>
      </details>

      <p class="footer-credit">三階魔術方塊第三層互動教學 · 全數 ${SCENARIOS.length} 種情境經 54 面塊引擎驗證</p>
    `;

    const mount3DEl = document.getElementById('home-3d-mount');
    if (mount3DEl && Cube3D) {
      home3DController = Cube3D.mountInteractiveShowcase(mount3DEl);
    }

    renderLegendItems(document.getElementById('home-legend-grid'));
    mainEl.querySelectorAll('[data-open-stage]').forEach((btn) => {
      btn.addEventListener('click', () => navigateToStage(btn.dataset.openStage));
    });
  }

  function renderStageView() {
    stopAutoPlay();
    cleanupHome3D();
    const stage = getStageById(state.stageId);
    if (!stage) return navigateToHome();

    topbarTitleEl.textContent = `${stage.shortTitle}：${stage.title}`;
    mainEl.classList.remove('has-bottom-bar');

    const allInStage = getScenariosByStage(stage.id);
    const mainScenarios = allInStage.filter((s) => !s.isSupplement);
    const suppScenarios = allInStage.filter((s) => s.isSupplement);

    const tabsHTML = STAGES.map((st) => `
      <button class="stage-tab ${st.id === stage.id ? 'active' : ''}" type="button" data-open-stage="${st.id}">
        ${st.shortTitle}·${st.title.replace(/（.*）/, '')}
      </button>
    `).join('');

    const isPostOLL = stage.viewMode === 'pll';

    function renderScenarioCard(sc) {
      const startCube = createInitialCube(sc);

      // Rich card with Piece Swap Arrows + Plain-Chinese Breakdown + 4-Side Strip for ALL Post-OLL cases!
      if (isPostOLL && sc.swapInfo) {
        const sideHTML = renderSideViewsHTML(startCube, {
          title: '側面連色對照（亮色為第三層頂排）'
        });
        return `<button class="scenario-card is-rich" type="button" data-open-scenario="${sc.id}">
          <div class="scenario-card-header">
            <div class="scenario-card-title">${sc.name}</div>
            <div class="scenario-card-meta-inline">
              <span class="step-count-pill">${sc.moveCount} 步</span>
            </div>
          </div>
          <div class="scenario-card-body-rich">
            <div class="diagram-mat">
              ${renderTopDownSVG(startCube, { size: 118, viewMode: stage.viewMode, swapInfo: sc.swapInfo })}
              <span class="front-label compact">▲ 正面朝自己</span>
            </div>
            <div class="swap-detail-col">
              <div class="swap-summary-headline">${sc.swapInfo.summary}</div>
              ${renderSwapDetailPills(sc.swapInfo)}
              <div class="scenario-card-cue">${sc.shortCue}</div>
            </div>
          </div>
          ${sideHTML}
        </button>`;
      }

      // Stage 1 & Stage 2 crisp 2-column dark-mat cards
      return `<button class="scenario-card" type="button" data-open-scenario="${sc.id}">
        <div class="scenario-card-title">${sc.name}</div>
        <div class="diagram-mat">
          ${renderTopDownSVG(startCube, { size: 118, viewMode: stage.viewMode })}
          <span class="front-label compact">▲ 正面朝自己</span>
        </div>
        <div class="scenario-card-cue">${sc.shortCue}</div>
        <div class="scenario-card-meta">
          <span class="step-count-pill">${sc.moveCount} 步</span>
        </div>
      </button>`;
    }

    const shortcutBtn = stage.shortcutPrompt
      ? `<button class="shortcut-callout" type="button" data-open-stage="shortcut">
          <span>⚡ 黃色頂面已經全黃？先打開「一步完成捷徑（J / N / Y 型）」直接收尾！</span>
          <span>→</span>
        </button>`
      : '';

    const suppHTML = suppScenarios.length > 0
      ? `<details class="supplement-details" id="supp-accordion" ${state.supplementOpen ? 'open' : ''}>
          <summary class="supplement-summary">
            <span>補充教學：想先把「同色雙眼」中間補滿（3 種位置）</span>
            <svg class="chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 9l6 6 6-6"/></svg>
          </summary>
          <div class="supplement-content">
            <p class="supplement-intro">就算中間還沒補滿，也可直接點上方「1. 已有一面同色雙眼」換角；若你習慣先補滿一整面再換角，請依目標邊塊位置挑選：</p>
            <div class="scenario-grid single-col">
              ${suppScenarios.map(renderScenarioCard).join('')}
            </div>
          </div>
        </details>`
      : '';

    mainEl.innerHTML = `
      <nav class="stage-tabs" aria-label="切換階段">${tabsHTML}</nav>
      <section class="stage-banner" data-stage="${stage.id}">
        <div class="stage-banner-head">
          <h1>${stage.shortTitle}：${stage.title}</h1>
          <span class="step-count-pill">${stage.countLabel}</span>
        </div>
        <p>${stage.subtitle}。點選與手上實體方塊最相符的圖案：</p>
        ${shortcutBtn}
      </section>

      ${isPostOLL ? renderSwapKeyStrip(false) : ''}

      <div class="scenario-grid ${isPostOLL ? 'single-col' : ''}">
        ${mainScenarios.map(renderScenarioCard).join('')}
      </div>

      ${suppHTML}
    `;

    mainEl.querySelectorAll('[data-open-stage]').forEach((btn) => {
      btn.addEventListener('click', () => navigateToStage(btn.dataset.openStage));
    });
    mainEl.querySelectorAll('[data-open-scenario]').forEach((btn) => {
      btn.addEventListener('click', () => navigateToScenario(btn.dataset.openScenario));
    });
    const acc = document.getElementById('supp-accordion');
    if (acc) {
      acc.addEventListener('toggle', () => { state.supplementOpen = acc.open; });
    }
  }

  function renderFormulaChipsHTML(scenario, currentStepIdx) {
    const tl = scenario.timeline;
    let html = '';
    let i = 0;
    while (i < tl.length) {
      const step = tl[i];
      const stepPos = i + 1;
      const renderChip = (s, pos) => {
        const isCurrent = currentStepIdx === pos;
        const isDone = currentStepIdx > pos;
        if (s.type === 'reorient') {
          const label = s.rot === 'y2' ? '轉180°' : (s.rot === "y'" ? '逆轉90°' : '順轉90°');
          return `<button type="button" class="move-chip is-reorient-chip ${isCurrent ? 'is-current' : ''} ${isDone ? 'is-done' : ''}" data-jump-step="${pos}">${label}</button>`;
        }
        return `<button type="button" class="move-chip ${isCurrent ? 'is-current' : ''} ${isDone ? 'is-done' : ''}" data-jump-step="${pos}" title="第 ${pos} 步：${s.move} (${s.meta.letter})">${s.move}</button>`;
      };

      if (step.type === 'move' && step.pairInfo && step.pairInfo.part === 1 && i + 1 < tl.length) {
        html += `<span class="pair-group">${renderChip(tl[i], stepPos)}${renderChip(tl[i + 1], stepPos + 1)}</span>`;
        i += 2;
      } else {
        html += renderChip(step, stepPos);
        i += 1;
      }
    }
    return html;
  }

  function toggleAutoPlay(totalSteps, sc) {
    if (state.isAutoPlaying) {
      stopAutoPlay();
      renderPlayerView();
      return;
    }
    if (state.stepIdx > totalSteps) {
      state.stepIdx = 0;
    }
    state.isAutoPlaying = true;
    // Immediately advance one step if currently on Hold
    if (state.stepIdx === 0) {
      state.stepIdx = 1;
    }
    renderPlayerView();

    autoPlayTimer = setInterval(() => {
      if (state.stepIdx >= totalSteps + 1) {
        stopAutoPlay();
        renderPlayerView();
        return;
      }
      // Pause right when landing on a reorient node so the user has time to turn the whole cube
      const nextIdx = state.stepIdx + 1;
      state.stepIdx = nextIdx;
      const nextActive = (nextIdx >= 1 && nextIdx <= totalSteps) ? sc.timeline[nextIdx - 1] : null;
      if (nextIdx > totalSteps || (nextActive && nextActive.type === 'reorient')) {
        stopAutoPlay();
      }
      renderPlayerView();
    }, 1350);
  }

  function renderPlayerView() {
    cleanupHome3D();
    const sc = getScenarioById(state.scenarioId);
    if (!sc) return navigateToHome();
    const stage = getStageById(sc.stageId);
    const totalSteps = sc.timeline.length;
    const idx = state.stepIdx;

    topbarTitleEl.textContent = sc.name;
    mainEl.classList.add('has-bottom-bar');

    const isHold = idx === 0;
    const isDone = idx === totalSteps + 1;
    const activeStep = (!isHold && !isDone) ? sc.timeline[idx - 1] : null;

    const cubeToShow = isDone ? state.snapshots[totalSteps] : state.snapshots[Math.max(0, idx - 1)];
    const pct = isHold ? 0 : (isDone ? 100 : Math.round(((idx - 1) / totalSteps) * 100));

    const p1Cls = isHold ? 'active' : 'done';
    const p2Cls = (!isHold && !isDone) ? 'active' : (isDone ? 'done' : '');
    const p3Cls = isDone ? 'active' : '';

    // Show swap arrows on Hold step for all post-OLL scenarios (toggleable!)
    const canToggleSwap = isHold && !!sc.swapInfo;
    const showSwapNow = canToggleSwap && state.showSwapArrows;

    // Side views (always on Hold / Reorient / Done for PLL stages, and toggleable during moves)
    const shouldShowSideViews = stage.showSideViews && (isHold || isDone || (activeStep && activeStep.type === 'reorient') || state.showSidesDuringMoves);
    const sideViewsHTML = shouldShowSideViews
      ? renderSideViewsHTML(cubeToShow, {
          dark: true,
          title: isDone ? '完成後四面確認' : '四面側面展開圖（比對實體方塊的連色與雙眼）'
        })
      : '';

    // Toolbar inside dark visual studio
    let toolbarHTML = '';
    if (canToggleSwap) {
      toolbarHTML = `<div class="visual-toolbar">
        ${renderSwapKeyStrip(true)}
        <button type="button" id="btn-toggle-swap" class="toggle-chip ${state.showSwapArrows ? 'is-on' : ''}">
          <span>${state.showSwapArrows ? '🟣 交換箭頭：顯示' : '⚪ 交換箭頭：隱藏'}</span>
        </button>
      </div>`;
    } else if (stage.showSideViews && activeStep && activeStep.type === 'move') {
      toolbarHTML = `<div class="visual-toolbar" style="justify-content:flex-end;">
        <button type="button" id="btn-toggle-sides" class="toggle-chip ${state.showSidesDuringMoves ? 'is-on' : ''}">
          <span>${state.showSidesDuringMoves ? '👁 隱藏四面展開圖' : '👁 顯示四面展開圖'}</span>
        </button>
      </div>`;
    }

    // Piece Swap Breakdown Callout Card (shown on Step 1 Hold for all Post-OLL scenarios)
    const swapCalloutHTML = (isHold && sc.swapInfo)
      ? `<section class="swap-callout-card">
          <div class="swap-callout-head">
            <span class="swap-callout-title">🎯 交換位置圖解：${sc.swapInfo.summary}</span>
          </div>
          ${renderSwapDetailPills(sc.swapInfo)}
          ${sc.swapInfo.note ? `<p class="swap-callout-note">💡 ${sc.swapInfo.note}</p>` : ''}
        </section>`
      : '';

    // Instruction card body
    let instructionHTML = '';
    if (isHold) {
      instructionHTML = `
        <section class="instruction-card">
          <h2 class="instruction-title">步驟 1：怎麼拿（先確認正面）</h2>
          <p style="margin:0 0 8px;font-size:14px;font-weight:800;color:#1D4ED8;">${sc.holdTitle}</p>
          <ul class="bullet-list">
            ${sc.holdBullets.map((b) => `<li>${b}</li>`).join('')}
          </ul>
          <div class="tip-box">
            <strong>本次完整解法：</strong>共 <strong>${sc.moveCount}</strong> 個 90° 動作。確認手上圖案跟上方一致後，按「開始跟著轉」！
          </div>
        </section>
      `;
    } else if (isDone) {
      const nextStageBtn = stage.nextStageId
        ? `<button class="btn btn-primary is-good" type="button" id="btn-go-next-stage">${stage.nextStageLabel} →</button>`
        : `<button class="btn btn-primary is-good" type="button" id="btn-go-home-done">🎉 完成！回到首頁</button>`;

      const extraShortcutBtn = stage.id === 'stage2'
        ? `<button class="btn btn-outline" type="button" id="btn-go-shortcut">⚡ 先看「一步完成捷徑（J / N / Y 型）」</button>`
        : '';

      const extraStage3Btn = sc.isSupplement
        ? `<button class="btn btn-primary is-good" type="button" id="btn-go-s3-main">補滿完成！前往「1. 已有一面同色雙眼」→</button>`
        : '';

      instructionHTML = `
        <section class="instruction-card is-done">
          <h2 class="instruction-title">步驟 3：轉完看哪裡</h2>
          <p style="margin:0 0 8px;font-size:15px;font-weight:900;color:#059669;">${sc.doneTitle}</p>
          <ul class="bullet-list">
            ${sc.doneChecks.map((b) => `<li>${b}</li>`).join('')}
          </ul>
          ${sc.tip ? `<div class="tip-box"><strong>💡 小提醒：</strong>${sc.tip}</div>` : ''}
          <div class="done-next-actions">
            ${sc.isSupplement ? extraStage3Btn : nextStageBtn}
            ${extraShortcutBtn}
          </div>
        </section>
      `;
    } else if (activeStep.type === 'reorient') {
      instructionHTML = `
        <section class="instruction-card is-reorient">
          <span class="reorient-badge">🔄 換正面 / 重新比對提醒</span>
          <h2 class="instruction-title">${activeStep.title}</h2>
          <p style="margin:0 0 6px;font-size:13.5px;color:#78350F;font-weight:700;">${activeStep.desc}</p>
          <p style="margin:0;font-size:13.5px;color:#451A03;">${activeStep.hint}</p>
        </section>
      `;
    } else {
      const m = activeStep.meta;
      const moveOrdinal = sc.timeline.slice(0, idx).filter((s) => s.type === 'move').length;
      instructionHTML = `
        <section class="instruction-card is-move">
          <div class="move-hero">
            <div class="move-digit-box">
              <span class="move-digit-num">${m.num}</span>
              <span class="move-digit-letter">${m.letter}</span>
            </div>
            <div class="move-details">
              <div class="move-seg-label">${activeStep.segmentLabel} · 第 ${moveOrdinal} / ${sc.moveCount} 動</div>
              <div class="move-desc-main">${m.desc}</div>
              <div class="move-desc-sub">${m.name}（${m.letter}）· 單次 90° 轉動</div>
              ${activeStep.pairInfo ? `<span class="pair-tag">180° 連續轉：${activeStep.pairInfo.label}</span>` : ''}
            </div>
          </div>
        </section>
      `;
    }

    let progressLabel = '準備開始（確認拿法與交換位置）';
    if (isDone) progressLabel = `已完成全部 ${sc.moveCount} 步`;
    else if (activeStep && activeStep.type === 'reorient') progressLabel = `第 ${idx} / ${totalSteps} 節點 · 調整正面`;
    else if (activeStep) progressLabel = `第 ${idx} / ${totalSteps} 步 · 請跟著箭頭轉 90°`;

    const nextBtnLabel = isHold
      ? '開始跟著轉 →'
      : (idx === totalSteps ? '轉完了，看結果 ✓' : (activeStep && activeStep.type === 'reorient' ? '已轉好正面，下一步 →' : '下一步 →'));

    mainEl.innerHTML = `
      <section class="player-header-card">
        <div class="player-header-top">
          <div>
            <div class="player-stage-crumb">${stage.shortTitle} · ${stage.title}</div>
            <h1 class="player-case-title">${sc.name}</h1>
          </div>
          <div class="scenario-card-meta-inline">
            <span class="step-count-pill">共 ${sc.moveCount} 步</span>
          </div>
        </div>
        <div class="phase-stepper" aria-label="教學進度">
          <div class="phase-pill ${p1Cls}">1. 怎麼拿</div>
          <div class="phase-pill ${p2Cls}">2. 怎麼轉</div>
          <div class="phase-pill ${p3Cls}">3. 轉完看哪裡</div>
        </div>
      </section>

      <section class="visual-studio">
        <div class="progress-bar-wrap">
          <div class="progress-meta">
            <span>${progressLabel}</span>
            <span>${pct}%</span>
          </div>
          <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
        </div>
        ${toolbarHTML}
        <div class="player-visual-dual">
          ${Cube3D ? Cube3D.renderFixedTeachingCubeHTML(cubeToShow, { viewMode: stage.viewMode, activeStep }) : ''}
          <div class="cube-diagram-wrap">
            ${renderTopDownSVG(cubeToShow, {
              size: 158,
              viewMode: stage.viewMode,
              activeStep,
              swapInfo: showSwapNow ? sc.swapInfo : null
            })}
            <span class="front-label compact">▲ 正面朝自己</span>
          </div>
        </div>
        ${sideViewsHTML}
      </section>

      ${swapCalloutHTML}
      ${instructionHTML}

      <section class="formula-card">
        <div class="formula-card-head">
          <span class="formula-card-title">完整數字步驟（點任意數字可跳轉）</span>
          <span class="step-count-pill">${sc.moveCount} 步</span>
        </div>
        <div class="formula-chips">${renderFormulaChipsHTML(sc, idx)}</div>
        <p class="mnemonic-text"><strong>口訣：</strong>${sc.mnemonic}</p>
      </section>

      <div class="bottom-bar" role="region" aria-label="步驟操作列">
        <div class="controls-primary-row">
          <button id="btn-prev" class="btn btn-outline" type="button" ${idx === 0 ? 'disabled' : ''}>← 上一步</button>
          <button id="btn-next" class="btn btn-primary ${isDone ? 'is-good' : ''}" type="button" ${isDone ? 'disabled' : ''}>${isDone ? '已完成 ✓' : nextBtnLabel}</button>
        </div>
        <div class="controls-secondary-row">
          <button id="btn-autoplay" class="btn btn-subtle ${state.isAutoPlaying ? 'is-playing' : ''}" type="button">${state.isAutoPlaying ? '⏸ 暫停播放' : '▶ 自動播放'}</button>
          <button id="btn-replay" class="btn btn-subtle" type="button">↺ 重播</button>
          <button id="btn-repick" class="btn btn-subtle" type="button">☰ 換情境</button>
        </div>
      </div>
    `;

    // Wire player controls
    document.getElementById('btn-prev').addEventListener('click', () => {
      stopAutoPlay();
      if (state.stepIdx > 0) {
        state.stepIdx--;
        renderPlayerView();
      }
    });
    document.getElementById('btn-next').addEventListener('click', () => {
      stopAutoPlay();
      if (state.stepIdx <= totalSteps) {
        state.stepIdx++;
        renderPlayerView();
      }
    });
    document.getElementById('btn-autoplay').addEventListener('click', () => {
      toggleAutoPlay(totalSteps, sc);
    });
    document.getElementById('btn-replay').addEventListener('click', () => {
      stopAutoPlay();
      state.stepIdx = 0;
      renderPlayerView();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    document.getElementById('btn-repick').addEventListener('click', () => {
      stopAutoPlay();
      navigateToStage(sc.stageId);
    });

    const toggleSwapBtn = document.getElementById('btn-toggle-swap');
    if (toggleSwapBtn) {
      toggleSwapBtn.addEventListener('click', () => {
        state.showSwapArrows = !state.showSwapArrows;
        renderPlayerView();
      });
    }

    const toggleSidesBtn = document.getElementById('btn-toggle-sides');
    if (toggleSidesBtn) {
      toggleSidesBtn.addEventListener('click', () => {
        state.showSidesDuringMoves = !state.showSidesDuringMoves;
        renderPlayerView();
      });
    }

    mainEl.querySelectorAll('[data-jump-step]').forEach((chip) => {
      chip.addEventListener('click', () => {
        stopAutoPlay();
        state.stepIdx = Number(chip.dataset.jumpStep);
        renderPlayerView();
      });
    });

    const nextStageBtnEl = document.getElementById('btn-go-next-stage');
    if (nextStageBtnEl) {
      nextStageBtnEl.addEventListener('click', () => navigateToStage(stage.nextStageId));
    }
    const homeDoneEl = document.getElementById('btn-go-home-done');
    if (homeDoneEl) {
      homeDoneEl.addEventListener('click', () => navigateToHome());
    }
    const goShortcutEl = document.getElementById('btn-go-shortcut');
    if (goShortcutEl) {
      goShortcutEl.addEventListener('click', () => navigateToStage('shortcut'));
    }
    const goS3MainEl = document.getElementById('btn-go-s3-main');
    if (goS3MainEl) {
      goS3MainEl.addEventListener('click', () => navigateToScenario('s3-one-hl'));
    }
  }

  // ==================== NAVIGATION & HASH ROUTING ====================

  function syncHash() {
    let target = '#home';
    if (state.view === 'stage' && state.stageId) target = `#stage/${state.stageId}`;
    else if (state.view === 'player' && state.scenarioId) target = `#case/${state.scenarioId}`;
    if (window.location.hash !== target) {
      history.pushState(null, '', target);
    }
  }

  function navigateToHome(skipHash) {
    stopAutoPlay();
    state.view = 'home';
    state.stageId = null;
    state.scenarioId = null;
    state.stepIdx = 0;
    if (!skipHash) syncHash();
    renderHome();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function navigateToStage(stageId, skipHash) {
    stopAutoPlay();
    const st = getStageById(stageId);
    if (!st) return navigateToHome(skipHash);
    state.view = 'stage';
    state.stageId = stageId;
    state.scenarioId = null;
    state.stepIdx = 0;
    if (!skipHash) syncHash();
    renderStageView();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function navigateToScenario(scenarioId, skipHash) {
    stopAutoPlay();
    const sc = getScenarioById(scenarioId);
    if (!sc) return navigateToHome(skipHash);
    state.view = 'player';
    state.stageId = sc.stageId;
    state.scenarioId = sc.id;
    state.stepIdx = 0;
    state.showSwapArrows = true;
    state.snapshots = computeSnapshots(sc);
    if (!skipHash) syncHash();
    renderPlayerView();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function applyHashRoute() {
    const hash = window.location.hash || '#home';
    if (hash.startsWith('#stage/')) {
      navigateToStage(hash.slice(7), true);
    } else if (hash.startsWith('#case/')) {
      navigateToScenario(hash.slice(6), true);
    } else {
      navigateToHome(true);
    }
  }

  // Keyboard shortcuts for desktop convenience (Left/Right arrow & Space in player)
  document.addEventListener('keydown', (e) => {
    if (!legendModal.classList.contains('hidden')) {
      if (e.key === 'Escape') closeLegend();
      return;
    }
    if (state.view !== 'player') return;
    const sc = getScenarioById(state.scenarioId);
    if (!sc) return;
    if (e.key === 'ArrowRight' && state.stepIdx <= sc.timeline.length) {
      stopAutoPlay();
      state.stepIdx++;
      renderPlayerView();
    } else if (e.key === 'ArrowLeft' && state.stepIdx > 0) {
      stopAutoPlay();
      state.stepIdx--;
      renderPlayerView();
    }
  });

  // Global event listeners
  btnHome.addEventListener('click', () => navigateToHome());
  btnLegend.addEventListener('click', openLegend);
  btnCloseLegend.addEventListener('click', closeLegend);
  legendModal.addEventListener('click', (e) => {
    if (e.target === legendModal) closeLegend();
  });
  window.addEventListener('popstate', applyHashRoute);

  // Initialize
  renderLegendItems(legendGrid);
  applyHashRoute();
})();
