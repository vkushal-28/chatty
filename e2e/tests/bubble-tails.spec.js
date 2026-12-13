import { test, expect, loginAs, openChat, sendText, pngFile } from "../fixtures.js";

// ===== E2E tests: Bubble tails =====
// In a row of messages from the same person only the last (newest) bubble has a tail;
// the others are plain bubbles with the theme's rounding on all four corners.

// For every bubble, oldest first: its text, whether the tail shows, and whether its
// bottom corners are rounded like its top ones (no squared-off tail corner)
const bubbles = (page) =>
  page.locator(".chat-bubble").evaluateAll((els) =>
    els.map((el) => {
      const style = getComputedStyle(el);
      const tail = getComputedStyle(el, "::before");
      const radius = (corner) => parseFloat(style[corner]) || 0;
      return {
        text: el.innerText.split("\n")[0].trim(),
        tail: tail.display !== "none" && tail.content !== "none",
        evenCorners:
          radius("borderEndStartRadius") === radius("borderStartStartRadius") &&
          radius("borderEndEndRadius") === radius("borderStartEndRadius"),
      };
    })
  );

async function seedRows(createUser, seedMessages) {
  const alice = await createUser("Alice");
  const bob = await createUser("Bob");
  const rows = [
    [alice, bob, "a1"], [alice, bob, "a2"], [alice, bob, "a3"],
    [bob, alice, "b1"], [bob, alice, "b2"],
    [alice, bob, "a4"],
  ];
  await seedMessages(
    rows.map(([from, to, text], i) => ({ from, to, text, minutesAgo: 10 - i, seen: true }))
  );
  return { alice, bob };
}

for (const theme of ["fantasy", "lofi", "cupcake"]) {
  test(`only the last bubble of each row has a tail (${theme} theme)`, async ({
    page, createUser, seedMessages,
  }) => {
    const { alice } = await seedRows(createUser, seedMessages);
    await page.addInitScript((t) => localStorage.setItem("chat-theme", t), theme);
    await loginAs(page, alice);
    await openChat(page, "Bob");
    await expect(page.locator(".chat-bubble")).toHaveCount(6);

    const result = await bubbles(page);
    expect(result.map((b) => [b.text, b.tail])).toEqual([
      ["a1", false], ["a2", false], ["a3", true],
      ["b1", false], ["b2", true],
      ["a4", true],
    ]);
    // tail-less bubbles have all four corners rounded the theme's way
    for (const b of result.filter((b) => !b.tail)) {
      expect(b.evenCorners, `${b.text}: corners`).toBe(true);
    }
  });
}

test("a new message takes over the tail from the previous one in the row", async ({
  page, createUser, seedMessages, openAs,
}) => {
  const { alice, bob } = await seedRows(createUser, seedMessages);
  await loginAs(page, alice);
  await openChat(page, "Bob");
  const bobPage = await openAs(bob);
  await openChat(bobPage, "Alice");

  await sendText(page, "a5"); // continues Alice's row: a4 loses its tail
  let result = await bubbles(page);
  expect(result.slice(-2).map((b) => [b.text, b.tail])).toEqual([["a4", false], ["a5", true]]);

  await sendText(bobPage, "b3"); // Bob answers: a5 keeps its tail, b3 has one
  await expect(page.locator(".chat-bubble")).toHaveCount(8);
  result = await bubbles(page);
  expect(result.slice(-3).map((b) => [b.text, b.tail])).toEqual([
    ["a4", false], ["a5", true], ["b3", true],
  ]);
});

test("photo albums follow the same rule", async ({ page, createUser }) => {
  const alice = await createUser("Alice");
  await createUser("Bob");
  await loginAs(page, alice);
  await openChat(page, "Bob");

  await sendText(page, "look");
  await page.locator('input[type="file"]').setInputFiles([
    pngFile("a.png", [200, 60, 60]),
    pngFile("b.png", [60, 200, 60]),
  ]);
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByLabel("2 photos")).toBeVisible();

  const result = await bubbles(page);
  expect(result.map((b) => b.tail)).toEqual([false, true]); // "look" lost it to the album
});
