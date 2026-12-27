<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/logo/logo-with-name-on-dark.svg" />
  <img src="assets/logo/logo-with-name.svg" alt="Pugchha" width="320" />
</picture>

# Pugchha

EV trip planner for Nepal. Pick a start, a destination and your electric car, and it tells you whether you will make it, hills included, and where to charge on the way.

Made by [Aayush Chand](https://aayush-chand.com.np/).

## What it does

- **Plan:** checks a trip using road distance, climbs, weather, load and road condition, then picks charging stops with a backup for each.
- **Live trip:** compares your real battery with the plan as you drive, and replans when needed.
- **Range:** shows how far your battery goes on the main roads, one way and there and back.
- **Chargers:** finds fast chargers near you that fit your plug.
- **Saved:** keeps trips in your browser, so they open without internet.
- **Help:** explains how to plan a trip, how to tell the plugs apart, what the colours mean and where the data comes from.

Results are estimates. Charger details come from a fixed list, not live status, so phone ahead before you depend on one.

## Run it

Open `index.html` in a browser. There is nothing to install or build.

To run it from a local server instead:

```bash
npm start
```

Then open <http://localhost:8765>.

## Test it

The tests and `npm start` need Node.js 22 or newer and no other packages.

```bash
npm test
```

`npm run format` tidies the code with Prettier.

## Where things are

```
index.html            Page structure and icons; lists every stylesheet and script in order
assets/
  favicon.svg         Browser tab icon
  logo/               Logo for light and dark backgrounds, one colour, and app icons
css/
  tokens.css          Colours, spacing and shadows for light and dark
  base.css            Reset, text and icons
  layout.css          Menu, panel and map frame
  sections.css        Section spacing and headings
  controls.css        Buttons, fields, sliders and switches
  route-field.css     Start, stops and destination field
  results.css         Answer block, actions and result tabs
  timeline.css        Drive timeline, warnings, weather and tables
  chart.css           Battery and height chart
  map.css             Map markers, popups and legend
  feedback.css        Messages, loading steps, charger lists and dialog
  help.css            Plug labels and the Help window
  responsive.css      Phones and tablets
  print.css           Printed trip sheet
js/
  data/
    stations.js       Fast chargers
    amenities.js      Food, toilets, hotels and sights near each charger
    cars.js           Car battery, weight and charging figures
    places.js         Towns known without internet
    border.js         Nepal's border, used to keep routes inside the country
    road-network.js   Main roads with heights, used by Range
  engine.js           All energy, charging and range calculations; never touches the page
  app/
    theme.js          Sets light or dark before the page is drawn
    helpers.js        Small shared helpers, storage and Nepal time
    state.js          What the driver has chosen
    routing.js        Routes and road heights
    trip-cache.js     Recent trips kept for offline use
    weather.js        Forecast along the route
    place-search.js   Place search and location
    map.js            Map, markers and route line
    trip.js           Plans a trip and recalculates it
    views.js          Switches screens and fills in the form
    results.js        Answer, timeline, warnings, cost and energy
    while-charging.js Food and other places near a stop
    range.js          Range screen
    live-trip.js      Live trip
    chart.js          Battery and height chart
    nearby.js         Chargers screen
    saved-share.js    Saved trips, sharing and links
    events.js         Clicks, typing and sliders
    main.js           Starts the app
scripts/serve.js      Local server used by npm start
tests/                Checks for the data and the engine
```

The scripts are plain files that share one scope, loaded in the order listed in `index.html`. If you add a file, add it there too, after the files it needs at load time.

## Change the data

- **Add a charger:** add a row at the **end** of `js/data/stations.js`, and a matching row at the end of `js/data/amenities.js`. Use `0` if nothing is nearby. Then run `npm test`.
- **Add a car:** add a row to `js/data/cars.js` with a new id. The column order is noted at the top.

## Services and data

| Used for               | Source                                                  |
| ---------------------- | ------------------------------------------------------- |
| Routes                 | OSRM, with the OpenStreetMap Germany server as fallback |
| Heights                | Open-Meteo, with Terrarium elevation tiles as fallback  |
| Weather                | Open-Meteo                                              |
| Place search           | Photon by Komoot                                        |
| Map                    | Leaflet, with Esri map tiles                            |
| Roads, border and food | © OpenStreetMap contributors                            |

The logo lettering is drawn from Poppins (SIL Open Font License).

None of these services need a key. The public servers have usage limits, so check their terms before heavy use.
