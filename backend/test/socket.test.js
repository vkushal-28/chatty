// ===== Automated tests: realtime events over real Socket.IO connections =====
import { test, before, after, beforeEach, afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import {
  setup, teardown, resetDb, createUser, listen, connectSocket, nextEvent, sleep,
} from "./helpers.js";

let app, Message, User, url;
const open = []; // sockets to close after each test
before(async () => {
  ({ app, Message, User } = await setup());
  url = await listen();
});
after(teardown);
beforeEach(resetDb);
afterEach(async () => {
  open.splice(0).forEach((s) => s.disconnect());
  await sleep(50); // let the server process the disconnects
});

const tab = async (user) => {
  const socket = await connectSocket(url, user.cookie);
  open.push(socket);
  return socket;
};
const send = (from, to, text) =>
  request(app).post(`/api/messages/send/${to.id}`).set("Cookie", from.cookie).send({ text });

describe("Socket authentication", () => {
  test("a connection without a valid jwt cookie is refused", async () => {
    await assert.rejects(connectSocket(url, null), /No Token Provided/);
    await assert.rejects(connectSocket(url, "jwt=forged"), /Invalid Token/);
  });

  test("online users are broadcast on connect", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const aliceTab = await tab(alice);
    const update = nextEvent(aliceTab, "getOnlineUsers");
    await tab(bob);
    assert.deepEqual((await update).sort(), [alice.id, bob.id].sort());
  });
});

describe("Multi-tab", () => {
  test("every tab of the receiver gets the message; the sender's other tab gets it too", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const [bob1, bob2, alice2] = [await tab(bob), await tab(bob), await tab(alice)];
    const got = [nextEvent(bob1, "newMessage"), nextEvent(bob2, "newMessage"), nextEvent(alice2, "newMessage")];
    await send(alice, bob, "hello");
    for (const message of await Promise.all(got)) assert.equal(message?.text, "hello");
  });

  test("a user stays online until their last tab closes", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const watcher = await tab(alice);
    const bob1 = await tab(bob);
    await tab(bob);
    const afterFirstClose = nextEvent(watcher, "getOnlineUsers");
    bob1.disconnect();
    assert.ok((await afterFirstClose).includes(bob.id), "still online with one tab open");
  });
});

describe("Delivery status", () => {
  test("offline receiver: undelivered until they connect, then the sender is told", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const aliceTab = await tab(alice);
    const res = await send(alice, bob, "while you were away");
    assert.equal(res.body.delivered, false);

    const delivered = nextEvent(aliceTab, "messagesDelivered");
    await tab(bob);
    assert.deepEqual(await delivered, { to: bob.id });
    assert.equal((await Message.findById(res.body._id)).delivered, true);
  });

  test("online receiver: delivered immediately", async () => {
    const alice = await createUser();
    const bob = await createUser();
    await tab(bob);
    const res = await send(alice, bob, "hi");
    assert.equal(res.body.delivered, true);
  });
});

describe("Read receipts", () => {
  test("marking seen notifies the sender with who saw it", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const aliceTab = await tab(alice);
    await send(alice, bob, "did you read this?");
    const seen = nextEvent(aliceTab, "messagesSeen");
    await request(app).patch(`/api/messages/seen/${alice.id}`).set("Cookie", bob.cookie);
    assert.deepEqual(await seen, { by: bob.id });
  });
});

describe("Typing indicator", () => {
  test("relayed to the receiver with the sender taken from the login, not the client", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const carol = await createUser();
    const aliceTab = await tab(alice);
    const bobTab = await tab(bob);
    const typing = nextEvent(bobTab, "typing");
    aliceTab.emit("typing", { receiverId: bob.id, senderId: carol.id }); // tries to pose as carol
    assert.deepEqual(await typing, { senderId: alice.id });
    const stop = nextEvent(bobTab, "stopTyping");
    aliceTab.emit("stopTyping", { receiverId: bob.id });
    assert.deepEqual(await stop, { senderId: alice.id });
  });
});

describe("Last seen", () => {
  test("recorded and broadcast when the last tab closes, not before", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const watcher = await tab(alice);
    const [bob1, bob2] = [await tab(bob), await tab(bob)];

    const early = nextEvent(watcher, "userLastSeen", 300);
    bob1.disconnect();
    assert.equal(await early, null, "no last seen while another tab is open");

    const lastSeen = nextEvent(watcher, "userLastSeen");
    bob2.disconnect();
    const event = await lastSeen;
    assert.equal(event?.userId, bob.id);
    await sleep(100);
    const saved = (await User.findById(bob.id)).lastSeen;
    assert.ok(saved && Math.abs(saved - new Date(event.lastSeen)) < 1000, "saved to the user");
  });
});
