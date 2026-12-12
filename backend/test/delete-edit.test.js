// ===== Automated tests: Delete messages and Edit messages =====
import { test, before, after, beforeEach, afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import {
  setup, teardown, resetDb, createUser, listen, connectSocket, nextEvent, sleep,
} from "./helpers.js";
import { EDIT_WINDOW_MINUTES } from "../src/lib/messageRules.js";
import { EDIT_WINDOW_MINUTES as FRONTEND_EDIT_WINDOW } from "../../frontend/src/constants/index.js";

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
const del = (who, id) => request(app).delete(`/api/messages/${id}`).set("Cookie", who.cookie);
const edit = (who, id, text) =>
  request(app).patch(`/api/messages/${id}`).set("Cookie", who.cookie).send({ text });
const react = (who, id, emoji) =>
  request(app).put(`/api/messages/reaction/${id}`).set("Cookie", who.cookie).send({ emoji });

describe("Delete messages", () => {
  test("wipes the content for everyone but keeps the message's place", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const { body: msg } = await send(alice, bob, { text: "oops, wrong chat" });
    await react(bob, msg._id, "😮");

    const res = await del(alice, msg._id);
    assert.equal(res.status, 200);
    const saved = await Message.findById(msg._id).lean();
    assert.equal(saved.deleted, true);
    assert.equal(saved.text, undefined, "the text is really gone");
    assert.deepEqual(saved.reactions, []);
    const page = await request(app).get(`/api/messages/${alice.id}`).set("Cookie", bob.cookie);
    assert.equal(page.body.messages.length, 1, "still in the conversation");
    assert.equal(page.body.messages[0].deleted, true);
  });

  test("removes a photo (also from Cloudinary) and its quote; quotes of it say it was deleted", async (t) => {
    t.mock.method(cloudinary.uploader, "upload", async () => ({
      secure_url: "https://res.cloudinary.com/demo/image/upload/v1712345678/abc123.jpg",
    }));
    const destroyed = [];
    t.mock.method(cloudinary.uploader, "destroy", async (id) => (destroyed.push(id), { result: "ok" }));
    const alice = await createUser();
    const bob = await createUser();
    const { body: first } = await send(bob, alice, { text: "question" });
    const { body: photo } = await send(alice, bob, { image: "data:image/jpeg;base64,AA==", replyToId: first._id });
    const { body: reply } = await send(bob, alice, { text: "nice photo", replyToId: photo._id });

    await del(alice, photo._id);
    const saved = await Message.findById(photo._id).lean();
    assert.equal(saved.image, undefined);
    assert.deepEqual(destroyed, ["abc123"], "the file is deleted from Cloudinary");
    assert.equal(saved.replyTo, undefined);
    const quote = (await Message.findById(reply._id).lean()).replyTo;
    assert.equal(quote.deleted, true);
    assert.equal(quote.image, undefined);
  });

  test("a Cloudinary failure doesn't stop the delete", async (t) => {
    t.mock.method(cloudinary.uploader, "upload", async () => ({
      secure_url: "https://res.cloudinary.com/demo/image/upload/v1/x.jpg",
    }));
    t.mock.method(cloudinary.uploader, "destroy", async () => {
      throw new Error("Cloudinary is down");
    });
    const alice = await createUser();
    const bob = await createUser();
    const { body: photo } = await send(alice, bob, { image: "data:image/jpeg;base64,AA==" });
    assert.equal((await del(alice, photo._id)).status, 200);
    assert.equal((await Message.findById(photo._id)).deleted, true);
  });

  test("only the sender can delete, once; others get 404", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const { body: msg } = await send(alice, bob, { text: "mine" });
    assert.equal((await del(bob, msg._id)).status, 404, "the receiver can't delete it");
    assert.equal((await del(alice, "nope")).status, 400);
    assert.equal((await del(alice, msg._id)).status, 200);
    assert.equal((await del(alice, msg._id)).status, 404, "already deleted");
    assert.equal((await request(app).delete(`/api/messages/${msg._id}`)).status, 401);
  });

  test("a deleted message can't be reacted to, replied to or edited", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const { body: msg } = await send(alice, bob, { text: "gone soon" });
    await del(alice, msg._id);
    assert.equal((await react(bob, msg._id, "👍")).status, 404);
    assert.equal((await send(bob, alice, { text: "re", replyToId: msg._id })).status, 400);
    assert.equal((await edit(alice, msg._id, "back")).status, 404);
  });

  test("the sidebar preview knows the last message was deleted", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const { body: msg } = await send(alice, bob, { text: "secret" });
    await del(alice, msg._id);
    const res = await request(app).get("/api/messages/users").set("Cookie", bob.cookie);
    const preview = res.body.find((u) => u._id === alice.id).lastMessage;
    assert.equal(preview._id, msg._id);
    assert.equal(preview.deleted, true);
    assert.equal(preview.text, undefined);
  });

  test("both people are told live, in every tab", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const sockets = [];
    for (const u of [alice, alice, bob]) {
      const s = await connectSocket(url, u.cookie);
      open.push(s);
      sockets.push(s);
    }
    const { body: msg } = await send(alice, bob, { text: "bye" });
    const events = sockets.map((s) => nextEvent(s, "messageDeleted"));
    await del(alice, msg._id);
    for (const e of await Promise.all(events)) assert.deepEqual(e, { messageId: msg._id });
  });
});

