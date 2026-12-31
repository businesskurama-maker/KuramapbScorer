/* Device link: WebRTC data channels via PeerJS (public signalling server), plus a
 * a relay fallback (same-device BroadcastChannel + internet relay via Supabase Realtime) for networks
 * where WebRTC can't connect (mobile data, strict routers) and for two tabs on one device.
 * Display = host (owns state). Remote = client (sends actions, receives state).
 */
(function () {
  const PREFIX = 'archieomega-pb-';
  const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

  function makeCode() {
    let c = '';
    const r = crypto.getRandomValues(new Uint8Array(6));
    for (const b of r) c += ALPHABET[b % ALPHABET.length];
    return c;
  }
  function normCode(c) { return String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); }

  /* Relay transport: same-device BroadcastChannel + internet relay through Supabase Realtime.
   * Same interface as BroadcastChannel (postMessage / onmessage / close). Messages are de-duplicated. */
  function makeRelay(code) {
    const seen = new Map(); let handler = null, net = null, closed = false; const queue = [];
    const bc = 'BroadcastChannel' in window ? new BroadcastChannel(PREFIX + code) : null;
    const deliver = (m) => {
      if (!m) return;
      if (m.mid) { if (seen.has(m.mid)) return; seen.set(m.mid, Date.now()); if (seen.size > 400) { const cut = Date.now() - 60000; for (const [k, t] of seen) if (t < cut) seen.delete(k); } }
      if (handler) handler({ data: m });
    };
    if (bc) bc.onmessage = (e) => deliver(e.data);
    if (window.PBAuth && PBAuth.relay) PBAuth.relay('dk-link-' + code, deliver).then((r) => {
      if (closed) { r && r.close(); return; }
      net = r; if (net) queue.splice(0).forEach((m) => net.send(m));
    }).catch(() => {});
    return {
      set onmessage(f) { handler = f; },
      postMessage(m) {
        m = Object.assign({ mid: Math.random().toString(36).slice(2) + Date.now().toString(36) }, m);
        if (bc) bc.postMessage(m);
        if (net) net.send(m); else if (queue.length < 30) queue.push(m);
      },
      close() { closed = true; if (bc) bc.close(); if (net) net.close(); }
    };
  }

  function peerOpts() {
    return {
      debug: 0,
      config: { iceCandidatePoolSize: 2, iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:global.stun.twilio.com:3478' }
      ] }
    };
  }

  /* ---------------- Host (display) ---------------- */
  function host({ code, onAction, onMessage, onStatus, getState }) {
    const conns = new Set();
    let peer = null, failures = 0, destroyed = false;
    const bc = makeRelay(code);

    // a phone linked directly (local wifi / offline hotspot) keeps the board "online" even while the signalling server is unreachable
    const status = (s, extra) => { if (s !== 'online' && s !== 'newcode' && [...conns].some((c) => c.open)) s = 'online'; onStatus && onStatus(Object.assign({ state: s, remotes: conns.size + (bcRemotes.size), code, connection: (peer && peer.open) ? 'online' : 'offline' }, extra || {})); };
    const bcRemotes = new Map(); // id -> lastSeen

    function sendAll(msg) {
      const data = JSON.stringify(msg);
      for (const c of conns) { try { c.open && c.send(data); } catch (e) {} }
      if (bc && bcRemotes.size) bc.postMessage({ to: 'remote', data });
    }

    function handle(raw, reply, id) {
      let msg; try { msg = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return; }
      if (!msg) return;
      if (msg.t === 'hello' || msg.t === 'sync') reply({ t: 'state', s: getState() });
      else if (msg.t === 'action') onAction(msg.action, reply, id);
      else if (msg.t === 'ping') reply({ t: 'pong' });
      else if (onMessage) onMessage(msg, reply, id);
    }

    if (bc) {
      bc.onmessage = (e) => {
        const m = e.data; if (!m || m.to !== 'host') return;
        const isNew = !bcRemotes.has(m.from);
        bcRemotes.set(m.from, Date.now());
        handle(m.data, (r) => bc.postMessage({ to: 'remote', for: m.from, data: JSON.stringify(r) }), 'bc:' + m.from);
        if (isNew) status('online', { joined: true });
      };
      setInterval(() => { // forget silent same-device remotes
        const now = Date.now(); let changed = false;
        for (const [k, t] of bcRemotes) if (now - t > 15000) { bcRemotes.delete(k); changed = true; }
        if (changed) status(peer && peer.open ? 'online' : 'offline');
      }, 5000);
    }

    function start() {
      if (destroyed) return;
      if (typeof Peer === 'undefined') { status('nolib'); return; }
      status('connecting');
      peer = new Peer(PREFIX + code, peerOpts());
      peer.on('open', () => { failures = 0; status('online'); });
      peer.on('connection', (conn) => {
        conn.on('open', () => {
          conns.add(conn); status('online', { joined: true });
          conn.send(JSON.stringify({ t: 'state', s: getState() }));
        });
        conn.on('data', (d) => handle(d, (r) => { try { conn.send(JSON.stringify(r)); } catch (e) {} }, 'p:' + conn.connectionId));
        const drop = () => { if (conns.delete(conn)) status(peer && peer.open ? 'online' : 'offline'); };
        conn.on('close', drop); conn.on('error', drop);
      });
      peer.on('disconnected', () => { if (![...conns].some((c) => c.open)) status('reconnecting'); setTimeout(() => { if (peer && !peer.destroyed) peer.reconnect(); }, 1500); });
      peer.on('error', (err) => {
        const t = err && err.type;
        if (t === 'unavailable-id') {
          // Usually our own previous session still registered after a reload — retry, then rotate code.
          failures++;
          try { peer.destroy(); } catch (e) {}
          if (failures > 40) { status('newcode'); return; }   // ~2 minutes of retries before giving up on this code
          status('connecting', { retry: failures });
          setTimeout(start, 3000);
        } else if (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'socket-closed') {
          // Internet gone: only the signalling server is lost. Phones already linked over the local wifi/hotspot keep
          // working peer-to-peer, so keep their connections and just retry the server in the background.
          if ([...conns].some((c) => c.open)) { setTimeout(() => { if (peer && !peer.destroyed && peer.disconnected) { try { peer.reconnect(); } catch (e) {} } }, 8000); return; }
          status('reconnecting');
          try { peer.destroy(); } catch (e) {}
          setTimeout(start, 4000);
        }
      });
    }
    start();
    window.addEventListener('online', () => { if (!peer || peer.destroyed) start(); else if (peer.disconnected) { try { peer.reconnect(); } catch (e) {} } });
    // A hotspot with no internet never fires 'online', so also check the internet connection on a timer
    setInterval(() => {
      if (destroyed || typeof Peer === 'undefined') return;
      if (!peer || peer.destroyed) start(); else if (peer.disconnected) { try { peer.reconnect(); } catch (e) {} }
    }, 10000);

    // A phone linked offline (hotspot + QR handshake) hands us its data channel directly.
    let offN = 0;
    function attach(dc) {
      const id = 'o:' + (++offN);
      const c = { get open() { return dc.readyState === 'open'; }, send(d) { dc.send(d); } };
      conns.add(c); status('online', { joined: true });
      try { dc.send(JSON.stringify({ t: 'state', s: getState() })); } catch (e) {}
      dc.onmessage = (e) => handle(e.data, (r) => { try { dc.send(JSON.stringify(r)); } catch (x) {} }, id);
      dc.onclose = () => { if (conns.delete(c)) status(peer && peer.open ? 'online' : 'offline'); };
    }

    return {
      attach,
      broadcast(state) { sendAll({ t: 'state', s: state }); },
      broadcastMsg(msg) { sendAll(msg); },
      get remotes() { return conns.size + bcRemotes.size; },
      destroy() { destroyed = true; try { peer && peer.destroy(); } catch (e) {} if (bc) bc.close(); }
    };
  }

  /* ---------------- Client (remote) ---------------- */
  function client({ code, onState, onStatus, onMessage }) {
    const id = Math.random().toString(36).slice(2);
    let peer = null, conn = null, destroyed = false, lastMsg = 0, bcLive = false, retryT = null, relayAt = 0;
    const peerUp = () => !!(conn && conn.open);
    const bc = makeRelay(code);
    // Report one combined status: "connected" while EITHER WebRTC or the relay works.
    // WebRTC retries in the background must not flip a working relay link to "reconnecting".
    let shown = '';
    const status = (st) => {
      if (st !== 'connected' && (peerUp() || bcLive)) st = 'connected';
      if (st === shown) return;
      shown = st; onStatus && onStatus(st);
    };

    function onData(raw) {
      let m; try { m = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return; }
      lastMsg = Date.now();
      if (m.t === 'state') onState(m.s);
      else if (m.t !== 'pong' && onMessage) onMessage(m);
    }

    if (bc) {
      bc.onmessage = (e) => {
        const m = e.data; if (!m || m.to !== 'remote' || (m.for && m.for !== id)) return;
        relayAt = Date.now(); bcLive = true;
        if (peerUp() && !m.for) return;            // WebRTC already delivers broadcasts; avoid duplicates
        onData(m.data); status('connected');
      };
      bc.postMessage({ to: 'host', from: id, data: JSON.stringify({ t: 'hello' }) });
      setInterval(() => {
        if (destroyed) return;
        if (bcLive && Date.now() - relayAt > 15000) { bcLive = false; status('lost'); }
        if (!peerUp()) bc.postMessage({ to: 'host', from: id, data: JSON.stringify({ t: bcLive ? 'ping' : 'hello' }) });
      }, 4000);
    }

    function connect() {
      if (destroyed) return;
      if (conn && conn.open) return;
      status('connecting');
      try { conn = peer.connect(PREFIX + code, { reliable: true }); } catch (e) { scheduleRetry(); return; }
      const thisConn = conn;
      const timeout = setTimeout(() => { if (!thisConn.open) { try { thisConn.close(); } catch (e) {} scheduleRetry(); } }, 9000);
      conn.on('open', () => { clearTimeout(timeout); status('connected'); conn.send(JSON.stringify({ t: 'hello' })); });
      conn.on('data', onData);
      conn.on('close', () => { if (conn === thisConn) { if (bc) bc.postMessage({ to: 'host', from: id, data: JSON.stringify({ t: 'hello' }) }); status('lost'); scheduleRetry(); } });
      conn.on('error', () => { if (conn === thisConn) scheduleRetry(); });
    }
    function scheduleRetry() {
      if (destroyed || retryT) return;
      if (!bcLive) status('lost');
      retryT = setTimeout(() => { retryT = null; ensurePeer(); }, bcLive ? 15000 : 2000);
    }
    function ensurePeer() {
      if (destroyed || (conn && conn.open)) return;
      if (typeof Peer === 'undefined') { if (!bcLive) status('nolib'); return; }
      if (peer && peer.open) { connect(); return; }
      if (peer && peer.disconnected && !peer.destroyed) { peer.reconnect(); return; }
      peer = new Peer(peerOpts());
      peer.on('open', connect);
      peer.on('disconnected', () => setTimeout(() => peer && !peer.destroyed && peer.reconnect(), 1500));
      peer.on('error', (err) => {
        if (err && err.type === 'peer-unavailable') { if (!bcLive) status('nodisplay'); }
        if (err && (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error')) {
          if (conn && conn.open) return;   // offline but still linked to the scoreboard over local wifi: keep going
          try { peer.destroy(); } catch (e) {} peer = null;
        }
        scheduleRetry();
      });
    }
    ensurePeer();

    // Keep-alive / stale detection
    setInterval(() => {
      if (conn && conn.open) { try { conn.send(JSON.stringify({ t: 'ping' })); } catch (e) {} }
      if (peerUp() && lastMsg && Date.now() - lastMsg > 15000) { try { conn.close(); } catch (e) {} status('lost'); }
    }, 5000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') { if (!conn || !conn.open) ensurePeer(); else conn.send(JSON.stringify({ t: 'sync' })); }
    });
    window.addEventListener('online', ensurePeer);

    return {
      send(action) {
        const data = JSON.stringify({ t: 'action', action });
        let sent = false;
        if (conn && conn.open) { conn.send(data); sent = true; }
        else if (bc && bcLive) { bc.postMessage({ to: 'host', from: id, data }); sent = true; }
        return sent;
      },
      sendMsg(msg) {
        const data = JSON.stringify(msg);
        if (conn && conn.open) { conn.send(data); return true; }
        if (bc && bcLive) { bc.postMessage({ to: 'host', from: id, data }); return true; }
        return false;
      },
      destroy() { destroyed = true; try { peer && peer.destroy(); } catch (e) {} if (bc) bc.close(); }
    };
  }

  /* ---------------- Offline link: phone hotspot + QR handshake ----------------
   * No internet and no server: the laptop shows an "offer" QR, the phone scans it and shows an "answer" QR,
   * the laptop webcam scans that, and the two talk directly over the hotspot (WebRTC data channel, LAN only).
   * Only the few values WebRTC really needs are put in the QR codes (ICE user/password, DTLS fingerprint,
   * local addresses); the full session description is rebuilt on the other side. */
  const OFF_OFFER = 'DKO1|', OFF_ANSWER = 'DKA1|';
  const hexToB64 = (hex) => btoa(String.fromCharCode.apply(null, hex.split(':').map((h) => parseInt(h, 16))));
  const b64ToHex = (b) => Array.from(atob(b), (c) => c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')).join(':');
  function packSdp(prefix, sdp) {
    const get = (k) => { const m = sdp.match(new RegExp('a=' + k + ':(\\S+)')); return m ? m[1] : ''; };
    const fp = (sdp.match(/a=fingerprint:sha-256 (\S+)/) || [])[1] || '';
    const cands = [];
    sdp.split(/\r?\n/).forEach((l) => {
      const m = l.match(/^a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ (host|srflx)/i);
      if (m && !cands.some((c) => c[0] === m[1])) cands.push([m[1], m[2]]);
    });
    // Usable IPv4 first, then IPv6, then mDNS .local names (hotspots often cannot resolve them); link-local last
    const rank = (c) => /\.local$/i.test(c[0]) ? 3 : /^169\.254\./.test(c[0]) ? 4 : c[0].indexOf(':') >= 0 ? 2 : 0;
    cands.sort((a, b) => rank(a) - rank(b));
    return prefix + [get('ice-ufrag'), get('ice-pwd'), hexToB64(fp), cands.slice(0, 10).map((c) => c[0] + '#' + c[1]).join(',')].join('|');
  }
  function unpackSdp(text, prefix, setup) {
    const parts = String(text).slice(prefix.length).split('|');
    if (parts.length < 4 || !parts[0] || !parts[1] || !parts[2]) throw new Error('bad code');
    const cands = parts[3] ? parts[3].split(',') : [];
    const lines = ['v=0', 'o=- ' + Date.now() + ' 2 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0', 'a=msid-semantic: WMS',
      'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0'];
    cands.forEach((c, i) => { const k = c.lastIndexOf('#'); lines.push('a=candidate:' + (i + 1) + ' 1 udp ' + (2122260223 - i * 1000) + ' ' + c.slice(0, k) + ' ' + c.slice(k + 1) + ' typ host generation 0'); });
    lines.push('a=end-of-candidates', 'a=ice-ufrag:' + parts[0], 'a=ice-pwd:' + parts[1], 'a=fingerprint:sha-256 ' + b64ToHex(parts[2]),
      'a=setup:' + setup, 'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:262144');
    return lines.join('\r\n') + '\r\n';
  }
  function gathered(pc, ms) {
    return new Promise((res) => {
      if (pc.iceGatheringState === 'complete') return res();
      const t = setTimeout(res, ms || 3000);
      pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } });
    });
  }
  const isOffer = (t) => String(t || '').indexOf(OFF_OFFER) === 0;
  const isAnswer = (t) => String(t || '').indexOf(OFF_ANSWER) === 0;

  // Laptop side: make an offer QR. accept(answerText) resolves with the open data channel.
  async function offlineOffer() {
    const pc = new RTCPeerConnection({ iceServers: [] });
    const dc = pc.createDataChannel('dk', { ordered: true });
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc, 3000);
    const text = packSdp(OFF_OFFER, pc.localDescription.sdp);
    const opened = new Promise((res, rej) => {
      dc.onopen = () => res(dc);
      pc.addEventListener('connectionstatechange', () => { if (pc.connectionState === 'failed') rej(new Error('failed')); });
    });
    return {
      text, pc,
      async accept(answer) {
        if (!isAnswer(answer)) throw new Error('not an answer code');
        await pc.setRemoteDescription({ type: 'answer', sdp: unpackSdp(answer, OFF_ANSWER, 'active') });
        return Promise.race([opened, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 15000))]);
      },
      close() { try { pc.close(); } catch (e) {} }
    };
  }

  // Phone side: answer an offer QR; behaves like client() (send / sendMsg / destroy).
  function offlineClient({ offer, onAnswer, onState, onStatus, onMessage }) {
    const pc = new RTCPeerConnection({ iceServers: [] });
    let dc = null, destroyed = false, lastMsg = 0;
    const onData = (raw) => {
      let m; try { m = JSON.parse(raw); } catch (e) { return; }
      lastMsg = Date.now();
      if (m.t === 'state') onState(m.s); else if (m.t !== 'pong' && onMessage) onMessage(m);
    };
    pc.ondatachannel = (e) => {
      dc = e.channel;
      dc.onopen = () => { onStatus && onStatus('connected'); dc.send(JSON.stringify({ t: 'hello' })); };
      dc.onmessage = (ev) => onData(ev.data);
      dc.onclose = () => { if (!destroyed) onStatus && onStatus('lost'); };
    };
    pc.addEventListener('connectionstatechange', () => { if (!destroyed && (pc.connectionState === 'failed' || pc.connectionState === 'closed')) onStatus && onStatus('lost'); });
    onStatus && onStatus('connecting');
    (async () => {
      await pc.setRemoteDescription({ type: 'offer', sdp: unpackSdp(offer, OFF_OFFER, 'actpass') });
      await pc.setLocalDescription(await pc.createAnswer());
      await gathered(pc, 3000);
      onAnswer && onAnswer(packSdp(OFF_ANSWER, pc.localDescription.sdp));
    })().catch(() => { onStatus && onStatus('badcode'); });
    const ka = setInterval(() => {
      if (dc && dc.readyState === 'open') { try { dc.send(JSON.stringify({ t: 'ping' })); } catch (e) {} }
      if (dc && dc.readyState === 'open' && lastMsg && Date.now() - lastMsg > 20000) onStatus && onStatus('lost');
    }, 5000);
    const sendRaw = (o) => { if (dc && dc.readyState === 'open') { dc.send(JSON.stringify(o)); return true; } return false; };
    return {
      offline: true,
      send(action) { return sendRaw({ t: 'action', action }); },
      sendMsg(msg) { return sendRaw(msg); },
      destroy() { destroyed = true; clearInterval(ka); try { pc.close(); } catch (e) {} }
    };
  }

  window.PBLink = { host, client, makeCode, normCode, PREFIX, offlineOffer, offlineClient, isOffer, isAnswer };
})();
