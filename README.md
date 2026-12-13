# GTA 6 Routes

A phone web app that guides you along an estimated fastest route through each GTA 6 collectible category needed for 100%.

Open it at https://silver115.github.io/gta6-routes/ and add it to your home screen.

## How the routes are made

`tools/roads.py` joins the traced road lines into one network and estimates drive times from guessed speeds per road type. `tools/routes.py` orders the stops. The result is a good estimate, not a proven fastest route. Dashed lines are off-road, guessed or flown.

## Rebuild the data

Needs Python 3.10 or newer and Git.

```
python -m tools.fetch
python -m tools.catalog
python -m tools.routes
python -m unittest tools.test_tools
```

## Run and test the app

```
npm ci
node tests/serve.js
npm test
npx playwright test
```

The browser tests use Microsoft Edge unless `CI` is set.

## Credit

Map data from [Open GTA 6 Map](https://github.com/fbritoferreira/gta6) (fbritoferreira), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), changed. The source commit is in `data/SOURCE.txt`.

This is an unofficial fan project. Grand Theft Auto belongs to Rockstar Games and Take-Two Interactive.
