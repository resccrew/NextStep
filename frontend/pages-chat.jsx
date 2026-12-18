/* global React, Icon, Loader, ErrorState, PageHead, Avatar, CandidateAvatar, relTime */
const { useState: useStateC, useEffect: useEffectC, useLayoutEffect: useLayoutEffectC, useRef: useRefC, useCallback: useCallbackC } = React;

const CHAT_POLL_MS = 4000;
const CHAT_RECONNECT_MS = 15000;
const CHAT_NEAR_BOTTOM_PX = 120;

// Smooth scroll to the end of a message pane; from far away jump close to the end first,
// so the animation stays short even in a long history.
function scrollPaneToEnd(el) {
  const nearEnd = el.scrollHeight - el.clientHeight * 2;
  if (el.scrollTop < nearEnd) el.scrollTop = nearEnd;
  el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
}

// Push socket `${CHAT_WS_URL}${path}?token=<access>` (backend: chat/consumers.py). Calls onUp when
// live and onDown when it drops or is refused (the caller polls meanwhile), retrying every 15 s.
// The handshake can't refresh the JWT: open it after a REST call on the page, which refreshes it.
// Returns stop(), or null when WebSockets are off (no CHAT_WS_URL, mock mode).
function liveSocket(path, { onEvent, onUp, onDown }) {
  const base = window.CHAT_WS_URL;
  if (!base || (window.NSApi && window.NSApi.isMock) || typeof WebSocket === 'undefined') return null;
  let ws = null;
  let timer = null;
  let stopped = false;
  const retry = () => {
    if (!stopped && !timer) timer = setTimeout(() => { timer = null; connect(); }, CHAT_RECONNECT_MS);
  };
  const connect = () => {
    const token = localStorage.getItem('access_token');
    try {
      if (!token) throw new Error('no token');
      ws = new WebSocket(`${base}${path}?token=${encodeURIComponent(token)}`);
    } catch (e) {
      onDown();
      retry();
      return;
    }
    ws.onopen = () => { if (!stopped) onUp(); };
    ws.onmessage = (ev) => {
      try {
        const payload = JSON.parse(ev.data);
        if (payload && payload.type && !stopped) onEvent(payload);
      } catch (e) {}
    };
    ws.onclose = () => { // also follows onerror
      ws = null;
      if (stopped) return;
      onDown();
      retry();
    };
  };
  connect();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    if (ws) { try { ws.close(); } catch (e) {} }
  };
}

