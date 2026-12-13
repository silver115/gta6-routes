"""Turn source pins into items to collect. Run: python -m tools.catalog"""
import hashlib
import json
import re
import unicodedata
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EARLY = re.compile(r"chapter 1|jason'?s h(ouse|ome)", re.I)

# id, name, mode, target, total, options
CATEGORIES = [
    ("hoop", "Basketball hoops", "road", 90, 100, {}),
    ("flamingo", "Cocaine flamingos", "road", 100, 125, {}),
    ("card", "Collectible card sets", "road", 15, 18, {"unit": "set"}),
    ("waink", "WAiNK scans", "road", 100, 108, {}),
    ("stunt", "Stunt jumps", "road", 300, 130, {"pool": "stunts"}),
    ("bridge", "Under the bridge", "air", 300, 202, {"pool": "stunts"}),
    ("knife", "Knife flights", "air", 300, 40, {"pool": "stunts"}),
    ("basejump", "BASE jumps", "air", 300, 25, {"pool": "stunts"}),
    ("magazine", "Magazines, books and comics", "road", 30, 34, {}),
    ("meditation", "Meditations", "road", 15, 18, {}),
    ("underwater", "Underwater discoveries", "boat", 33, 33, {}),
    ("kenton", "Kenton treasure sets", "boat", 5, 7, {"unit": "set"}),
    ("playlist", "Unique playlists", "road", 2, 2, {"unit": "set"}),
    ("race", "Unique races", "road", 30, 40, {}),
    ("racechallenge", "Race challenge golds", "road", 10, 13, {}),
    ("drone", "Drone time trials", "road", 42, 42, {}),
    ("range", "Shooting range golds", "road", 42, 42, {}),
    ("minigolf", "Mini golf", "road", 2, 3, {}),
    ("pool", "Pool opponents", "road", 5, 7, {}),
    ("arcade", "Video games", "road", 4, 4, {}),
    ("gang", "Gang operations", "road", 39, 39, {}),
    ("bank", "Bank jobs", "road", 22, 22, {}),
    ("payday", "Payday loan jobs", "road", 7, 7, {}),
    ("smash", "Smash 'n' grabs", "road", 34, 35, {}),
    ("stickup", "Stick ups", "road", 50, 91, {}),
    ("meteorite", "Meteorites", "road", None, None, {}),
    ("package", "Hidden packages", "road", None, None, {}),
    ("doubloon", "Doubloons", "boat", None, None, {}),
    ("watch", "Luxury watches", "road", None, None, {}),
    ("streetart", "Ahol street art", "road", None, None, {}),
    ("scoop", "SCOOP containers", "road", None, None, {}),
]
NOTES = {
    "card": "Card data comes from players and has gaps. Check in the game that a set is complete before moving on.",
    "bridge": "Fly this one. Lines between stops are straight.",
    "knife": "Fly this one. Lines between stops are straight.",
    "basejump": "Fly this one. Lines between stops are straight.",
    "underwater": "Take a boat. Straight lines between stops may cross land.",
    "kenton": "Take a boat. Straight lines between stops may cross land.",
    "doubloon": "Take a boat. Straight lines between stops may cross land.",
    "meditation": "The Ascent meditation appears only after all the others, so the Quick route leaves it out.",
    "racechallenge": "Guides disagree on the target: 10 or 30.",
}
# Ticks here may not all count in the game, so the app asks the player to confirm the target there:
# card sets have missing cards, and the others have more pins than the game has items.
DOUBT = {"card", "waink", "racechallenge", "gang"}
CHECKLIST = [
    ("story", "Finish the main story"), ("tasks", "Optional tasks: 100"),
    ("narcotics", "Narcotics fenced: $100,000"), ("jewelry", "Jewelry fenced: $100,000"),
    ("bills", "Marked bills fenced: $250,000"), ("fencedcars", "Vehicles fenced: $200,000"),
    ("vaults", "Bank vaults hit: 8"), ("styles", "Discovered styles: 70 of 79"),
    ("challenges", "Challenges: 70 of 80"), ("decks", "Bret's target decks: 15"),
    ("vehicles", "Base model vehicles: 200 of 277"), ("weapons", "Standard issue weapons: 50 of 66"),
    ("animals", "Animals: 100 of 255"),
]
# One copy of each title counts (PowerPyx). Key: text found in the normalised pin name.
TITLES = {
    "orca a whole": "Orca: A Whole Different Animal", "remote strike": "Remote Strike",
    "dicked down": "Dicked Down in Deep Space", "rx men": "RX Men", "off the hook": "Off the Hook",
    "bombazo": "¡BOMBAZO!", "special friends force": "Special Friends Force", "body copy": "Body Copy",
    "law litigation": "Law and Litigation in Leonida", "two pricks": "Two Pricks in the Bush",
    "driveshaft": "Driveshaft", "drive shaft": "Driveshaft", "peche": "PÊCHE", "high rollerz": "High Rollerz",
    "passion bc": "Passion B.C.", "legends of ratface": "Ratface", "ashes of glory": "Ashes of Glory",
    "lights camera": "Lights, Camera, Affirmative Action", "children of wizard": "Children of Wizard Wang",
    "lethal by design": "Lethal By Design", "endowed": "Endowed", "help me help you": "Help Me Help You Help Me",
    "johnsons": "The Johnsons", "1159": "11:59", "foiled": "Foiled", "manly gaze": "Manly Gaze",
    "cowboys prayer": "The Cowboy's Prayer is to Die Young", "trigger happy": "Trigger Happy",
}
CARD_TYPOS = {
    "captain krueks": "captain kreuks", "si woo chod": "siwoo choo", "back r heffer": "beck r heffer",
    "antoine bello": "antoine bell", "emma groydon": "emma croydon", "benjamin guintana": "benjamin quintana",
    "atonga alaatatoa": "atonga alaalatoa",
}
WRECKS = {
    "nuestra senora de la etica laxa": "Nuestra Señora de la Ética Laxa",
    "nuestra senora de la noche": "Nuestra Señora de la Noche",
    "nuestra senora lujuriosa": "Nuestra Señora Lujuriosa", "urca de cinco torres": "Urca de Cinco Torres",
    "urca de santa sierra": "Urca de Santa Sierra", "belpoint strait": "Belpoint Strait",
    "bobcat dive site": "Bobcat Dive Site",
}
SAME_KIND = {"hoop", "flamingo", "stunt", "bridge", "knife", "underwater", "drone", "bank", "payday", "smash",
             "meteorite", "package", "doubloon", "watch", "streetart", "scoop"}


