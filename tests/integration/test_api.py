import json
import os
import unittest
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import uuid4

BASE = os.environ.get("LIVE_APP_URL", "http://127.0.0.1:8000").rstrip("/")


def request(method, path, *, data=None, key=None):
    headers = {"Accept": "application/json"}
    body = None
    if data is not None:
        headers["Content-Type"] = "application/json"
        body = json.dumps(data).encode()
    if key:
        headers["X-GearPass-Key"] = key
    req = Request(BASE + path, method=method, data=body, headers=headers)
    try:
        response = urlopen(req, timeout=15)
    except HTTPError as error:
        response = error
    with response:
        return response.status, response.headers.get_content_type(), json.load(response)


class CatalogAPI(unittest.TestCase):
    def test_get_catalog_200_json(self):
        status, mime, rows = request("GET", "/api/equipment")
        self.assertEqual((status, mime), (200, "application/json"))
        self.assertIsInstance(rows, list)
        for row in rows:
            self.assertIs(type(row["id"]), int)
            self.assertIsInstance(row["name"], str)
            self.assertIsInstance(row["status"], str)

    def test_create_201_json(self):
        name = f"API-{uuid4().hex[:12]}"
        item = {"name": name, "category": "Test"}
        status, _, health = request("GET", "/api/health")
        self.assertEqual(status, 200)
        persistent = health.get("storage") == "postgresql"
        key = os.environ.get("GEARPASS_WRITE_KEY")
        if persistent:
            self.assertTrue(key, "Set GEARPASS_WRITE_KEY to run writes against PostgreSQL")
        status, mime, body = request("POST", "/api/equipment", data=item, key=key)
        self.assertEqual(status, 201)
        row = body["data"]
        if persistent:
            self.assertIs(type(row["id"]), int)
            self.addCleanup(self.delete_created, row["id"], key)
        self.assertEqual(mime, "application/json")
        self.assertEqual(row["name"], name)
        self.assertEqual(row["category"], "Test")
        self.assertIsInstance(row["status"], str)
        if persistent:
            _, _, rows = request("GET", "/api/equipment")
            self.assertIn(row, rows)

    def delete_created(self, item_id, key):
        status, _, _ = request("DELETE", f"/api/equipment/{item_id}", key=key)
        self.assertEqual(status, 200)
