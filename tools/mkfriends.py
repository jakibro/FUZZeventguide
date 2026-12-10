#!/usr/bin/env python3
"""Builds friends.html from index.html: same app, but with window.FUZZ_FRIENDS set and its own separate saved data. Run after every change to index.html (including the app.js ?v= bump)."""
s = open('index.html').read()
a = s.index('<script>\n/* The main page'); b = s.index('</script>', a) + 9
friends = """<script>
/* Friends page: the app with no prototype controls, and its own copy of the saved data (keys get an fr: prefix), so it always starts from the beginning. */
window.FUZZ_FRIENDS = 1;
(function () { try { var ls = window.localStorage, P = 'fr:', S = Storage.prototype, g = S.getItem, st = S.setItem, rm = S.removeItem;
  S.getItem = function (n) { return this === ls ? g.call(this, P + n) : g.call(this, n); };
  S.setItem = function (n, v) { return this === ls ? st.call(this, P + n, v) : st.call(this, n, v); };
  S.removeItem = function (n) { return this === ls ? rm.call(this, P + n) : rm.call(this, n); };
} catch (e) { /* storage blocked */ } })();
</script>"""
s = s[:a] + friends + s[b:]
s = s.replace('href="manifest.webmanifest"', 'href="manifest-friends.webmanifest"')
open('friends.html', 'w').write(s)
