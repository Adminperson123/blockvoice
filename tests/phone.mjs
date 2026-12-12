import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";

const server = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "start", "-p", "3189"],
  { stdio: "inherit" },
);
let browser;
try {
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    permissions: ["geolocation"],
    geolocation: { latitude: 34.0537, longitude: -118.2428 },
  });
  for (let i = 0; i < 40; i++) {
    if (
      await fetch("http://localhost:3189")
        .then((r) => r.ok)
        .catch(() => false)
    )
      break;
    await new Promise((r) => setTimeout(r, 200));
  }
  // Every API call is answered here, so the check never writes to the database.
  const card = {
    id: "3f2c1a10-0000-4000-8000-000000000001",
    kind: "Pothole",
    description: "A pothole is visible.",
    city: "Los Angeles",
    place: "200 North Spring Street, Downtown",
    lat: 34.0537,
    lng: -118.2428,
    photo: "data:image/gif;base64,R0lGODlhAQABAAAAACw=",
    status: "open",
    reportedAt: new Date(Date.now() - 3 * 86400000).toISOString(),
    lastCheckedAt: new Date(Date.now() - 3 * 86400000).toISOString(),
    fixedAt: null,
    reporter: "Ana",
    checkedBy: null,
    emailTo: "311@lacity.org",
    emailStatus: "written, not sent",
    guidance: null,
    source: null,
  };
  let reports = [card];
  await page.route("**/api/feed", (route) =>
    route.fulfill({ json: { reports, reporters: [{ name: "Ana", points: 10 }] } }),
  );
  await page.route("**/api/reporters", (route) =>
    route.fulfill({ json: { token: "t", name: "resident", points: 0 } }),
  );
  await page.route("**/api/snap", async (route) => {
    const data = route.request().postDataJSON();
    assert.ok(data.image.startsWith("/9j/"));
    assert.equal(data.lat, 34.0537);
    await route.fulfill({
      json: {
        report: { ...card, id: "new", reportedAt: new Date().toISOString(), reporter: "resident" },
        mail: { to: "311@lacity.org", subject: "Service request: Pothole", text: "Hello," },
        classified: true,
        earned: 10,
        points: 10,
      },
    });
  });
  await page.route("**/api/check", async (route) => {
    assert.equal(route.request().postDataJSON().stillThere, false);
    reports = [{ ...card, status: "fixed", fixedAt: new Date().toISOString(), checkedBy: "resident" }];
    await route.fulfill({ json: { report: reports[0], earned: 2, points: 12 } });
  });
  await page.goto("http://localhost:3189");
  async function fits() {
    for (const width of [320, 390, 430, 1024]) {
      await page.setViewportSize({ width, height: 844 });
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        "overflow at " + width,
      );
    }
    await page.setViewportSize({ width: 390, height: 844 });
  }

  await page.getByText("Open 3 days").waitFor({ timeout: 4000 });
  await fits();
  const click = (label) =>
    page
      .getByRole("button", { name: label, exact: true })
      .click({ timeout: 4000 });
  await click("Become a reporter");
  await page.getByLabel("Reporter name").fill("resident");
  await page.getByLabel("Password", { exact: true }).fill("sample-password");
  await page.getByLabel("Mobile phone").fill("(213) 555-0100");
  await page.getByLabel("Home address").fill("12 Oak Street, Los Angeles");
  await fits();
  await click("Start reporting");
  await page
    .locator("input[type=file]")
    .setInputFiles({
      name: "sample.png",
      mimeType: "image/png",
      buffer: await page.screenshot(),
    });
  await page.getByText("Done. You earned 10 points.").waitFor({ timeout: 4000 });
  await page.getByText("resident · 10 points").waitFor({ timeout: 3000 });
  await fits();
  await click("It is fixed");
  await page.getByText("Fixed after 3 days").waitFor({ timeout: 4000 });
  await page.getByText("Check saved. You earned 2 points.").waitFor({ timeout: 3000 });
  await page.getByText("resident · 12 points").waitFor({ timeout: 3000 });
  await fits();
  console.log(
    "Public feed, sign-up, one-tap photo report with location, points, fixed check and widths 320/390/430/1024 passed.",
  );
} finally {
  server.kill();
  await browser?.close();
}
