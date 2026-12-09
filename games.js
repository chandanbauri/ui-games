// Pure, deterministic rules engine for Tic Tac Toe, Snake & Ladder, and 2-player Ludo.

export const GAMES = ['ttt', 'snl', 'ludo'];

export const TTT_WIN_LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];

export const SNL_LADDERS = {
  4: 25, 13: 46, 33: 49, 42: 63, 50: 69, 74: 92,
};

export const SNL_SNAKES = {
  27: 5, 40: 3, 43: 18, 54: 31, 66: 45, 89: 53, 97: 78,
};

// 52-cell clockwise outer loop [row, col] on a 15x15 Ludo board.
export const LUDO_OUTER_TRACK = [
  [6, 1], [6, 2], [6, 3], [6, 4], [6, 5],
  [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6],
  [0, 7],
  [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8],
  [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14],
  [7, 14],
  [8, 14], [8, 13], [8, 12], [8, 11], [8, 10], [8, 9],
  [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8],
  [14, 7],
  [14, 6], [13, 6], [12, 6], [11, 6], [10, 6], [9, 6],
  [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  [7, 0], [6, 0],
];

export const LUDO_SAFE_INDICES = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
export const LUDO_START_OFFSET = { 1: 0, 2: 26 };

export const LUDO_YARD_SLOTS = {
  1: [[1, 1], [1, 4], [4, 1], [4, 4]],
  2: [[10, 10], [10, 13], [13, 10], [13, 13]],
};

export function createTttState(starter = 1, scores = { 1: 0, 2: 0, draws: 0 }) {
  return {
    cells: Array(9).fill(null),
    turn: starter,
    starter,
    winner: null,
    winLine: null,
    scores: { ...scores },
    lastEvent: `Player ${starter} (${starter === 1 ? 'X' : 'O'}) goes first`,
  };
}

export function createSnlState() {
  return {
    pos: { 1: 0, 2: 0 },
    turn: 1,
    phase: 'roll',
    lastRoll: null,
    winner: null,
    lastEvent: 'Player 1 rolls first',
  };
}

export function createLudoState() {
  return {
    tokens: { 1: [-1, -1, -1, -1], 2: [-1, -1, -1, -1] },
    turn: 1,
    phase: 'roll',
    roll: null,
    sixStreak: 0,
    winner: null,
    lastEvent: 'Player 1 rolls first',
  };
}

export function createInitialState() {
  return {
    activeGame: null,
    chat: [],
    ttt: createTttState(),
    snl: createSnlState(),
    ludo: createLudoState(),
  };
}

export function isGameUnfinished(state) {
  if (!state?.activeGame) return false;
  return state[state.activeGame]?.winner == null;
}

export function snlSquareToRC(sq) {
  const idx = sq - 1;
  const rowFromBottom = Math.floor(idx / 10);
  const posInRow = idx % 10;
  return [
    9 - rowFromBottom,
    rowFromBottom % 2 === 0 ? posInRow : 9 - posInRow,
  ];
}

export function ludoTrackIndex(player, progress) {
  if (progress < 0 || progress > 50) return null;
  return (LUDO_START_OFFSET[player] + progress) % 52;
}

export function ludoTokenRC(player, tokenIdx, progress) {
  if (progress < 0) return LUDO_YARD_SLOTS[player][tokenIdx];
  if (progress <= 50) return LUDO_OUTER_TRACK[ludoTrackIndex(player, progress)];
  if (progress <= 55) {
    const step = progress - 50;
    return player === 1 ? [7, step] : [7, 14 - step];
  }
  return player === 1 ? [7, 6] : [7, 8];
}

export function getLegalLudoMoves(playerTokens, roll) {
  if (!roll || roll < 1 || roll > 6) return [];
  const legal = [];
  for (let i = 0; i < playerTokens.length; i += 1) {
    const pos = playerTokens[i];
    if (pos === -1) {
      if (roll === 6) legal.push(i);
    } else if (pos < 56 && pos + roll <= 56) {
      legal.push(i);
    }
  }
  return legal;
}

function rollDie(rng) {
  return Math.min(6, Math.max(1, Math.floor(rng() * 6) + 1));
}

function cloneState(state) {
  return structuredClone(state);
}

function otherPlayer(player) {
  return player === 1 ? 2 : 1;
}

function applyTttAction(ttt, player, action) {
  if (action.type === 'RESET_GAME') {
    const nextStarter = ttt.winner ? otherPlayer(ttt.starter) : ttt.starter;
    return createTttState(nextStarter, ttt.scores);
  }
  if (action.type !== 'TTT_MARK') return null;

  const idx = action.index;
  if (!Number.isInteger(idx) || idx < 0 || idx > 8) return null;
  if (ttt.winner || ttt.turn !== player || ttt.cells[idx] !== null) return null;

  ttt.cells[idx] = player;
  const mark = player === 1 ? 'X' : 'O';

  for (const line of TTT_WIN_LINES) {
    const [a, b, c] = line;
    if (ttt.cells[a] && ttt.cells[a] === ttt.cells[b] && ttt.cells[a] === ttt.cells[c]) {
      ttt.winner = player;
      ttt.winLine = line;
      ttt.scores[player] += 1;
      ttt.lastEvent = `Player ${player} (${mark}) wins!`;
      return ttt;
    }
  }

  if (ttt.cells.every((cell) => cell !== null)) {
    ttt.winner = 'draw';
    ttt.scores.draws += 1;
    ttt.lastEvent = 'Draw round';
    return ttt;
  }

  ttt.turn = otherPlayer(player);
  ttt.lastEvent = `Player ${player} (${mark}) marked #${idx + 1}`;
  return ttt;
}

function applySnlAction(snl, player, action, rng) {
  if (action.type === 'RESET_GAME') return createSnlState();
  if (snl.winner || snl.turn !== player) return null;

  if (action.type === 'SNL_ROLL') {
    if (snl.phase !== 'roll') return null;

    const roll = rollDie(rng);
    snl.lastRoll = roll;
    const from = snl.pos[player];
    const candidate = from + roll;

    if (candidate > 100) {
      snl.turn = otherPlayer(player);
      snl.lastEvent = `Player ${player} rolled ${roll} (needs ${100 - from} to finish)`;
      return snl;
    }

    snl.phase = 'move';
    snl.lastEvent = `Player ${player} rolled ${roll} — select your token to move to #${candidate}`;
    return snl;
  }

  if (action.type === 'SNL_MOVE') {
    if (snl.phase !== 'move' || !snl.lastRoll) return null;

    const roll = snl.lastRoll;
    const candidate = snl.pos[player] + roll;
    let dest = candidate;
    let note = `Player ${player} moved to #${candidate}`;

    if (SNL_LADDERS[candidate]) {
      dest = SNL_LADDERS[candidate];
      note = `Player ${player} climbed ladder #${candidate} → #${dest}`;
    } else if (SNL_SNAKES[candidate]) {
      dest = SNL_SNAKES[candidate];
      note = `Player ${player} slid down snake #${candidate} → #${dest}`;
    }

    snl.pos[player] = dest;
    if (dest === 100) {
      snl.winner = player;
      snl.phase = 'over';
      snl.lastEvent = `Player ${player} reached 100 — Winner!`;
      return snl;
    }

    snl.phase = 'roll';
    if (roll === 6) {
      snl.lastEvent = `${note} (Bonus roll for 6!)`;
    } else {
      snl.turn = otherPlayer(player);
      snl.lastEvent = note;
    }
    return snl;
  }

  return null;
}

function applyLudoAction(ludo, player, action, rng) {
  if (action.type === 'RESET_GAME') return createLudoState();

  if (action.type === 'LUDO_ROLL') {
    if (ludo.winner || ludo.turn !== player || ludo.phase !== 'roll') return null;

    const roll = rollDie(rng);
    ludo.roll = roll;
    const streak = roll === 6 ? ludo.sixStreak + 1 : 0;

    if (streak >= 3) {
      ludo.sixStreak = 0;
      ludo.phase = 'roll';
      ludo.turn = otherPlayer(player);
      ludo.lastEvent = `Player ${player} rolled three 6s — turn forfeited`;
      return ludo;
    }

    const legal = getLegalLudoMoves(ludo.tokens[player], roll);
    if (legal.length === 0) {
      ludo.sixStreak = 0;
      ludo.phase = 'roll';
      ludo.turn = otherPlayer(player);
      ludo.lastEvent = `Player ${player} rolled ${roll} — no legal moves`;
      return ludo;
    }

    ludo.sixStreak = streak;
    ludo.phase = 'move';
    ludo.lastEvent = `Player ${player} rolled ${roll} — choose a highlighted token`;
    return ludo;
  }

  if (action.type === 'LUDO_MOVE') {
    if (ludo.winner || ludo.turn !== player || ludo.phase !== 'move') return null;
    const idx = action.tokenIndex;
    const myTokens = ludo.tokens[player];
    if (!Number.isInteger(idx) || idx < 0 || idx >= myTokens.length) return null;

    const legal = getLegalLudoMoves(myTokens, ludo.roll);
    if (!legal.includes(idx)) return null;

    const cur = myTokens[idx];
    const next = cur === -1 ? 0 : cur + ludo.roll;
    myTokens[idx] = next;

    let captured = false;
    const opp = otherPlayer(player);
    const trackIdx = ludoTrackIndex(player, next);

    if (trackIdx !== null && !LUDO_SAFE_INDICES.has(trackIdx)) {
      const oppTokens = ludo.tokens[opp];
      for (let j = 0; j < oppTokens.length; j += 1) {
        if (ludoTrackIndex(opp, oppTokens[j]) === trackIdx) {
          oppTokens[j] = -1;
          captured = true;
        }
      }
    }

    if (myTokens.every((pos) => pos === 56)) {
      ludo.winner = player;
      ludo.phase = 'over';
      ludo.lastEvent = `Player ${player} brought all 4 tokens home — Winner!`;
      return ludo;
    }

    const bonus = ludo.roll === 6 || captured || next === 56;
    const reason = captured ? 'captured opponent!' : next === 56 ? 'token reached home!' : 'rolled 6!';
    ludo.phase = 'roll';

    if (bonus) {
      if (ludo.roll !== 6) ludo.sixStreak = 0;
      ludo.lastEvent = `Player ${player} moved token #${idx + 1} (${reason} Bonus roll!)`;
    } else {
      ludo.sixStreak = 0;
      ludo.turn = opp;
      ludo.lastEvent = cur === -1
        ? `Player ${player} deployed token #${idx + 1}`
        : `Player ${player} moved token #${idx + 1}`;
    }
    return ludo;
  }

  return null;
}

const GAME_HANDLERS = {
  ttt: applyTttAction,
  snl: applySnlAction,
  ludo: applyLudoAction,
};

export function applyAction(state, player, action, rng = Math.random) {
  if (!action || (player !== 1 && player !== 2)) return state;

  if (action.type === 'CHAT_SEND') {
    const text = String(action.text ?? '').trim().slice(0, 240);
    if (!text) return state;
    const next = cloneState(state);
    next.chat = [...(next.chat || []), { from: player, text }].slice(-100);
    return next;
  }

  if (action.type === 'SELECT_GAME') {
    if (player !== 1) return state;
    const valid = action.game === null || GAMES.includes(action.game);
    if (!valid || action.game === state.activeGame) return state;
    const next = cloneState(state);
    next.activeGame = action.game;
    return next;
  }

  if (!state.activeGame) return state;
  const next = cloneState(state);
  const handler = GAME_HANDLERS[next.activeGame];
  if (!handler) return state;

  const updated = handler(next[next.activeGame], player, action, rng);
  if (!updated) return state;
  next[next.activeGame] = updated;
  return next;
}
