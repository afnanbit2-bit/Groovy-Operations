# Builders' plans

One file per builder. Every Claude session reads all of them before it starts work and updates only its own file when something changes. This folder is how the builders stay in step without waiting for each other.

| File | Builder | What it covers |
|---|---|---|
| `ammar.md` | Ammar and his Claude | UI and functionality, the new-look kit, Hub, dashboard, rules diet, QC rights, the January payroll check |
| `afnan.md` | Afnan and his Claude | Operations logic (Product Library, Suggested POs, New PO, PO Registry, stitching and vendor stages), Accounts, HRM code |
| `TEMPLATE.md` | any new builder | Copy it to `<name>.md` and fill it in |

Run `node plans/status.mjs` to print every builder's status card in one table. Nothing generated is committed, so nothing can conflict.

## Rules

1. **Read all plans first.** At the start of a session, read every file here, newest `updated:` first. Do not rely on memory of an earlier session.
2. **Edit only your own file.** Never edit another builder's plan. To ask them something, write it under "Asks" in your own file, naming who it is for. They answer in their own file.
3. **Update when something changes**, not at the end: a decision, a new claim on a shared file, a change of what is next, a blocker. Change `updated:` each time.
4. **Mark every line** as one of: Decided (by whom), Position (a builder's own view, not agreed), Proposed, Open, Built. Never record a proposal as decided.
5. **Claim shared files.** Before editing `index.html`, `sw.js`, `netlify.toml`, `CLAUDE.md`, `.github/workflows/*`, `firestore.rules` or `package.json`, check the other plans' "Claims". If another builder has claimed it, write an Ask and wait. One editor at a time.
6. **Plans never decide anything.** A decision counts only when the owner who made it is named and dated.

## What must never go in a plan file

This repository is public. No security findings, credentials, access links or tokens, no pay, loans or personal data of staff, no customer data, and no business numbers a competitor could use (sales, stock counts, costs, supplier terms). Use roles, not names, for anything about staff rights. Put the detail in the project's private notes and leave a one-line pointer saying that it exists.

## Avoiding edit clashes

- One file per builder means two builders never edit the same file.
- Plan commits touch only your own `plans/<name>.md`. Use a small branch `plans/<name>`, pull before you push, and never rewrite history on it.
- If your push is rejected, pull and push again. Because only you edit your file, the merge is automatic.
