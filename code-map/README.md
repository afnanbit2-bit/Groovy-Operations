# code-map

A slimmed code graph of this repository (function and file names, call and import edges, line numbers). Code structure only: it is built from the tracked files by `graphify update .` and contains nothing that is not already in the code.

Use it with graphify 0.9.x (`pipx install graphifyy==0.9.133`):

```bash
graphify def NAME --graph code-map/graph.json
graphify callers NAME --graph code-map/graph.json
graphify outline js/po-registry.js --graph code-map/graph.json
graphify explain "NAME()" --graph code-map/graph.json
```

`graph.built_from_commit` inside `graph.json` says which commit it was built from. It can lag `main`: for code changed since, read the file. It is not rebuilt on every merge, on purpose (each refresh adds about 1 MB to history).

Refresh by hand, from a clean checkout of `main`, a few times a month or after a big merge:

```bash
graphify update . && node scripts/code-map-slim.mjs
```

then commit only `code-map/graph.json`. It is never served: `netlify.toml` returns 404 for `/code-map/*`, and it is not in the `sw.js` precache. Never commit `graphify-out/` or anything from `~/.graphify`.
