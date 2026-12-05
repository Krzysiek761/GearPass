import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

import accounts


class AccountBoundaryTests(unittest.TestCase):
    def setUp(self):
        app = FastAPI()
        app.include_router(accounts.router)
        self.client = TestClient(app, base_url="https://gearpass.test")
        self.addCleanup(self.client.close)

    def test_guest_catalog_without_database_reports_unavailable_membership(self):
        with patch.dict("os.environ", {"GEARPASS_DB_DSN": ""}):
            self.assertEqual(self.client.get("/api/auth/me").status_code, 503)

    def test_cross_origin_logout_is_rejected_before_removing_a_session(self):
        for headers in ({"Origin": "https://other.example"}, {"Sec-Fetch-Site": "same-site"}):
            with self.subTest(headers=headers), patch("accounts.transaction") as transaction:
                response = self.client.post("/api/auth/logout", headers=headers)
                self.assertEqual(response.status_code, 403)
                transaction.assert_not_called()
                self.assertNotIn("set-cookie", response.headers)

    def test_https_origin_is_accepted_after_proxy_tls_termination(self):
        # Caddy forwards the browser's Host and Origin to an HTTP upstream.
        with TestClient(self.client.app, base_url="http://gearpass.test") as upstream:
            with patch.dict("os.environ", {"GEARPASS_DB_DSN": "configured"}):
                response = upstream.post("/api/auth/logout", headers={
                    "Origin": "https://gearpass.test", "Sec-Fetch-Site": "same-origin",
                    "X-Forwarded-Proto": "https",
                })
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"user": None})

    def test_malformed_session_token_is_anonymous(self):
        with patch.dict("os.environ", {"GEARPASS_DB_DSN": "configured"}), patch("accounts.transaction") as transaction:
            self.client.cookies.set(accounts.COOKIE_NAME, "invalid")
            response = self.client.get("/api/auth/me")
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json(), {"user": None})
            self.assertEqual(response.headers["cache-control"], "no-store")
            transaction.assert_not_called()
