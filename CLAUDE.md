# Leap of Love

Tilt or touch to steer, and bounce as high as you can. One of the three games on the [Wedding Arcade](https://github.com/calebleungg/wedding-arcade) menu; that repo's `CLAUDE.md` covers how the four repos fit together.

- **Code:** `index.html` (page and styles) and `game.js` (everything else, drawn on a canvas). No build step, no dependencies.
- **Edit first:** the `CONFIG` block at the top of `game.js` holds the names, faces, milestone banners and ending messages.
- **Deploy:** GitHub Pages serves `main` at https://calebleungg.github.io/leap-of-love/. Merging to `main` is live for guests within a minute or two.
- **Leaderboard:** scores are saved under `/scores` in the shared Firebase database. These are guests' real scores, so never send test scores to it.
- **Test:** with the four repos checked out side by side, run `node ../wedding-arcade/tools/smoke.js`.
- **Test links:** `?demo` plays itself and never sends a score. Add `&nobot` to play by hand.

## Database rules

`database.rules.json` holds the access rules for **all three** games' leaderboards. Pages does not deploy it. After changing it, run `npx firebase-tools deploy --only database` here, signed in to the Google account that owns the Firebase project `leap-of-love-2f1f30`. Or paste the whole file over the rules in the Firebase console (Realtime Database > Rules) and press Publish.

`/tug` holds the two-phone match rooms for Tug of Vows (in `wedding-arcade/tug-of-vows/`), one per four-letter code. A room has two seats, or six when it is made with `max: 3` (three a side). A code can be reused once its room is six hours old.