def norm(text):
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    text = re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]", "", text)).strip()
    return text.removeprefix("the ")


def classify(pin):
    """Return (category, group key, item name, set, ticks), or None. Pins sharing a key are copies of one item."""
    kind, type_, name = pin["kind"], pin["type"], pin["name"]
    own = pin["id"]
    found = ["Found"]
    if kind in SAME_KIND:
        return kind, own, name, None, found
    if kind == "store":
        return "stickup", own, name, None, found
    if type_ == "BASE jump":
        return "basejump", own, name, None, found
    if type_ == "Gang operation":
        return "gang", own, name, None, found
    if type_ == "Mini golf":
        return "minigolf", own, name, None, found
    if type_ == "Pool" and name.startswith("Opponent Pool"):
        return "pool", own, name.removeprefix("Opponent Pool - "), None, found
    if type_ == "Arcade":
        return "arcade", norm(name), name, None, found
    if kind == "waink":
        return "waink", norm(name), name, None, found
    if kind == "range" and name != "Rodgers Ranch & Shooting Range":
        return "range", own, name, None, ["Medal 1", "Medal 2", "Medal 3"]
    if kind == "race" and not name.startswith("Top Fun Drones"):
        challenge = re.search(r"Trial|Stunt Run|Skid Loop|Blitz", name)
        return "racechallenge" if challenge else "race", own, name, None, found
    if kind == "playlist":
        return "playlist", own, name, re.sub(r"\s*\d+$", "", name), found
    if kind == "meditation":
        if name in ("Jason's House Meditation", "Meditation Spot"):
            return kind, "first", "First meditation with Lucia", None, ["Lucia"]
        return kind, own, name, None, ["Both"] if name == "Ascent Meditation" else ["Jason", "Lucia"]
    if kind == "treasure":
        wreck = WRECKS.get(norm(name.rpartition("(")[2]))
        if wreck:
            return "kenton", own, name.rpartition("(")[0].strip(), wreck, found
    if kind == "card" and ":" in name and type_ != "Collectible card":
        card = name.split(":", 1)[1].strip()
        base, _, variant = card.partition("(")
        key = CARD_TYPOS.get(norm(base), norm(base))
        variant = "" if norm(variant) == "standard" else norm(variant)
        return "card", f"{type_}/{key}/{variant}", re.sub(r"\s*\(standard\)", "", card, flags=re.I), \
            type_.removesuffix(" card"), found
    if type_ == "Book swap" and name.startswith("Book Swap"):
        return "magazine", own, name, None, found
    if type_ in ("Magazine", "Comics") or kind == "bookswap":
        title = next((t for key, t in TITLES.items() if key in norm(name)), None)
        if title:
            return "magazine", title, title, None, found
    return None


