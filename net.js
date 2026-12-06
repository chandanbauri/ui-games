// Real-time 2-player WebRTC coordinator using PeerJS public signaling.
// shortcut: relies on PeerJS cloud (0.peerjs.com) + STUN without a TURN server;
// upgrade to a tiny WebSocket server or Firebase RTDB if strict symmetric NATs or guaranteed persistence are needed.

const PING_INTERVAL_MS = 2500;
const STALE_TIMEOUT_MS = 7500;
const HANDSHAKE_TIMEOUT_MS = 10000;

export function getLobbyId(loc = window.location) {
  const path = (loc.pathname || '/').replace(/\/index\.html$/, '').replace(/\/+$/, '') || '/';
  const key = `${loc.host || 'local'}${path}`;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `uigames-v1-${(hash >>> 0).toString(36)}`;
}

export function createRoomClient({ onStatus, onState, getInitialState, reduceAction, isResumable = () => false }) {
  const lobbyId = getLobbyId();
  let peer = null;
  let guestConn = null;
  let hostConn = null;
  let isHost = false;
  let seat = null;
  let hostState = getInitialState();
  let lastSyncedState = null;
  let pendingResume = null;
  let resumeRetries = 0;
  let heartbeatTimer = null;
  let connectTimer = null;
  let lastSeen = 0;
  let destroyed = false;
  let lockedFull = false;

  function clearTimers() {
    clearInterval(heartbeatTimer);
    clearTimeout(connectTimer);
    heartbeatTimer = null;
    connectTimer = null;
  }

  function safeSend(conn, payload) {
    if (!conn || !conn.open) return;
    try {
      conn.send(payload);
    } catch {
      // Ignore send errors on closing channels; close/heartbeat will clean up.
    }
  }

  function teardownPeer() {
    clearTimers();
    if (guestConn) {
      safeSend(guestConn, { type: 'BYE' });
      try { guestConn.close(); } catch {}
      guestConn = null;
    }
    if (hostConn) {
      safeSend(hostConn, { type: 'BYE' });
      try { hostConn.close(); } catch {}
      hostConn = null;
    }
    if (peer) {
      try { peer.destroy(); } catch {}
      peer = null;
    }
  }

  function dropGuest() {
    clearTimers();
    if (guestConn) {
      try { guestConn.close(); } catch {}
      guestConn = null;
    }
    if (!destroyed && isHost) {
      const other = seat === 1 ? 2 : 1;
      onStatus({
        phase: 'waiting',
        role: seat,
        onlineCount: 1,
        message: isResumable(hostState)
          ? `Player ${other} left — game paused, waiting to resume (1/2 online)`
          : `Player ${other} left — waiting for another player (1/2 online)`,
      });
    }
  }

  function startHostHeartbeat() {
    clearInterval(heartbeatTimer);
    lastSeen = Date.now();
    heartbeatTimer = setInterval(() => {
      if (!guestConn) return;
      if (Date.now() - lastSeen > STALE_TIMEOUT_MS) {
        dropGuest();
        return;
      }
      safeSend(guestConn, { type: 'PING' });
    }, PING_INTERVAL_MS);
  }

  function startGuestWatchdog() {
    clearInterval(heartbeatTimer);
    lastSeen = Date.now();
    heartbeatTimer = setInterval(() => {
      if (!hostConn) return;
      if (Date.now() - lastSeen > STALE_TIMEOUT_MS) {
        handleHostDrop();
      }
    }, PING_INTERVAL_MS);
  }

  function handleHostDrop() {
    if (destroyed || lockedFull) return;
    if (isResumable(lastSyncedState) && seat) {
      pendingResume = { state: lastSyncedState, seat };
    } else {
      pendingResume = null;
    }
    teardownPeer();
    isHost = false;
    seat = null;
    onStatus({
      phase: 'connecting',
      role: null,
      onlineCount: 0,
      message: pendingResume
        ? 'Host disconnected — preserving game state and reconnecting…'
        : 'Player 1 disconnected — attempting to reconnect…',
    });
    connectTimer = setTimeout(() => {
      if (!destroyed) connect();
    }, 900);
  }

  function becomeHost(claimedPeer) {
    peer = claimedPeer;
    isHost = true;
    resumeRetries = 0;
    if (pendingResume) {
      hostState = pendingResume.state;
      seat = pendingResume.seat;
      pendingResume = null;
    } else {
      hostState = getInitialState();
      seat = 1;
    }
    const guestSeat = seat === 1 ? 2 : 1;
    const waitingMsg = isResumable(hostState)
      ? `Game paused — waiting for Player ${guestSeat} to resume (1/2 online)`
      : 'Waiting for Player 2 to join (1/2 online)';

    onStatus({
      phase: 'waiting',
      role: seat,
      onlineCount: 1,
      message: waitingMsg,
    });
    onState(hostState);

    peer.on('connection', (conn) => {
      // Strict 2-player capacity lock: reject any 3rd connection immediately.
      if (guestConn !== null) {
        conn.on('open', () => {
          safeSend(conn, { type: 'ROOM_FULL' });
          setTimeout(() => { try { conn.close(); } catch {} }, 150);
        });
        return;
      }

      guestConn = conn;
      const openTimeout = setTimeout(() => {
        if (guestConn === conn && !conn.open) dropGuest();
      }, HANDSHAKE_TIMEOUT_MS);

      conn.on('open', () => {
        clearTimeout(openTimeout);
        startHostHeartbeat();
        safeSend(conn, { type: 'WELCOME', role: guestSeat, state: hostState });
        onStatus({
          phase: 'ready',
          role: seat,
          onlineCount: 2,
          message: `2/2 online — playing as Player ${seat}`,
        });
      });

      conn.on('data', (msg) => {
        lastSeen = Date.now();
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'PONG') return;
        if (msg.type === 'BYE') {
          dropGuest();
          return;
        }
        if (msg.type === 'ACTION') {
          hostState = reduceAction(hostState, guestSeat, msg.action);
          safeSend(guestConn, { type: 'STATE', state: hostState });
          onState(hostState);
        }
      });

      conn.on('close', () => {
        clearTimeout(openTimeout);
        if (guestConn === conn) dropGuest();
      });
      conn.on('error', () => {
        clearTimeout(openTimeout);
        if (guestConn === conn) dropGuest();
      });
    });

    peer.on('disconnected', () => {
      if (!destroyed && peer && !peer.destroyed) {
        try { peer.reconnect(); } catch {}
      }
    });

    peer.on('error', (err) => {
      if (destroyed) return;
      onStatus({
        phase: 'error',
        role: seat,
        onlineCount: guestConn?.open ? 2 : 1,
        message: `Connection error (${err?.type || 'unknown'}). Retry to reconnect.`,
      });
    });
  }

  function joinAsGuest() {
    const guestPeer = new window.Peer(undefined, { debug: 0 });
    peer = guestPeer;
    let settled = false;

    connectTimer = setTimeout(() => {
      if (!settled && !destroyed && !lockedFull) {
        teardownPeer();
        onStatus({
          phase: 'error',
          role: null,
          onlineCount: 0,
          message: 'Timed out reaching Player 1 (NAT/firewall or stale host). Retry.',
        });
      }
    }, HANDSHAKE_TIMEOUT_MS);

    guestPeer.on('open', () => {
      const conn = guestPeer.connect(lobbyId, { reliable: true });
      hostConn = conn;

      conn.on('data', (msg) => {
        lastSeen = Date.now();
        if (!msg || typeof msg !== 'object') return;

        if (msg.type === 'PING') {
          safeSend(conn, { type: 'PONG' });
          return;
        }
        if (msg.type === 'ROOM_FULL') {
          settled = true;
          lockedFull = true;
          pendingResume = null;
          teardownPeer();
          onStatus({
            phase: 'full',
            role: null,
            onlineCount: 2,
            message: 'Arena is full (2/2 players online). Only two players can be online at once.',
          });
          return;
        }
        if (msg.type === 'WELCOME') {
          settled = true;
          resumeRetries = 0;
          clearTimeout(connectTimer);
          isHost = false;
          seat = msg.role;
          lastSyncedState = msg.state;
          startGuestWatchdog();
          onStatus({
            phase: 'ready',
            role: seat,
            onlineCount: 2,
            message: `2/2 online — playing as Player ${seat}`,
          });
          onState(msg.state);
          return;
        }
        if (msg.type === 'STATE') {
          lastSyncedState = msg.state;
          onState(msg.state);
          return;
        }
        if (msg.type === 'BYE') {
          handleHostDrop();
        }
      });

      conn.on('close', () => {
        if (settled && !lockedFull) handleHostDrop();
      });
      conn.on('error', () => {
        if (settled && !lockedFull) handleHostDrop();
      });
    });

    guestPeer.on('error', (err) => {
      if (destroyed || lockedFull) return;
      settled = true;
      teardownPeer();
      if (err?.type === 'peer-unavailable' && resumeRetries < 4) {
        resumeRetries += 1;
        onStatus({
          phase: 'connecting',
          role: null,
          onlineCount: 0,
          message: 'Waiting for slot lock to release…',
        });
        connectTimer = setTimeout(() => {
          if (!destroyed) connect();
        }, 1200);
        return;
      }
      onStatus({
        phase: 'error',
        role: null,
        onlineCount: 0,
        message: `Signaling error (${err?.type || 'network'}). Please retry.`,
      });
    });
  }

  function connect() {
    if (destroyed) return;
    teardownPeer();
    lockedFull = false;
    isHost = false;
    seat = null;

    if (typeof window.Peer !== 'function') {
      onStatus({
        phase: 'error',
        role: null,
        onlineCount: 0,
        message: 'PeerJS failed to load. Check internet connection and retry.',
      });
      return;
    }

    onStatus({
      phase: 'connecting',
      role: null,
      onlineCount: 0,
      message: 'Connecting to 2-player arena…',
    });

    const hostClaim = new window.Peer(lobbyId, { debug: 0 });
    let claimed = false;

    connectTimer = setTimeout(() => {
      if (!claimed && !destroyed) {
        try { hostClaim.destroy(); } catch {}
        onStatus({
          phase: 'error',
          role: null,
          onlineCount: 0,
          message: 'Signaling server did not respond in time. Retry.',
        });
      }
    }, HANDSHAKE_TIMEOUT_MS);

    hostClaim.on('open', () => {
      claimed = true;
      clearTimeout(connectTimer);
      becomeHost(hostClaim);
    });

    hostClaim.on('error', (err) => {
      clearTimeout(connectTimer);
      if (destroyed) return;
      try { hostClaim.destroy(); } catch {}
      if (err?.type === 'unavailable-id') {
        claimed = true;
        joinAsGuest();
      } else {
        onStatus({
          phase: 'error',
          role: null,
          onlineCount: 0,
          message: `Unable to reach signaling server (${err?.type || 'offline'}).`,
        });
      }
    });
  }

  function sendAction(action) {
    if (isHost && (guestConn?.open || action?.type === 'SELECT_GAME' || action?.type === 'CHAT_SEND')) {
      hostState = reduceAction(hostState, seat, action);
      if (guestConn?.open) safeSend(guestConn, { type: 'STATE', state: hostState });
      onState(hostState);
    } else if (!isHost && hostConn?.open) {
      safeSend(hostConn, { type: 'ACTION', action });
    }
  }

  const onUnload = () => teardownPeer();
  window.addEventListener('pagehide', onUnload);
  window.addEventListener('beforeunload', onUnload);

  return {
    connect,
    retry() {
      resumeRetries = 0;
      connect();
    },
    sendAction,
    destroy() {
      destroyed = true;
      window.removeEventListener('pagehide', onUnload);
      window.removeEventListener('beforeunload', onUnload);
      teardownPeer();
    },
  };
}
