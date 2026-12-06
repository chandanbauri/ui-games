import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState, applyAction, isGameUnfinished } from './games.js';
import { createRoomClient } from './net.js';

function createMockPeerEnv() {
  const registry = new Map();
  let seq = 0;

  class MockConn {
    constructor(peer, remotePeerId) {
      this.peer = remotePeerId;
      this._owner = peer;
      this._remote = null;
      this.open = false;
      this._handlers = new Map();
    }
    on(evt, fn) {
      const list = this._handlers.get(evt) || [];
      list.push(fn);
      this._handlers.set(evt, list);
    }
    _emit(evt, arg) {
      for (const fn of this._handlers.get(evt) || []) fn(arg);
    }
    send(payload) {
      const target = this._remote;
      if (!this.open || !target?.open) return;
      queueMicrotask(() => {
        if (target.open) target._emit('data', structuredClone(payload));
      });
    }
    close() {
      if (!this.open && !this._remote) return;
      const peerSide = this._remote;
      this.open = false;
      this._remote = null;
      queueMicrotask(() => this._emit('close'));
      if (peerSide && peerSide.open) {
        peerSide.open = false;
        peerSide._remote = null;
        queueMicrotask(() => peerSide._emit('close'));
      }
    }
  }

  class MockPeer {
    constructor(id) {
      this._handlers = new Map();
      this.destroyed = false;
      this.id = id || `ephemeral-${++seq}`;
      queueMicrotask(() => {
        if (this.destroyed) return;
        if (registry.has(this.id)) {
          this._emit('error', { type: 'unavailable-id' });
          return;
        }
        registry.set(this.id, this);
        this._emit('open', this.id);
      });
    }
    on(evt, fn) {
      const list = this._handlers.get(evt) || [];
      list.push(fn);
      this._handlers.set(evt, list);
    }
    _emit(evt, arg) {
      for (const fn of this._handlers.get(evt) || []) fn(arg);
    }
    connect(targetId) {
      const host = registry.get(targetId);
      const clientConn = new MockConn(this, targetId);
      if (!host) {
        queueMicrotask(() => this._emit('error', { type: 'peer-unavailable' }));
        return clientConn;
      }
      const hostConn = new MockConn(host, this.id);
      clientConn._remote = hostConn;
      hostConn._remote = clientConn;
      queueMicrotask(() => {
        host._emit('connection', hostConn);
        queueMicrotask(() => {
          hostConn.open = true;
          clientConn.open = true;
          hostConn._emit('open');
          clientConn._emit('open');
        });
      });
      return clientConn;
    }
    destroy() {
      this.destroyed = true;
      if (registry.get(this.id) === this) registry.delete(this.id);
    }
  }

  globalThis.window = {
    location: { host: 'example.github.io', pathname: '/ui-games/' },
    addEventListener() {},
    removeEventListener() {},
    Peer: MockPeer,
  };
}

const tick = (ms = 25) => new Promise((r) => setTimeout(r, ms));

test('Room enforces strict 2-player lock, rejects 3rd player, syncs moves, and frees slot on leave', async () => {
  createMockPeerEnv();

  const log1 = [];
  const log2 = [];
  const log3 = [];
  let s1 = null;
  let s2 = null;

  const makeClient = (log, setState) => createRoomClient({
    getInitialState: createInitialState,
    reduceAction: applyAction,
    isResumable: isGameUnfinished,
    onStatus: (st) => log.push(st),
    onState: (st) => setState(st),
  });

  const c1 = makeClient(log1, (st) => { s1 = st; });
  c1.connect();
  await tick();
  assert.equal(log1.at(-1).phase, 'waiting');
  assert.equal(log1.at(-1).role, 1);

  // P1 starts with no game selected, picks Tic Tac Toe on first screen
  assert.equal(s1.activeGame, null);
  c1.sendAction({ type: 'SELECT_GAME', game: 'ttt' });
  assert.equal(s1.activeGame, 'ttt');

  const c2 = makeClient(log2, (st) => { s2 = st; });
  c2.connect();
  await tick();
  assert.equal(log1.at(-1).phase, 'ready');
  assert.equal(log1.at(-1).onlineCount, 2);
  assert.equal(log2.at(-1).phase, 'ready');
  assert.equal(log2.at(-1).role, 2);
  assert.equal(s2.activeGame, 'ttt');

  // P2 cannot change the game
  c2.sendAction({ type: 'SELECT_GAME', game: 'ludo' });
  await tick();
  assert.equal(s1.activeGame, 'ttt');
  assert.equal(s2.activeGame, 'ttt');

  // 3rd player must be rejected with ROOM_FULL
  const c3 = makeClient(log3, () => {});
  c3.connect();
  await tick();
  assert.equal(log3.at(-1).phase, 'full');
  assert.equal(log3.at(-1).onlineCount, 2);

  // Real-time move sync: P1 marks 0, P2 marks 4
  c1.sendAction({ type: 'TTT_MARK', index: 0 });
  await tick();
  assert.equal(s2.ttt.cells[0], 1);

  c2.sendAction({ type: 'TTT_MARK', index: 4 });
  await tick();
  assert.equal(s1.ttt.cells[4], 2);
  assert.equal(s2.ttt.cells[4], 2);

  // P2 leaves -> P1 goes back to waiting (1/2) -> P3 retries and takes P2 slot
  c2.destroy();
  await tick();
  assert.equal(log1.at(-1).phase, 'waiting');
  assert.equal(log1.at(-1).onlineCount, 1);

  c3.retry();
  await tick();
  assert.equal(log3.at(-1).phase, 'ready');
  assert.equal(log3.at(-1).role, 2);

  c1.destroy();
  c3.destroy();
  await tick();
});

