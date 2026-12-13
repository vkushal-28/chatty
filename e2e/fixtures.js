import { test as base, expect } from "@playwright/test";
import zlib from "node:zlib";

// ===== E2E tests: shared fixtures and helpers =====
// Every test starts from an empty database (the auto `resetDb` fixture calls the e2e
// backend's /api/e2e/reset). Users and messages are created through the /api/e2e helper
// routes (backend/test/e2e-server.js): faster than the UI, and signing up through the
// UI is rate limited. A test then drives the real UI in one or more browser windows.

export const PASSWORD = "Password1!";

export const test = base.extend({
  // E2E tests: wipe the database, rate limits and fake Cloudinary before each test
  resetDb: [
    async ({ request }, use) => {
      const res = await request.post("/api/e2e/reset");
      expect(res.ok()).toBeTruthy();
      await use();
    },
    { auto: true },
  ],

  // E2E tests: createUser("Alice") -> { _id, fullName, email, password }
  createUser: async ({ request }, use) => {
    await use(async (fullName) => {
      const email = `${fullName.toLowerCase().replace(/\W+/g, ".")}@e2e.test`;
      const res = await request.post("/api/e2e/users", {
        data: { fullName, email, password: PASSWORD },
      });
      expect(res.ok()).toBeTruthy();
      return res.json();
    });
  },

  // E2E tests: seedMessages([{ from: user, to: user, text, minutesAgo }]) -> ids
  seedMessages: async ({ request }, use) => {
    await use(async (messages) => {
      const res = await request.post("/api/e2e/messages", {
        data: messages.map(({ from, to, ...rest }) => ({
          from: from._id,
          to: to._id,
          ...rest,
        })),
      });
      expect(res.ok()).toBeTruthy();
      return res.json();
    });
  },

  // E2E tests: what the fake Cloudinary holds / was asked to delete
  cloudinaryState: async ({ request }, use) => {
    await use(async () => (await request.get("/api/e2e/cloudinary")).json());
  },

  // E2E tests: a separate browser window (own cookies) logged in as `user`, for chats
  // between two people: const bobPage = await openAs(bob)
  openAs: async ({ browser }, use) => {
    const contexts = [];
    await use(async (user, options = {}) => {
      const context = await browser.newContext(options);
      contexts.push(context);
      const page = await context.newPage();
      await loginAs(page, user);
      return page;
    });
    await Promise.all(contexts.map((c) => c.close()));
  },
});

export { expect };

// E2E tests: log in through the API (the cookie lands in the page's context), then
// open the app. The login form itself is covered by auth.spec.js.
export async function loginAs(page, user) {
  const res = await page.request.post("/api/auth/login", {
    data: { email: user.email, password: user.password },
  });
  expect(res.ok()).toBeTruthy();
  await page.goto("/");
  await expect(page).not.toHaveURL(/\/login$/);
  // the contact list has loaded (works on phones too, where names/headings are hidden)
  await expect(page.locator("aside button img").first()).toBeVisible();
}

// E2E tests: the contact's button in the sidebar, found by its avatar's alt text (the
// name itself is hidden on phones)
export const contact = (page, name) =>
  page.locator("aside button").filter({ has: page.getByAltText(name, { exact: true }) });

// E2E tests: open the chat with `name` and wait for its header
export async function openChat(page, name) {
  await contact(page, name).click();
  await expect(page.getByRole("button", { name: "Chat options" })).toBeVisible();
}

// E2E tests: a message element (the one carrying id="message-…") by its OWN text, i.e.
// not a reply that merely quotes that text (the text sits in the bubble's div.px-2)
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const message = (page, text) =>
  page
    .locator('[id^="message-"]')
    .filter({ has: page.locator("div.px-2", { hasText: new RegExp(`^${escapeRegex(text)}$`) }) })
    .last();

export const messageBox = (page) => page.getByPlaceholder("Type a message...");

export async function sendText(page, text) {
  await messageBox(page).fill(text);
  await messageBox(page).press("Enter");
  await expect(message(page, text)).toBeVisible();
}

// E2E tests: open the header's ⋮ menu and pick an option
export async function chatMenu(page, option) {
  await page.getByRole("button", { name: "Chat options" }).click();
  await page.getByRole("menuitem", { name: option }).click();
}

// E2E tests: a small solid-colour PNG, for picking photos without fixture files
export function pngFile(name, [r, g, b], width = 64, height = 48) {
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0).map((_, i) => [r, g, b][i % 3])]);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  const buffer = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return { name, mimeType: "image/png", buffer };
}
