# GTA 6 Routes: design

Date: 2026-12-14. Status: approved 2026-12-14, with Discord login added by the owner in the same message. Items marked **(my call)** were chosen by Claude, not by the owner.

## Intent

The owner plays GTA 6 on PS5 and wants 100% completion. They want their own interactive map, used on their phone while playing, that gives the fastest route through each category of item (all basketball hoops, all cocaine flamingos, and so on).

Existing maps show pins and the nearest unfound item. Planned routes are the reason this one exists.

## Goals

- Pick a category, follow numbered stops, tap once per item, with a controller in the other hand.
- Two routes per category: **Quick** (enough to reach the 100% target) and **Full** (every item).
- Cover every 100% requirement that has fixed map locations, plus the extra collectibles.
- Work without a signal once saved to the phone.
- Optional Discord login that saves progress and loads it on any device.

## Non-goals

- No connection to the PS5. The app does not know the player's position or game progress.
- No search, editing or user-submitted pins. No accounts other than the optional Discord login.
- No routes for roaming things (animals, vehicles) or money totals (fencing). These appear in a plain checklist.
- No turn-by-turn directions.

## Anti-goals

The app fails, even if it runs, if:

- a route line shows a road connection that was guessed, without marking it as a guess;
- it claims a route is proven fastest;
- a wrong or duplicate pin makes the player believe a target is met when it is not.

## Approaches considered

| Approach | Trade-off |
|---|---|
| **Small web app on GitHub Pages (picked by the owner)** | Installs from a link, updates itself, can work offline. The page is public. |
| Copy of Open GTA 6 Map with routes added | Search and filters from day one, but clumsier one-handed and more code to maintain. |
| Android app | Private and offline, but slower to build and each data fix needs a reinstall. |

## Data

**Main source:** Open GTA 6 Map (`fbritoferreira/gta6`), CC BY 4.0: `locations.json` (8,792 entries), `roads.json` and the night map tiles. The credit and licence link stay visible in the app, with a note that the data was changed.

**Gap filling:** none for now. The other openly licensed dataset, gta6maps.io, holds landmarks, businesses and activities, and no collectibles. Other maps are used to compare counts only. MapPulse's terms ban bulk extraction, and several GitHub map projects state no licence, so their pins are not copied.

**Cleaning:** remove duplicates, and compare each category with the published total. The app shows a notice on any category whose count does not match.

### Categories that count toward 100%

Targets and totals come from the games.gg checklist. "Pins" is the count in the source data before cleaning.

| Category | Target | Total | Pins | Note |
|---|---|---|---|---|
| Cocaine flamingos | 100 | 125 | 124 | one missing |
| Basketball hoops | 90 | 100 | 100 | |
| Stunts | 300 | 397 | 397 | 130 jumps, 202 bridges, 40 knife flights, 25 BASE jumps |
| Collectible card sets | 15 sets | 18 sets (480 cards) | 599 | needs one copy of each card |
| WAiNK scans | 100 | 108 (MapPulse) | 127 | sources disagree |
| Underwater discoveries | 33 | 33 | 33 | |
| Magazines, books, comics | 30 | 34 | 186 + 8 swaps | needs one copy of each title |
| Meditations | 15 | 18 | 11 spots | some spots count twice, once per character |
| Kenton sets | 5 sets | 7 sets | 7 sets | grouped by the wreck named in each pin |
| Unique playlists | 2 | 2 | 7 pins | the pins are parts of playlists |
| Bret's target decks | 15 | 15 | 0 | checklist only, no pins in the source |
| Drone time trials | 42 | 42 | 42 | 14 venues with 3 trials each |
| Unique races | 30 | 40 | 40 | after splitting out race challenges and one drone pin |
| Race challenge golds | 10 | 13 | 15 | Push Square says the target is 30 |
| Shooting range medals | 42 | 42 | 15 ranges | several medals per range |
| Mini golf | 2 | 3 | 3 | |
| Pool opponents | 5 | 7 | 7 | other tables have no opponent |
| Video games | 4 | 4 | 2 titles | the other two are not in the source |
| Gang operations | 39 | 39 | 41 | |
| Bank jobs | 22 | 22 | 22 | |
| Payday loan jobs | 7 | 7 | 7 | |
| Smash 'n' grabs | 34 | 35 | 35 | |
| Stick ups | 50 | 91 | 87 | |

Extras, which are not needed for 100% and are labelled so: meteorites, hidden packages, doubloons, luxury watches, street art and SCOOP containers. These get a Full route only.

If "to check" data turns out to be missing or unreliable, the category goes in the checklist without a route, and the app says why.

## Routes

Routes are worked out on the PC and saved as files. The phone only displays them **(my call)**.

