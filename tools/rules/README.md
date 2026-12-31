# tools/rules: Firestore rules size, equivalence and refactor tools

Plain node scripts (node 18+), no npm dependencies, except `runprobe.js` which needs the Firebase emulator packages (see below).
They read the crude-stripped deploy text (`grep -v '^\s*//' f | sed 's/^[ \t]*//' | grep -v '^$'`) or the commented repo file; both parse.
Used for the rules diet (docs/claude/rules-and-credentials.md) and required by docs/claude/rules-publish-protocol.md rule f and g.

## Count AST nodes (the proxy for the 256,000 B compiled cap)
    node tools/rules/ast.js firestore.rules
Prints JSON: `nodes` is the figure quoted in the docs (live 9c24dd5c = 18,916; diet AB = 16,696). Nodes are not bytes: use csize.js for the cap.

## Compiled size (the real 256,000 B cap)
    node tools/rules/csize.js firestore.rules
Calculates what Google counts, from the text alone. Exact on all three refusals with a known text (272,411 / 256,960 / 257,904 B). The publisher runs it on every preview.
`CompiledSize.java` measures the same with Google's own compiler (inside the emulator jar; how to run: its head). Run both when a new kind of expression is used for the first time.

## Prove two rule files equivalent (inlining checker)
    node tools/rules/chk/check.js live.rules candidate.rules
Inlines every helper call in every `allow` and compares the canonical text per match path. Last line must be `EQUIVALENT: all N match paths / M allows identical after full inlining`.
A candidate that uses `sp('a,b')` is first expanded back: `node tools/rules/unsp.js candidate.rules candidate.x.rules`, then check live against `candidate.x.rules`.
A helper whose body legitimately changed is only accepted if it is parameterless and auth-pure (exhaustive evaluation, `chk/semcheck.js`); anything else is reported as unproven.

## Prove two rule files equal in every respect that matters (deep check)
    node tools/rules/chk/deepcheck.js before.rules after.rules
Written for the `squeeze` transform (`publish/squeeze.js`) and shares no code with it or with `check.js`: own parser, own name lookup, own budget count. It writes every condition out in full and compares the SET of conditions per match path and method (get, list, create, update, delete). It keeps an argument or `let` value that can fail in the comparison, so a helper that hides or brings forward an error is refused. It also checks the limits on the new text: worst case of 1,000 evaluated expressions per path and method (or not more than before), call depth 20, 7 arguments, 10 lets. Last line must start with `EQUAL:`.
Google reads `a in b == c` differently from left to right; the deep check refuses such a line without brackets, and `chk/expr.js` always prints the brackets. To rule out that our parsers misread something, let Google's own parser read both files and compare those trees (how to build: head of `AstJson.java`):
    java -cp $JAR:/tmp/cs AstJson before.rules > a.json; java -cp $JAR:/tmp/cs AstJson after.rules > b.json; node tools/rules/chk/deepcheck.js a.json b.json

`check.js` goes by names, so it cannot compare a squeezed or short-named text with another text (it reports differences everywhere); use the deep check for those.

## Scope lint
    node tools/rules/chk/scopelint.js candidate.rules
Every call to a user function must resolve from the call site's match scope. Must print `0 violations`.

## Call depth
    node tools/rules/depth.js candidate.rules
Max helper call depth (documented runtime limit is 20; hypothesis, not tested).

## Squeeze (size step 3)
    node tools/rules/publish/squeeze.js readable.rules out.rules        # OFF=dead,allows,inline,templates,locals leaves passes out, to measure one
Made for the publisher (transform `squeeze`, `publish/README.md`); this command is only for measuring.

## Diet transforms (rebuild a candidate from a new live text)
    node tools/rules/tierA.js live.rules A.rules A.log.json          # string lists -> sp('a,b'), adds helper sp
    OFF=rsActive,lockedByMe,whOrdStr node tools/rules/tierB.js A.rules AB.rules repAB.json   # 15 pure helpers (run on live.rules instead for B-only)
    node tools/rules/listproof.js A.log.json live.rules A.rules       # every conversion round-trips to the live lists
Always follow with check.js, scopelint.js and the emulator suites.

## Emulator identity probe of every converted list
    node tools/rules/genprobe.js A.log.json probe/lp               # writes probe/lp.N.rules (add `mutate` as 3rd arg for the negative control)
    PORT=19501 EMU_DEPS=<dir with node_modules of firebase-tools + @firebase/rules-unit-testing + firebase> \
      firebase emulators:exec --only firestore --project demo-lpa "node tools/rules/runprobe.js probe/lp"
Expected `list identity probe: N as-expected, 0 unexpected`. For the mutated set pass the mutated index as 2nd arg (`lpm 5`): block 5 must be refused.
Dependencies: firebase-tools (emulator, Java), @firebase/rules-unit-testing, firebase. Install in a scratch folder, never in the repo.
