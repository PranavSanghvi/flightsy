# flightsy

A personal flight log on a 3D Earth. Add flights, or import a CSV, and see every route as a glowing arc, with miles, airports, airlines and countries.

- Four map styles: live daylight, night with city lights, dots and a flat map
- Replay every trip in order
- Fly your own routes: take off, cruise and land them yourself, in about two minutes each
- Share a time-lapse video (1080 by 1920 MP4), a picture, or a link that carries the flights inside itself
- Works without an account (flights stay in the browser); optional Google sign-in syncs them across devices
- Plain HTML, CSS and JavaScript, with no build step

## Run it

The page expects to be served at `/flightsy`:

```bash
mkdir -p /tmp/site && ln -sfn "$PWD" /tmp/site/flightsy && python3 -m http.server 8000 -d /tmp/site
```

Then open <http://localhost:8000/flightsy/>. To serve it from another path, change `<base href>` in `index.html` and `privacy.html`.

## Turn on accounts (optional)

1. Create a project at [supabase.com](https://supabase.com) and run [`supabase/schema.sql`](supabase/schema.sql) in its SQL editor.
2. In Google Cloud Console, create an OAuth client of type *Web application*. Use the callback address that Supabase shows under Authentication, Providers, Google as its authorized redirect URI.
3. Paste the client ID and secret into that Supabase page, and turn the Email provider off.
4. Under Authentication, URL Configuration, set the Site URL to your page's address and add the same address to the redirect list.
5. Put the project URL and the **publishable** key in `config.js`. Both are safe to be public: row level security keeps each person's flights private. Never commit a secret or `service_role` key.

## CSV format

`date,from,to` are required (`2025-03-01,JFK,LHR`). `airline`, `operator`, `number`, `time`, `note` and `check` are optional.

## Add flights with Claude

Open this repo in Claude Code and say something like "add my flight", or type `/add-flight`. The steps are in [`.claude/skills/add-flight`](.claude/skills/add-flight/SKILL.md).

## Fly it yourself

Open the **Fly** tab, or open any flight and choose **Fly it yourself**. Hold Space for power, then steer with the arrow keys or WASD; on a phone, hold and drag. Escape pauses.

A flight is scored on the rings you fly through (40%), comfort (20%) and the landing (40%). 75 points earns two bars and 90 earns three. Routes you land turn gold on the map, and the miles you fly by hand raise your rank. The light follows the date and time of the real flight, and the tail takes the airline's color. Today's route has the same rings for everyone. Scores stay in the browser and do not sync.

## Files

| File | What it does |
| --- | --- |
| `app.js` | Map, arcs, list, stats and forms |
| `earth.js` | The WebGL Earth |
| `cinema.js` | The shared video: pacing, camera, trails and titles. Loaded only when someone makes a video |
| `pilot.js` | Flying: how the plane moves, and the score. No drawing, so it also runs in Node |
| `sky.js` | Flying: the WebGL globe, airports, plane, clouds and lights |
| `fly.js` | Flying: camera, controls, sound and instruments. All three load only when someone takes off |
| `data.js` | Saving, sign-in and CSV |
| `supabase/schema.sql` | Table, access rules and limits |

## Credits

Airports from [OurAirports](https://ourairports.com/data/). Country shapes from [Natural Earth](https://www.naturalearthdata.com/) through [world-atlas](https://github.com/topojson/world-atlas). Earth images as packaged in [three-globe](https://github.com/vasturiano/three-globe), based on NASA imagery. Uses [D3](https://d3js.org), [TopoJSON](https://github.com/topojson/topojson) [mp4-muxer](https://github.com/Vanilagy/mp4-muxer) and [supabase-js](https://github.com/supabase/supabase-js).

Airline logos in `logos/` are trademarks of their airlines and are used only to identify flights.