1. **Join the roads.** The source has 6,337 separate road lines. Connect a line's end to another line within 0.5 map units (16 game units). A test of this put 95% of road length in one network, with 95 of 100 hoops and 86 of 124 flamingos within 4 map units of it. Wrong joins, such as a bridge over a road, are possible.
2. **Estimate drive times** with an assumed speed for each road type (highway, main, street, minor). The speeds are guesses kept in one place so they can be tuned.
3. **Order the stops** as a loop, using nearest-neighbour followed by 2-opt and Or-opt improvement. A loop lets the player start at the stop closest to them.
4. **Quick route:** drop the stops that cost the most time until the target count is left. For cards, drop whole sets.
5. **Off-road stops:** anything more than 4 map units from the main network gets a straight dashed line. Island stops are grouped so each island is visited once.
6. **Air and water categories:** bridges, knife flights and BASE jumps use straight flight lines. Underwater items use straight boat lines, which may cross land.

The app calls these "estimated fastest". Routes assume the whole map is open, so they suit play after the story. Story locks are not modelled.

## The app

Three screens, in a dark theme with large buttons at the bottom of the screen:

```
 CATEGORIES               ROUTE                      ITEM LIST
+--------------------+   +--------------------+    +--------------------+
| 100% progress      |   | Hoops      12 / 90 |    | Hoops              |
| Hoops       12/90  |   |                    |    | [x] 1  Name, area  |
| Flamingos   40/100 |   |   (map, route line,|    | [x] 2  Name, area  |
| Stunts       0/300 |   |    next stop large)|    | [ ] 3  Name, area  |
| Cards     2/15 sets|   |                    |    | [ ] 4  Name, area  |
| ...                |   | Next: Name, area   |    | ...                |
| Extras             |   | hint + photo       |    | tap = found/unfound|
| Checklist          |   | [Undo][Skip][GOT IT]|   | hold = start here  |
+--------------------+   +--------------------+    +--------------------+
```

- **Got it** marks the item, then centres the map on the next unfound stop.
- **Skip** leaves the item unfound and brings it back at the end of the route.
- **Undo** reverses the last tap.
- Items already found are passed over. The Quick route ends when the target is reached, counting every item found in that category.
- **Quick / Full** is a switch on the route screen. Progress is shared between them.
- If a stop needs both characters, it has one tick for each.
- Card sets, WAiNK scans, race challenges and gang operations have pins that may not count in the game. Reaching the number there shows "Check the game", and the requirement is done only when the player confirms it.
- The Chapter 1 meditation at Jason's house is labelled as lost after Chapter 1.
- The screen stays awake while a route is open **(my call)**.
- **Save for offline** downloads the map, about 25 MB (tile zooms 0 to 4) **(my call)**. Photos load from Open GTA 6 Map and need a connection.
- **Back up progress** copies a code that can be pasted back in, because clearing browser data erases progress **(my call)**.

Progress is stored by item ID, so route and data updates do not erase it. If an update removes an item, its tick is kept in storage and no longer counted.

## Discord login

Login is optional. Without it the app works as described above.

- **Service (my call):** Supabase on its free plan. It has Discord login built in and stores the progress. Writing our own login server was the alternative, and it would mean maintaining security code for no gain.
- **What is stored:** one row per player with their ticks. The login service also keeps the Discord ID, name, avatar link and, unless the consent screen shows otherwise, email. The app says this next to the login button.
- **Privacy:** database rules let each player read and change only their own row. **Delete my account** removes the row and the login record.
- **Merging:** each tick carries the time it was changed. When two devices differ, the newer change to that item wins, so nothing is lost by playing offline on one and then opening the other.
- **First login** adds the progress already on the device to the account. Logging out shows the device's separate signed-out progress, so two people sharing a device do not mix ticks.
- **Trouble:** if the service is down or the login expires, ticks keep saving on the device and upload later.
- **Limit:** Supabase pauses a free project after a week without use. The owner then has to resume it from the dashboard. Progress on devices is not affected.

The owner must create the Supabase project and the Discord application, because both belong to their accounts. The Discord client secret goes only into the Supabase dashboard.

## Building and hosting

- Plain HTML, CSS and JavaScript with a bundled copy of Leaflet and no build step. Python standard library for the data scripts **(my call)**.
- Public GitHub repository `gta6-routes` on the owner's account `silver115`, which makes the address `silver115.github.io/gta6-routes`. The account name is therefore public.
- Commits use GitHub's no-reply address so the owner's email is not published.
- The app names Rockstar as owner of the game and states that it is unofficial.

## Checks before it is called done

- Every route visits each of its stops exactly once, and each Quick route meets its target.
- Each improved route is no longer than the plain nearest-neighbour route. Both times are reported.
- Category counts are compared with the published totals, and mismatches are listed.
- A phone-sized browser test covers: start a route, Got it, Skip, Undo, reload, offline, backup and restore.
- Login is tested with two Discord accounts: progress appears on a second device, and neither account can read the other's row.
- The owner tries one route in the game. Hoops is the best first test because its data is complete.

## Left to the builder

File layout, colours, exact speeds, map marker style and the limits used to detect duplicates.