describe("Edit messages", () => {
  test("changes the text, marks it edited and updates quotes", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const { body: msg } = await send(alice, bob, { text: "see you at 5" });
    const { body: reply } = await send(bob, alice, { text: "ok", replyToId: msg._id });

    const res = await edit(alice, msg._id, "  see you at 6  ");
    assert.equal(res.status, 200);
    assert.equal(res.body.text, "see you at 6");
    assert.ok(res.body.editedAt);
    const saved = await Message.findById(msg._id).lean();
    assert.equal(saved.text, "see you at 6");
    assert.equal((await Message.findById(reply._id).lean()).replyTo.text, "see you at 6");
  });

  test("only the sender, only with text, only within the time limit", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const { body: msg } = await send(alice, bob, { text: "hello" });
    assert.equal((await edit(bob, msg._id, "hacked")).status, 404, "the receiver can't edit");
    assert.equal((await edit(alice, msg._id, "   ")).status, 400, "can't empty a text message");
    assert.equal((await edit(alice, "nope", "x")).status, 400);

    // pretend it was sent just over the limit ago (via the raw collection, because
    // Mongoose won't let createdAt be changed)
    await Message.collection.updateOne(
      { _id: new Message.base.Types.ObjectId(msg._id) },
      { $set: { createdAt: new Date(Date.now() - (EDIT_WINDOW_MINUTES * 60 + 5) * 1000) } }
    );
    const late = await edit(alice, msg._id, "too late");
    assert.equal(late.status, 403);
    assert.match(late.body.message, /15 minutes/);
    assert.equal((await Message.findById(msg._id)).text, "hello");
  });

  test("a photo's caption can be removed, keeping the photo", async (t) => {
    t.mock.method(cloudinary.uploader, "upload", async () => ({ secure_url: "https://cdn.example.com/p.jpg" }));
    const alice = await createUser();
    const bob = await createUser();
    const { body: msg } = await send(alice, bob, { text: "caption", image: "data:image/jpeg;base64,AA==" });
    const res = await edit(alice, msg._id, "");
    assert.equal(res.status, 200);
    assert.equal(res.body.text, null);
    const saved = await Message.findById(msg._id).lean();
    assert.equal(saved.text, undefined);
    assert.equal(saved.image, "https://cdn.example.com/p.jpg");
  });

  test("both people are told live", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const bobTab = await connectSocket(url, bob.cookie);
    open.push(bobTab);
    const { body: msg } = await send(alice, bob, { text: "typo" });
    const event = nextEvent(bobTab, "messageEdited");
    await edit(alice, msg._id, "fixed");
    const e = await event;
    assert.equal(e.messageId, msg._id);
    assert.equal(e.text, "fixed");
    assert.ok(e.editedAt);
  });

  test("the app offers editing for as long as the server allows it", () => {
    assert.equal(FRONTEND_EDIT_WINDOW, EDIT_WINDOW_MINUTES);
  });
});
