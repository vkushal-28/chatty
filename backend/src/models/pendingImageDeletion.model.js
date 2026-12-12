import mongoose from "mongoose";

// ===== Image deletion retry: a Cloudinary file whose deletion failed and is retried =====
// Saved by lib/imageCleanup.js#deleteImage when Cloudinary errors; the retry job
// (retryPendingImageDeletions) picks up the ones whose nextAttemptAt has passed. Kept in
// the database (not in memory) so pending deletions survive a server restart.
const pendingImageDeletionSchema = new mongoose.Schema(
  {
    publicId: { type: String, required: true, unique: true }, // Cloudinary public_id
    attempts: { type: Number, default: 0 }, // failed attempts so far
    nextAttemptAt: { type: Date, required: true },
    lastError: { type: String, default: "" },
    gaveUp: { type: Boolean, default: false }, // stopped after MAX_ATTEMPTS; left for a manual look
  },
  { timestamps: true }
);

// Image deletion retry: the job's query (due, not given up)
pendingImageDeletionSchema.index({ gaveUp: 1, nextAttemptAt: 1 });

const PendingImageDeletion = mongoose.model(
  "PendingImageDeletion",
  pendingImageDeletionSchema
);
export default PendingImageDeletion;
