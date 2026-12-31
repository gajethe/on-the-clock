# On the Clock: rules contract

An online NBA auction for 2 to 4 friends. `src/shared/` holds all rules and is pure. Short, plain code. Never put a secret or a personal name in the code.

## The game
- Five starters: PG, SG, SF, PF, C. Bench of 0, 3 (guard, wing, big) or 5 (two free seats more; default).
- Bids go up in steps of $2m and every price is even. Quick buttons: +2, +4, +10.
- **Classic**: 30 s, +5 s when a bid comes under the last 10 s. **Nail-Biter**: the price drops $2m at a time, the first press buys.
- The first press or the last bid is **final**. No card may block a rival or take a player he has bought.
- Winner: the champion of the season (default), or by score: 75 points for the squad rating and 25 for the vote. See "The season" and "Squad rating". Nobody votes for his own team, watchers count as one vote.
- Host: the computer, or the room owner, who then does not bid.

## Players and prices (`value.ts`, `draw.ts`, `data/README.md`)
- **Worth** comes from four seasons, the newest heaviest. Class goes before form: a hot start can not lift a role player over a star, and an injury does not sink one.
- **Form mark**: hot, cold, steady, few minutes, out. It is shown to everybody; it only says how this season compares with his own past.
- Bids open at about 60% of the worth. Nail-Biter starts above the worth and stops at the last option price.
- Worth, not salary, sets the price. Salary counts when a team trades a player away.
- **Nobody is told the worth before the sale.** The card, the player sheet and the player pool show what a player does and never his worth or salary. The opening price is only at the bidding. The host sees prices while he changes the options. After a sale the room hears if the price was over or under the worth.
- The card has six bars (scoring, shooting, playmaking, rebounding, steals, blocks). A bar is the player's place from 0 to 99 among the players of his position in the league. A tap shows larger bars and twelve key numbers with their places.
- House rule, off by default: players of big markets open a tenth higher.
- Every position in a blank slate has as many options as managers; one is a hidden **last option** at $4m for whoever is left without a player.

## Blank slate
Everybody has $164m and an empty roster. Study the pool, then one player after the other, drawn position first. `need` keeps money back for every open place. The bench comes after all fives are full: a shorter clock and cheaper players.

### Themes of the player pool (`themes.ts`)
Blank slate only; in a team story the league stays whole. The host picks one theme in the lobby, and everybody sees its name and its teams there and on the study screen.
- Whole league: the usual mix (default), pot luck (draws from the whole depth), superstars only (lots of the starting five come from the best eight of a position; bench and last options from everybody), 24 and under, 31 and over.
- Conferences and the six divisions. Playoff contenders (top six of each conference) and lottery teams (ten worst records) are fixed lists from the standings of 30 December 2026. Large and small markets follow the Nielsen TV ranking of 2026-27.
- Legends (`legends.ts`): all-time greats (a hundred retired greats, rated by their best three seasons in a row, for the starting five; bench and last options from today) and then and now (half legends, half today).
- Pick the teams: any teams from the list. The game refuses to start when a position has too few players; below one team per manager the bench auction gets shorter.
- Every draw, new draw and hand-picked option stays inside the theme. Worth, form and "among the best four" keep speaking of the whole league.
- `THEMES=1 npm run simulate` plays every theme.

## Squad rating (`rating.ts`)
- Points per 100 possessions better than an average NBA team: `1.11 + 3.32 × starters' average impact + 1.55 × bench average impact − fit cost`, shown as a record over 82 games.
- Fit cost: playmaking (assist shares of the five under 65 or over 95, 1.56 per ten) and star overlap (second scorer above 1.5, 1.09 per point), at most 3 together; no shooter 0.5, no shot blocker 0.5. Fit never adds anything.
- An unknown player gets his impact from his worth and the skills of his position. A changed worth moves the impact of a known one.
- Final score: the best rating gets 75, every point behind costs 10. A vote is worth 25 divided by the votes one could get. So all votes together overturn a lead of up to 2.5. Two managers: no vote, the rating is the whole score.
- "Most improved" stories count the rating minus 60% of the rating the team came with.
- During the auction everybody sees the four checks of the own five and what the player on the clock would do to it. Skill marks are public, the rating is not.

