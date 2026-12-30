# Where the player list comes from

`players-2026-12-30.csv`: 530 players from Basketball Reference, read on 30 December 2026, with four seasons per player (2023-24 to 2026-27).
The 323 with `in_first_list` = yes are in the game, at least ten per team. The salaries of all 530 make the payrolls.

- `level`: box plus-minus over four seasons, weights 3, 1, 0.55 and 0.3 times minutes, pulled towards an average player when there are few minutes.
  This season may move a player at most 15% away from the three before it, more for players under 25. Class first, form second.
- Injuries: a missed season simply counts for nothing. It does not pull anybody down.
- `worth_m`: from the level, times playing time, times up to 10% for awards.
- `form`: this season against the player's own last three.

After a change: `npm run players`.
