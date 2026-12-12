// ===== Automated tests: Image deletion retry (lib/imageCleanup.js) =====
import { test, before, after, beforeEach, describe } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { setup, teardown, resetDb, createUser, sleep } from "./helpers.js";

let app, Message, User, cloudinary, Pending, cleanup;
before(async () => {
  ({ app, Message, User, cloudinary } = await setup());
  // imported after setup() so the test env vars are in place
  Pending = (await import("../src/models/pendingImageDeletion.model.js")).default;
  cleanup = await import("../src/lib/imageCleanup.js");
});
after(teardown);
beforeEach(resetDb);

const PHOTO_URL = "https://res.cloudinary.com/demo/image/upload/v1712345678/abc123.jpg";
const send = (from, to, body) =>
  request(app).post(`/api/messages/send/${to.id}`).set("Cookie", from.cookie).send(body);
const del = (me, id) =>
  request(app).delete(`/api/messages/${id}`).set("Cookie", me.cookie);

// the request doesn't wait for Cloudinary, so wait for the queued record to appear
async function waitForPending(publicId) {
  for (let i = 0; i < 50; i++) {
    const record = await Pending.findOne({ publicId }).lean();
    if (record) return record;
    await sleep(20);
  }
  assert.fail(`no pending deletion for ${publicId}`);
}

// Cloudinary stub: answers from `answers` in turn (an Error is thrown), records the ids
function stubDestroy(t, ...answers) {
  const calls = [];
  t.mock.method(cloudinary.uploader, "destroy", async (id) => {
    calls.push(id);
    const answer = answers.length > 1 ? answers.shift() : answers[0];
    if (answer instanceof Error) throw answer;
    return answer;
  });
  return calls;
}

async function sendPhoto(t, from, to) {
  t.mock.method(cloudinary.uploader, "upload", async () => ({ secure_url: PHOTO_URL }));
  return (await send(from, to, { image: "data:image/jpeg;base64,AA==" })).body;
}

