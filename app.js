import {
  createInitialState,
  applyAction,
  getLegalLudoMoves,
  ludoTokenRC,
  ludoTrackIndex,
  LUDO_SAFE_INDICES,
  LUDO_YARD_SLOTS,
  SNL_LADDERS,
  SNL_SNAKES,
  snlSquareToRC,
} from './games.js';
import { createRoomClient } from './net.js';

const GAME_NAMES = {
  ludo: 'Ludo',
  ttt: 'Tic Tac Toe',
  snl: 'Snake & Ladder',
};

const el = {
  onlinePill: document.getElementById('online-pill'),
  onlineCount: document.getElementById('online-count'),
  rolePill: document.getElementById('role-pill'),
  gatePanel: document.getElementById('gate-panel'),
  gateBadge: document.getElementById('gate-badge'),
  gateTitle: document.getElementById('gate-title'),
  gateMessage: document.getElementById('gate-message'),
  retryBtn: document.getElementById('retry-btn'),
  pickerPanel: document.getElementById('picker-panel'),
  choiceButtons: [...document.querySelectorAll('.choice-btn')],
  arenaShell: document.getElementById('arena-shell'),
  gameTitle: document.getElementById('game-title'),
  changeGameBtn: document.getElementById('change-game-btn'),
  turnBadge: document.getElementById('turn-badge'),
  eventText: document.getElementById('event-text'),
  diceBox: document.getElementById('dice-box'),
  diceFace: document.getElementById('dice-face'),
  rollBtn: document.getElementById('roll-btn'),
  resetBtn: document.getElementById('reset-btn'),
  scoreboard: document.getElementById('scoreboard'),
  boardStage: document.getElementById('board-stage'),
};

let status = {
  phase: 'connecting',
  role: null,
  onlineCount: 0,
  message: 'Connecting to 2-player room…',
};
let state = createInitialState();

const room = createRoomClient({
  getInitialState: createInitialState,
  reduceAction: applyAction,
  onStatus(nextStatus) {
    status = nextStatus;
    render();
  },
  onState(nextState) {
    state = nextState;
    render();
  },
});

const canInteract = () => status.phase === 'ready' && (status.role === 1 || status.role === 2);

function makeChip(label, value, cls = '') {
  const span = document.createElement('span');
  span.className = `score-chip ${cls}`.trim();
  span.append(`${label}: `);
  const strong = document.createElement('strong');
  strong.textContent = String(value);
  span.append(strong);
  return span;
}

function makeTokenEl(player, symbol, clickable = false, ariaLabel = '', onClick = null) {
  const node = document.createElement(clickable ? 'button' : 'span');
  node.className = `token token-p${player}${clickable ? ' token-movable' : ''}`;
  node.textContent = symbol;
  if (clickable) {
    node.type = 'button';
    node.setAttribute('aria-label', ariaLabel);
    node.addEventListener('click', onClick);
  } else {
    node.setAttribute('aria-hidden', 'true');
  }
  return node;
}

function showGate(badge, title, message, showRetry) {
  el.gatePanel.hidden = false;
  el.pickerPanel.hidden = true;
  el.arenaShell.hidden = true;
  el.gateBadge.textContent = badge;
  el.gateTitle.textContent = title;
  el.gateMessage.textContent = message;
  el.retryBtn.hidden = !showRetry;
}

