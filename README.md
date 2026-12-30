# On the Clock

An online NBA auction for 2 to 4 friends. Phone first, also PC and a shared screen. The rules are in `SPEC.md`.
It started as a copy of the football game Deadline Day; the two share an engine but not a repository, so a fix that both need is made twice.

## Run it

- `npm install`
- `npm run build` builds the browser app into `dist/`
- `npx wrangler dev` serves the app and the rooms locally
- `npx tsc --noEmit` checks the types, `npx vitest run` the rules
- `npm run simulate` plays many games with computers and prints how the money worked out
- `node build.mjs && node test/ui.mjs` photographs and checks every screen (`SHOTS` sets the folder, a regular expression as argument runs only the matching scenes)
- `BASE=http://localhost:8787 node test/online.mjs` plays full games over WebSockets, `test/browser.mjs` does it with two browsers

## Put it live

`npm run deploy` with `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` set. The page, script, style and fonts travel inside the worker. Raise `PROTOCOL` in `src/shared/types.ts` when messages or screens change, so that open pages reload themselves.

## Players

`src/shared/squads.ts` is made by `npm run players` from the newest csv in `data/`. `data/README.md` says where the numbers come from and how the worth is worked out. The room owner can change any player in the lobby.

## Credits

UI pass guided by unslop by Damir Sokolovsky (CC BY 4.0).
Type: Barlow and Barlow Condensed (SIL Open Font License).
Numbers: Basketball Reference. Not connected to the NBA or its teams; jerseys are drawn from colours only.
