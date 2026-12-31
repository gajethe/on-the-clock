# Where the player list comes from

`players-2026-12-30.csv`: 530 players from Basketball Reference, read on 30 December 2026, with four seasons per player (2023-24 to 2026-27).
The 323 with `in_first_list` = yes are in the game, at least ten per team. The salaries of all 530 make the payrolls.

- `level`: box plus-minus over four seasons, weights 3, 1, 0.55 and 0.3 times minutes, pulled towards an average player when there are few minutes.
  This season may move a player at most 15% away from the three before it, more for players under 25. Class first, form second.
- Injuries: a missed season simply counts for nothing. It does not pull anybody down.
- `worth_m`: from the level, times playing time, times up to 10% for awards.
- `form`: this season against the player's own last three.
- `playmaking`: share of teammates' baskets he assists. `scoring`: his impact on offence. `shooter`: at least 3.5 threes per 36 minutes at 35% or better.
  `block`: share of opponents' two-point shots he blocks. All from the last three seasons, with a pull to average for few minutes.

The squad rating (`src/shared/rating.ts`) was fitted on 270 team seasons, 2018-19 to 2026-27: ratings made only from what the players had done before,
against the real net rating of the team. It picks the better of two teams 78% of the time, 95% with a lead over 6 points and 54% with a lead under 1.
Too little playmaking (assist shares of the five under 65), too much (over 95) and a second big scorer made teams worse than their talent. Shooting and shot
blocking added nothing beyond the players' own impact, so having none costs only half a point, by judgement.

`details-2026-12-30.csv` holds the bars and key numbers of the player card, from the same season pages: this season with 150 minutes or more,
otherwise the newest season that has them. `p_` columns are places from 0 to 99 among players of the position with 300 minutes this season (700 in a full one).
A bar is half the number per game and half the rate per minute or chance. Shooting is true shooting and threes per 36 minutes.

After a change: `npm run players`.

`legends-2026-12-31.csv` holds a hundred retired greats, twenty per position. The names were picked by hand from the best rated and the best known.
Each is rated by his best three seasons in a row with the same formula as today's players: impact against the league of his own time, pulled to average
for few minutes, times his minutes, up to 10% more for the highest awards in those years. Bars are his places among the players of his position in those seasons.
Before 1980 nobody shot threes, so shooting is true shooting and free throws there. Russell, Chamberlain, West and Robertson played before steals, blocks and
box plus-minus were counted: their impact is worked out from what was counted (fitted on 1974 to 1985), plus our own estimate for defence, and marked as an estimate.
