import {
  createInitialState,
  applyAction,
  isGameUnfinished,
  getLegalLudoMoves,
  ludoTokenRC,
  LUDO_SAFE_INDICES,
  LUDO_YARD_SLOTS,
  SNL_LADDERS,
  SNL_SNAKES,
  snlSquareToRC,
} from './games.js';
import { createRoomClient } from './net.js';
import { createStage3D } from './stage3d.js';

const GAME_NAMES = {
  ludo: 'Ludo',
  ttt: 'Tic Tac Toe',
  snl: 'Snake & Ladder',
};

const el = {
  bgCanvas: document.getElementById('bg-3d'),
  diceCanvas: document.getElementById('dice-3d'),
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
  actionDock: document.getElementById('action-dock'),
  diceFace: document.getElementById('dice-face'),
  rollBtn: document.getElementById('roll-btn'),
  resetBtn: document.getElementById('reset-btn'),
  scoreboard: document.getElementById('scoreboard'),
  boardStage: document.getElementById('board-stage'),
  confirmDialog: document.getElementById('confirm-dialog'),
  confirmTitle: document.getElementById('confirm-title'),
  confirmDesc: document.getElementById('confirm-desc'),
  chatWidget: document.getElementById('chat-widget'),
  chatPanel: document.getElementById('chat-panel'),
  chatToggle: document.getElementById('chat-toggle'),
  chatClose: document.getElementById('chat-close'),
  chatBadge: document.getElementById('chat-badge'),
  chatMessages: document.getElementById('chat-messages'),
  chatForm: document.getElementById('chat-form'),
  chatInput: document.getElementById('chat-input'),
};

let status = {
  phase: 'connecting',
  role: null,
  onlineCount: 0,
  message: 'Connecting to 2-player room…',
};
let state = createInitialState();
let prevSnap = null;
let pendingConfirm = null;
let chatOpen = false;
let seenChatCount = 0;
let unreadChat = 0;
let stage3d = { ready: false, rollDie() {}, burst() {}, setAccent() {} };

const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
function animateEl(node, keyframes, options) {
  if (!node || reducedMotionQuery.matches || typeof node.animate !== 'function') return;
  node.animate(keyframes, options);
}

const room = createRoomClient({
  getInitialState: createInitialState,
  reduceAction: applyAction,
  isResumable: isGameUnfinished,
  onStatus(nextStatus) {
    status = nextStatus;
    render();
  },
  onState(nextState) {
    const prevLen = state.chat?.length || 0;
    state = nextState;
    const nextList = state.chat || [];
    if (nextList.length < seenChatCount) {
      seenChatCount = nextList.length;
      unreadChat = 0;
    }
    if (nextList.length > prevLen && !chatOpen) {
      for (let i = Math.max(prevLen, seenChatCount); i < nextList.length; i += 1) {
        if (nextList[i].from !== status.role) unreadChat += 1;
      }
    }
    if (chatOpen) {
      seenChatCount = nextList.length;
      unreadChat = 0;
    }
    render();
  },
});

const canInteract = () => status.phase === 'ready' && (status.role === 1 || status.role === 2);

function confirmIfUnfinished(title, desc, action) {
  if (!isGameUnfinished(state)) {
    action();
    return;
  }
  pendingConfirm = action;
  el.confirmTitle.textContent = title;
  el.confirmDesc.textContent = desc;
  el.confirmDialog.returnValue = '';
  el.confirmDialog.showModal();
}

el.confirmDialog.addEventListener('close', () => {
  const confirmed = el.confirmDialog.returnValue === 'confirm';
  el.confirmDialog.returnValue = '';
  const fn = pendingConfirm;
  pendingConfirm = null;
  if (confirmed && fn) fn();
});

