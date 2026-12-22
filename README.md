# NYC park groups

NYC Parks lists each event date separately. This site gathers them into groups, such as "Forest Fitness, Tue, Thu at 7:30 AM; Sat at 8:30 AM", so you can see when and where one regular event meets. Follow a group to keep it at the top.

This is an unofficial project and isn't connected to NYC Parks. Check the event's own page before you go.

**Open it: https://plempert.github.io/nyc-park-groups/**

## Run it on your computer

You need Python, only to serve the files. There is nothing to install.

```bash
python3 -m http.server 8003
```

Then open http://localhost:8003. Open http://localhost:8003/tests.html to run the tests.

## How it works

There is no server or database. The browser loads the city's [Upcoming 14 Days](https://data.cityofnewyork.us/d/w3wp-dpdi) dataset, which is updated daily, and groups the events itself. Any host for plain files can serve it, including GitHub Pages.

| File | Purpose |
|---|---|
| `groups.js` | Cleans the data, groups events and writes calendar files |
| `app.js`, `index.html`, `style.css` | The site |
| `boroughs.json` | Simplified borough shapes from the city's Borough Boundaries (Water Areas Included) dataset |
| `tests.html` | Tests that run in the browser |

### Grouping rules

1. One group per activity and place. Its days and times are listed inside it, and you can show just one day. Events with no park use their location instead.
2. Jr. Knicks clinics and NYRR Open Run happen at many places, so each is one card that opens to a list of places. Add more to `PROGRAMS` in `groups.js`.
3. A regular group has at least one weekday and start time that repeats. Other events are hidden until you tick "Events without a regular day".
4. Exhibits, shows and open hours are hidden until you tick "Exhibits and shows". That means "exhibit" or "open hours" in the title, or something on four or more weekdays that isn't a fitness, dance or sports activity.
5. "CANCELED:" is removed from the title and shown on that date, so it stays with its group. If a cancelled date comes before the next one going ahead, the group's card says so.

### Map

"Map" shows the same results as the list, using the same filters. A number on a pin means several groups meet there, and orange pins are groups you follow. Jr. Knicks and Open Run appear at each of their places, so the count is higher than in the list.

The map uses [Leaflet](https://leafletjs.com) from unpkg.com and map images from [OpenStreetMap](https://www.openstreetmap.org/copyright). Neither is contacted until someone opens the map. OpenStreetMap's free map images are meant for light use, so a busy site would need another provider.

### Following

You can follow a whole group or only some of its days. Followed groups appear at the top of the home page. They're saved in the browser (`localStorage`), so they don't carry over to other devices and are lost if you clear the site's data. Nothing is sent anywhere.

### Known limits

- **Only 14 days are available.** Weekly groups show two or three dates. Monthly events appear only under "Events without a regular day".
- **No history.** Saving the dataset daily would reveal monthly patterns. This isn't built.
- **Links and follows depend on the title and place.** They survive a time change, but if NYC Parks renames the event or its place, you need to follow it again.
- **Start times that shift by a few minutes** count as separate times.
- **Calendar files are one-time downloads.** They don't update.

Use the open dataset, not the feeds under `nycgovparks.org/xml/`, which the Parks site's `robots.txt` closes to automated tools.
