# Flightsy

One repo, two apps on the same accounts and the same `flights` table:

- `web/`: the website. Plain HTML, CSS and JavaScript, no build step.
- `ios/`: the iPhone app. SwiftUI, no packages, iOS 17 and later. There is no Android app.
- `supabase/`: the database both use.

## Change both apps together

**Any change to what Flightsy does goes into `web/` and `ios/` in the same pull request.** That covers features, wording, colors, stats, rules and fixes. If a change only makes sense in one, say why in the pull request.

| Change | Website | iPhone app |
| --- | --- | --- |
| Airlines, sample trips, CSV rules | `web/shared.js` | Runs the same file |
| Flighty import | `web/flighty.js` | Runs the same file |
| Airports, country shapes, logos, Earth pictures, server address | `web/` | Bundled from `web/` |
| Look of the Earth | `web/earth.js` | `ios/Flightsy/Earth.metal.txt` |
| Routes, labels, camera, replay, flat map | `web/app.js` | `ios/Flightsy/Globe.swift` |
| List, years and search | `web/app.js` | `ios/Flightsy/PanelView.swift` |
| Stats | `web/app.js` | `ios/Flightsy/StatsView.swift` |
| Add and edit | `web/app.js` | `ios/Flightsy/FlightForm.swift` |
| Shared video, picture and link | `web/app.js`, `web/cinema.js` | Runs the same files in a hidden web view (`ios/Flightsy/Studio.swift`). The window is `ios/Flightsy/ShareView.swift` |
| Order of flights in a day | `connect` in `web/app.js` | `Flight.inOrder` in `ios/Flightsy/Flight.swift` |
| Saving and sign-in | `web/data.js` | `ios/Flightsy/Log.swift`, `ios/Flightsy/Cloud.swift` |
| Colors | `web/app.css` | `ios/Flightsy/Style.swift` |
| Help page | `web/support.html` | Opens the website's page |
| Privacy text | `web/privacy.html` | `PrivacyView` in `ios/Flightsy/AccountView.swift` |

Prefer putting a new rule in `web/shared.js`, so there is one copy. Nothing in `shared.js`, `flighty.js` or `config.js` may need a browser.

A database change must keep working with app versions already on people's phones. Add columns with defaults; don't rename or remove any.

Only in the app for now: Sign in with Apple (the website's button is ready but off, see `appleOnWeb` in `web/config.js`), canceling it when an account is deleted (only the app can get the code Apple needs), and changes made offline that sync later.

The app talks to the website's sharing code through `window.studio` at the end of `web/app.js`. It runs with `window.FLIGHTSY_APP` set and no network, so that code may only load files from `web/` that `ios/project.yml` bundles.

## Check your work

- Website: serve `web/` at `/flightsy/` (see the README) and try the change at desktop and phone width.
- iPhone app: `cd ios && xcodegen`, then run the `Flightsy` scheme's tests and try the change in the simulator.

## This repo is public

Never commit flights, CSVs, booking codes, passenger names, or a Supabase secret or `service_role` key.
