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
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const url = "https://example.gov/open";
  const plan = {
    steps: [
      {
        title: "Sample license",
        requirement: "Apply here.",
        office: "City Hall",
        phone: "555-555-0101",
        url,
      },
    ],
    competitors: [
      {
        name: "Example shop",
        detail: "Sample rating",
        url: "https://example.org",
      },
    ],
    gap: "Test lunch service.",
    moves: ["Try a tasting.", "Offer a preview.", "Collect referrals."],
  };
  await page.route("**/api/plan", async (route) => {
    const { business, city } = route.request().postDataJSON();
    assert.equal(business, "Taco truck");
    assert.equal(city, "Santa Ana, CA");
    await route.fulfill({
      contentType: "application/x-ndjson",
      body: JSON.stringify({ plan }) + "\n",
    });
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
  await fits();
  await page.getByText("Nail salon in Anaheim").click();
  assert.equal(await page.getByLabel("City").inputValue(), "Anaheim, CA");
  await page.getByText("Taco truck in Santa Ana").click();
  await page.getByText("Build my checklist", { exact: false }).click();
  await page.getByText("Copy checklist").click({ timeout: 6000 });
  await page.getByText("Checklist copied.").waitFor({ timeout: 3000 });
  assert.ok(
    (await page.evaluate(() => navigator.clipboard.readText())).includes(url),
  );
  assert.equal(await page.locator("li").count(), 3);
  assert.equal(await page.locator("a[href^=tel]").count(), 2);
  await fits();
  console.log(
    "Chrome passed both examples, result cards, phone links, clipboard and widths 320/390/430/1024.",
  );
} finally {
  server.kill();
  await browser?.close();
}
