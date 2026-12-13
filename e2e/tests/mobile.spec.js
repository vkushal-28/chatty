import { test, expect, loginAs, openChat, message } from "../fixtures.js";

// ===== E2E tests: Mobile touch (runs in the "android" and "iphone" projects: touch screens) =====
// Phones can't hover, so a long-press (a still finger for 450 ms) opens the toolbar.
test("long-pressing a message opens its toolbar @mobile", async ({ page, createUser, seedMessages }) => {
  const alice = await createUser("Alice");
  const bob = await createUser("Bob");
  await seedMessages([{ from: bob, to: alice, text: "press and hold me", seen: true }]);
  await loginAs(page, alice);
  await openChat(page, "Bob"); // on a phone the sidebar shows avatars only; the name is the alt text

  const bubble = message(page, "press and hold me");
  const box = await bubble.locator(".chat-bubble").boundingBox();
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const touch = { identifier: 1, clientX: point.x, clientY: point.y };

  // the toolbar is always in the page, just invisible (opacity 0) until opened
  const toolbar = bubble.getByRole("button", { name: "Reply" }).locator("xpath=..");

  // a short tap does nothing
  await bubble.dispatchEvent("touchstart", { touches: [touch], changedTouches: [touch] });
  await bubble.dispatchEvent("touchend", { touches: [], changedTouches: [touch] });
  await page.waitForTimeout(600);
  await expect(toolbar).toHaveCSS("opacity", "0");

  // hold for longer than 450 ms -> the toolbar opens
  await bubble.dispatchEvent("touchstart", { touches: [touch], changedTouches: [touch] });
  await page.waitForTimeout(600);
  await bubble.dispatchEvent("touchend", { touches: [], changedTouches: [touch] });
  await expect(toolbar).toHaveCSS("opacity", "1");
  const reply = bubble.getByRole("button", { name: "Reply" });
  await expect(bubble.getByRole("button", { name: "Copy text" })).toBeVisible();
  await reply.tap(); // a real touch tap (a mouse click would be swallowed as the long-press's follow-up click)
  await expect(page.getByText("Replying to Bob")).toBeVisible();
});
