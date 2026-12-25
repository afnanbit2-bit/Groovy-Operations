/* sx-catalog — the names of all sizes on sale, for the hidden stock page (docs/claude/shopify-live-sync.md). Read only on Shopify.
 *
 * names(env) runs after the night job, in its own live() call: live("shopify-sync names", names, "shopify_sync_meta/names_err").
 * env = what connect() of sx-sync.js gives: { fs, sh, clock, cfg }
 *   fs     store(db): uses get(path) and commit(ops); WRITES must allow the two records NAMES and FIRST
 *   sh     shopify(): uses ask(name, variables, query) only
 *   clock  now() in seconds
 *   cfg    optional namesPage = sizes per page (250)
 * It throws when something is wrong and has then written nothing; live() saves the error in names_err.
 *
 * Writes, in ONE batch and only what changed:
 *   shopify_article_summary/names  { made, n, z }  z = { variant: [title, size, sku] }, every size of an active product
 *   shopify_article_summary/first  { made, z }     z = [[variant, title, size]], up to 200, highest pace first
 */
"use strict";
const { TIP, text, pack, unpack } = require("./sx-count.js");

const SUM = "shopify_article_summary/", NAMES = SUM + "names", FIRST = SUM + "first";
const TOP = 200;
const MAX_BYTES = 900 * 1000; // Firestore refuses a record over 1 MiB
const MISSING = 0.05; // the live sync refuses a stock read by the same share
// all sizes, not only the active ones: only so a cut list can be told from products taken off sale
const QUERY = "query sxNames($first:Int!,$after:String){productVariants(first:$first,after:$after,sortKey:ID){nodes{legacyResourceId title sku product{title status}} pageInfo{hasNextPage endCursor}}}";

const read = async (fs, p) => { const s = await fs.get(p); return s.exists ? unpack(s.data().z) : null; };

async function names({ fs, sh, clock, cfg = {} }) {
  const stock = await read(fs, SUM + "stock");
  if (!stock) return { skipped: "no stock record yet" };

  const vars = { first: cfg.namesPage || 250, after: null }, seen = new Map(); // ask() makes vars.first smaller after an error
  for (;;) {
    const p = (await sh.ask("sxNames", vars, QUERY)).productVariants;
    if (!p.nodes.length) throw new Error("names: empty page");
    for (const n of p.nodes) seen.set(n.legacyResourceId, n);
    if (!p.pageInfo.hasNextPage) break;
    vars.after = p.pageInfo.endCursor;
  }

  // the stock record is the check: a short list never replaces a whole one, a few missing sizes keep their old name
  const sizes = Object.keys(stock), missing = sizes.filter((v) => !seen.has(v));
  if (missing.length > sizes.length * MISSING) throw new Error(`names: half a list, ${missing.length} of ${sizes.length} sizes missing`);
  const old = (await read(fs, NAMES)) || {}, list = {};
  for (const v of missing) if (old[v]) list[v] = old[v];
  for (const [v, n] of seen) if (v !== TIP && n.product.status === "ACTIVE") list[v] = [n.product.title, n.title, n.sku || ""];

  const pace = (await read(fs, SUM + "pace")) || {}, speed = (v) => (pace[v] ? pace[v][2] : 0);
  const top = Object.keys(list).sort((a, b) => speed(b) - speed(a) || a - b).slice(0, TOP).map((v) => [v, list[v][0], list[v][1]]);

  const ops = [], made = clock.now(), n = Object.keys(list).length;
  const put = (p, t, before, more) => {
    if (t === before) return;
    const z = pack(t);
    if (z.length > MAX_BYTES) throw new Error(`names: ${p} is too big, ${z.length} bytes`);
    ops.push({ p, set: Object.assign({ made, z }, more) });
  };
  put(NAMES, text(list), text(old), { n });
  put(FIRST, JSON.stringify(top), JSON.stringify(await read(fs, FIRST)));
  if (ops.length) await fs.commit(ops);
  return { n, kept: missing.length, writes: ops.length };
}

module.exports = { names, NAMES, FIRST, QUERY };