## The season (`season.ts`, `midseason.ts`)
Default winner. After the show: 41 games, a trade window, the vote, 41 more games, then best-of-seven playoffs.
- A game: rating difference plus chance with a spread of 6.25 points, half of what a real NBA game has, and 1.25 points for the home side. The best squad on paper wins the title about four times in five.
- Every player gets a line for the first half (points, rebounds, assists, season rating) and a form: hot, good, steady, poor, cold. Form moves his impact for the rest of the season.
- The vote brings the crowd: up to 2.5 rating points from the second half on. No vote with two managers.
- Four managers: semifinals and Finals. Three: the best record waits in the Finals. Two: only the Finals. The better record has home court.
- The room owner can skip to the champion.

## The trade window (`trade.ts`, `midseason.ts`)
180 seconds, up to two trades each (house rule 0 to 4; 0 = no window).
- Twelve players of other teams are on the market. A team names a price above his worth, listens to three offers and has a floor it never tells. A hopeless offer makes it stubborn.
- Whoever comes takes the place of one of yours, starter or bench, who can play there. The bank pays 80% of the leaving player's worth, moved by his form (hot 120%, good 110%, poor 90%, cold 80%).
- Managers trade with each other: one player for one player plus money either way. Both sides must agree. The league stops a trade when one side gives over 40% more than it gets.
- The worth of a player on the market, the floors, other people's talks and offers are in no view.

## The friends' history (`history.ts`, class `Group` in `worker.ts`)
- The room owner names a group in the lobby or on the result page and gets a code of eight characters. Everybody with a seat gets the code; it is the only key to the page `/g/CODE`.
- Every finished game of the room is kept once: names as typed, story, squads, prices, results. No pictures, addresses or accounts. At most 300 games; a group without a game goes away after 60 days.
- The page counts titles, Finals, games and the average record per name (computers left out), the best and worst buy against the real worth, the most expensive player, the longest bidding war and the best squad.
- The browser that made the group may put two names together (never two people of one game), remove a game and delete everything.

## Team stories (`clubs.ts`)
The rebuild (Kings), title race, the verdict (Clippers), fallen giant (Bucks), last dance (Warriors), underdogs, your own story. A manager starts with a real team and the room its payroll leaves under the second apron, plus or minus the story's money.
1. A front office card for everybody.
2. The five positions in random order. In secret: keep him, trade him and sign a new one, or trade him and let the bench step in (blind: he is not told who).
3. Then as many options as managers are shown. Everybody with the place open picks one in secret. Alone on a player: his at the opening price. Same pick: a bidding war between them only. Who lost picks again from the rest.
4. No weak last options here. The best of a position open above their worth. A famous team is offered better players, and a superstar only comes up when somebody could pay for him.
5. The finance card comes once after 1 or 2 positions and again near the end (`cardsAt`, in no view).
6. The spare players, line by line; the bank trades for whoever is in debt; a last call for places still open; then somebody from the G League.
7. The bench auction, the show, the season.

**Head start** (title race and underdogs, house rule "Help the weaker roster"): the weaker team gets rating points for the season, worked out from its best players, its rating and its money (`headStarts`), rounded to half a point and shown in the lobby. It never counts in the squad rating itself.

## What a browser may never see
Hidden last options, the queue, sealed bids, a rival's plan, pick or budget (unless the house rule shows budgets), who else could be on offer, when the finance card comes, the squad rating before the end, the exact form of a player, coming games, the group code (for watchers), tokens. `test/online.mjs` checks every view.

## Server
`room-core.ts` is pure, `worker.ts` is Cloudflare: one Durable Object per room, alarms at `nextAt(game)`, one save per change, rooms live 24 h. Everything from a client is hostile. `now` is read before anything is awaited. The game pauses when no person is online. The list has its own storage key and is never sent as a whole, except to the owner who edits it.

## The look
A team's draft room, late at night: dark walls, a steel board with printed name strips, a half court of maple, and the shot clock. The clock is the only thing that glows and the only bright colour (`--lamp`). Time is white and turns red in the last five seconds. Barlow Condensed for names and headings, Barlow for the rest. No gradients, no glows, no emoji except reactions, no league logos and no official photos.
Usable at 360×640, 44 px targets, 4.5:1 contrast, keys on a PC (space buys, 1 2 3 bid, P passes), reduced motion respected. `test/ui.mjs` checks this.
Copy: dry, short, a bit cheeky, never explaining the interface.
