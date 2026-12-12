// ===== Automated tests: Chat search (GET /api/messages/search/:id?q=) =====
import { test, before, after, beforeEach, describe } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { setup, teardown, resetDb, createUser } from "./helpers.js";
import { SEARCH_MAX_QUERY_LENGTH } from "../src/lib/messageRules.js";
import { SEARCH_MAX_QUERY_LENGTH as FRONTEND_MAX } from "../../frontend/src/constants/index.js";

let app, Message;
before(async () => ({ app, Message } = await setup()));
after(teardown);
beforeEach(resetDb);

const search = (me, other, q) =>
  request(app)
    .get(`/api/messages/search/${other.id}`)
    .query(q === undefined ? {} : { q })
    .set("Cookie", me.cookie);

// Insert messages with increasing timestamps (oldest first)
async function seed(docs, start = Date.now() - 3_600_000) {
  return Message.insertMany(
    docs.map((d, i) => ({ ...d, createdAt: new Date(start + i * 1000) })),
  );
}

describe("Chat search", () => {
  test("finds case-insensitive matches in this chat only, newest first", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const carol = await createUser();
    const [older, , newer] = await seed([
      { senderId: alice.id, receiverId: bob.id, text: "Good night!" },
      { senderId: bob.id, receiverId: alice.id, text: "see you" },
      { senderId: bob.id, receiverId: alice.id, text: "GOOD morning, good luck" },
      { senderId: alice.id, receiverId: carol.id, text: "good one" }, // another chat
    ]);

    const res = await search(alice, bob, "good");
    assert.equal(res.status, 200);
    assert.deepEqual(
      res.body.results.map((r) => r._id),
      [newer.id, older.id],
    );
    assert.ok(res.body.results[0].createdAt);
    assert.equal(res.body.results[0].text, undefined, "only ids and dates are sent");
    assert.equal(res.body.limited, false);

    // the other participant sees the same results
    const fromBob = await search(bob, alice, "  GOOD ");
    assert.equal(fromBob.body.results.length, 2);
  });

  test("matches the text literally, not as a pattern", async () => {
    const alice = await createUser();
    const bob = await createUser();
    await seed([
      { senderId: alice.id, receiverId: bob.id, text: "price is $5.00 (approx)" },
      { senderId: alice.id, receiverId: bob.id, text: "price is $5X00" },
    ]);
    const res = await search(alice, bob, "$5.00 (");
    assert.equal(res.body.results.length, 1);
    const star = await search(alice, bob, ".*");
    assert.equal(star.body.results.length, 0);
  });

  test("skips deleted messages", async () => {
    const alice = await createUser();
    const bob = await createUser();
    await seed([
      { senderId: alice.id, receiverId: bob.id, text: "secret plan" },
      { senderId: alice.id, receiverId: bob.id, text: "secret too", deleted: true },
    ]);
    const res = await search(alice, bob, "secret");
    assert.equal(res.body.results.length, 1);
  });

  test("rejects bad requests", async () => {
    const alice = await createUser();
    const bob = await createUser();
    assert.equal((await search(alice, bob)).status, 400); // no q
    assert.equal((await search(alice, bob, "   ")).status, 400); // blank
    assert.equal(
      (await search(alice, bob, "x".repeat(SEARCH_MAX_QUERY_LENGTH + 1))).status,
      400,
    );
    assert.equal((await search(alice, { id: "not-an-id" }, "hi")).status, 400);
    const anon = await request(app).get(`/api/messages/search/${bob.id}?q=hi`);
    assert.equal(anon.status, 401);
  });

  test("the search box allows as many characters as the server", () => {
    assert.equal(FRONTEND_MAX, SEARCH_MAX_QUERY_LENGTH);
  });
});
