import {
  test, expect, loginAs, openChat, chatMenu, message, messageBox, pngFile, sendText,
} from "../fixtures.js";

// ===== E2E tests: what the app does when the server fails =====
// page.route() intercepts the browser's requests, so a test can make one endpoint fail
// (500), hang or answer 401, while everything else talks to the real e2e backend.

const fail = (status, message = "Internal Server Error") => (route) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify({ message }) });

test("a message that fails to send stays in the box to try again", async ({ page, createUser }) => {
  const alice = await createUser("Alice");
  await createUser("Bob");
  await loginAs(page, alice);
  await openChat(page, "Bob");

  await page.route("**/api/messages/send/**", fail(500));
  await messageBox(page).fill("will this arrive?");
  await messageBox(page).press("Enter");
  await expect(page.getByText("Internal Server Error")).toBeVisible();
  await expect(messageBox(page)).toHaveValue("will this arrive?"); // not lost
  await expect(page.locator('[id^="message-"]')).toHaveCount(0);

  // the server is back: sending again works
  await page.unroute("**/api/messages/send/**");
  await messageBox(page).press("Enter");
  await expect(message(page, "will this arrive?")).toBeVisible();
  await expect(messageBox(page)).toHaveValue("");
});

test("photos: when one upload fails, the sent ones stay sent and the rest wait in the box", async ({
  page, createUser,
}) => {
  const alice = await createUser("Alice");
  await createUser("Bob");
  await loginAs(page, alice);
  await openChat(page, "Bob");

  // the 2nd photo upload fails, the others go through
  let uploads = 0;
  await page.route("**/api/messages/send/**", (route) =>
    ++uploads === 2 ? fail(500, "Upload failed")(route) : route.continue()
  );
  await page.locator('input[type="file"]').setInputFiles(
    ["a", "b", "c"].map((n, i) => pngFile(`${n}.png`, [60 * i, 120, 200]))
  );
  await expect(page.getByRole("button", { name: /^Remove photo/ })).toHaveCount(3);
  await page.getByRole("button", { name: "Send message" }).click();

  await expect(page.getByText("Upload failed")).toBeVisible();
  await expect(page.locator('[id^="message-"] img')).toHaveCount(1); // the 1st was sent
  await expect(page.getByRole("button", { name: /^Remove photo/ })).toHaveCount(2); // 2nd + 3rd wait

  // send again: the remaining two go out and join the first in one album
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByLabel("3 photos")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Remove photo/ })).toHaveCount(0);
});

test("the send button waits while photos are uploading", async ({ page, createUser }) => {
  const alice = await createUser("Alice");
  await createUser("Bob");
  await loginAs(page, alice);
  await openChat(page, "Bob");

  // hold the uploads until the test lets them go
  let release;
  const gate = new Promise((r) => (release = r));
  await page.route("**/api/messages/send/**", async (route) => {
    await gate;
    await route.continue();
  });
  await page.locator('input[type="file"]').setInputFiles([
    pngFile("x.png", [200, 0, 0]),
    pngFile("y.png", [0, 200, 0]),
  ]);
  const send = page.getByRole("button", { name: "Send message" });
  await send.click();
  await expect(send).toBeDisabled(); // no double send while uploading
  release();
  await expect(page.getByLabel("2 photos")).toBeVisible();
});

test("a failed Delete chat keeps the question open and the messages", async ({
  page, createUser, seedMessages,
}) => {
  const alice = await createUser("Alice");
  const bob = await createUser("Bob");
  await seedMessages([{ from: bob, to: alice, text: "keep me", seen: true }]);
  await loginAs(page, alice);
  await openChat(page, "Bob");

  await page.route("**/api/messages/chat/**", fail(500));
  await chatMenu(page, "Delete chat");
  const confirm = page.getByRole("dialog", { name: "Delete chat" });
  await confirm.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Internal Server Error")).toBeVisible();
  await expect(confirm).toBeVisible(); // can try again or cancel
  await expect(message(page, "keep me")).toBeVisible();
  await expect(page.getByText("Chat deleted")).toHaveCount(0);
});

test("a failed search says so instead of showing stale results", async ({
  page, createUser, seedMessages,
}) => {
  const alice = await createUser("Alice");
  const bob = await createUser("Bob");
  await seedMessages([{ from: bob, to: alice, text: "findable", seen: true }]);
  await loginAs(page, alice);
  await openChat(page, "Bob");
  await chatMenu(page, "Search");
  const box = page.getByRole("textbox", { name: "Search in chat" });

  await box.fill("findable");
  await expect(page.getByText("1 of 1")).toBeVisible();

  await page.route("**/api/messages/search/**", fail(500, "Search is down"));
  await box.fill("findabl");
  await expect(page.getByText("Search is down")).toBeVisible();
  await expect(page.getByText("No results")).toBeVisible();
  await expect(page.locator("mark")).toHaveCount(0);
});

test("an expired session logs out once, with a message", async ({ page, createUser }) => {
  const alice = await createUser("Alice");
  await createUser("Bob");
  await loginAs(page, alice);

  // the cookie is no longer accepted: every app request now answers 401
  await page.route("**/api/messages/**", fail(401, "Unauthorized - Invalid Token"));
  await page.route("**/api/auth/check", fail(401, "Unauthorized - Invalid Token"));
  await page.locator("aside button img").first().click(); // open a chat -> 401s

  await expect(page.getByText("Your session has ended. Please log in again.")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Welcome Back", exact: true })).toBeVisible();
  await expect(page.getByText("Unauthorized - Invalid Token")).toHaveCount(0); // no raw error toasts
});

test("login while the server is unreachable shows an error and stays on the form", async ({
  page, createUser,
}) => {
  const alice = await createUser("Alice");
  await page.goto("/login");
  await page.route("**/api/auth/login", (route) => route.abort("connectionrefused"));
  await page.getByPlaceholder("you@example.com").fill(alice.email);
  await page.getByPlaceholder("••••••••").fill(alice.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Something went wrong")).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled(); // can retry

  await page.unroute("**/api/auth/login");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/login$/);
});

test("a message from the other person still arrives after my send failed", async ({
  page, createUser, openAs,
}) => {
  const alice = await createUser("Alice");
  const bob = await createUser("Bob");
  await loginAs(page, alice);
  const bobPage = await openAs(bob);
  await openChat(page, "Bob");
  await openChat(bobPage, "Alice");

  await page.route("**/api/messages/send/**", fail(500));
  await messageBox(page).fill("lost?");
  await messageBox(page).press("Enter");
  await expect(page.getByText("Internal Server Error")).toBeVisible();

  await sendText(bobPage, "I'm still here");
  await expect(message(page, "I'm still here")).toBeVisible(); // the live connection is fine
});
