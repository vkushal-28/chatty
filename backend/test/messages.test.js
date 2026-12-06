// ===== Automated tests: sending, pagination, read receipts, sidebar list =====
import { test, before, after, beforeEach, describe } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { setup, teardown, resetDb, createUser } from "./helpers.js";

let app, Message, User, cloudinary;
before(async () => ({ app, Message, User, cloudinary } = await setup()));
after(teardown);
beforeEach(resetDb);

const send = (from, to, body) =>
  request(app).post(`/api/messages/send/${to.id}`).set("Cookie", from.cookie).send(body);
const getPage = (me, other, query = "") =>
  request(app).get(`/api/messages/${other.id}${query}`).set("Cookie", me.cookie);

// Insert messages directly with increasing timestamps (oldest first)
async function seedConversation(a, b, count, start = Date.now() - 3_600_000) {
  const docs = Array.from({ length: count }, (_, i) => ({
    senderId: i % 2 ? b.id : a.id,
    receiverId: i % 2 ? a.id : b.id,
    text: `message ${i}`,
    createdAt: new Date(start + i * 1000),
  }));
  return Message.insertMany(docs);
}

describe("sending (Send validation)", () => {
  test("saves a text message, trimmed", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const res = await send(alice, bob, { text: "  hello  " });
    assert.equal(res.status, 201);
    assert.equal(res.body.text, "hello");
    assert.equal(res.body.senderId, alice.id);
    assert.equal(res.body.seen, false);
  });

  test("rejects bad requests with a clear status", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const cases = [
      [request(app).post("/api/messages/send/not-an-id").set("Cookie", alice.cookie).send({ text: "hi" }), 400],
      [send(alice, alice, { text: "hi" }), 400], // to myself
      [send(alice, bob, { text: "   " }), 400], // empty
      [send(alice, bob, {}), 400],
      [send(alice, bob, { image: "https://example.com/x.png" }), 400], // not a data URL
      [send(alice, { id: "507f1f77bcf86cd799439011" }, { text: "hi" }), 404], // no such user
      [request(app).post(`/api/messages/send/${bob.id}`).send({ text: "hi" }), 401], // not logged in
    ];
    for (const [req, status] of cases) assert.equal((await req).status, status);
    assert.equal(await Message.countDocuments(), 0, "nothing was saved");
  });

  test("uploads an image data URL and stores the Cloudinary URL", async (t) => {
    t.mock.method(cloudinary.uploader, "upload", async () => ({ secure_url: "https://cdn.example.com/a.jpg" }));
    const alice = await createUser();
    const bob = await createUser();
    const res = await send(alice, bob, { image: "data:image/jpeg;base64,AA==" });
    assert.equal(res.status, 201);
    assert.equal(res.body.image, "https://cdn.example.com/a.jpg");
  });

  test("Image compression: an oversized body gets a readable 413", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const res = await send(alice, bob, { image: "data:image/jpeg;base64," + "A".repeat(11 * 1024 * 1024) });
    assert.equal(res.status, 413);
    assert.match(res.body.message, /too large/);
  });
});

describe("Pagination (cursor-based)", () => {
  test("pages through a conversation newest-first without gaps or duplicates", async () => {
    const alice = await createUser();
    const bob = await createUser();
    await seedConversation(alice, bob, 23);
    const seen = [];
    let before = null;
    let pages = 0;
    do {
      const res = await getPage(alice, bob, `?limit=10${before ? `&before=${before}` : ""}`);
      assert.equal(res.status, 200);
      seen.push(...res.body.messages.map((m) => m.text));
      before = res.body.pagination.hasNextPage ? res.body.pagination.nextCursor : null;
      pages++;
    } while (before);
    assert.equal(pages, 3);
    assert.deepEqual(seen, Array.from({ length: 23 }, (_, i) => `message ${22 - i}`));
  });

  test("messages arriving while scrolling back don't shift pages (no duplicates)", async () => {
    const alice = await createUser();
    const bob = await createUser();
    await seedConversation(alice, bob, 20);
    const first = await getPage(alice, bob, "?limit=10");
    await seedConversation(alice, bob, 5, Date.now()); // new messages arrive
    const second = await getPage(alice, bob, `?limit=10&before=${first.body.pagination.nextCursor}`);
    const ids = [...first.body.messages, ...second.body.messages].map((m) => m._id);
    assert.equal(new Set(ids).size, 20, "20 distinct messages");
    assert.equal(second.body.messages.at(-1).text, "message 0");
  });

  test("only returns this conversation and validates ids", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const carol = await createUser();
    await seedConversation(alice, bob, 3);
    await seedConversation(alice, carol, 4);
    assert.equal((await getPage(alice, bob)).body.messages.length, 3);
    assert.equal((await getPage(alice, { id: "nope" })).status, 400);
    assert.equal((await getPage(alice, bob, "?before=nope")).status, 400);
    const carolMsg = await Message.findOne({ receiverId: carol.id });
    assert.equal((await getPage(alice, bob, `?before=${carolMsg._id}`)).status, 400, "cursor from another chat");
  });
});

describe("Read receipts", () => {
  test("marks only the other person's unseen messages as seen (and delivered)", async () => {
    const alice = await createUser();
    const bob = await createUser();
    await send(alice, bob, { text: "1" });
    await send(alice, bob, { text: "2" });
    await send(bob, alice, { text: "reply" });
    const res = await request(app).patch(`/api/messages/seen/${alice.id}`).set("Cookie", bob.cookie);
    assert.deepEqual(res.body, { updated: 2 });
    const fromAlice = await Message.find({ senderId: alice.id });
    assert.ok(fromAlice.every((m) => m.seen && m.delivered), "Delivery status: seen implies delivered");
    assert.equal((await Message.findOne({ senderId: bob.id })).seen, false, "bob's own message untouched");
    const again = await request(app).patch(`/api/messages/seen/${alice.id}`).set("Cookie", bob.cookie);
    assert.deepEqual(again.body, { updated: 0 });
  });
});

describe("sidebar list (Unread counts)", () => {
  test("unread counts, last message, most recent chat first, no private fields", async () => {
    const me = await createUser({ fullName: "Me" });
    const old = await createUser({ fullName: "Old Chat" });
    const recent = await createUser({ fullName: "Recent Chat" });
    const none = await createUser({ fullName: "Aaron No Messages" });
    await User.updateOne({ _id: recent.id }, { profilePicId: "secret", lastSeen: new Date() });
    await send(old, me, { text: "old one" });
    await send(recent, me, { text: "hi" });
    await send(recent, me, { text: "are you there?" });
    await send(me, recent, { text: "yes!" });

    const res = await request(app).get("/api/messages/users").set("Cookie", me.cookie);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.map((u) => u.fullName), ["Recent Chat", "Old Chat", "Aaron No Messages"]);
    const [r, o, n] = res.body;
    assert.equal(r.unreadCount, 2);
    assert.equal(r.lastMessage.text, "yes!");
    assert.equal(r.lastMessage.senderId, me.id);
    assert.ok(r.lastSeen, "Last seen: included");
    assert.equal(o.unreadCount, 1);
    assert.equal(n.lastMessage, null);
    for (const u of res.body) {
      assert.equal(u.password, undefined); // Password leak guard
      assert.equal(u.profilePicId, undefined);
    }
    assert.ok(!res.body.some((u) => u._id === me.id), "doesn't list myself");
  });
});
