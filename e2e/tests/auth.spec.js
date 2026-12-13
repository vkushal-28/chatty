import { test, expect, PASSWORD } from "../fixtures.js";

// ===== E2E tests: logging in and out through the real login form =====
test("wrong password is refused, the right one logs in, logout returns to login", async ({
  page,
  createUser,
}) => {
  const alice = await createUser("Alice");
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/); // not logged in -> login page

  await page.getByPlaceholder("you@example.com").fill(alice.email);
  await page.getByPlaceholder("••••••••").fill("WrongPass1!");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Invalid Credentials")).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);

  await page.getByPlaceholder("••••••••").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Chats", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);

  // the session survives a reload (httpOnly cookie through the Vite proxy)
  await page.reload();
  await expect(page.getByText("Chats", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Logout" }).click();
  await expect(page.getByRole("heading", { name: "Welcome Back", exact: true })).toBeVisible();
});
