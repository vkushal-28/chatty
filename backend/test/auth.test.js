// ===== Automated tests: signup, login, session, logout, profile picture =====
import { test, before, after, beforeEach, describe } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { setup, teardown, resetDb, createUser, cookieFrom } from "./helpers.js";

let app, User, cloudinary;
before(async () => ({ app, User, cloudinary } = await setup()));
after(teardown);
beforeEach(resetDb);

const signup = (body) => request(app).post("/api/auth/signup").send(body);
const login = (body) => request(app).post("/api/auth/login").send(body);

describe("signup", () => {
  test("creates the account, logs in, never returns the password", async () => {
    const res = await signup({ fullName: "Ada Lovelace", email: "Ada@Example.com", password: "Secret12" });
    assert.equal(res.status, 201);
    assert.equal(res.body.email, "ada@example.com"); // Email case: stored lowercased
    assert.equal(res.body.password, undefined);
    assert.ok(cookieFrom(res), "sets the jwt cookie");
    const saved = await User.findOne({ email: "ada@example.com" });
    assert.notEqual(saved.password, "Secret12", "password is hashed");
  });

  test("rejects invalid input with a message", async () => {
    for (const [body, message] of [
      [{ fullName: "Ab", email: "a@example.com", password: "Secret12" }, /3 letters/],
      [{ fullName: "Ada", email: "not-an-email", password: "Secret12" }, /Email is invalid/],
      [{ fullName: "Ada", email: "a@example.com", password: "secret12" }, /Password should/],
      [{ fullName: "Ada", email: "a@example.com" }, /All fields are required/],
    ]) {
      const res = await signup(body);
      assert.ok(res.status >= 400 && res.status < 500, `status ${res.status} for ${JSON.stringify(body)}`);
      assert.match(res.body.message, message);
    }
  });

  test("accepts long domain endings like .info (Signup rules)", async () => {
    const res = await signup({ fullName: "Ada", email: "ada@company.info", password: "Secret12" });
    assert.equal(res.status, 201);
  });

  test("rejects an email that exists with different capitals", async () => {
    await createUser({ email: "taken@example.com" });
    const res = await signup({ fullName: "Ada", email: "TAKEN@example.com", password: "Secret12" });
    assert.equal(res.status, 400);
    assert.match(res.body.message, /already exists/);
  });
});

describe("login", () => {
  test("works with any capitalisation and surrounding spaces (Email case)", async () => {
    await createUser({ email: "bob@example.com", password: "Password1" });
    const res = await login({ email: "  BOB@Example.com ", password: "Password1" });
    assert.equal(res.status, 200);
    assert.equal(res.body.password, undefined);
    assert.ok(cookieFrom(res));
  });

  test("wrong password or unknown email -> 401 with the same message", async () => {
    await createUser({ email: "bob@example.com", password: "Password1" });
    const wrong = await login({ email: "bob@example.com", password: "nope" });
    const unknown = await login({ email: "nobody@example.com", password: "nope" });
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(wrong.body.message, unknown.body.message, "doesn't reveal which accounts exist");
  });

  test("Rate limiting: blocks after 10 failed attempts, successful logins don't count", async () => {
    await createUser({ email: "rl@example.com", password: "Password1" });
    for (let i = 0; i < 5; i++) {
      assert.equal((await login({ email: "rl@example.com", password: "Password1" })).status, 200);
    }
    for (let i = 0; i < 10; i++) {
      assert.equal((await login({ email: "rl@example.com", password: "bad" })).status, 401);
    }
    const blocked = await login({ email: "rl@example.com", password: "Password1" });
    assert.equal(blocked.status, 429);
    assert.match(blocked.body.message, /Too many login attempts/);
  });
});

describe("session", () => {
  test("check: 401 without a cookie, the user without private fields with one", async () => {
    assert.equal((await request(app).get("/api/auth/check")).status, 401);
    const { cookie, user } = await createUser({ fullName: "Carol" });
    await User.updateOne({ _id: user._id }, { profilePicId: "secret-id" });
    const res = await request(app).get("/api/auth/check").set("Cookie", cookie);
    assert.equal(res.status, 200);
    assert.equal(res.body.fullName, "Carol");
    assert.equal(res.body.password, undefined); // Password leak guard
    assert.equal(res.body.profilePicId, undefined);
  });

  test("an invalid token -> 401", async () => {
    const res = await request(app).get("/api/auth/check").set("Cookie", "jwt=garbage");
    assert.equal(res.status, 401);
  });

  test("logout clears the cookie", async () => {
    const res = await request(app).post("/api/auth/logout");
    assert.equal(res.status, 200);
    assert.match(res.headers["set-cookie"][0], /^jwt=;.*Max-Age=0/i);
  });

  test("Security headers are set", async () => {
    const res = await request(app).get("/api/auth/check");
    assert.equal(res.headers["x-content-type-options"], "nosniff");
    assert.ok(res.headers["content-security-policy"]);
  });
});

describe("profile picture (Profile pic upload)", () => {
  test("rejects anything that isn't an image data URL", async () => {
    const { cookie } = await createUser();
    for (const profilePic of [undefined, "https://example.com/a.png", "data:text/html;base64,AA=="]) {
      const res = await request(app).put("/api/auth/update-profile").set("Cookie", cookie).send({ profilePic });
      assert.equal(res.status, 400, `for ${profilePic}`);
    }
  });

  test("uploads, saves, deletes the old picture, never returns the password", async (t) => {
    let n = 0;
    const destroyed = [];
    t.mock.method(cloudinary.uploader, "upload", async () => ({
      secure_url: `https://cdn.example.com/pic${++n}.jpg`,
      public_id: `chatty/profile-pics/pic${n}`,
    }));
    t.mock.method(cloudinary.uploader, "destroy", async (id) => (destroyed.push(id), { result: "ok" }));
    const { cookie, user } = await createUser();
    const put = () =>
      request(app).put("/api/auth/update-profile").set("Cookie", cookie).send({ profilePic: "data:image/png;base64,AA==" });

    const first = await put();
    assert.equal(first.status, 200);
    assert.equal(first.body.profilePic, "https://cdn.example.com/pic1.jpg");
    assert.equal(first.body.password, undefined); // Password leak guard
    assert.equal(first.body.profilePicId, undefined);
    assert.deepEqual(destroyed, [], "nothing to delete the first time");

    await put();
    assert.deepEqual(destroyed, ["chatty/profile-pics/pic1"], "the replaced picture is deleted");
    assert.equal((await User.findById(user._id)).profilePicId, "chatty/profile-pics/pic2");
  });
});