def build_catalog(locations):
    groups = {}
    for pin in sorted(locations, key=lambda p: p["id"]):
        hit = classify(pin)
        if not hit:
            continue
        cat, key, name, set_, ticks = hit
        item = groups.setdefault((cat, key), {
            "id": pin["id"], "cat": cat, "name": name, "ticks": ticks, "set": set_, "alts": []})
        hint = pin.get("description") or ""
        early = pin["name"] == "Jason's House Meditation" or (
            cat == "magazine" and bool(EARLY.search(hint + " " + pin["name"])))
        item["alts"].append({"pin": pin["id"], "x": pin["x"], "y": pin["y"], "early": early,
                             "area": pin.get("area") or "", "hint": hint, "photo": pin.get("screenshot") or ""})
    items = sorted(groups.values(), key=lambda i: i["id"])

    unnamed = sum(1 for p in locations if p["kind"] == "card") \
        - sum(len(i["alts"]) for i in items if i["cat"] == "card")
    categories = []
    for cat, name, mode, target, total, opts in CATEGORIES:
        mine = [i for i in items if i["cat"] == cat]
        unit = opts.get("unit", "tick")
        known = len({i["set"] for i in mine}) if unit == "set" else sum(len(i["ticks"]) for i in mine)
        notes = [NOTES[cat]] if cat in NOTES else []
        if cat == "card":
            notes.append(f"{unnamed} card pins without a usable name are left out.")
        if total and known != total:
            notes.append(f"This map has {known}; guides count {total}.")
        if target and "pool" not in opts and known < target:
            notes.append("The target can't be reached with the known pins.")
        categories.append({"id": cat, "name": name, "group": "100" if target else "extra", "mode": mode,
                           "unit": unit, "pool": opts.get("pool", cat), "target": target, "total": total,
                           "known": known, "doubt": cat in DOUBT, "note": " ".join(notes)})
    version = hashlib.sha256(json.dumps([items, categories]).encode()).hexdigest()[:12]
    return {"version": version, "categories": categories, "items": items,
            "checklist": [{"id": i, "name": n} for i, n in CHECKLIST]}


def main():
    locations = json.loads((ROOT / "data/src/locations.json").read_text(encoding="utf-8"))
    catalog = build_catalog(locations)
    out = ROOT / "site" / "data"
    out.mkdir(parents=True, exist_ok=True)
    (out / "catalog.json").write_text(json.dumps(catalog, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    counts = Counter(i["cat"] for i in catalog["items"])
    for c in catalog["categories"]:
        print(f"{c['id']:14}{counts[c['id']]:5} items  known {c['known']:4}  target {c['target']}  total {c['total']}  {c['note']}")


if __name__ == "__main__":
    main()
