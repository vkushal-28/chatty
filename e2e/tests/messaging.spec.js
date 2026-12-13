import {
  test, expect, loginAs, openChat, contact, message, messageBox, sendText,
} from "../fixtures.js";

// ===== E2E tests: two people chatting in two browser windows =====
test.describe("messaging", () => {
  test("a message arrives live, with typing indicator and read receipts", async ({
    page, createUser, openAs,
  }) => {
    const alice = await createUser("Alice");
    const bob = await createUser("Bob");
    await loginAs(page, alice);
    const bobPage = await openAs(bob);

    await openChat(bobPage, "Alice");
    await openChat(page, "Bob");

    // Typing indicator
    await messageBox(page).pressSequentially("Hel");
    await expect(bobPage.getByText("typing…")).toBeVisible();

    await messageBox(page).fill("Hello Bob");
    await messageBox(page).press("Enter");
    await expect(message(bobPage, "Hello Bob")).toBeVisible();
    await expect(bobPage.getByText("typing…")).toBeHidden();

    // Read receipts: Bob has the chat open, so Alice's message turns "Seen"
    await expect(message(page, "Hello Bob").getByLabel("Seen")).toBeVisible();
  });

  test("an unread badge and preview appear when the chat isn't open", async ({
    page, createUser, openAs,
  }) => {
    const alice = await createUser("Alice");
    const bob = await createUser("Bob");
    await loginAs(page, alice);
    const bobPage = await openAs(bob);

    await openChat(page, "Bob");
    await sendText(page, "Are you free later?");

    const aliceInBobsList = contact(bobPage, "Alice");
    await expect(aliceInBobsList).toContainText("Are you free later?");
    await expect(aliceInBobsList.locator(".font-semibold")).toHaveText("Alice"); // bold = unread

    await openChat(bobPage, "Alice");
    await expect(aliceInBobsList.locator(".font-semibold")).toHaveCount(0);
    await expect(message(page, "Are you free later?").getByLabel("Seen")).toBeVisible();
  });

  test("reply, react, edit and delete", async ({ page, createUser, openAs }) => {
    const alice = await createUser("Alice");
    const bob = await createUser("Bob");
    await loginAs(page, alice);
    const bobPage = await openAs(bob);
    await openChat(page, "Bob");
    await openChat(bobPage, "Alice");

    await sendText(page, "Pizza tonight?");
    const question = message(bobPage, "Pizza tonight?");
    await expect(question).toBeVisible();

    // Replies: Bob answers the question
    await question.hover();
    await question.getByRole("button", { name: "Reply" }).click();
    await expect(bobPage.getByText("Replying to Alice")).toBeVisible();
    await sendText(bobPage, "Sure!");
    const answer = message(page, "Sure!");
    await expect(answer.getByRole("button", { name: "Go to the replied message" })).toContainText(
      "Pizza tonight?"
    );

    // Reactions: Alice reacts 👍 to the answer; Bob sees who reacted
    await answer.hover();
    await answer.getByRole("button", { name: "Add reaction" }).click();
    await answer.getByRole("button", { name: "React with 👍" }).click();
    await expect(message(bobPage, "Sure!").getByLabel("Alice reacted with 👍")).toBeVisible();

    // Edit messages: Alice fixes her question
    const own = message(page, "Pizza tonight?");
    await own.hover();
    await own.getByRole("button", { name: "Edit message" }).click();
    await expect(page.getByText("Editing message")).toBeVisible();
    await messageBox(page).fill("Pizza tomorrow?");
    await messageBox(page).press("Enter");
    await expect(message(bobPage, "Pizza tomorrow?")).toContainText("edited");
    // Bob's quote of it follows the edit
    await expect(message(bobPage, "Sure!")).toContainText("Pizza tomorrow?");

    // Delete messages: Alice deletes it for everyone
    const edited = message(page, "Pizza tomorrow?");
    await edited.hover();
    await edited.getByRole("button", { name: "Delete message" }).click();
    await expect(edited.getByText("Delete for everyone?")).toBeVisible();
    await edited.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(bobPage.getByText("This message was deleted")).toBeVisible();
    await expect(page.getByText("You deleted this message")).toBeVisible();
  });
});
