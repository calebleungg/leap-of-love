# Leap of Love

Tilt or touch to steer, and bounce as high as you can. One of the three games on the [Wedding Arcade](https://github.com/calebleungg/wedding-arcade) menu; that repo's `CLAUDE.md` covers how the four repos fit together.

- **Code:** `index.html` (page and styles) and `game.js` (everything else, drawn on a canvas). No build step, no dependencies.
- **Edit first:** the `CONFIG` block at the top of `game.js` holds the names, faces, milestone banners and ending messages.
- **Deploy:** GitHub Pages serves `main` at https://calebleungg.github.io/leap-of-love/. Merging to `main` is live for guests within a minute or two.
- **Leaderboard:** scores are saved under `/scores` in the shared Firebase database. These are guests' real scores, so never send test scores to it.
- **Test:** with the four repos checked out side by side, run `node ../wedding-arcade/tools/smoke.js`.
- **Test links:** `?demo` plays itself and never sends a score. Add `&nobot` to play by hand.

## Database rules

`database.rules.json` holds the access rules for **all three** games' leaderboards. Merging a change to it into `main` publishes it: `.github/workflows/publish-rules.yml` runs `tools/publish-rules.js`, and the result shows in the repository's Actions tab. Pages has no part in it.

- Don't edit the rules in the Firebase console. If someone has, the workflow stops rather than undo the edit: copy the edit into the file, or run the workflow by hand with "overwrite" ticked.
- The Google service account key is the `FIREBASE_SERVICE_ACCOUNT` secret in the `firebase` environment, which only `main` can use. It can also change the leaderboards, so never put it anywhere else.
- If a new game needs new rules, merge the rules and check that the run passed before merging the game.

`/tug` holds the two-phone match rooms for Tug of Vows (in `wedding-arcade/tug-of-vows/`), one per four-letter code. A room has two seats, or six when it is made with `max: 3` (three a side). A code can be reused once its room is six hours old.

`/slice` holds the same kind of rooms for Last Slice (in `wedding-arcade/last-slice/`), with six seats.

`/bomb` holds them for Bouquet Bomb (in `wedding-arcade/bouquet-bomb/`), also with six seats. A step under `k` can be written once and never changed.
