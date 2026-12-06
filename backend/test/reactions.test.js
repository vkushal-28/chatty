// ===== Automated tests: Replies and Reactions =====
import { test, before, after, beforeEach, afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import {
  setup, teardown, resetDb, createUser, listen, connectSocket, nextEvent, sleep,
} from "./helpers.js";
import { REACTION_EMOJIS } from "../src/lib/reactions.js";
import { REACTION_EMOJIS as FRONTEND_EMOJIS } from "../../frontend/src/constants/index.js";

let app, Message, cloudinary, url;
const open = [];
before(async () => {
  ({ app, Message, cloudinary } = await setup());
  url = await listen();
});
after(teardown);
beforeEach(resetDb);
afterEach(async () => {
  open.splice(0).forEach((s) => s.disconnect());
  await sleep(50);
});

const send = (from, to, body) =>
  request(app).post(`/api/messages/send/${to.id}`).set("Cookie", from.cookie).send(body);
const react = (who, messageId, emoji) =>
  request(app).put(`/api/messages/reaction/${messageId}`).set("Cookie", who.cookie).send({ emoji });

describe("Replies", () => {
  test("a reply stores a short snapshot of the original", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const original = await send(alice, bob, { text: "x".repeat(300) });
    const reply = await send(bob, alice, { text: "agreed", replyToId: original.body._id });
    assert.equal(reply.status, 201);
    assert.equal(reply.body.replyTo._id, original.body._id);
    assert.equal(reply.body.replyTo.senderId, alice.id);
    assert.equal(reply.body.replyTo.text.length, 200, "text is shortened");
    assert.equal(reply.body.replyTo.image, false);
    // ...and it comes back with the conversation
    const page = await request(app).get(`/api/messages/${alice.id}`).set("Cookie", bob.cookie);
    assert.equal(page.body.messages[0].replyTo._id, original.body._id);
  });

  test("a reply to a photo is marked as a photo", async (t) => {
    t.mock.method(cloudinary.uploader, "upload", async () => ({ secure_url: "https://cdn.example.com/p.jpg" }));
    const alice = await createUser();
    const bob = await createUser();
    const photo = await send(alice, bob, { image: "data:image/jpeg;base64,AA==" });
    const reply = await send(bob, alice, { text: "nice", replyToId: photo.body._id });
    assert.equal(reply.body.replyTo.image, true);
    assert.equal(reply.body.replyTo.text, undefined);
  });

  test("can't reply to a message from another conversation or a made-up id", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const carol = await createUser();
    const private_ = await send(carol, bob, { text: "secret between carol and bob" });
    for (const replyToId of [private_.body._id, "507f1f77bcf86cd799439011", "nope"]) {
      const res = await send(alice, bob, { text: "hi", replyToId });
      assert.equal(res.status, 400, `replyToId ${replyToId}`);
    }
    assert.equal(await Message.countDocuments({ senderId: alice.id }), 0);
  });

  test("a normal message has no replyTo", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const res = await send(alice, bob, { text: "hi" });
    assert.equal(res.body.replyTo, undefined);
  });
});

describe("Reactions", () => {
  test("one reaction per person: set, replace, remove", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const { body: msg } = await send(alice, bob, { text: "hello" });

    let res = await react(bob, msg._id, "👍");
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.reactions, [{ userId: bob.id, emoji: "👍" }]);

    await react(alice, msg._id, "❤️"); // the sender can react too
    res = await react(bob, msg._id, "😂"); // bob changes his mind
    assert.deepEqual(
      res.body.reactions.map((r) => [r.userId, r.emoji]).sort(),
      [[alice.id, "❤️"], [bob.id, "😂"]].sort()
    );

    res = await react(bob, msg._id, null); // and removes it
    assert.deepEqual(res.body.reactions, [{ userId: alice.id, emoji: "❤️" }]);
  });

  test("two quick clicks don't leave two reactions", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const { body: msg } = await send(alice, bob, { text: "hello" });
    await Promise.all([react(bob, msg._id, "👍"), react(bob, msg._id, "❤️"), react(bob, msg._id, "😮")]);
    const saved = await Message.findById(msg._id);
    assert.equal(saved.reactions.filter((r) => String(r.userId) === bob.id).length, 1);
  });

  test("rejects other emojis, bad ids, and people outside the chat", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const carol = await createUser();
    const { body: msg } = await send(alice, bob, { text: "hello" });
    assert.equal((await react(bob, msg._id, "🍕")).status, 400);
    assert.equal((await react(bob, msg._id, "<b>hi</b>")).status, 400);
    assert.equal((await react(bob, msg._id, undefined)).status, 400);
    assert.equal((await react(bob, "nope", "👍")).status, 400);
    assert.equal((await react(carol, msg._id, "👍")).status, 404, "carol isn't in this chat");
    assert.equal((await request(app).put(`/api/messages/reaction/${msg._id}`).send({ emoji: "👍" })).status, 401);
    assert.deepEqual((await Message.findById(msg._id)).reactions, []);
  });

  test("both people get the update live, in every tab", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const sockets = [];
    for (const u of [alice, alice, bob]) {
      const s = await connectSocket(url, u.cookie);
      open.push(s);
      sockets.push(s);
    }
    const { body: msg } = await send(alice, bob, { text: "hello" });
    const events = sockets.map((s) => nextEvent(s, "messageReaction"));
    await react(bob, msg._id, "🙏");
    for (const event of await Promise.all(events)) {
      assert.deepEqual(event, { messageId: msg._id, reactions: [{ userId: bob.id, emoji: "🙏" }] });
    }
  });

  test("the picker offers the same emojis the server accepts", () => {
    assert.deepEqual(FRONTEND_EMOJIS, REACTION_EMOJIS);
  });
});