// ============ F19 / F20 / F21: Real-time chat (WS with automatic 4s REST polling fallback) ============
function ChatPage({ user, initialConvId = null, onUnreadChange, onNav, onToast }) {
  const isRecruiter = user && ['recruiter', 'employer'].includes(user.account_type);
  const [conversations, setConversations] = useStateC([]);
  const [loading, setLoading] = useStateC(true);
  const [loadError, setLoadError] = useStateC('');
  const [activeId, setActiveId] = useStateC(initialConvId);
  const [mobileOpen, setMobileOpen] = useStateC(!!initialConvId);
  const [messages, setMessages] = useStateC([]);
  const [msgLoading, setMsgLoading] = useStateC(false);
  const [draft, setDraft] = useStateC('');
  const [sending, setSending] = useStateC(false);
  const [transport, setTransport] = useStateC('poll'); // 'ws' | 'poll' | 'offline'

  const messagesRef = useRefC(null);
  const nearBottomRef = useRefC(true);
  const jumpInstantRef = useRefC(true); // next render with this conversation's messages: jump to the end
  const lastShownIdRef = useRefC(0);
  const [jump, setJump] = useStateC(null); // null | 'new' (unseen messages below) | 'down' (far from the end)
  const lastMsgIdRef = useRefC(0);
  const pollRef = useRefC(null);
  const mountedRef = useRefC(true);

  useEffectC(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  useEffectC(() => {
    if (loading || !onUnreadChange) return;
    const total = conversations.reduce((sum, c) => sum + (Number(c.unread_count) || 0), 0);
    onUnreadChange(total);
  }, [conversations, loading]);

  const loadConversations = useCallbackC(async (silent = false) => {
    if (!silent) { setLoading(true); setLoadError(''); }
    const res = await window.NSApi.get('/api/chat/conversations/');
    if (!mountedRef.current) return;
    if (!silent) setLoading(false);
    if (!res.ok) {
      if (!silent) setLoadError(res.error.message || 'Nie udało się wczytać rozmów.');
      else setTransport('offline');
      return;
    }
    const list = window.NSApi.listOf(res.data);
    setConversations(list);
    if (!silent && !activeId && list.length > 0) {
      setActiveId(initialConvId && list.some((c) => c.id === initialConvId) ? initialConvId : list[0].id);
    }
  }, [activeId, initialConvId]);

  useEffectC(() => { loadConversations(false); }, [user && user.id]);

  // Latest values for the long-lived list socket below.
  const loadConvRef = useRefC(loadConversations);
  loadConvRef.current = loadConversations;
  const convsRef = useRefC(conversations);
  convsRef.current = conversations;

  // Conversation list: per-user stream (preview, unread, new conversations) when live,
  // otherwise refreshed every 4 s. Opened after the first list load (fresh token).
  const listReady = !loading && !loadError;
  useEffectC(() => {
    if (!listReady) return undefined;
    let listPoll = null;
    const startListPolling = () => {
      if (!listPoll) listPoll = setInterval(() => loadConvRef.current(true), CHAT_POLL_MS);
    };
    const stopListPolling = () => {
      if (listPoll) { clearInterval(listPoll); listPoll = null; }
    };
    const stopSocket = liveSocket('/chat/', {
      onUp: () => { stopListPolling(); loadConvRef.current(true); }, // catch up on the gap
      onDown: startListPolling,
      onEvent: (payload) => {
        const upd = payload.type === 'conversation.updated' && payload.conversation;
        if (!upd) return;
        if (!convsRef.current.some((c) => c.id === upd.id)) { loadConvRef.current(true); return; } // new one
        setConversations((prev) => prev
          .map((c) => (c.id === upd.id ? { ...c, ...upd } : c))
          .sort((a, b) => String(b.last_message_at || '').localeCompare(String(a.last_message_at || ''))));
      }
    });
    if (!stopSocket) startListPolling();
    return () => {
      stopListPolling();
      if (stopSocket) stopSocket();
    };
  }, [listReady]);

  useEffectC(() => {
    if (initialConvId) {
      setActiveId(initialConvId);
      setMobileOpen(true);
    }
  }, [initialConvId]);

  const markRead = useCallbackC(async (convId) => {
    if (!convId) return;
    const res = await window.NSApi.post(`/api/chat/conversations/${convId}/read/`, {});
    if (!mountedRef.current || !res.ok) return;
    setConversations((prev) => prev.map((c) => (c.id === convId ? { ...c, unread_count: 0 } : c)));
  }, []);

  const fetchMessages = useCallbackC(async (convId, afterId = 0) => {
    if (!convId) return;
    const qs = afterId > 0 ? `?after=${afterId}` : '';
    const res = await window.NSApi.get(`/api/chat/conversations/${convId}/messages/${qs}`);
    if (!mountedRef.current) return;
    if (!res.ok) {
      setTransport('offline');
      return;
    }
    setTransport((t) => (t === 'offline' ? 'poll' : t));
    const incoming = window.NSApi.listOf(res.data);
    if (afterId > 0) {
      if (incoming.length > 0) {
        setMessages((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          const merged = [...prev, ...incoming.filter((m) => !seen.has(m.id))];
          lastMsgIdRef.current = merged.length ? merged[merged.length - 1].id : lastMsgIdRef.current;
          return merged;
        });
        markRead(convId);
      }
    } else {
      setMessages(incoming);
      lastMsgIdRef.current = incoming.length ? incoming[incoming.length - 1].id : 0;
      markRead(convId);
    }
  }, [markRead]);

  // Load history, then the conversation socket (if configured) or 4s REST polling fallback (F20)
  useEffectC(() => {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    if (!activeId) return undefined;

    let cancelled = false;
    let stopSocket = null;
    lastMsgIdRef.current = 0;
    setMsgLoading(true);

    const stopPolling = () => {
      if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    };
    const startPolling = () => {
      if (cancelled || pollRef.current) return;
      setTransport((t) => (t === 'offline' ? t : 'poll'));
      pollRef.current = setInterval(() => fetchMessages(activeId, lastMsgIdRef.current), CHAT_POLL_MS);
    };

    // The history request refreshes an expired token, so the socket opens after it.
    fetchMessages(activeId, 0).finally(() => {
      if (cancelled) return;
      setMsgLoading(false);
      stopSocket = liveSocket(`/chat/${activeId}/`, {
        onUp: () => {
          stopPolling();
          setTransport('ws');
          fetchMessages(activeId, lastMsgIdRef.current); // catch up on the gap
        },
        onDown: startPolling,
        onEvent: (payload) => {
          if (payload.type !== 'message.new' || !payload.message) return;
          const msg = payload.message;
          setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
          lastMsgIdRef.current = Math.max(lastMsgIdRef.current, msg.id);
          if (msg.sender_id !== (user && user.id)) markRead(activeId);
        }
      });
      if (!stopSocket) startPolling();
    });

    return () => {
      cancelled = true;
      stopPolling();
      if (stopSocket) stopSocket();
    };
  }, [activeId]);

  // Scrolling: open a conversation at its end; follow new messages only when the reader is
  // already near the end (or sent it), otherwise leave the view and offer "Nowe wiadomości".
  // a layout effect declared first, so it runs before the scroll below in the same commit
  useLayoutEffectC(() => {
    jumpInstantRef.current = true;
    nearBottomRef.current = true;
    setJump(null);
  }, [activeId, mobileOpen]);

  useLayoutEffectC(() => {
    const el = messagesRef.current;
    if (!el || msgLoading) return;
    const last = messages[messages.length - 1];
    const lastId = last ? last.id : 0;
    if (jumpInstantRef.current) {
      el.scrollTop = el.scrollHeight;
      if (!last || last.conversation_id === activeId) jumpInstantRef.current = false;
    } else if (lastId > lastShownIdRef.current) {
      if (nearBottomRef.current || (last && last.sender_id === (user && user.id))) {
        scrollPaneToEnd(el);
        nearBottomRef.current = true;
        setJump(null);
      } else {
        setJump('new');
      }
    }
    lastShownIdRef.current = lastId;
  }, [messages, msgLoading, activeId, mobileOpen]);

  const onMessagesScroll = () => {
    const el = messagesRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    nearBottomRef.current = dist < CHAT_NEAR_BOTTOM_PX;
    if (nearBottomRef.current) setJump(null);
    else setJump((j) => (j === 'new' ? j : (dist > el.clientHeight ? 'down' : null)));
  };

  const scrollToEnd = () => {
    const el = messagesRef.current;
    if (el) scrollPaneToEnd(el);
    nearBottomRef.current = true;
    setJump(null);
  };

  const sendMessage = async (e) => {
    if (e) e.preventDefault();
    const txt = draft.trim();
    if (!txt || !activeId || sending) return;
    setSending(true);
    setDraft('');
    const res = await window.NSApi.post(`/api/chat/conversations/${activeId}/messages/`, { text: txt });
    if (!mountedRef.current) return;
    setSending(false);
    if (!res.ok) {
      setDraft(txt);
      onToast && onToast(res.error.message || 'Nie udało się wysłać wiadomości.');
      return;
    }
    const msg = res.data;
    setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
    lastMsgIdRef.current = msg.id;
    setConversations((prev) => prev.map((c) => (c.id === activeId
      ? { ...c, last_message: msg.text, last_message_at: msg.created_at }
      : c)));
  };

  const activeConv = conversations.find((c) => c.id === activeId) || null;

  if (loading) {
    return <Loader text="Wczytywanie rozmów…" />;
  }

  if (loadError) {
    return <ErrorState title="Nie udało się wczytać czatu" text={loadError} onRetry={() => loadConversations(false)} />;
  }

  // F21: Candidate chat locked until first incoming offer from a recruiter
  if (!isRecruiter && conversations.length === 0) {
    return (
      <>
        <PageHead title="Wiadomości">
          <span className="muted">Bezpośredni kontakt z rekruterami.</span>
        </PageHead>
        <div className="card card-lg stub-card" data-chat-locked="true">
          <div className="stub-icon" aria-hidden="true"><Icon.Chat width="22" height="22" /></div>
          <h2 style={{ fontSize: 21, fontWeight: 700, margin: 0 }}>Czat otworzy się po otrzymaniu pierwszej oferty</h2>
          <p className="muted" style={{ margin: 0, maxWidth: 520, lineHeight: 1.55 }}>
            W NextStep rozmowę rozpoczyna rekruter wysyłając Ci konkretną propozycję współpracy.
            Upewnij się, że masz uzupełniony profil i włączoną widoczność dla rekruterów.
          </p>
          <div className="row gap-8" style={{ flexWrap: 'wrap', marginTop: 8 }}>
            <button type="button" className="btn btn-primary" onClick={() => onNav && onNav('search')}>
              Przeglądaj oferty
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => onNav && onNav('invitations')}>
              Sprawdź zaproszenia i oferty
            </button>
          </div>
        </div>
      </>
    );
  }

  // Recruiter with no conversations yet
  if (isRecruiter && conversations.length === 0) {
    return (
      <>
        <PageHead title="Czat">
          <span className="muted">Rozmowy z kandydatami.</span>
        </PageHead>
        <div className="card card-lg stub-card">
          <div className="stub-icon" aria-hidden="true"><Icon.Chat width="22" height="22" /></div>
          <h2 style={{ fontSize: 21, fontWeight: 700, margin: 0 }}>Brak aktywnych rozmów</h2>
          <p className="muted" style={{ margin: 0, maxWidth: 500, lineHeight: 1.55 }}>
            Wątek czatu tworzy się automatycznie w momencie wysłania oferty do kandydata.
          </p>
          <button type="button" className="btn btn-primary" style={{ marginTop: 8 }} onClick={() => onNav && onNav('candidates')}>
            <Icon.Users />Przeglądaj kandydatów
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <PageHead title={isRecruiter ? 'Czat' : 'Wiadomości'} right={
        <span className="chat-transport" role="status">
          <span className="dot" style={{ background: transport === 'offline' ? 'var(--danger)' : 'var(--st-offer)' }}></span>
          {transport === 'ws' ? 'Połączono na żywo' : transport === 'offline' ? 'Ponawiam połączenie…' : 'Aktywny (co 4 s)'}
        </span>
      }>
        <span className="muted">{conversations.length} {conversations.length === 1 ? 'rozmowa' : 'rozmów'}</span>
      </PageHead>

      <div className={`chat-shell ${mobileOpen ? 'is-chat-open' : ''}`}>
        {/* F19: Conversation list */}
        <aside className="chat-list" aria-label="Lista rozmów">
          {conversations.map((c) => {
            const active = c.id === activeId;
            return (
              <button key={c.id} type="button"
                className={`chat-item ${active ? 'is-active' : ''}`}
                data-conv-id={c.id}
                onClick={() => { setActiveId(c.id); setMobileOpen(true); }}>
                {isRecruiter ? (
                  <CandidateAvatar
                    candidate={{
                      id: c.candidate_id,
                      display_name: c.peer_name,
                      is_anonymous: !!c.peer_is_anonymous,
                      avatar_url: c.peer_avatar_url || null,
                      avatar_variant: c.peer_avatar_variant || null
                    }}
                    size={38}
                    showBadge
                  />
                ) : (
                  <Avatar name={c.peer_name || '?'} size={38} />
                )}
                <div className="chat-item-body">
                  <div className="chat-item-top">
                    <strong className="chat-peer">{c.peer_name}</strong>
                    {c.last_message_at && <span className="chat-time">{relTime(c.last_message_at)}</span>}
                  </div>
                  {c.offer_title && <span className="chat-offer-ref">{c.offer_title}</span>}
                  <div className="chat-item-bottom">
                    <span className="chat-snippet">{c.last_message || 'Brak wiadomości'}</span>
                    {c.unread_count > 0 && <span className="cnt">{c.unread_count}</span>}
                  </div>
                </div>
              </button>
            );
          })}
        </aside>

        {/* F20: Active conversation window */}
        <section className="chat-window" aria-label="Okno rozmowy">
          {!activeConv ? (
            <div className="chat-empty muted">Wybierz rozmowę z listy po lewej.</div>
          ) : (
            <>
              <header className="chat-win-head">
                <button type="button" className="btn btn-ghost btn-sm chat-back-btn" onClick={() => setMobileOpen(false)}>
                  <Icon.ArrowLeft />Rozmowy
                </button>
                {isRecruiter ? (
                  <CandidateAvatar
                    candidate={{
                      id: activeConv.candidate_id,
                      display_name: activeConv.peer_name,
                      is_anonymous: !!activeConv.peer_is_anonymous,
                      avatar_url: activeConv.peer_avatar_url || null,
                      avatar_variant: activeConv.peer_avatar_variant || null
                    }}
                    size={36}
                    showBadge
                  />
                ) : (
                  <Avatar name={activeConv.peer_name || '?'} size={34} />
                )}
                <div className="col" style={{ minWidth: 0 }}>
                  <strong style={{ fontSize: 15 }}>{activeConv.peer_name}</strong>
                  <span className="muted" style={{ fontSize: 12 }}>
                    {[activeConv.company_name, activeConv.offer_title].filter(Boolean).join(' · ')}
                  </span>
                </div>
              </header>

              <div className="chat-pane">
              <div className="chat-messages" role="log" aria-live="polite" ref={messagesRef} onScroll={onMessagesScroll}>
                {msgLoading ? (
                  <Loader text="Wczytywanie historii…" />
                ) : messages.length === 0 ? (
                  <div className="chat-empty muted">Napisz pierwszą wiadomość w tym wątku.</div>
                ) : (
                  messages.map((m) => {
                    const mine = m.sender_id === user.id;
                    return (
                      <div key={m.id} className={`chat-msg ${mine ? 'is-mine' : 'is-theirs'}`} data-msg-id={m.id}>
                        <div className="chat-bubble">{m.text}</div>
                        <span className="chat-msg-time">
                          {m.created_at ? relTime(m.created_at) : ''}
                          {mine && m.read_at ? ' · Przeczytano' : ''}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
              {jump && (
                <button type="button" className="btn btn-sm chat-jump" onClick={scrollToEnd}>
                  {jump === 'new' ? 'Nowe wiadomości ↓' : 'Na dół ↓'}
                </button>
              )}
              </div>

              <form className="chat-composer" onSubmit={sendMessage}>
                <textarea className="textarea chat-input" rows="2"
                  placeholder="Napisz wiadomość… (Enter — wyślij, Shift+Enter — nowa linia)"
                  aria-label="Treść wiadomości"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      sendMessage();
                    }
                  }} />
                <button type="submit" className="btn btn-primary" disabled={sending || !draft.trim()}>
                  <Icon.Send />Wyślij
                </button>
              </form>
            </>
          )}
        </section>
      </div>
    </>
  );
}