test('Unfinished game and chat resume on host failover, and clear once both close', async () => {
  createMockPeerEnv();

  const log1 = [];
  const log2 = [];
  const logReturn = [];
  let s1 = null;
  let s2 = null;
  let sReturn = null;

  const makeClient = (log, setState) => createRoomClient({
    getInitialState: createInitialState,
    reduceAction: applyAction,
    isResumable: isGameUnfinished,
    onStatus: (st) => log.push(st),
    onState: (st) => setState(st),
  });

  const c1 = makeClient(log1, (st) => { s1 = st; });
  c1.connect();
  await tick();
  c1.sendAction({ type: 'SELECT_GAME', game: 'ttt' });

  const c2 = makeClient(log2, (st) => { s2 = st; });
  c2.connect();
  await tick();

  c1.sendAction({ type: 'TTT_MARK', index: 0 });
  c1.sendAction({ type: 'CHAT_SEND', text: 'brb' });
  await tick();
  assert.equal(s2.ttt.cells[0], 1);
  assert.equal(s2.chat[0].text, 'brb');

  // Host (P1) leaves mid-game while P2 stays connected -> P2 promotes to Host keeping Seat 2 & state
  c1.destroy();
  await tick(1050);
  assert.equal(log2.at(-1).phase, 'waiting');
  assert.equal(log2.at(-1).role, 2);
  assert.equal(s2.ttt.cells[0], 1);
  assert.equal(s2.chat[0].text, 'brb');

  // Returning player rejoins -> assigned Seat 1 and resumes exact board & chat
  const cReturn = makeClient(logReturn, (st) => { sReturn = st; });
  cReturn.connect();
  await tick();
  assert.equal(logReturn.at(-1).phase, 'ready');
  assert.equal(logReturn.at(-1).role, 1);
  assert.equal(sReturn.ttt.cells[0], 1);
  assert.equal(sReturn.chat[0].text, 'brb');

  // Finish the game, then host drops -> remaining user starts fresh (finished game is not resumed)
  c2.sendAction({ type: 'TTT_MARK', index: 3 });
  await tick();
  cReturn.sendAction({ type: 'TTT_MARK', index: 1 });
  await tick();
  c2.sendAction({ type: 'TTT_MARK', index: 4 });
  await tick();
  cReturn.sendAction({ type: 'TTT_MARK', index: 2 });
  await tick();
  assert.equal(sReturn.ttt.winner, 1);

  c2.destroy();
  await tick(1050);
  assert.equal(sReturn.activeGame, null);
  assert.deepEqual(sReturn.chat, []);

  // Both close -> brand new session starts completely empty
  cReturn.destroy();
  await tick();
  const logFresh = [];
  let sFresh = null;
  const cFresh = makeClient(logFresh, (st) => { sFresh = st; });
  cFresh.connect();
  await tick();
  assert.equal(sFresh.activeGame, null);
  assert.deepEqual(sFresh.chat, []);
  cFresh.destroy();
  await tick();
});
