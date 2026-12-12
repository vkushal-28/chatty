// ===== Automated tests: Delete chat (DELETE /api/messages/chat/:id, for me only) =====
import { test, before, after, beforeEach, describe } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import {
  setup, teardown, resetDb, createUser, listen, connectSocket, nextEvent, sleep,
} from "./helpers.js";

let app, Message, cloudinary, url;
before(async () => {
  ({ app, Message, cloudinary } = await setup());
  url = await listen();
});
after(teardown);
beforeEach(resetDb);

const send = (from, to, body) =>
  request(app).post(`/api/messages/send/${to.id}`).set("Cookie", from.cookie).send(body);
const deleteChat = (me, other) =>
  request(app).delete(`/api/messages/chat/${other.id}`).set("Cookie", me.cookie);
const page = async (me, other) =>
  (await request(app).get(`/api/messages/${other.id}`).set("Cookie", me.cookie)).body.messages;
const sidebarEntry = async (me, other) =>
  (await request(app).get("/api/messages/users").set("Cookie", me.cookie)).body.find(
    (u) => u._id === other.id
  );

// Insert messages directly, `minutesAgo` each (oldest first)
const seed = (docs) =>
  Message.insertMany(
    docs.map(([from, to, text, minutesAgo, extra = {}]) => ({
      senderId: from.id,
      receiverId: to.id,
      text,
      createdAt: new Date(Date.now() - minutesAgo * 60_000),
      ...extra,
    }))
  );

describe("Delete chat", () => {
  test("hides the chat from me only; the other person keeps it", async () => {
    const alice = await createUser();
    const bob = await createUser();
    await seed([
      [alice, bob, "hi bob", 3],
      [bob, alice, "hi alice", 2],
    ]);

    const res = await deleteChat(alice, bob);
    assert.equal(res.status, 200);
    assert.equal(res.body.userId, bob.id);
    assert.ok(res.body.clearedAt);

    assert.deepEqual(await page(alice, bob), [], "gone for me");
    assert.equal((await page(bob, alice)).length, 2, "bob still has both");
    assert.equal(await Message.countDocuments(), 2, "nothing removed from the db yet");
  });

  test("new messages after deleting show up as usual", async () => {
    const alice = await createUser();
    const bob = await createUser();
    await seed([[bob, alice, "old", 5]]);
    await deleteChat(alice, bob);
    await send(bob, alice, { text: "new one" });
    await send(alice, bob, { text: "my reply" });
    assert.deepEqual(
      (await page(alice, bob)).map((m) => m.text),
      ["my reply", "new one"]
    );
  });

  test("sidebar: no preview or unread badge for a deleted chat until a new message", async () => {
    const alice = await createUser();
    const bob = await createUser();
    await seed([
      [bob, alice, "unread 1", 3],
      [bob, alice, "unread 2", 2],
    ]);
    assert.equal((await sidebarEntry(alice, bob)).unreadCount, 2);

    await deleteChat(alice, bob);
    let entry = await sidebarEntry(alice, bob);
    assert.equal(entry.unreadCount, 0);
    assert.equal(entry.lastMessage, null);
    // bob's side is unchanged
    assert.equal((await sidebarEntry(bob, alice)).lastMessage.text, "unread 2");

    await send(bob, alice, { text: "are you there?" });
    entry = await sidebarEntry(alice, bob);
    assert.equal(entry.unreadCount, 1);
    assert.equal(entry.lastMessage.text, "are you there?");
  });

  test("search, read receipts and replies ignore what I deleted", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const [old] = await seed([[bob, alice, "secret plan", 3]]);
    await deleteChat(alice, bob);

    const search = await request(app)
      .get(`/api/messages/search/${bob.id}?q=secret`)
      .set("Cookie", alice.cookie);
    assert.deepEqual(search.body.results, []);

    await request(app).patch(`/api/messages/seen/${bob.id}`).set("Cookie", alice.cookie);
    assert.notEqual((await Message.findById(old._id)).seen, true, "never seen, stays unseen");

    const reply = await send(alice, bob, { text: "re", replyToId: old.id });
    assert.equal(reply.status, 400);
  });

  test("once both have deleted, older messages and their photos are removed for real", async (t) => {
    const destroyed = [];
    t.mock.method(cloudinary.uploader, "destroy", async (id) => (destroyed.push(id), { result: "ok" }));
    const alice = await createUser();
    const bob = await createUser();
    await seed([
      [alice, bob, "", 10, { image: "https://res.cloudinary.com/demo/image/upload/v1/old-photo.jpg" }],
      [bob, alice, "before both", 9],
    ]);
    await deleteChat(alice, bob);
    await sleep(5);
    await send(bob, alice, { text: "after alice deleted" });
    assert.equal(await Message.countDocuments(), 3, "only alice deleted: nothing removed");

    await deleteChat(bob, alice);
    await sleep(50); // photos are deleted in the background
    // only what's older than alice's (earlier) delete is gone; the newer message stays,
    // because alice can still see it
    assert.deepEqual(
      (await Message.find().lean()).map((m) => m.text),
      ["after alice deleted"]
    );
    assert.deepEqual(destroyed, ["old-photo"]);
    assert.deepEqual(await page(bob, alice), [], "bob deleted after it");
    assert.deepEqual(
      (await page(alice, bob)).map((m) => m.text),
      ["after alice deleted"]
    );
  });

  test("my other tabs are told; the other person isn't", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const aliceTab = await connectSocket(url, alice.cookie);
    const bobTab = await connectSocket(url, bob.cookie);
    let bobGotIt = false;
    bobTab.on("chatCleared", () => (bobGotIt = true));

    const event = nextEvent(aliceTab, "chatCleared");
    await deleteChat(alice, bob);
    assert.equal((await event).userId, bob.id);
    await sleep(50);
    assert.equal(bobGotIt, false);
    aliceTab.close();
    bobTab.close();
  });

  test("rejects bad requests", async () => {
    const alice = await createUser();
    assert.equal((await deleteChat(alice, { id: "nope" })).status, 400);
    assert.equal((await deleteChat(alice, alice)).status, 400);
    assert.equal((await deleteChat(alice, { id: "507f1f77bcf86cd799439011" })).status, 404);
    const anon = await request(app).delete(`/api/messages/chat/${alice.id}`);
    assert.equal(anon.status, 401);
  });
});
