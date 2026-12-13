import { test, expect, loginAs, openChat, chatMenu, pngFile, messageBox, contact } from "../fixtures.js";

// ===== E2E tests: Responsive UI and the iPhone "zoom on focus" problem =====

// Every visible text box on the page with its computed font size (px) and a name
const textBoxes = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("input, textarea")]
      .filter((el) => {
        const type = (el.getAttribute("type") || "text").toLowerCase();
        const r = el.getBoundingClientRect();
        return ["text", "email", "password", "search", "url", "tel"].includes(type) &&
          r.width > 0 && r.height > 0;
      })
      .map((el) => ({
        name: el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.name || el.type,
        fontSize: parseFloat(getComputedStyle(el).fontSize),
      }))
  );

// Nothing sticks out sideways: no horizontal scrolling of the page
const expectNoSidewaysScroll = async (page, where) => {
  const { scrollWidth, width } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    width: window.innerWidth,
  }));
  expect(scrollWidth, `${where}: page is wider than the screen`).toBeLessThanOrEqual(width);
};

// ----- iPhone zoom: Safari on iOS zooms in when a text box with text smaller than
// 16px gets focus, and doesn't zoom back out. Every text box must be at least 16px on
// phones. (Playwright can't reproduce iOS's zoom itself, so this checks its cause.)
test("no text box makes the iPhone zoom in when tapped @mobile", async ({
  page, createUser, seedMessages,
}) => {
  const alice = await createUser("Alice");
  const bob = await createUser("Bob");
  await seedMessages([{ from: bob, to: alice, text: "hi", seen: true }]);
  const tooSmall = [];
  const check = async (screen) => {
    for (const box of await textBoxes(page)) {
      if (box.fontSize < 16) tooSmall.push(`${screen} › "${box.name}" is ${box.fontSize}px`);
    }
  };

  await page.goto("/login");
  await check("login");
  await page.goto("/signup");
  await check("signup");

  await loginAs(page, alice);
  await check("home");
  await openChat(page, "Bob");
  await check("chat");
  await chatMenu(page, "Search");
  await check("chat search");
  await page.goto("/settings");
  await check("settings");

  expect(tooSmall, "text boxes under 16px (iOS zooms in on them)").toEqual([]);
});

test("the page keeps its size while typing on a phone @mobile", async ({ page, createUser }) => {
  const alice = await createUser("Alice");
  await createUser("Bob");
  await loginAs(page, alice);
  await openChat(page, "Bob");

  const viewport = page.viewportSize();
  await messageBox(page).tap();
  await expect(messageBox(page)).toBeFocused();
  await messageBox(page).pressSequentially("hello from a phone");
  // no zoom of the visual viewport, nothing pushed sideways
  const scale = await page.evaluate(() => window.visualViewport?.scale ?? 1);
  expect(scale).toBeCloseTo(1, 2);
  await expectNoSidewaysScroll(page, "typing");
  expect(page.viewportSize()).toEqual(viewport);
  // the send button is still reachable next to the box
  await expect(page.getByRole("button", { name: "Send message" })).toBeInViewport();

  // with 16px text the search header still fits: box, arrows and ×
  await chatMenu(page, "Search");
  await page.getByRole("textbox", { name: "Search in chat" }).fill("hello");
  for (const label of ["Older match", "Newer match", "Close search"]) {
    await expect(page.getByRole("button", { name: label })).toBeInViewport({ ratio: 1 });
  }
  await expectNoSidewaysScroll(page, "search on a phone");
  await page.screenshot({ path: test.info().outputPath("phone-search.png") });
});

// ----- Responsive layout at common screen sizes (runs in the desktop browsers, which
// resize the window: phone, small phone, tablet, laptop, desktop)
const SIZES = [
  { name: "small phone", width: 360, height: 740 },
  { name: "phone", width: 390, height: 844 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "laptop", width: 1024, height: 768 },
  { name: "desktop", width: 1440, height: 900 },
];

for (const size of SIZES) {
  test(`layout fits a ${size.name} screen (${size.width}×${size.height})`, async ({
    page, createUser, seedMessages,
  }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    const alice = await createUser("Alice");
    const bob = await createUser("Bob Builder-With-A-Long-Name");
    await seedMessages([
      { from: bob, to: alice, text: "short", minutesAgo: 3, seen: true },
      {
        from: alice, to: bob, minutesAgo: 2, seen: true,
        text: "a very long message that should wrap inside its bubble instead of pushing the page sideways ".repeat(3),
      },
      { from: bob, to: alice, text: "supercalifragilisticexpialidocious-without-any-spaces-at-all-0123456789", minutesAgo: 1, seen: true },
    ]);

    await page.goto("/login");
    await expectNoSidewaysScroll(page, "login");

    await loginAs(page, alice);
    await expectNoSidewaysScroll(page, "home");
    // contact names show from the laptop size up (lg); phones show avatars only
    const name = contact(page, "Bob Builder-With-A-Long-Name").getByText("Bob Builder-With-A-Long-Name");
    if (size.width >= 1024) await expect(name).toBeVisible();
    else await expect(name).toBeHidden();

    await openChat(page, "Bob Builder-With-A-Long-Name");
    await expectNoSidewaysScroll(page, "chat");
    // header menu button, text box and send button are on screen
    for (const control of [
      page.getByRole("button", { name: "Chat options" }),
      messageBox(page),
      page.getByRole("button", { name: "Attach photos" }), // Photo albums: phones too
      page.getByRole("button", { name: "Send message" }),
    ]) {
      await expect(control).toBeInViewport();
    }
    // every bubble stays inside the screen
    const bubbles = await page.locator(".chat-bubble").evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect()).map((r) => ({ left: r.left, right: r.right }))
    );
    for (const b of bubbles) {
      expect(b.left).toBeGreaterThanOrEqual(0);
      expect(b.right).toBeLessThanOrEqual(size.width);
    }

    // the ⋮ menu opens fully on screen
    await page.getByRole("button", { name: "Chat options" }).click();
    await expect(page.getByRole("menu")).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");

    // the search header fits, with its arrows and ×
    await chatMenu(page, "Search");
    for (const label of ["Older match", "Newer match", "Close search"]) {
      await expect(page.getByRole("button", { name: label })).toBeInViewport({ ratio: 1 });
    }
    await page.getByRole("button", { name: "Close search" }).click();

    // picked photo thumbnails don't push the page sideways
    await page.locator('input[type="file"]').setInputFiles(
      Array.from({ length: 6 }, (_, i) => pngFile(`p${i}.png`, [40 * i, 100, 160]))
    );
    await expect(page.getByRole("button", { name: /^Remove photo/ })).toHaveCount(6);
    await expectNoSidewaysScroll(page, "photo previews");
  });
}
