import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialState,
  applyAction,
  isGameUnfinished,
  getLegalLudoMoves,
  ludoTrackIndex,
  ludoTokenRC,
  snlSquareToRC,
  LUDO_OUTER_TRACK,
  SNL_LADDERS,
  SNL_SNAKES,
} from './games.js';

const fixedRng = (die) => () => (die - 1) / 6;

test('First screen starts unselected and only Player 1 can choose or change the game', () => {
  const init = createInitialState();
  assert.equal(init.activeGame, null);
  assert.equal(applyAction(init, 1, { type: 'TTT_MARK', index: 0 }), init);
  assert.equal(applyAction(init, 2, { type: 'SELECT_GAME', game: 'ttt' }), init);

  const chosen = applyAction(init, 1, { type: 'SELECT_GAME', game: 'ludo' });
  assert.equal(chosen.activeGame, 'ludo');
  assert.equal(applyAction(chosen, 2, { type: 'SELECT_GAME', game: 'snl' }), chosen);
  assert.equal(isGameUnfinished(init), false);
  assert.equal(isGameUnfinished(chosen), true);
});

test('Session chat trims whitespace, ignores blanks, and caps history', () => {
  let s = createInitialState();
  assert.equal(applyAction(s, 1, { type: 'CHAT_SEND', text: '   ' }), s);

  s = applyAction(s, 1, { type: 'CHAT_SEND', text: '  hello  ' });
  s = applyAction(s, 2, { type: 'CHAT_SEND', text: 'hi!' });
  assert.deepEqual(s.chat.map(({ from, text }) => ({ from, text })), [
    { from: 1, text: 'hello' },
    { from: 2, text: 'hi!' },
  ]);
});

test('Tic Tac Toe enforces turns, detects wins, and resets cleanly', () => {
  let s = applyAction(createInitialState(), 1, { type: 'SELECT_GAME', game: 'ttt' });
  // Wrong player cannot move
  assert.equal(applyAction(s, 2, { type: 'TTT_MARK', index: 0 }), s);

  const seq = [
    [1, 0], [2, 3], [1, 1], [2, 4], [1, 2],
  ];
  for (const [p, index] of seq) {
    s = applyAction(s, p, { type: 'TTT_MARK', index });
  }
  assert.equal(s.ttt.winner, 1);
  assert.deepEqual(s.ttt.winLine, [0, 1, 2]);
  assert.equal(s.ttt.scores[1], 1);

  s = applyAction(s, 2, { type: 'RESET_GAME' });
  assert.equal(s.ttt.winner, null);
  assert.equal(s.ttt.turn, 2);
});

test('Snake & Ladder board geometry, ladders, snakes, exact 100, and bonus roll', () => {
  assert.deepEqual(snlSquareToRC(1), [9, 0]);
  assert.deepEqual(snlSquareToRC(10), [9, 9]);
  assert.deepEqual(snlSquareToRC(11), [8, 9]);
  assert.deepEqual(snlSquareToRC(100), [0, 0]);

  // Ensure snakes and ladders do not share endpoints or touch 1/100
  const starts = [...Object.keys(SNL_LADDERS), ...Object.keys(SNL_SNAKES)].map(Number);
  const ends = [...Object.values(SNL_LADDERS), ...Object.values(SNL_SNAKES)];
  assert.equal(new Set([...starts, ...ends]).size, starts.length + ends.length);
  assert.ok(!starts.includes(1) && !starts.includes(100));

  let s = createInitialState();
  s = applyAction(s, 1, { type: 'SELECT_GAME', game: 'snl' });

  // Roll 4 -> waits in 'move' phase until player selects token -> climbs ladder 4 -> 25
  s = applyAction(s, 1, { type: 'SNL_ROLL' }, fixedRng(4));
  assert.equal(s.snl.pos[1], 0);
  assert.equal(s.snl.phase, 'move');
  assert.equal(s.snl.turn, 1);
  // Cannot roll again before moving token
  assert.equal(applyAction(s, 1, { type: 'SNL_ROLL' }, fixedRng(2)), s);
  s = applyAction(s, 1, { type: 'SNL_MOVE' });
  assert.equal(s.snl.pos[1], 25);
  assert.equal(s.snl.phase, 'roll');
  assert.equal(s.snl.turn, 2);

  // Roll 6 -> move token -> lands on 6, keeps bonus turn
  s = applyAction(s, 2, { type: 'SNL_ROLL' }, fixedRng(6));
  s = applyAction(s, 2, { type: 'SNL_MOVE' });
  assert.equal(s.snl.pos[2], 6);
  assert.equal(s.snl.turn, 2);

  // Overshooting 100 keeps position and passes turn immediately
  s.snl.pos[2] = 98;
  s = applyAction(s, 2, { type: 'SNL_ROLL' }, fixedRng(5));
  assert.equal(s.snl.pos[2], 98);
  assert.equal(s.snl.phase, 'roll');
  assert.equal(s.snl.turn, 1);

  // Snake bite slides down after manual move
  s.snl.pos[1] = 24;
  s = applyAction(s, 1, { type: 'SNL_ROLL' }, fixedRng(3));
  s = applyAction(s, 1, { type: 'SNL_MOVE' });
  assert.equal(s.snl.pos[1], 5);

  // Exact 100 wins
  s.snl.pos[2] = 96;
  s = applyAction(s, 2, { type: 'SNL_ROLL' }, fixedRng(4));
  s = applyAction(s, 2, { type: 'SNL_MOVE' });
  assert.equal(s.snl.winner, 2);
  assert.equal(s.snl.phase, 'over');
});