// Fallback light-dismiss for Safari where <dialog closedby="any"> is unsupported.
if (!('closedBy' in HTMLDialogElement.prototype)) {
  const outside = (e) => {
    const r = el.confirmDialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  let pressedOutside = false;
  el.confirmDialog.addEventListener('pointerdown', (e) => { pressedOutside = outside(e); });
  el.confirmDialog.addEventListener('pointerup', (e) => {
    if (pressedOutside && outside(e)) el.confirmDialog.close();
  });
}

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
  el.onlineCount.textContent = `${status.onlineCount} / 2`;
  el.onlinePill.className = 'pill';
  if (status.phase === 'ready') el.onlinePill.classList.add('pill-ready');
  else if (status.phase === 'full') el.onlinePill.classList.add('pill-full');
  else el.onlinePill.classList.add('pill-waiting');

  if (status.role === 1 || status.role === 2) {
    el.rolePill.hidden = false;
    el.rolePill.className = `pill pill-p${status.role}`;
    el.rolePill.textContent = status.role === 1 ? 'P1 ●' : 'P2 ◆';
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
    el.actionDock.hidden = false;
    const rollVal = game === 'snl' ? state.snl.lastRoll : state.ludo.roll;
    el.diceFace.textContent = rollVal ? String(rollVal) : '–';
    const myTurn = ready && gState.turn === status.role && !gState.winner;
    const canRoll = myTurn && gState.phase === 'roll';
    el.rollBtn.disabled = !canRoll;
    el.rollBtn.textContent = myTurn && gState.phase === 'move' ? 'Tap Token to Move' : 'Roll Dice';
  } else {
    el.actionDock.hidden = true;
  }
  stage3d.setAccent(ready ? gState.turn : status.role || 1);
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
    if (cell && prevSnap?.tttCells?.[idx] !== cell) {
      animateEl(
        btn,
        [
          { transform: 'scale(0.35) rotate(-14deg)', opacity: 0.2 },
          { transform: 'scale(1.08) rotate(3deg)', opacity: 1, offset: 0.65 },
          { transform: 'scale(1) rotate(0deg)', opacity: 1 },
        ],
        { duration: 340, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
    }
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
        fill: 'none', stroke: '#ff4d94', 'stroke-width': 1.8, 'stroke-linecap': 'round', opacity: 0.9,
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

  const myMoveTurn = canInteract() && !snl.winner && snl.phase === 'move' && snl.turn === status.role;
  const targetSq = myMoveTurn && snl.lastRoll ? snl.pos[status.role] + snl.lastRoll : null;

  const board = document.createElement('div');
  board.className = 'snl-board';
  const cells = new Map();

  for (let r = 0; r < 10; r += 1) {
    const rowFromBottom = 9 - r;
    for (let c = 0; c < 10; c += 1) {
      const sq = rowFromBottom * 10 + (rowFromBottom % 2 === 0 ? c + 1 : 10 - c);
      const cell = document.createElement('div');
      cell.className = `snl-cell${(r + c) % 2 === 1 ? ' alt' : ''}${sq === 100 ? ' goal' : ''}${sq === targetSq ? ' snl-target' : ''}`;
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
    for (const p of [1, 2]) {
      if (snl.pos[p] !== sq) continue;
      const movable = myMoveTurn && p === status.role;
      const tok = makeTokenEl(
        p,
        p === 1 ? '●' : '◆',
        movable,
        `Move Player ${p} token to #${targetSq}`,
        () => room.sendAction({ type: 'SNL_MOVE' }),
      );
      if (prevSnap?.snlPos?.[p] !== sq) {
        animateEl(
          tok,
          [
            { transform: 'translateY(-14px) scale(0.5)' },
            { transform: 'translateY(2px) scale(1.2)', offset: 0.6 },
            { transform: 'translateY(0) scale(1)' },
          ],
          { duration: 380, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        );
      }
      holder.append(tok);
    }
    cells.get(sq)?.append(holder);
  }

  const startDock = document.createElement('div');
  startDock.className = 'snl-start-dock';
  const atStart = [1, 2].filter((p) => snl.pos[p] === 0);
  startDock.hidden = atStart.length === 0;

  if (atStart.length > 0) {
    const label = document.createElement('span');
    label.textContent = 'Start Dock';
    const wrap = document.createElement('div');
    wrap.className = 'snl-start-tokens';
    for (const p of atStart) {
      const movable = myMoveTurn && p === status.role;
      const pill = document.createElement(movable ? 'button' : 'span');
      pill.className = `snl-start-pill p${p}`;
      if (movable) {
        pill.type = 'button';
        pill.textContent = `Move ${p === 1 ? 'P1 ●' : 'P2 ◆'} → #${targetSq}`;
        pill.addEventListener('click', () => room.sendAction({ type: 'SNL_MOVE' }));
      } else {
        pill.textContent = p === 1 ? 'P1 ●' : 'P2 ◆';
      }
      wrap.append(pill);
    }
    startDock.append(label, wrap);
  }

  el.boardStage.replaceChildren(board, startDock);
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
      const tok = makeTokenEl(p, symbol, movable, label, () => {
        room.sendAction({ type: 'LUDO_MOVE', tokenIndex: idx });
      });
      if (prevSnap?.ludoTokens?.[p]?.[idx] !== progress) {
        animateEl(
          tok,
          [
            { transform: 'translateY(-12px) scale(0.55)' },
            { transform: 'translateY(2px) scale(1.2)', offset: 0.65 },
            { transform: 'translateY(0) scale(1)' },
          ],
          { duration: 360, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        );
      }
      cell.append(tok);
    });
  }

  el.boardStage.replaceChildren(board);
}

function renderChat() {
  const active = (status.role === 1 || status.role === 2)
    && status.phase !== 'full'
    && status.phase !== 'error'
    && Boolean(state.activeGame);

  el.chatWidget.hidden = !active;
  if (!active) return;

  el.chatPanel.hidden = !chatOpen;
  el.chatToggle.setAttribute('aria-expanded', String(chatOpen));
  el.chatBadge.hidden = chatOpen || unreadChat === 0;
  el.chatBadge.textContent = unreadChat > 9 ? '9+' : String(unreadChat);

  const msgs = state.chat || [];
  if (msgs.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'chat-empty';
    empty.textContent = 'No messages yet. Chat deletes as soon as both players leave.';
    el.chatMessages.replaceChildren(empty);
  } else {
    const nodes = msgs.map((m, idx) => {
      const item = document.createElement('div');
      item.className = `chat-msg p${m.from}${m.from === status.role ? ' mine' : ''}`;
      const sender = document.createElement('span');
      sender.className = 'chat-sender';
      sender.textContent = m.from === 1 ? 'P1 ●' : 'P2 ◆';
      const body = document.createElement('span');
      body.className = 'chat-body';
      body.textContent = m.text;
      item.append(sender, body);
      if (prevSnap && idx >= prevSnap.chatLen) {
        animateEl(
          item,
          [
            { opacity: 0, transform: 'translateY(8px) scale(0.95)' },
            { opacity: 1, transform: 'translateY(0) scale(1)' },
          ],
          { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        );
      }
      return item;
    });
    el.chatMessages.replaceChildren(...nodes);
    el.chatMessages.scrollTop = el.chatMessages.scrollHeight;
  }
}

function triggerStateEffects() {
  const g = state.activeGame;
  if (!g) return;

  if (prevSnap?.activeGame !== g) {
    animateEl(
      el.boardStage,
      [
        { opacity: 0.4, transform: 'scale(0.96) translateY(8px)' },
        { opacity: 1, transform: 'scale(1) translateY(0)' },
      ],
      { duration: 340, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
  }

  if (g === 'ttt') {
    if (state.ttt.winner && !prevSnap?.tttWinner) {
      stage3d.burst('win', state.ttt.winner === 'draw' ? 1 : state.ttt.winner);
    } else if (prevSnap?.tttCells?.some((c, i) => c !== state.ttt.cells[i])) {
      const changed = state.ttt.cells.find((c, i) => c !== prevSnap.tttCells[i]);
      if (changed) stage3d.burst('move', changed);
    }
  } else if (g === 'snl') {
    const rolledNew = state.snl.lastRoll
      && prevSnap?.snlPhase === 'roll'
      && (state.snl.phase === 'move' || state.snl.lastEvent !== prevSnap?.snlEvent);
    if (rolledNew) {
      stage3d.rollDie(state.snl.lastRoll, prevSnap?.snlTurn || state.snl.turn);
    } else if (!state.snl.lastRoll && prevSnap?.snlRoll) {
      stage3d.rollDie(null, 1);
    }
    if (state.snl.winner && !prevSnap?.snlWinner) {
      stage3d.burst('win', state.snl.winner);
    } else if (prevSnap?.snlPos) {
      for (const p of [1, 2]) {
        const diff = Math.abs(state.snl.pos[p] - prevSnap.snlPos[p]);
        if (diff > 6) stage3d.burst('special', p);
        else if (diff > 0) stage3d.burst('move', p);
      }
    }
  } else if (g === 'ludo') {
    const rolledNew = state.ludo.roll
      && prevSnap?.ludoPhase === 'roll'
      && (state.ludo.phase === 'move' || state.ludo.lastEvent !== prevSnap?.ludoEvent);
    if (rolledNew) {
      stage3d.rollDie(state.ludo.roll, prevSnap?.ludoTurn || state.ludo.turn);
    } else if (!state.ludo.roll && prevSnap?.ludoRoll) {
      stage3d.rollDie(null, 1);
    }
    if (state.ludo.winner && !prevSnap?.ludoWinner) {
      stage3d.burst('win', state.ludo.winner);
    } else if (prevSnap?.ludoTokens) {
      for (const p of [1, 2]) {
        const prevT = prevSnap.ludoTokens[p];
        const curT = state.ludo.tokens[p];
        for (let i = 0; i < curT.length; i += 1) {
          if (curT[i] !== prevT[i] && curT[i] === -1) stage3d.burst('special', p === 1 ? 2 : 1);
          else if (curT[i] !== prevT[i] && curT[i] === 56) stage3d.burst('special', p);
        }
      }
    }
  }
}

function captureSnap() {
  return {
    activeGame: state.activeGame,
    chatLen: state.chat?.length || 0,
    tttCells: [...state.ttt.cells],
    tttWinner: state.ttt.winner,
    snlPos: { ...state.snl.pos },
    snlRoll: state.snl.lastRoll,
    snlTurn: state.snl.turn,
    snlPhase: state.snl.phase,
    snlEvent: state.snl.lastEvent,
    snlWinner: state.snl.winner,
    ludoTokens: { 1: [...state.ludo.tokens[1]], 2: [...state.ludo.tokens[2]] },
    ludoRoll: state.ludo.roll,
    ludoTurn: state.ludo.turn,
    ludoPhase: state.ludo.phase,
    ludoEvent: state.ludo.lastEvent,
    ludoWinner: state.ludo.winner,
  };
}

function render() {
  renderChat();
  const inGame = renderStatusHeader();
  if (inGame) {
    renderControls();
    if (state.activeGame === 'ttt') renderTtt();
    else if (state.activeGame === 'snl') renderSnl();
    else renderLudo();
    triggerStateEffects();
  }
  prevSnap = captureSnap();
}

function toggleChat(nextOpen) {
  chatOpen = nextOpen;
  if (chatOpen) {
    unreadChat = 0;
    seenChatCount = state.chat?.length || 0;
  }
  renderChat();
  if (chatOpen) el.chatInput.focus();
}

for (const btn of el.choiceButtons) {
  btn.addEventListener('click', () => {
    room.sendAction({ type: 'SELECT_GAME', game: btn.dataset.game });
  });
}

el.changeGameBtn.addEventListener('click', () => {
  confirmIfUnfinished(
    'Switch to another game?',
    'Your current unfinished match will stay paused only if you stay in it.',
    () => room.sendAction({ type: 'SELECT_GAME', game: null }),
  );
});

el.rollBtn.addEventListener('click', () => {
  const type = state.activeGame === 'snl' ? 'SNL_ROLL' : 'LUDO_ROLL';
  room.sendAction({ type });
});

el.resetBtn.addEventListener('click', () => {
  confirmIfUnfinished(
    'Start a new game?',
    'Current match progress will be cleared for both players.',
    () => room.sendAction({ type: 'RESET_GAME' }),
  );
});

el.retryBtn.addEventListener('click', () => {
  room.retry();
});

el.chatToggle.addEventListener('click', () => toggleChat(!chatOpen));
el.chatClose.addEventListener('click', () => {
  toggleChat(false);
  el.chatToggle.focus();
});

el.chatPanel.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && chatOpen) {
    toggleChat(false);
    el.chatToggle.focus();
  }
});

el.chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = el.chatInput.value.trim();
  if (!text) return;
  room.sendAction({ type: 'CHAT_SEND', text });
  el.chatInput.value = '';
  el.chatInput.focus();
});

render();
room.connect();
createStage3D({
  bgCanvas: el.bgCanvas,
  diceCanvas: el.diceCanvas,
  diceFallback: el.diceFace,
}).then((instance) => {
  stage3d = instance;
  const g = state.activeGame;
  if (g === 'snl' && state.snl.lastRoll) stage3d.rollDie(state.snl.lastRoll, state.snl.turn);
  if (g === 'ludo' && state.ludo.roll) stage3d.rollDie(state.ludo.roll, state.ludo.turn);
});
