import os
from pathlib import Path
from uuid import uuid4

from playwright.sync_api import expect

BASE = os.environ.get("LIVE_APP_URL", "http://127.0.0.1:8000").rstrip("/")


def test_public_catalog(page):
    with page.expect_response(lambda r: r.url == BASE + "/api/health") as health:
        page.goto(BASE)
    assert health.value.ok
    expect(page.get_by_role("heading", name="Katalog Sprzętu - GearPass")).to_be_visible()
    expect(page.get_by_role("columnheader", name="Nazwa sprzętu")).to_be_visible()
    expect(page.get_by_role("table").get_by_role("row").nth(1)).to_be_visible()


def test_add_equipment(page):
    key = os.environ["GEARPASS_WRITE_KEY"]
    name = f"Statyw E2E-{uuid4().hex[:10]}"
    category = "Fotografia"
    page.goto(BASE)
    page.get_by_label("Nazwa sprzętu").fill(name)
    page.get_by_label("Kategoria").fill(category)
    page.get_by_label("Klucz zapisu").fill(key)
    try:
        with page.expect_response(lambda r: r.url == BASE + "/api/equipment"
                                  and r.request.method == "POST") as saved:
            page.get_by_role("button", name="Dodaj sprzęt").click()
        assert saved.value.status == 201
        expect(page.get_by_role("status")).to_have_text("Sprzęt został zapisany.")
        row = page.get_by_role("row").filter(has=page.get_by_role("cell", name=name, exact=True))
        expect(row.get_by_role("cell", name=category, exact=True)).to_be_visible()
        page.reload()
        expect(row.get_by_role("cell", name="Dostępny", exact=True)).to_be_visible()
        Path("reports").mkdir(exist_ok=True)
        page.screenshot(path="reports/catalog-success.png")
    finally:
        # The unique name also permits cleanup when the browser missed the POST response.
        catalog = page.request.get(BASE + "/api/equipment")
        assert catalog.ok
        for entry in catalog.json():
            if entry["name"] == name:
                removed = page.request.delete(
                    BASE + f"/api/equipment/{entry['id']}", headers={"X-GearPass-Key": key}
                )
                assert removed.ok
