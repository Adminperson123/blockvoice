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
  const click = (label) =>
    page
      .getByRole("button", { name: label, exact: true })
      .click({ timeout: 4000 });
  const credentials = async (pw) => {
    await page.getByLabel("Username").fill("resident");
    await page.getByLabel("Password", { exact: true }).fill(pw);
  };
  await click("Create a resident profile");
  await credentials("sample-password");
  await click("Create profile");
  await click("Report an issue →");
  await page
    .locator("input[type=file]")
    .setInputFiles({
      name: "sample.png",
      mimeType: "image/png",
      buffer: await page.screenshot(),
    });
  await page.locator(".preview").waitFor({ timeout: 4000 });
  await page.getByLabel("Address or intersection").fill("Example and Test");
  await fits();
  await page.route("**/api/report", async (route) => {
    const data = route.request().postDataJSON();
    assert.ok(data.image.startsWith("/9j/"));
    assert.equal(data.location, undefined);
    await route.fulfill({
      json: { kind: "Pothole", description: "A pothole is visible." },
    });
  });
  await click("Draft with Claude and Tavily");
  await click("Save and see where to report");
  await click("Copy report");
  await page.getByText("Report copied.").waitFor({ timeout: 3000 });
  assert.ok(
    (await page.evaluate(() => navigator.clipboard.readText())).includes(
      "Example and Test",
    ),
  );
  assert.match(
    await page.locator("a[target]").getAttribute("href"),
    /^https:\/\/www.cityofirvine.gov/,
  );
  await fits();
  await page.getByLabel("City reference number").fill("TEST-123");
  await click("Save reference");
  await page
    .getByText("Your reference was saved on this device.")
    .waitFor({ timeout: 3000 });
  await click("Sign out");
  await click("Sign in");
  await credentials("wrong-password");
  await click("Sign in");
  await page
    .getByText("Check your password and try again.")
    .waitFor({ timeout: 3000 });
  await credentials("sample-password");
  await click("Sign in");
  await page.getByText(/Reference entered/).waitFor({ timeout: 4000 });
  await click("Report an issue →");
  await page.getByLabel("City", { exact: true }).selectOption("Santa Ana");
  await page.getByLabel("Issue type").selectOption("Graffiti");
  await click("Continue manually");
  await page.getByText("Santa Ana graffiti removal", {exact:true}).waitFor({timeout:3000});
  assert.equal(await page.locator("a[href^=tel]").getAttribute("href"),"tel:+17146672780");
  await page.getByLabel("Issue type").selectOption("Broken sidewalk");
  await page.getByLabel("Address or intersection").fill("Test street");
  await page.getByLabel("Description").fill("Broken sidewalk.");
  await click("Save and see where to report");
  await page.getByRole("button", { name: "Copy report", exact: true }).waitFor({ timeout: 4000 });
  assert.equal(await page.locator("a[href^=tel]").getAttribute("href"),"tel:+17146473380");
  await fits();
  console.log(
    "Login, wrong password, photo, AI draft, city link, clipboard, encrypted history, manual report and widths 320/390/430/1024 passed.",
  );
} finally {
  server.kill();
  await browser?.close();
}
