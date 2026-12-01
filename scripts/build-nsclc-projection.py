#!/usr/bin/env python3
"""Rebuild the pinned EGF-to-pERK graph projection from BioModels SBML."""
import collections
import hashlib
import json
import pathlib
import xml.etree.ElementTree as ET

ROOT = pathlib.Path(__file__).resolve().parents[1]
MODEL = ROOT / "data/models/BIOMD0000000453.xml"
OUTPUT = ROOT / "data/models/BIOMD0000000453-EGF-pERK-projection.json"
EXPECTED_MODEL_SHA256 = "8dc4d3483ac59249439114241d8811221b4180336f0b3611dc5a85368ee407f2"
PROJECTION_RULE = (
    "For each SBML reaction, create a directed edge from every reactant species to every product species; "
    "ignore modifiers, kinetic laws, events, and stoichiometric coefficients. Retain only species on at least "
    "one directed EGF-to-pERK path."
)


def child(element, local_name):
    return next((item for item in list(element) if item.tag.rsplit("}", 1)[-1] == local_name), None)


def reachable(start, adjacency):
    seen = {start}
    queue = [start]
    for node in queue:
        for neighbor in adjacency[node]:
            if neighbor not in seen:
                seen.add(neighbor)
                queue.append(neighbor)
    return seen


raw = MODEL.read_bytes()
model_hash = hashlib.sha256(raw).hexdigest()
if model_hash != EXPECTED_MODEL_SHA256:
    raise SystemExit(f"Pinned BioModels file hash mismatch: {model_hash}")
root = ET.fromstring(raw)
model = child(root, "model")
species = {item.attrib["id"]: item.attrib.get("name", item.attrib["id"]) for item in list(child(model, "listOfSpecies"))}
source = next(key for key, name in species.items() if name == "EGF")
target = next(key for key, name in species.items() if name == "pERK")
forward = collections.defaultdict(set)
reverse = collections.defaultdict(set)
for reaction in list(child(model, "listOfReactions")):
    reactants = child(reaction, "listOfReactants")
    products = child(reaction, "listOfProducts")
    reactant_ids = [item.attrib["species"] for item in list(reactants)] if reactants is not None else []
    product_ids = [item.attrib["species"] for item in list(products)] if products is not None else []
    for left in reactant_ids:
        for right in product_ids:
            forward[left].add(right)
            reverse[right].add(left)
relevant = reachable(source, forward) & reachable(target, reverse)
projection = {
    "source": "EGF",
    "target": "pERK",
    "nodes": sorted(species[item] for item in relevant),
    "edges": sorted({(species[left], species[right]) for left in relevant for right in forward[left] if right in relevant}),
    "modelId": "BIOMD0000000453",
    "modelSha256": model_hash,
    "projection": PROJECTION_RULE,
}
projection["edges"] = [list(edge) for edge in projection["edges"]]
expected = json.dumps(projection, indent=2) + "\n"
if OUTPUT.exists() and OUTPUT.read_text() == expected:
    print(f"Pinned pathway projection is current ({len(projection['nodes'])} nodes, {len(projection['edges'])} edges).")
else:
    OUTPUT.write_text(expected)
    print(f"Wrote pathway projection ({len(projection['nodes'])} nodes, {len(projection['edges'])} edges).")
