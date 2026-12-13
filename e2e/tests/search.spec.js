import { test, expect, loginAs, openChat, chatMenu } from "../fixtures.js";

// ===== E2E tests: Chat search (⋮ → Search) =====
test("finds matches, highlights them and jumps to an old one beyond the loaded page", async ({
  page, createUser, seedMessages,
}) => {
  const alice = await createUser("Alice");
  const bob = await createUser("Bob");
  // 60 messages; "needle" twice: one very old (not in the first page of 25), one recent
  await seedMessages(
    Array.from({ length: 60 }, (_, i) => ({
      from: i % 2 ? bob : alice,
      to: i % 2 ? alice : bob,
      text: i === 0 ? "the OLD needle" : i === 55 ? "a recent Needle" : `filler ${i}`,
      minutesAgo: 60 - i,
      seen: true,
    }))
  );
  await loginAs(page, alice);
  await openChat(page, "Bob");
  await expect(page.locator('[id^="message-"]')).toHaveCount(25); // first page only

  await chatMenu(page, "Search");
  const box = page.getByRole("textbox", { name: "Search in chat" });
  await expect(box).toBeFocused();
  await box.fill("needle");

  // newest match first, highlighted in orange; case-insensitive
  await expect(page.getByText("1 of 2")).toBeVisible();
  await expect(page.locator("mark.bg-orange-400")).toHaveText("Needle");
  await expect(page.locator("mark.bg-orange-400")).toBeInViewport();

  // Shift+Enter wraps to the oldest match: older pages load and it scrolls into view
  await box.press("Shift+Enter");
  await expect(page.getByText("2 of 2")).toBeVisible();
  await expect(page.locator("mark.bg-orange-400")).toHaveText("needle");
  await expect(page.locator("mark.bg-orange-400")).toBeInViewport();
  await expect(page.locator('[id^="message-"]')).toHaveCount(60);

  // no results; then Esc closes the search and removes the highlights
  await box.fill("nothing like this");
  await expect(page.getByText("No results")).toBeVisible();
  await expect(page.getByRole("button", { name: "Older match" })).toBeDisabled();
  await box.press("Escape");
  await expect(box).toBeHidden();
  await expect(page.locator("mark")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Chat options" })).toBeVisible();
});