function renderStatusHeader() {
  el.onlineCount.textContent = `${status.onlineCount} / 2 Online`;
  el.onlinePill.className = 'pill';
  if (status.phase === 'ready') el.onlinePill.classList.add('pill-ready');
  else if (status.phase === 'full') el.onlinePill.classList.add('pill-full');
  else el.onlinePill.classList.add('pill-waiting');

  if (status.role === 1 || status.role === 2) {
    el.rolePill.hidden = false;
    el.rolePill.className = `pill pill-p${status.role}`;
    el.rolePill.textContent = status.role === 1 ? 'You: P1 (Pink ●)' : 'You: P2 (White ◆)';
  } else {
    el.rolePill.hidden = true;
  }

  if (status.phase === 'full') {
    showGate('2 / 2 FULL', 'Room Currently Full', status.message, true);
    return false;
  }
  if (status.phase === 'error') {
    showGate('OFFLINE', 'Connection Unavailable', status.message, true);
    return false;
  }
  if (status.phase === 'connecting' || !status.role) {
    showGate('CONNECTING', 'Joining 2-Player Arena', status.message, false);
    return false;
  }
  if (!state.activeGame) {
    if (status.role === 1) {
      el.gatePanel.hidden = true;
      el.pickerPanel.hidden = false;
      el.arenaShell.hidden = true;
    } else {
      showGate(
        '2 / 2 ONLINE',
        'Waiting for Player 1',
        'Player 1 is picking a game on the first screen. You will join it directly.',
        false,
      );
    }
    return false;
  }

  el.gatePanel.hidden = true;
  el.pickerPanel.hidden = true;
  el.arenaShell.hidden = false;
  return true;
}

function renderControls() {
  const ready = canInteract();
  const game = state.activeGame;
  const gState = state[game];

  el.gameTitle.textContent = GAME_NAMES[game] || '';
  el.changeGameBtn.hidden = status.role !== 1;
  el.resetBtn.disabled = !ready;

  if (!ready) {
    el.turnBadge.className = 'turn-badge';
    el.turnBadge.textContent = 'Waiting for P2';
    el.eventText.textContent = status.message;
  } else if (gState.winner) {
    el.turnBadge.className = `turn-badge ${gState.winner === 'draw' ? '' : `p${gState.winner}`}`.trim();
    el.turnBadge.textContent = gState.winner === 'draw' ? 'Draw' : `P${gState.winner} Wins`;
    el.eventText.textContent = gState.lastEvent;
  } else {
    const isMyTurn = gState.turn === status.role;
    el.turnBadge.className = `turn-badge p${gState.turn}`;
    el.turnBadge.textContent = isMyTurn ? `Your Turn (P${gState.turn})` : `P${gState.turn}'s Turn`;
    el.eventText.textContent = gState.lastEvent;
  }

  if (game === 'snl' || game === 'ludo') {
    el.diceBox.hidden = false;
    const rollVal = game === 'snl' ? state.snl.lastRoll : state.ludo.roll;
    el.diceFace.textContent = rollVal ? String(rollVal) : '–';
    const myTurn = ready && gState.turn === status.role && !gState.winner;
    const canRoll = game === 'snl' ? myTurn : myTurn && state.ludo.phase === 'roll';
    el.rollBtn.disabled = !canRoll;
  } else {
    el.diceBox.hidden = true;
  }
}

function renderTtt() {
  const { ttt } = state;
  el.scoreboard.replaceChildren(
    makeChip('P1 (X)', ttt.scores[1], 'p1'),
    makeChip('Draws', ttt.scores.draws),
    makeChip('P2 (O)', ttt.scores[2]),
  );

  const grid = document.createElement('div');
  grid.className = 'ttt-grid';
  const myTurn = canInteract() && !ttt.winner && ttt.turn === status.role;

  ttt.cells.forEach((cell, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ttt-cell';
    const row = Math.floor(idx / 3) + 1;
    const col = (idx % 3) + 1;

    if (cell === 1) {
      btn.classList.add('mark-1');
      btn.textContent = 'X';
      btn.setAttribute('aria-label', `Row ${row} Column ${col}: Player 1 X`);
    } else if (cell === 2) {
      btn.classList.add('mark-2');
      btn.textContent = 'O';
      btn.setAttribute('aria-label', `Row ${row} Column ${col}: Player 2 O`);
    } else {
      btn.setAttribute('aria-label', `Row ${row} Column ${col}: empty`);
    }

    if (ttt.winLine?.includes(idx)) btn.classList.add('win-cell');
    btn.disabled = !myTurn || cell !== null;
    btn.addEventListener('click', () => room.sendAction({ type: 'TTT_MARK', index: idx }));
    grid.append(btn);
  });

  el.boardStage.replaceChildren(grid);
}

function svgEl(tag, attrs) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

function snlCenter(sq) {
  const [r, c] = snlSquareToRC(sq);
  return [c * 10 + 5, r * 10 + 5];
}

