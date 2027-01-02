// lib/committees.js (the bill modal's committee chips) reads its escaper from the browser board's globals. The bill page draws the same chips on the server, so that global is set here; import this first.
const MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
globalThis.BoardUtil = globalThis.BoardUtil || { escapeHtml: (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => MAP[c]) };
