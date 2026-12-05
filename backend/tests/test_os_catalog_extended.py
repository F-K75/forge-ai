"""The 22 core components added to the Forge Ember catalog (31 + 7 -> 53 + 7 = 60).

Every component must pass the catalog and the outgoing-surface sanitiser, keep
its size bounds, and refuse URL / style / unknown props.
"""

from __future__ import annotations

import copy
from typing import Any, Dict, List

import pytest

from core.os.surface_validation import sanitize_a2ui_message
from core.os_contracts import catalog_component_names, load_catalog, validate_component

NEW_COMPONENTS: Dict[str, Dict[str, Any]] = {
    "Accordion": {"sections": [{"title": "Overview", "child": "t1", "open": True}]},
    "Stepper": {"steps": [{"label": "Plan", "status": "complete"}, {"label": "Ship", "status": "current"}]},
    "KeyValueGrid": {"items": [{"key": "Region", "value": "eu-west-1"}], "columns": 3},
    "StatCard": {"label": "MAU", "value": "12k", "delta": "+3%", "trend": "up", "sparkline": [1, 2, 3]},
    "ProgressRing": {"label": "Tests", "value": 4, "max": 5},
    "Gauge": {"label": "CPU", "value": {"@path": "/cpu"}, "min": 0, "max": 100, "warning": 70, "critical": 90},
    "Heatmap": {"rows": ["Mon"], "columns": ["09", "10"], "values": [[1, None]]},
    "Treemap": {"data": {"@path": "/spend"}},
    "Funnel": {"stages": [{"label": "Visited", "value": 100}, {"label": "Paid", "value": 7}]},
    "DiffView": {"before": "a\nb", "after": "a\nc", "filePath": "x.txt"},
    "Tree": {"nodes": [{"label": "src", "depth": 0, "kind": "folder"}, {"label": "a.ts", "depth": 1}]},
    "Calendar": {"month": "2026-03", "events": [{"date": "2026-03-01", "label": "Launch"}], "value": {"@path": "/day"}},
    "DatePicker": {"label": "Start", "value": {"@path": "/start"}, "min": "2026-01-01"},
    "Slider": {"label": "Budget", "value": {"@path": "/b"}, "min": 0, "max": 10, "step": 0.5},
    "RadioGroup": {"label": "Plan", "value": {"@path": "/p"}, "options": [{"value": "a", "label": "A"}]},
    "MultiSelect": {"label": "Tags", "value": {"@path": "/t"}, "options": [{"value": "a", "label": "A"}], "maxSelected": 1},
    "TagInput": {"label": "Labels", "value": {"@path": "/l"}, "maxTags": 5},
    "FileDropzone": {"label": "Data", "value": {"@path": "/f"}, "accept": ["dataset"], "maxFiles": 2},
    "Rating": {"label": "Score", "value": {"@path": "/r"}, "max": 5},
    "AvatarGroup": {"people": [{"name": "Ada Lovelace", "status": "online"}], "max": 3},
    "EmptyState": {"title": "Nothing yet", "action": {"event": {"name": "run.start"}}, "actionLabel": "Start"},
    "Kanban": {"columns": [{"title": "To do", "cards": [{"title": "Spec"}]}]},
}

# One invalid variant per component: a bound broken, a forbidden prop, or a bad format.
INVALID: Dict[str, Dict[str, Any]] = {
    "Accordion": {"sections": []},
    "Stepper": {"steps": [{"label": "x", "status": "done"}]},
    "KeyValueGrid": {"items": [], "columns": 5},
    "StatCard": {"label": "x", "value": "1", "sparkline": ["1"]},
    "ProgressRing": {"label": "x", "value": 1, "max": 2, "size": "xl"},
    "Gauge": {"label": "x", "value": 1, "min": 0, "max": 1, "style": "color:red"},
    "Heatmap": {"rows": ["a"], "columns": ["b"], "values": [["hot"]]},
    "Treemap": {"data": [{"label": "a", "value": -1}]},
    "Funnel": {"stages": [{"label": "a", "value": 1}] * 13},
    "DiffView": {"before": "a", "after": "b", "context": 99},
    "Tree": {"nodes": [{"label": "a", "depth": 13}]},
    "Calendar": {"month": "2026-13"},
    "DatePicker": {"label": "x", "value": {"@path": "/d"}, "min": "01/02/2026"},
    "Slider": {"label": "x", "value": {"@path": "/s"}, "min": 0, "max": 1, "step": 0},
    "RadioGroup": {"label": "x", "value": "literal", "options": [{"value": "a", "label": "A"}]},
    "MultiSelect": {"label": "x", "value": {"@path": "/m"}, "options": []},
    "TagInput": {"label": "x", "value": {"@path": "/t"}, "maxTags": 51},
    "FileDropzone": {"label": "x", "value": {"@path": "/f"}, "accept": ["exe"]},
    "Rating": {"label": "x", "value": {"@path": "/r"}, "max": 11},
    "AvatarGroup": {"people": [{"name": "A", "imageUrl": "https://example.com/a.png"}]},
    "EmptyState": {"title": "x", "icon": "skull"},
    "Kanban": {"columns": [{"title": "a", "cards": [{"title": "b"}] * 51}]},
}


