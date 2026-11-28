import unittest

from fastapi.testclient import TestClient

from main import app


class EquipmentTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def test_list_equipment(self):
        response = self.client.get("/api/equipment")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()[0]["name"], "Aparat Sony A7 III")

    def test_create_equipment(self):
        response = self.client.post(
            "/api/equipment",
            json={"name": "Kamera", "category": "Foto"},
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["data"]["status"], "Dostępny")

    def test_reject_invalid_equipment(self):
        response = self.client.post(
            "/api/equipment",
            json={"name": "A", "category": "Foto"},
        )
        self.assertEqual(response.status_code, 422)

    def test_reject_blank_or_oversize_fields(self):
        for field, value in (("name", "  "), ("name", "X" * 121), ("category", ""),
                             ("category", " " * 8), ("category", "K" * 81),
                             ("status", ""), ("status", "X" * 81)):
            with self.subTest(field=field, length=len(value)):
                item = {"name": "Kamera", "category": "Foto", field: value}
                self.assertEqual(self.client.post("/api/equipment", json=item).status_code, 422)

    def test_accept_boundaries_and_punctuation(self):
        name = "Łódź & statyw / #1".ljust(120, "A")
        category = "Ż" * 80
        response = self.client.post("/api/equipment", json={"name": name, "category": category})
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["data"]["name"], name)
