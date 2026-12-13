import {
  test, expect, loginAs, openChat, chatMenu, message, sendText, contact,
} from "../fixtures.js";

// ===== E2E tests: Delete chat (⋮ → Delete chat; for me only) =====
test("deleting a chat empties it for me (in every tab) but not for the other person", async ({
  page, context, createUser, openAs, seedMessages,
}) => {
  const alice = await createUser("Alice");
  const bob = await createUser("Bob");
  await seedMessages([
    { from: alice, to: bob, text: "old question", minutesAgo: 10, seen: true },
    { from: bob, to: alice, text: "old answer", minutesAgo: 9, seen: true },
  ]);
  await loginAs(page, alice);
  const secondTab = await context.newPage(); // Alice's second tab (same cookies)
  await secondTab.goto("/");
  await openChat(secondTab, "Bob");
  const bobPage = await openAs(bob);
  await openChat(bobPage, "Alice");

  await openChat(page, "Bob");
  await expect(message(page, "old answer")).toBeVisible();

  await chatMenu(page, "Delete chat");
  const confirm = page.getByRole("dialog", { name: "Delete chat" });
  await expect(confirm).toContainText("Bob keeps their copy");
  await confirm.getByRole("button", { name: "Delete" }).click();

  await expect(page.getByText("Chat deleted")).toBeVisible();
  for (const tab of [page, secondTab]) {
    await expect(tab.getByText("No messages yet. Say hi")).toBeVisible();
    await expect(tab.locator('[id^="message-"]')).toHaveCount(0);
    await expect(contact(tab, "Bob")).not.toContainText("old answer");
  }

  // Bob still has everything
  await expect(message(bobPage, "old question")).toBeVisible();
  await expect(message(bobPage, "old answer")).toBeVisible();

  // a new message from Bob shows up alone for Alice; still there after a reload
  await sendText(bobPage, "still there?");
  await expect(message(page, "still there?")).toBeVisible();
  await page.reload();
  await openChat(page, "Bob");
  await expect(message(page, "still there?")).toBeVisible();
  await expect(page.locator('[id^="message-"]')).toHaveCount(1);
});
