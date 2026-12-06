# Fingerprints

Every site you build with **scroll-craft** gets one row here, appended after it
ships. The registry exists so your next build can prove it is a different page
rather than a re-skin of one you already made.

This file is **yours**. It starts empty on purpose: the gate is about not
repeating *yourself*, so it has nothing to say until you have built something.

The rules and the gate live in the skill's
`references/uniqueness.md`. Short version:

**A new build must differ from EVERY row below on at least 4 of the 6
dimensions.** Four against each row individually, not four on average across the
table. If a planned build fails, change the plan. Never edit a row to make room
for it.

The six dimensions are: **grammar**, **nav treatment**, **hero device**,
**act-sequence shape**, **close pattern**, **signature move**.

Dimension 6 is free, because a signature move is unique by definition. So the
gate really asks for three more out of the remaining five, and a build that
changes only grammar and world will fail it.

---

## The registry

| Build | Grammar | Nav treatment | Hero device | Act-sequence shape | Close pattern | Signature move | World | Port |
|---|---|---|---|---|---|---|---|---|
| forge-ai | Live surface | Shell top bar: mark, section tab strip, Sign in + Start building (the product's own chrome) | Natural-flow hero: centred product composer with intent chips, real alpha UI planes at 4 depths + pointer depth, windows sink on exit | flow > pin(3.2, peak) > flow+reveal > pan(2.4) > pin(1.6) > flow > pin(1.2); 7 acts, 11.7vh desktop | Pinned hold on a real composer input pre-filled with the visitor's intent; submit = Start building; legal footer inside the stage | Intent tether: the visitor's sentence titles the windows that fly from depth and dock around a docking composer, then waits in the closing input | Product surface, Ember Night lit low (real captures + live A2UI catalog) | vite 3602 /home |


---

## What is taken

Add a bullet here whenever a build claims something a later build should avoid
reusing: a grammar, a nav treatment, a close pattern, a signature move, an
act-count-and-length band. The shared columns are what the next build inherits
as a constraint, so writing them down is the whole point.

- Live surface grammar with shell-chrome nav and a real-input close (forge-ai).
- Intent tether / windows docking around a composer (forge-ai).
- 7 acts at 11.7vh with a single pinned peak of 3.2 (forge-ai).

---

## Appending a row

After shipping, add one line to the table and one bullet to **What is taken** if
the build claimed something new. Fill every column. Say what the build shares
with existing rows.

Rows are append-only. A build that has been superseded stays in the table,
because the space it occupies is still occupied.

---

## Worked example

The skill's author kept a registry of twelve builds across eight page grammars.
If you want to see what a filled-in table looks like, and which shapes tend to
collide, read `EXAMPLES.md` in the scroll-craft repository. Treat it as
illustration only: those rows are somebody else's builds and they do **not**
constrain yours.
