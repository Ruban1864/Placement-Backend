import mongoose from "mongoose";

const submissionHistorySchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      index: true,
    },
    date: {
      type: Date,
      required: true,
      index: true,
    },
    problemsSolved: {
      type: Number,
      required: true,
      min: 0,
    },
    difficulty: {
      type: String,
      required: true,
      enum: ["Easy", "Medium", "Hard", "All"],
      default: "All",
    },
  },
  {
    timestamps: true,
  }
);

submissionHistorySchema.index({ username: 1, date: 1, difficulty: 1 }, { unique: true });

const SubmissionHistory = mongoose.model("SubmissionHistory", submissionHistorySchema);

export default SubmissionHistory;
