import cloudinary from "./cloudinary.js";
import PendingImageDeletion from "../models/pendingImageDeletion.model.js";

// ===== Image deletion retry: delete Cloudinary files, retrying the ones that fail =====
// deleteImage(publicId) tries once right away. If Cloudinary errors (down, timeout,
// rate limit…), the id is saved in PendingImageDeletion and retryPendingImageDeletions,
// run every RETRY_INTERVAL_MS by startImageCleanup (index.js), tries again with growing
// waits: 1 min, 3 min, 9 min, 27 min … capped at 24 h. After MAX_ATTEMPTS failures it
// gives up and keeps the record (gaveUp: true) so the file can be found and removed by hand.
// Used for deleted message photos and replaced profile pictures.
export const MAX_ATTEMPTS = 10;
export const RETRY_INTERVAL_MS = 60_000;
const BASE_DELAY_MS = 60_000;
const MAX_DELAY_MS = 24 * 60 * 60_000;
const CLAIM_MS = 5 * 60_000; // Image deletion retry: how long a server "holds" a record it's retrying

// Image deletion retry: wait before the next try, after `attempts` failures
export const retryDelayMs = (attempts) =>
  Math.min(BASE_DELAY_MS * 3 ** (attempts - 1), MAX_DELAY_MS);

// Image deletion retry: one delete call. Cloudinary *answers* "not found" for a file
// that's already gone (e.g. an earlier try did delete it), which counts as done; any
// other answer than "ok" counts as a failure, like a thrown error.
const destroyOnce = async (publicId) => {
  try {
    const response = await cloudinary.uploader.destroy(publicId);
    const result = response?.result;
    if (result === "ok" || result === "not found") return null;
    return `Cloudinary answered "${result ?? "nothing"}"`;
  } catch (error) {
    // the Cloudinary SDK rejects with { error: { message } }, not always an Error
    return error?.message || error?.error?.message || String(error);
  }
};

// Image deletion retry: delete now, or queue it for the retry job. Never throws, so
// callers can fire and forget (the user isn't kept waiting on Cloudinary).
export const deleteImage = async (publicId) => {
  if (!publicId) return;
  const error = await destroyOnce(publicId);
  if (!error) return;
  console.log(`Couldn't delete image ${publicId}, will retry:`, error);
  try {
    await PendingImageDeletion.updateOne(
      { publicId },
      {
        $set: {
          attempts: 1,
          nextAttemptAt: new Date(Date.now() + retryDelayMs(1)),
          lastError: error,
          gaveUp: false,
        },
      },
      { upsert: true }
    );
  } catch (dbError) {
    console.log(`Couldn't queue image ${publicId} for deletion:`, dbError.message);
  }
};

// Image deletion retry: try every due record once. Each record is first "claimed" (its
// nextAttemptAt is pushed CLAIM_MS ahead in one atomic update), so two servers or two
// overlapping runs never retry the same file at the same time. Returns counts for logs/tests.
export const retryPendingImageDeletions = async ({ now = new Date(), limit = 50 } = {}) => {
  const summary = { deleted: 0, failed: 0, gaveUp: 0 };
  const due = await PendingImageDeletion.find({ gaveUp: false, nextAttemptAt: { $lte: now } })
    .sort({ nextAttemptAt: 1 })
    .limit(limit)
    .lean();

  for (const record of due) {
    const claimed = await PendingImageDeletion.findOneAndUpdate(
      { _id: record._id, gaveUp: false, nextAttemptAt: { $lte: now } },
      { $set: { nextAttemptAt: new Date(now.getTime() + CLAIM_MS) } },
      { new: true }
    );
    if (!claimed) continue; // someone else is on it

    const error = await destroyOnce(record.publicId);
    if (!error) {
      await PendingImageDeletion.deleteOne({ _id: record._id });
      summary.deleted++;
      continue;
    }

    const attempts = claimed.attempts + 1;
    const gaveUp = attempts >= MAX_ATTEMPTS;
    await PendingImageDeletion.updateOne(
      { _id: record._id },
      {
        $set: {
          attempts,
          lastError: error,
          gaveUp,
          nextAttemptAt: new Date(now.getTime() + retryDelayMs(attempts)),
        },
      }
    );
    if (gaveUp) {
      summary.gaveUp++;
      console.log(
        `Gave up deleting image ${record.publicId} after ${attempts} tries:`,
        error
      );
    } else {
      summary.failed++;
    }
  }
  return summary;
};

// Image deletion retry: run the retry job every RETRY_INTERVAL_MS (index.js starts it).
// A run is skipped while the previous one is still going; unref() lets the process
// exit normally. Returns a stop function.
export const startImageCleanup = () => {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const { deleted, failed, gaveUp } = await retryPendingImageDeletions();
      if (deleted || failed || gaveUp) {
        console.log(`Image cleanup: ${deleted} deleted, ${failed} to retry, ${gaveUp} given up`);
      }
    } catch (error) {
      console.log("Image cleanup run failed:", error.message);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(run, RETRY_INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
};
