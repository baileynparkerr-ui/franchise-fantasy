# Franchise Fantasy

Run locally (Node 20 or newer): `npm test`, then `npm start`, then open http://localhost:3000

## Put it online
EA and Snallabot can only reach a public address, not localhost. Use a Node host with
**persistent storage**. Start command: `npm start`. Set DATA_DIR to the persistent disk folder.

## Connect your league
1. Create a league in the app and open "Export link".
2. Send your Madden data to it: Companion App (League > Export) or Snallabot's custom export URL.
   Export League Info, Rosters and Weekly Stats. Do this before the draft, then after each week's games.
3. Friends join with the league code. The commissioner starts the draft.

## Rules
Starters: QB, 2 RB, 2 WR, TE, FLEX, K. 12-round snake draft, up to 12 teams.
PPR: pass 1/25 yds, TD 4, INT -2; rush and receive 1/10 yds, TD 6; catch 1; fumble -2; FG 3; XP 1.

## Not done yet
- Importer field names are NOT verified against a real Madden 27 export. Raw files are saved in data/raw.
- No waivers/trades, playoffs, draft timer, logins (your browser holds your team key) or second season.
- Lineups lock when the week's first stats arrive, so set yours BEFORE playing the week.