describe("Image deletion retry", () => {
  test("a failed photo delete is queued for a retry; the message is still deleted", async (t) => {
    const alice = await createUser();
    const bob = await createUser();
    const photo = await sendPhoto(t, alice, bob);
    stubDestroy(t, new Error("Cloudinary is down"));

    const before = Date.now();
    assert.equal((await del(alice, photo._id)).status, 200);
    assert.equal((await Message.findById(photo._id)).deleted, true);

    const record = await waitForPending("abc123");
    assert.equal(record.attempts, 1);
    assert.equal(record.lastError, "Cloudinary is down");
    assert.equal(record.gaveUp, false);
    // first retry about a minute later
    const wait = new Date(record.nextAttemptAt) - before;
    assert.ok(wait >= 59_000 && wait <= 61_000 + 1000, `retry in ${wait}ms`);
  });

  test("a successful delete queues nothing", async (t) => {
    const alice = await createUser();
    const bob = await createUser();
    const photo = await sendPhoto(t, alice, bob);
    const calls = stubDestroy(t, { result: "ok" });
    await del(alice, photo._id);
    await sleep(50);
    assert.deepEqual(calls, ["abc123"]);
    assert.equal(await Pending.countDocuments(), 0);
  });

  test("an answer other than ok / not found counts as a failure", async (t) => {
    stubDestroy(t, { result: "error" });
    await cleanup.deleteImage("weird1");
    const record = await Pending.findOne({ publicId: "weird1" }).lean();
    assert.match(record.lastError, /answered "error"/);
  });

  test("the retry job deletes due files and removes them from the queue", async (t) => {
    stubDestroy(t, new Error("down"));
    await cleanup.deleteImage("due1");
    await cleanup.deleteImage("gone1");
    const calls = stubDestroy(t, { result: "ok" }, { result: "not found" });

    // not due yet: nothing happens
    const early = await cleanup.retryPendingImageDeletions();
    assert.deepEqual(early, { deleted: 0, failed: 0, gaveUp: 0 });
    assert.deepEqual(calls, []);

    // a minute later both are retried; "not found" (already gone) also counts as done
    const later = new Date(Date.now() + 61_000);
    const summary = await cleanup.retryPendingImageDeletions({ now: later });
    assert.deepEqual(summary, { deleted: 2, failed: 0, gaveUp: 0 });
    assert.deepEqual(calls.sort(), ["due1", "gone1"]);
    assert.equal(await Pending.countDocuments(), 0);
  });

  test("keeps failing -> waits grow, then it gives up after MAX_ATTEMPTS", async (t) => {
    stubDestroy(t, new Error("down"));
    await cleanup.deleteImage("stubborn");
    let now = Date.now();
    const waits = [];
    for (let attempt = 2; attempt <= cleanup.MAX_ATTEMPTS; attempt++) {
      now = new Date((await Pending.findOne({ publicId: "stubborn" })).nextAttemptAt).getTime();
      const summary = await cleanup.retryPendingImageDeletions({ now: new Date(now) });
      const record = await Pending.findOne({ publicId: "stubborn" }).lean();
      assert.equal(record.attempts, attempt);
      waits.push(new Date(record.nextAttemptAt) - now);
      if (attempt < cleanup.MAX_ATTEMPTS) assert.equal(summary.failed, 1);
      else assert.equal(summary.gaveUp, 1);
    }
    assert.deepEqual(waits.slice(0, 3), [3 * 60_000, 9 * 60_000, 27 * 60_000]);
    assert.ok(waits.every((w) => w <= 24 * 60 * 60_000), "capped at 24 h");

    const record = await Pending.findOne({ publicId: "stubborn" }).lean();
    assert.equal(record.gaveUp, true, "kept for a manual look");
    const calls = stubDestroy(t, { result: "ok" });
    await cleanup.retryPendingImageDeletions({ now: new Date(now + 10 * 24 * 3600_000) });
    assert.deepEqual(calls, [], "not retried after giving up");
  });

  test("a record being retried by one run is skipped by another (claimed)", async (t) => {
    stubDestroy(t, new Error("down"));
    await cleanup.deleteImage("busy1");
    let release;
    const calls = [];
    t.mock.method(cloudinary.uploader, "destroy", async (id) => {
      calls.push(id);
      await new Promise((r) => (release = r)); // hold the first run inside Cloudinary
      return { result: "ok" };
    });
    const later = new Date(Date.now() + 61_000);
    const first = cleanup.retryPendingImageDeletions({ now: later });
    await sleep(50);
    const second = await cleanup.retryPendingImageDeletions({ now: later });
    assert.deepEqual(second, { deleted: 0, failed: 0, gaveUp: 0 });
    release();
    assert.deepEqual(await first, { deleted: 1, failed: 0, gaveUp: 0 });
    assert.deepEqual(calls, ["busy1"], "deleted once");
  });

  test("a replaced profile picture whose delete fails is queued too", async (t) => {
    const alice = await createUser();
    await User.updateOne({ _id: alice.id }, { profilePicId: "chatty/profile-pics/old" });
    t.mock.method(cloudinary.uploader, "upload", async () => ({
      secure_url: "https://res.cloudinary.com/demo/image/upload/v1/chatty/profile-pics/new.jpg",
      public_id: "chatty/profile-pics/new",
    }));
    stubDestroy(t, new Error("timeout"));
    const res = await request(app)
      .put("/api/auth/update-profile")
      .set("Cookie", alice.cookie)
      .send({ profilePic: "data:image/jpeg;base64,AA==" });
    assert.equal(res.status, 200);
    const record = await waitForPending("chatty/profile-pics/old");
    assert.equal(record.lastError, "timeout");
  });

  test("Cloudinary's { error: { message } } rejections are recorded readably", async (t) => {
    t.mock.method(cloudinary.uploader, "destroy", async () => {
      throw { error: { message: "Rate Limited", http_code: 420 } };
    });
    await cleanup.deleteImage("limited1");
    const record = await Pending.findOne({ publicId: "limited1" }).lean();
    assert.equal(record.lastError, "Rate Limited");
  });
});