def _comp(name: str, props: Dict[str, Any], cid: str = "c") -> Dict[str, Any]:
    return {"id": cid, "component": name, **copy.deepcopy(props)}


def test_catalog_has_sixty_components() -> None:
    names = catalog_component_names()
    assert len(names) == 60
    tiers = [load_catalog()["components"][n]["x-forge-tier"] for n in names]
    assert tiers.count("core") == 53 and tiers.count("composite") == 7
    assert set(NEW_COMPONENTS) <= set(names)


@pytest.mark.parametrize("name", sorted(NEW_COMPONENTS))
def test_new_component_valid(name: str) -> None:
    assert validate_component(_comp(name, NEW_COMPONENTS[name])) == []


@pytest.mark.parametrize("name", sorted(INVALID))
def test_new_component_invalid(name: str) -> None:
    assert validate_component(_comp(name, INVALID[name]))


@pytest.mark.parametrize("name", sorted(NEW_COMPONENTS))
def test_new_component_rejects_unknown_props(name: str) -> None:
    assert validate_component(_comp(name, {**NEW_COMPONENTS[name], "html": "<b>x</b>"}))


def test_surface_with_every_new_component_survives_sanitising() -> None:
    comps: List[Dict[str, Any]] = [
        {"id": "root", "component": "Column", "children": [f"n_{n}" for n in NEW_COMPONENTS]},
        {"id": "t1", "component": "Text", "text": "Inside the accordion"},
    ]
    comps += [_comp(n, p, f"n_{n}") for n, p in NEW_COMPONENTS.items()]
    msg = {"version": "1.0", "createSurface": {"surfaceId": "s1", "catalogId": "urn:forge:a2ui:catalog:ember:1", "components": comps}}
    safe, problems = sanitize_a2ui_message(msg)
    assert problems == []
    assert safe is not None and len(safe["createSurface"]["components"]) == len(comps)


def test_accordion_sections_pointing_at_dropped_children_are_pruned() -> None:
    comps = [
        {"id": "root", "component": "Accordion", "sections": [{"title": "Ok", "child": "good"}, {"title": "Bad", "child": "bad"}]},
        {"id": "good", "component": "Text", "text": "fine"},
        {"id": "bad", "component": "Text", "text": "x", "onClick": "alert(1)"},
    ]
    msg = {"version": "1.0", "createSurface": {"surfaceId": "s1", "catalogId": "urn:forge:a2ui:catalog:ember:1", "components": comps}}
    safe, problems = sanitize_a2ui_message(msg)
    assert safe is not None
    root = next(c for c in safe["createSurface"]["components"] if c["id"] == "root")
    assert root["sections"] == [{"title": "Ok", "child": "good"}]
    assert any("'bad'" in p for p in problems)


def test_accordion_with_every_section_dropped_is_dropped_too() -> None:
    comps = [
        {"id": "root", "component": "Column", "children": ["acc", "ok"]},
        {"id": "ok", "component": "Text", "text": "still here"},
        {"id": "acc", "component": "Accordion", "sections": [{"title": "Bad", "child": "bad"}]},
        {"id": "bad", "component": "Nope"},
    ]
    msg = {"version": "1.0", "createSurface": {"surfaceId": "s1", "catalogId": "urn:forge:a2ui:catalog:ember:1", "components": comps}}
    safe, _ = sanitize_a2ui_message(msg)
    assert safe is not None
    ids = {c["id"] for c in safe["createSurface"]["components"]}
    assert ids == {"root", "ok"}
