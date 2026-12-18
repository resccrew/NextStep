/* global window */
// Backend base URL. Change here only; every fetch builds its URL from window.API_BASE.
window.API_BASE = 'http://localhost:8000';
// Chat WebSocket base, derived from API_BASE (http -> ws, https -> wss). Empty = REST polling only.
window.CHAT_WS_URL = window.API_BASE.replace(/^http/, 'ws') + '/ws';