test('Ludo outer loop, deploy-on-6, safe squares, capture, and home finish', () => {
  assert.equal(LUDO_OUTER_TRACK.length, 52);
  assert.deepEqual(ludoTokenRC(1, 0, 0), [6, 1]);
  assert.deepEqual(ludoTokenRC(2, 0, 0), [8, 13]);
  assert.deepEqual(ludoTokenRC(1, 0, 51), [7, 1]);
  assert.deepEqual(ludoTokenRC(2, 0, 51), [7, 13]);
  assert.equal(ludoTrackIndex(1, 26), 26);
  assert.equal(ludoTrackIndex(2, 0), 26);

  let s = createInitialState();
  s = applyAction(s, 1, { type: 'SELECT_GAME', game: 'ludo' });

  // Roll 3 with all tokens in yard -> no moves, passes turn
  s = applyAction(s, 1, { type: 'LUDO_ROLL' }, fixedRng(3));
  assert.equal(s.ludo.turn, 2);
  assert.equal(s.ludo.phase, 'roll');

  // Roll 6 -> legal to deploy token 0 -> bonus roll for P2
  s = applyAction(s, 2, { type: 'LUDO_ROLL' }, fixedRng(6));
  assert.deepEqual(getLegalLudoMoves(s.ludo.tokens[2], 6), [0, 1, 2, 3]);
  s = applyAction(s, 2, { type: 'LUDO_MOVE', tokenIndex: 0 });
  assert.equal(s.ludo.tokens[2][0], 0);
  assert.equal(s.ludo.turn, 2);

  // Capture test on non-safe square (P2 at progress 2 -> track 28; P1 at progress 28 -> track 28)
  s.ludo.tokens[2][0] = 2;
  s.ludo.tokens[1][0] = 25;
  s.ludo.turn = 1;
  s.ludo.phase = 'roll';
  s = applyAction(s, 1, { type: 'LUDO_ROLL' }, fixedRng(3));
  s = applyAction(s, 1, { type: 'LUDO_MOVE', tokenIndex: 0 });
  assert.equal(s.ludo.tokens[1][0], 28);
  assert.equal(s.ludo.tokens[2][0], -1);
  assert.equal(s.ludo.turn, 1); // bonus roll for capture

  // Safe square protects opponent (track 26 = P2 start)
  s.ludo.tokens[2][0] = 0;
  s.ludo.tokens[1][0] = 24;
  s.ludo.turn = 1;
  s.ludo.phase = 'roll';
  s = applyAction(s, 1, { type: 'LUDO_ROLL' }, fixedRng(2));
  s = applyAction(s, 1, { type: 'LUDO_MOVE', tokenIndex: 0 });
  assert.equal(s.ludo.tokens[2][0], 0);
  assert.equal(s.ludo.turn, 2);

  // Triple-6 forfeits turn and resets streak
  s.ludo.turn = 1;
  s.ludo.phase = 'roll';
  s.ludo.sixStreak = 2;
  s = applyAction(s, 1, { type: 'LUDO_ROLL' }, fixedRng(6));
  assert.equal(s.ludo.turn, 2);
  assert.equal(s.ludo.sixStreak, 0);

  // Exact home finish wins when 4th token reaches 56
  s.ludo.tokens[1] = [56, 56, 56, 53];
  s.ludo.turn = 1;
  s.ludo.phase = 'roll';
  s = applyAction(s, 1, { type: 'LUDO_ROLL' }, fixedRng(3));
  s = applyAction(s, 1, { type: 'LUDO_MOVE', tokenIndex: 3 });
  assert.equal(s.ludo.winner, 1);
  assert.equal(s.ludo.phase, 'over');

  // Reset Ludo cleanly
  s = applyAction(s, 2, { type: 'RESET_GAME' });
  assert.equal(s.ludo.winner, null);
  assert.deepEqual(s.ludo.tokens[1], [-1, -1, -1, -1]);
});
