"""Refresh the bundled UI icons from the upstream Material Symbols Outlined WOFF2.

Usage: python scripts/subset-ui-symbols.py path/to/material-symbols-outlined.woff2
Development dependencies: fonttools[woff]. See app/fonts/NOTICE.txt.
"""
from pathlib import Path
import re
import sys

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

repo = Path(__file__).resolve().parent.parent
original = TTFont(sys.argv[1], recalcTimestamp=False)
characters = "0123456789_abcdefghijklmnopqrstuvwxyz"
glyph_char = {original.getBestCmap()[ord(char)]: char for char in characters}

# Capture literal span content as well as icon props, ternaries and navigation data.
# Intersect with real upstream ligatures, so ordinary prose cannot grow the subset.
tokens = set()
for root in (repo / "app", repo / "lib"):
    for path in root.rglob("*.ts*"):
        tokens.update(re.findall(r"""(?<=['"`>])\s*([a-z0-9_]+)\s*(?=['"`<])""", path.read_text()))

# ASCII alone would retain every ligature in the source font. Keep the requested
# sequences first and let FontTools retain their filled variants and components.
required = 0
for lookup in original["GSUB"].table.LookupList.Lookup:
    for subtable in lookup.SubTable:
        table = getattr(subtable, "ExtSubTable", subtable)
        if not hasattr(table, "ligatures"):
            continue
        for first, rules in list(table.ligatures.items()):
            matched = []
            for rule in rules:
                name = "".join(glyph_char.get(glyph, "?") for glyph in [first, *rule.Component])
                if name in tokens:
                    matched.append(rule)
            if matched:
                table.ligatures[first] = matched
                required += len(matched)
            else:
                del table.ligatures[first]
if not required:
    raise ValueError("Input contains no matching UI ligatures")

options = subset.Options()
options.glyph_names = True
subsetter = subset.Subsetter(options=options)
subsetter.populate(text=characters)
subsetter.subset(original)
font = instantiateVariableFont(original, {"opsz": 24, "GRAD": 0})
output = repo / "app/fonts/pulseblr-symbols.woff2"
font.flavor = "woff2"
font.save(output)
print(f"{required} ligatures, {output.stat().st_size:,} bytes")