function buildSnlSvg() {
  const svg = svgEl('svg', { class: 'snl-overlay', viewBox: '0 0 100 100', 'aria-hidden': 'true' });

  for (const [fromStr, to] of Object.entries(SNL_LADDERS)) {
    const [x1, y1] = snlCenter(Number(fromStr));
    const [x2, y2] = snlCenter(to);
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * 1.3;
    const ny = (dx / len) * 1.3;

    svg.append(
      svgEl('line', { x1: x1 + nx, y1: y1 + ny, x2: x2 + nx, y2: y2 + ny, stroke: '#e4e4e7', 'stroke-width': 0.9, 'stroke-linecap': 'round' }),
      svgEl('line', { x1: x1 - nx, y1: y1 - ny, x2: x2 - nx, y2: y2 - ny, stroke: '#e4e4e7', 'stroke-width': 0.9, 'stroke-linecap': 'round' }),
    );
    const steps = Math.max(3, Math.floor(len / 5));
    for (let s = 1; s < steps; s += 1) {
      const t = s / steps;
      const rx = x1 + dx * t;
      const ry = y1 + dy * t;
      svg.append(svgEl('line', {
        x1: rx + nx, y1: ry + ny, x2: rx - nx, y2: ry - ny,
        stroke: '#a1a1aa', 'stroke-width': 0.75,
      }));
    }
  }

  for (const [fromStr, to] of Object.entries(SNL_SNAKES)) {
    const [x1, y1] = snlCenter(Number(fromStr));
    const [x2, y2] = snlCenter(to);
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const cx1 = (x1 + mx) / 2 + (-dy / len) * 6;
    const cy1 = (y1 + my) / 2 + (dx / len) * 6;
    const cx2 = (mx + x2) / 2 - (-dy / len) * 6;
    const cy2 = (my + y2) / 2 - (dx / len) * 6;

    svg.append(
      svgEl('path', {
        d: `M ${x1} ${y1} Q ${cx1} ${cy1}, ${mx} ${my} Q ${cx2} ${cy2}, ${x2} ${y2}`,
        fill: 'none', stroke: '#ff4d94', 'stroke-width': 1.8, 'stroke-linecap': 'round', opacity: 0.92,
      }),
      svgEl('circle', { cx: x1, cy: y1, r: 1.9, fill: '#ff85b3' }),
      svgEl('circle', { cx: x2, cy: y2, r: 0.9, fill: '#ff4d94' }),
    );
  }

  return svg;
}

const SNL_SVG = buildSnlSvg();

function renderSnl() {
  const { snl } = state;
  el.scoreboard.replaceChildren(
    makeChip('P1 (●)', snl.pos[1] === 0 ? 'Start' : `#${snl.pos[1]}`, 'p1'),
    makeChip('P2 (◆)', snl.pos[2] === 0 ? 'Start' : `#${snl.pos[2]}`),
  );

  const board = document.createElement('div');
  board.className = 'snl-board';
  const cells = new Map();

  for (let r = 0; r < 10; r += 1) {
    const rowFromBottom = 9 - r;
    for (let c = 0; c < 10; c += 1) {
      const sq = rowFromBottom * 10 + (rowFromBottom % 2 === 0 ? c + 1 : 10 - c);
      const cell = document.createElement('div');
      cell.className = `snl-cell${(r + c) % 2 === 1 ? ' alt' : ''}${sq === 100 ? ' goal' : ''}`;
      const num = document.createElement('span');
      num.textContent = String(sq);
      cell.append(num);
      board.append(cell);
      cells.set(sq, cell);
    }
  }

  board.append(SNL_SVG);

  for (const sq of new Set([snl.pos[1], snl.pos[2]])) {
    if (sq <= 0) continue;
    const holder = document.createElement('div');
    holder.className = 'snl-tokens';
    if (snl.pos[1] === sq) holder.append(makeTokenEl(1, '●'));
    if (snl.pos[2] === sq) holder.append(makeTokenEl(2, '◆'));
    cells.get(sq)?.append(holder);
  }

  el.boardStage.replaceChildren(board);
}

