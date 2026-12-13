import { test, expect, loginAs, openChat, messageBox, pngFile, message } from "../fixtures.js";

// ===== E2E tests: Photo albums (several photos → one grid; each photo is a message) =====
test("photos sent together show as one album for both people; each can be deleted", async ({
  page, createUser, openAs, cloudinaryState,
}) => {
  const alice = await createUser("Alice");
  const bob = await createUser("Bob");
  await loginAs(page, alice);
  const bobPage = await openAs(bob);
  await openChat(page, "Bob");
  await openChat(bobPage, "Alice");

  // pick three photos, remove one, add another, write a text
  await page.locator('input[type="file"]').setInputFiles([
    pngFile("red.png", [220, 40, 40]),
    pngFile("green.png", [40, 180, 80]),
    pngFile("blue.png", [40, 90, 220]),
  ]);
  await expect(page.getByRole("button", { name: /^Remove photo/ })).toHaveCount(3);
  await expect(page.getByText("3 photos · sent as an album")).toBeVisible();
  await page.getByRole("button", { name: "Remove photo 2" }).click();
  await page.locator('input[type="file"]').setInputFiles([pngFile("yellow.png", [230, 200, 40])]);
  await expect(page.getByRole("button", { name: /^Remove photo/ })).toHaveCount(3);
  await messageBox(page).fill("holiday pics");
  await page.getByRole("button", { name: "Send message" }).click();

  // the text goes first as its own message, then the photos as one album
  for (const p of [page, bobPage]) {
    await expect(message(p, "holiday pics")).toBeVisible();
    await expect(p.getByLabel("3 photos")).toBeVisible();
    await expect(p.getByLabel("3 photos").locator("img")).toHaveCount(3);
  }
  expect((await cloudinaryState()).stored).toHaveLength(3);

  // Image viewer: open the first photo, step to the next, close
  await bobPage.getByLabel("3 photos").getByRole("button", { name: "Open image" }).first().click();
  const viewer = bobPage.getByRole("dialog", { name: "Image viewer" });
  await expect(viewer).toBeVisible();
  await viewer.getByRole("button", { name: "Next image" }).click();
  await bobPage.keyboard.press("Escape");
  await expect(viewer).toBeHidden();

  // delete the first photo: the album shrinks to 2 for both, and the file is deleted
  const firstTile = page.getByLabel("3 photos").locator('[id^="message-"]').first();
  await firstTile.hover();
  await firstTile.getByRole("button", { name: "Delete message" }).click();
  await firstTile.getByRole("button", { name: "Delete", exact: true }).click();
  for (const p of [page, bobPage]) {
    await expect(p.getByLabel("2 photos")).toBeVisible();
  }
  await expect(bobPage.getByText("This message was deleted")).toBeVisible();
  await expect.poll(async () => (await cloudinaryState()).destroyed).toHaveLength(1);
  expect((await cloudinaryState()).stored).toHaveLength(2);
});

test("a single photo with a caption stays on its own", async ({ page, createUser }) => {
  const alice = await createUser("Alice");
  await createUser("Bob");
  await loginAs(page, alice);
  await openChat(page, "Bob");
  await page.locator('input[type="file"]').setInputFiles([pngFile("one.png", [120, 60, 200])]);
  await messageBox(page).fill("just one");
  await messageBox(page).press("Enter");
  const single = message(page, "just one");
  await expect(single.locator("img")).toHaveCount(1);
  await expect(page.getByLabel(/\d+ photos/)).toHaveCount(0);
});
