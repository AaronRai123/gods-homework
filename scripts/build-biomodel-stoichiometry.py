#!/usr/bin/env python3
"""Build a deterministic stoichiometric matrix from the pinned BioModels SBML."""
import hashlib
import json
import pathlib
import xml.etree.ElementTree as ET

ROOT = pathlib.Path(__file__).resolve().parents[1]
MODEL = ROOT / "data/models/BIOMD0000000453.xml"
OUTPUT = ROOT / "data/models/BIOMD0000000453-stoichiometry.json"
EXPECTED_MODEL_SHA256 = "8dc4d3483ac59249439114241d8811221b4180336f0b3611dc5a85368ee407f2"


def child(element, local_name):
    return next((item for item in list(element) if item.tag.rsplit("}", 1)[-1] == local_name), None)


raw = MODEL.read_bytes()
model_hash = hashlib.sha256(raw).hexdigest()
if model_hash != EXPECTED_MODEL_SHA256:
    raise SystemExit(f"Pinned BioModels file hash mismatch: {model_hash}")
root = ET.fromstring(raw)
model = child(root, "model")
species = [
    {"id": item.attrib["id"], "name": item.attrib.get("name", item.attrib["id"])}
    for item in list(child(model, "listOfSpecies"))
]
species_index = {item["id"]: index for index, item in enumerate(species)}
reactions = []
for reaction in list(child(model, "listOfReactions")):
    sides = {}
    for group_name in ("listOfReactants", "listOfProducts"):
        group = child(reaction, group_name)
        refs = [] if group is None else list(group)
        parsed = []
        for ref in refs:
            coefficient = ref.attrib.get("stoichiometry", "1")
            if not coefficient.isdigit() or int(coefficient) < 1:
                raise SystemExit(f"Non-positive or non-integer stoichiometry in reaction {reaction.attrib['id']}: {coefficient}")
            parsed.append({"species": species_index[ref.attrib["species"]], "coefficient": int(coefficient)})
        sides[group_name] = parsed
    reactions.append({
        "id": reaction.attrib["id"],
        "name": reaction.attrib.get("name", reaction.attrib["id"]),
        "reactants": sides["listOfReactants"],
        "products": sides["listOfProducts"],
    })

document = {
    "schemaVersion": 1,
    "modelId": "BIOMD0000000453",
    "modelSha256": model_hash,
    "source": "https://www.ebi.ac.uk/biomodels/BIOMD0000000453",
    "matrixConvention": "Rows are SBML species in document order, columns are reactions in document order; product stoichiometry is positive and reactant stoichiometry is negative. Modifiers and kinetic laws are excluded.",
    "species": species,
    "reactions": reactions,
}
OUTPUT.write_text(json.dumps(document, indent=2) + "\n")
print(f"Wrote exact stoichiometry input ({len(species)} species × {len(reactions)} reactions).")
