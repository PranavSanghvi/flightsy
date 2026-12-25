---
name: add-flight
description: Add one or more flights to flightsy, the flight map in this repo. Use when someone says they took or booked a flight, wants a trip logged, pastes a booking confirmation, or asks to add, log, import or fix flights on their flight map.
---

# Add a flight to flightsy

Flights live in the person's flightsy account, not in this repo. You add them on the live page, in a browser where the person is signed in.

**This repo is public.** Never commit flights, CSVs, booking codes or passenger names. Write the CSV outside the repo.

## 1. Get the details

Make one row per leg. A trip from Chicago to Paris through New York is two rows.

| Column | Needed | Format |
| --- | --- | --- |
| `date` | Yes | `YYYY-MM-DD`, the local departure date |
| `from`, `to` | Yes | Three-letter airport codes |
| `number` | If known | Airline code and number with no space: `DL100` |
| `airline` | If known | The name used in `AIRLINES` in `web/shared.js`: `Delta`, not `Delta Air Lines` |
| `operator` | No | Only when another airline flew the plane |
| `time` | No | Local departure and arrival: `18:30-08:15+1` (`+1` means it landed the next day) |
| `note` | No | Short text |
| `check` | No | Leave empty |

- From a booking, check the passenger name is the person asking. Family members' bookings often land in the same inbox.
- Use the final booking if it was changed, and leave out cancelled flights.
- Ask for a missing date or airport. Don't guess either one. Leave anything else you don't know empty.
- Put quotes around a note that has a comma.
- Times help but aren't required. Without them, flightsy orders a day's flights by how they connect.

## 2. Write and check the CSV

```csv
date,airline,operator,number,from,to,time,note,check
2025-03-01,Delta,,DL100,ORD,JFK,13:00-16:10,,
2025-03-01,Delta,,DL200,JFK,CDG,18:30-08:15+1,,
```

Check it from the repo's main folder:

```bash
node .claude/skills/add-flight/check.js /path/to/new-flights.csv
```

It reads the file the way the app does and lists rows the app would skip, unknown airlines, and legs that don't connect. A leg that doesn't connect can be fine, such as landing at one airport and leaving from another.

## 3. Confirm, then add

Show the person the flights and get a yes, unless they already gave you these exact flights and asked you to add them.

1. Open their live flightsy page in a browser where they are signed in. This repo doesn't give the address, so ask for it if you don't have it. If their flights aren't there, ask them to sign in with Google themselves. Flights added while signed out stay in that browser until they sign in.
2. Note the flight count and miles at the top left.
3. Upload the CSV to the hidden file input `#file`. Don't click **Import CSV**, because it opens a file window you can't use.
4. Read the message at the bottom, such as "2 flights added". Flights with the same date, number and airports are skipped, so importing twice is safe.

If you can't upload files, use **Add flight**, then **Save and add next leg** for connections. The form has no field for times or operator. If you have no browser, give the person the CSV and tell them to open the account button, then **Import CSV**.

## 4. Check it worked

Reload the page and search for the date (`2025-03-01`). Check the route, airline and logo, and that the totals went up. A flight counts toward the totals from the day after its date; until then it's under **Upcoming**.

## Fixing a flight

Search for it, open it and choose **Edit**. Don't import a corrected copy, because that adds a second flight. Changing the date, number or airports in the form clears the saved time and operator.

Ask before you delete a flight. **Undo** shows only briefly.

## New airlines

An airline missing from `AIRLINES` in `web/shared.js` still works, but shows a small plane instead of a logo. To add one, put its code and name in `AIRLINES`, then either add `web/logos/CODE.png` or give it a color in `LIVERY`. It needs one of the two. That is a code change to the live site, so ask first.
