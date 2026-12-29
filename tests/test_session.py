"""Build client first. Run with Python Playwright and Chromium installed."""
import os
import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright


class SessionTest(unittest.TestCase):
    def test_expired_requests_cannot_sign_out_a_new_session(self):
        dist = Path(__file__).resolve().parents[1] / "client" / "dist"
        self.assertTrue((dist / "index.html").exists())
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
            for role in ("user", "manager", "admin", "owner"):
                with self.subTest(role=role):
                    page = browser.new_page()
                    page.set_default_timeout(5000)
                    origin = "https://app.test"
                    dashboard = origin + "/" + ("admin" if role == "owner" else role)
                    delayed = []

                    def serve(route):
                        req = route.request
                        if not req.url.startswith(origin + "/"):
                            return route.abort()
                        path = req.url[len(origin) + 1:].split("?")[0]
                        if not path.startswith("api/"):
                            file = dist / path
                            return route.fulfill(path=file if file.is_file() else dist / "index.html")
                        if path == "api/auth/login":
                            return route.fulfill(json={"token": "new", "user": {"role": role}})
                        if req.headers.get("authorization") == "Bearer expired":
                            if path == "api/user/profile":
                                return route.fulfill(status=401, json={"message": "Expired"})
                            delayed.append(route)
                            return
                        return route.fulfill(json=[])

                    page.route("**/*", serve)
                    page.goto(origin + "/login")
                    page.evaluate("""role => {
                      localStorage.setItem('token', 'expired');
                      localStorage.setItem('role', role);
                    }""", role)
                    page.goto(dashboard, wait_until="domcontentloaded")
                    page.wait_for_url(origin + "/login")
                    self.assertTrue(delayed)
                    page.fill("#login-email", "test@example.invalid")
                    page.fill("#login-password", "test-only-password")
                    page.click("form button[type=submit]")
                    page.wait_for_url(dashboard)
                    for route in delayed:
                        route.fulfill(status=401, json={"message": "Expired"})
                    page.wait_for_load_state("networkidle")
                    self.assertEqual(page.url, dashboard)
                    self.assertEqual(page.evaluate("localStorage.getItem('token')"), "new")
                    page.set_viewport_size({"width": 720, "height": 320})
                    page.click(".admin-sidebar-toggle")
                    nav = page.locator(".admin-sidebar-nav")
                    self.assertTrue(nav.evaluate("""el => el.scrollHeight <= el.clientHeight ||
                        ['auto', 'scroll'].includes(getComputedStyle(el).overflowY)"""),
                        "Short screens must let users scroll to the final dashboard actions")
                    page.close()
            browser.close()


if __name__ == "__main__":
    unittest.main()
