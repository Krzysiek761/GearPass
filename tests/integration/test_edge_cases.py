import os
from pathlib import Path

from playwright.sync_api import expect

BASE = os.environ.get("LIVE_APP_URL", "http://127.0.0.1:8000").rstrip("/")


def screenshot(page, name):
    folder = Path("reports/edge-cases")
    folder.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=folder / f"{name}.png", animations="disabled")


def test_form_validation(page):
    page.goto(BASE)
    name = page.get_by_label("Nazwa sprzętu")
    category = page.get_by_label("Kategoria")
    button = page.get_by_role("button", name="Dodaj sprzęt")
    sent = []
    page.on("request", lambda req: sent.append(req) if req.method == "POST" else None)
    for value in ("", "   ", "K" * 121):
        name.fill(value)
        button.click()
        expect(page.get_by_role("status")).to_have_text("Nazwa sprzętu musi mieć od 2 do 120 znaków.")
    name.fill("Kamera Łódź & statyw / #1")
    for value in ("", "K" * 81):
        category.fill(value)
        button.click()
        expect(page.get_by_role("status")).to_have_text("Kategoria musi mieć od 1 do 80 znaków.")
    category.fill("")
    button.click()
    screenshot(page, "validation")
    assert not sent


def test_database_outage_and_recovery(page):
    page.route("**/api/health", lambda route: route.fulfill(
        status=503, json={"detail": "Baza danych jest niedostępna"}))
    page.goto(BASE)
    expect(page.get_by_role("alert")).to_contain_text("Katalog jest chwilowo niedostępny")
    expect(page.get_by_role("table")).to_have_count(0)
    screenshot(page, "database")
    page.unroute("**/api/health")
    page.get_by_role("button", name="Spróbuj ponownie").click()
    expect(page.get_by_label("Nazwa sprzętu")).to_be_visible()


def test_backend_500(page):
    page.route("**/api/equipment", lambda route: route.fulfill(status=500, body=""))
    page.goto(BASE)
    expect(page.get_by_role("alert")).to_contain_text("Katalog jest chwilowo niedostępny")
    expect(page.get_by_role("table")).to_have_count(0)


def test_offline_then_reconnect(page, context):
    page.goto(BASE)
    expect(page.get_by_label("Nazwa sprzętu")).to_be_visible()
    context.set_offline(True)
    try:
        expect(page.get_by_role("alert")).to_contain_text("Brak połączenia z siecią")
        expect(page.get_by_role("button", name="Dodaj sprzęt")).to_have_count(0)
        screenshot(page, "offline")
    finally:
        context.set_offline(False)
    expect(page.get_by_label("Nazwa sprzętu")).to_be_visible()


def test_slow_save_disables_submit(page):
    page.goto(BASE)
    page.get_by_label("Nazwa sprzętu").fill("Statyw testowy")
    page.get_by_label("Kategoria").fill("Foto")
    page.get_by_label("Klucz zapisu").fill("test")
    pending = []
    page.route("**/api/equipment", lambda route: pending.append(route))
    with page.expect_request(lambda req: req.method == "POST"):
        page.get_by_role("button", name="Dodaj sprzęt").click()
    expect(page.get_by_role("button", name="Zapisuję…")).to_be_disabled()
    assert len(pending) == 1
    pending[0].fulfill(status=503, json={"detail": "Baza danych jest niedostępna"})
    expect(page.get_by_role("status")).to_contain_text("Katalog jest chwilowo niedostępny")
    expect(page.get_by_role("button", name="Dodaj sprzęt")).to_be_enabled()