function ludoCellKind(r, c) {
  if (r < 6 && c < 6) {
    const isSlot = LUDO_YARD_SLOTS[1].some(([sr, sc]) => sr === r && sc === c);
    return isSlot ? 'yard-1 yard-slot' : 'yard-1';
  }
  if (r >= 9 && c >= 9) {
    const isSlot = LUDO_YARD_SLOTS[2].some(([sr, sc]) => sr === r && sc === c);
    return isSlot ? 'yard-2 yard-slot' : 'yard-2';
  }
  if ((r < 6 && c >= 9) || (r >= 9 && c < 6)) return 'yard-off';
  if (r >= 6 && r <= 8 && c >= 6 && c <= 8) return 'ludo-center';
  if (r === 7 && c >= 1 && c <= 5) return 'home-1';
  if (r === 7 && c >= 9 && c <= 13) return 'home-2';
  return '';
}

function renderLudo() {
  const { ludo } = state;
  const homeCount = (p) => ludo.tokens[p].filter((pos) => pos === 56).length;

  el.scoreboard.replaceChildren(
    makeChip('P1 Home (●)', `${homeCount(1)} / 4`, 'p1'),
    makeChip('P2 Home (◆)', `${homeCount(2)} / 4`),
  );

  const board = document.createElement('div');
  board.className = 'ludo-board';
  const gridCells = new Map();

  for (let r = 0; r < 15; r += 1) {
    for (let c = 0; c < 15; c += 1) {
      const cell = document.createElement('div');
      const kind = ludoCellKind(r, c);
      cell.className = `ludo-cell ${kind}`.trim();
      if (r === 7 && c === 7) cell.textContent = 'HOME';
      board.append(cell);
      gridCells.set(`${r},${c}`, cell);
    }
  }

  // Mark outer loop start & safe squares
  for (const safeIdx of LUDO_SAFE_INDICES) {
    const [r, c] = ludoTokenRC(1, 0, safeIdx);
    const cell = gridCells.get(`${r},${c}`);
    if (cell) {
      cell.classList.add('safe-cell');
      if (safeIdx === 0) cell.classList.add('start-1');
      if (safeIdx === 26) cell.classList.add('start-2');
    }
  }

  const myMoveTurn = canInteract() && ludo.phase === 'move' && ludo.turn === status.role;
  const legal = myMoveTurn ? new Set(getLegalLudoMoves(ludo.tokens[status.role], ludo.roll)) : new Set();

  for (const p of [1, 2]) {
    ludo.tokens[p].forEach((progress, idx) => {
      const [r, c] = ludoTokenRC(p, idx, progress);
      const cell = gridCells.get(`${r},${c}`);
      if (!cell) return;
      const movable = p === status.role && legal.has(idx);
      const symbol = p === 1 ? '●' : '◆';
      const label = `Move Player ${p} token ${idx + 1}`;
      cell.append(
        makeTokenEl(p, symbol, movable, label, () => {
          room.sendAction({ type: 'LUDO_MOVE', tokenIndex: idx });
        }),
      );
    });
  }

  el.boardStage.replaceChildren(board);
}

function render() {
  const inGame = renderStatusHeader();
  if (!inGame) return;
  renderControls();
  if (state.activeGame === 'ttt') renderTtt();
  else if (state.activeGame === 'snl') renderSnl();
  else renderLudo();
}

for (const btn of el.choiceButtons) {
  btn.addEventListener('click', () => {
    room.sendAction({ type: 'SELECT_GAME', game: btn.dataset.game });
  });
}

el.changeGameBtn.addEventListener('click', () => {
  room.sendAction({ type: 'SELECT_GAME', game: null });
});

el.rollBtn.addEventListener('click', () => {
  const type = state.activeGame === 'snl' ? 'SNL_ROLL' : 'LUDO_ROLL';
  room.sendAction({ type });
});

el.resetBtn.addEventListener('click', () => {
  room.sendAction({ type: 'RESET_GAME' });
});

el.retryBtn.addEventListener('click', () => {
  room.retry();
});

render();
room.connect();
