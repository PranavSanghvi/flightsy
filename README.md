# flightsy

A personal flight log on a 3D Earth. Add flights, or import a CSV, and see every route as a glowing arc, with miles, airports, airlines and countries.

- Four map styles: live daylight, night with city lights, dots and a flat map
- Replay every trip in order
- Share a time-lapse video (1080 by 1920 MP4), a picture, or a link that carries the flights inside itself
- Works without an account (flights stay in the browser); optional sign-in syncs them across devices
- An iPhone app with the same map styles, replay and sharing, on the same account, online or offline
- The website is plain HTML, CSS and JavaScript, with no build step

The website is in [`web/`](web) and the iPhone app is in [`ios/`](ios). [`CLAUDE.md`](CLAUDE.md) lists what has to change in both.

## Run the website

The page expects to be served at `/flightsy`:

```bash
mkdir -p /tmp/site && ln -sfn "$PWD/web" /tmp/site/flightsy && python3 -m http.server 8000 -d /tmp/site
```

Then open <http://localhost:8000/flightsy/>. To serve it from another path, change `<base href>` in `web/index.html` and `web/privacy.html`.

## Run the iPhone app

You need Xcode and [XcodeGen](https://github.com/yonaskolb/XcodeGen).

```bash
cd ios && xcodegen && open Flightsy.xcodeproj
```

The app uses the server in `web/config.js`. For Google sign-in to come back to the app, add `flightsy://auth` to the redirect list described below.

To share links from the app, tell it where your website is. Create `ios/Local.xcconfig`, which git ignores, with one line and no `https://`:

```
SITE = example.com/flightsy
```

Without it the app still shares videos and pictures.

## Turn on accounts (optional)

1. Create a project at [supabase.com](https://supabase.com) and run [`supabase/schema.sql`](supabase/schema.sql) in its SQL editor.
2. In Google Cloud Console, create an OAuth client of type *Web application*. Use the callback address that Supabase shows under Authentication, Providers, Google as its authorized redirect URI.
3. Paste the client ID and secret into that Supabase page, and turn the Email provider off.
4. Under Authentication, URL Configuration, set the Site URL to your page's address and add the same address to the redirect list. Add `flightsy://auth` too, for the iPhone app.
5. Put the project URL and the **publishable** key in `web/config.js`. Both are safe to be public: row level security keeps each person's flights private. Never commit a secret or `service_role` key.
6. For Sign in with Apple in the app, turn on the Apple provider in Supabase and put the app's ID, `com.pranavsanghvi.flightsy`, in its Client IDs. No secret is needed for that. The website's Apple button also needs a Services ID and key from Apple; once Supabase has them, set `appleOnWeb` to `true` in `web/config.js`.
7. Apple requires that deleting an account also cancels Sign in with Apple. Create a Sign in with Apple key in your Apple developer account. In Supabase, under Edge Functions, add the secrets `APPLE_TEAM_ID`, `APPLE_KEY_ID` and `APPLE_KEY` (the text of the `.p8` file). Then deploy [`supabase/functions/apple-revoke/index.ts`](supabase/functions/apple-revoke/index.ts) as `apple-revoke` with "Verify JWT" off, because the function checks the sign-in itself. Never commit the key.

Someone who signs in with Apple and hides their email gets a separate account from their Google one.

## CSV format

`date,from,to` are required (`2025-03-01,JFK,LHR`). `airline`, `operator`, `number`, `time`, `note` and `check` are optional.

A file exported from [Flighty](https://flighty.com) works as it is: in Flighty's settings, open Account Data and choose Export Your Flights. Canceled flights are left out, diverted ones end where they landed, and booking codes are not read. The aircraft and seat go in the note.

## Add flights with Claude

Open this repo in Claude Code and say something like "add my flight", or type `/add-flight`. The steps are in [`.claude/skills/add-flight`](.claude/skills/add-flight/SKILL.md).

## Files

| File | What it does |
| --- | --- |
| `web/app.js` | Map, arcs, list, stats and forms |
| `web/earth.js` | The WebGL Earth |
| `web/cinema.js` | The shared video: pacing, camera, trails and titles. Loaded only when someone makes a video |
| `web/data.js` | Saving and sign-in |
| `web/support.html`, `web/support.js` | The help page. Its form posts to `/api/contact` on whichever site hosts the folder |
| `web/shared.js` | Airlines, sample trips and CSV. The iPhone app runs this file too |
| `web/flighty.js` | Reads a Flighty export, on the website and in the app |
| `ios/Flightsy/Globe.swift` | The app's globe, with `Earth.metal.txt` as its shader |
| `ios/Flightsy/Log.swift` | The app's flights, saved on the phone and synced |
| `ios/Flightsy/Cloud.swift` | The app's sign-in and requests to Supabase |
| `ios/Flightsy/Studio.swift` | Makes the app's shared videos, pictures and links with the website's code |
| `supabase/schema.sql` | Table, access rules and limits |
| `supabase/functions/apple-revoke/index.ts` | Cancels Sign in with Apple when someone deletes their account in the app |
| `ios/store/` | App Store screenshots and text |

## Credits

Airports from [OurAirports](https://ourairports.com/data/). Country shapes from [Natural Earth](https://www.naturalearthdata.com/) through [world-atlas](https://github.com/topojson/world-atlas). Earth images as packaged in [three-globe](https://github.com/vasturiano/three-globe), based on NASA imagery. Uses [D3](https://d3js.org), [TopoJSON](https://github.com/topojson/topojson) [mp4-muxer](https://github.com/Vanilagy/mp4-muxer) and [supabase-js](https://github.com/supabase/supabase-js).

Airline logos in `web/logos/` are trademarks of their airlines and are used only to identify flights.
