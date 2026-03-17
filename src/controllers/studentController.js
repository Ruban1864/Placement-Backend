import { validationResult } from "express-validator";
import Student from "../models/Student.js";
import SubmissionHistory from "../models/SubmissionHistory.js";
import { calculateConsistencyScore, calculateStreak, buildProgressSeries } from "../utils/analytics.js";
import { fetchLeetCodeStats, mapDifficultyStats, parseSubmissionCalendar } from "../utils/leetcode.js";
import { buildLeetCodeProfileUrl, extractLeetCodeUsername } from "../utils/profile.js";
import { parseStudentsFromExcelBuffer } from "../services/excelImportService.js";

const BULK_SYNC_BATCH_SIZE = Number(process.env.BULK_SYNC_BATCH_SIZE || 2);
const BULK_SYNC_RETRIES = Number(process.env.BULK_SYNC_RETRIES || 2);
const BULK_SYNC_RETRY_DELAY_MS = Number(process.env.BULK_SYNC_RETRY_DELAY_MS || 1200);

const validateRequest = (req) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const message = errors
      .array()
      .map((err) => `${err.path}: ${err.msg}`)
      .join(", ");

    const error = new Error(message);
    error.statusCode = 400;
    throw error;
  }
};

const syncStudentByUsername = async (username) => {
  const student = await Student.findOne({ leetcodeUsername: username });
  if (!student) {
    const err = new Error("Student not found. Please add the student first.");
    err.statusCode = 404;
    throw err;
  }

  const profile = await fetchLeetCodeStats(username);
  const difficultyStats = mapDifficultyStats(profile.submitStatsGlobal?.acSubmissionNum || []);
  const submissionCalendar = parseSubmissionCalendar(profile.userCalendar?.submissionCalendar);

  const streak = calculateStreak(submissionCalendar);

  student.totalSolved = difficultyStats.totalSolved;
  student.easySolved = difficultyStats.easySolved;
  student.mediumSolved = difficultyStats.mediumSolved;
  student.hardSolved = difficultyStats.hardSolved;
  student.streak = streak;
  student.lastUpdated = new Date();

  await student.save();

  await SubmissionHistory.deleteMany({ username, difficulty: "All" });

  if (submissionCalendar.length) {
    await SubmissionHistory.insertMany(
      submissionCalendar.map((entry) => ({
        username,
        date: entry.date,
        problemsSolved: entry.problemsSolved,
        difficulty: "All",
      }))
    );
  }

  return {
    student,
    calendarEntries: submissionCalendar.length,
  };
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const syncStudentWithRetry = async (student, retries = BULK_SYNC_RETRIES) => {
  let lastError = null;

  for (let attempt = 1; attempt <= retries + 1; attempt += 1) {
    try {
      const result = await syncStudentByUsername(student.leetcodeUsername);
      return {
        ok: true,
        username: student.leetcodeUsername,
        name: student.name,
        totalSolved: result.student.totalSolved,
        streak: result.student.streak,
        attempts: attempt,
      };
    } catch (error) {
      lastError = error;

      if (attempt <= retries) {
        await sleep(BULK_SYNC_RETRY_DELAY_MS * attempt);
      }
    }
  }

  return {
    ok: false,
    username: student.leetcodeUsername,
    name: student.name,
    reason: lastError?.message || "Failed to sync",
    attempts: retries + 1,
  };
};

const syncStudentsInBatches = async (students, batchSize = BULK_SYNC_BATCH_SIZE) => {
  const successes = [];
  const failures = [];

  for (let i = 0; i < students.length; i += batchSize) {
    const batch = students.slice(i, i + batchSize);

    const batchResults = await Promise.all(batch.map((student) => syncStudentWithRetry(student)));

    batchResults.forEach((result) => {
      if (result.ok) {
        successes.push(result);
      } else {
        failures.push(result);
      }
    });

    if (i + batchSize < students.length) {
      await sleep(400);
    }
  }

  return { successes, failures };
};

export const addStudent = async (req, res, next) => {
  try {
    validateRequest(req);
    const { name, leetcodeProfileUrl } = req.body;

    const extractedUsername = extractLeetCodeUsername(leetcodeProfileUrl);
    if (!extractedUsername) {
      res.status(400);
      throw new Error("Invalid LeetCode profile link");
    }

    const existing = await Student.findOne({ leetcodeUsername: extractedUsername });
    if (existing) {
      res.status(409);
      throw new Error("Student with this LeetCode profile already exists");
    }

    const student = await Student.create({
      name,
      leetcodeUsername: extractedUsername,
      leetcodeProfileUrl: buildLeetCodeProfileUrl(extractedUsername),
    });

    res.status(201).json(student);
  } catch (error) {
    if (error.statusCode) {
      res.status(error.statusCode);
    }
    next(error);
  }
};

export const uploadStudentsFromExcel = async (req, res, next) => {
  try {
    if (!req.file) {
      res.status(400);
      throw new Error("Excel file is required");
    }

    const { processedRows, parsedRows, invalidRows } = parseStudentsFromExcelBuffer(req.file.buffer);

    const uniqueRows = [];
    const usernamesInFile = new Set();
    const duplicateEntries = [];

    parsedRows.forEach((row) => {
      if (usernamesInFile.has(row.leetcodeUsername)) {
        duplicateEntries.push({
          rowNumber: row.rowNumber,
          username: row.leetcodeUsername,
          reason: "Duplicate username in file",
        });
        return;
      }

      usernamesInFile.add(row.leetcodeUsername);
      uniqueRows.push(row);
    });

    const usernames = uniqueRows.map((row) => row.leetcodeUsername);

    let existingStudents = [];
    if (usernames.length) {
      existingStudents = await Student.find({ leetcodeUsername: { $in: usernames } }).select(
        "leetcodeUsername"
      );
    }

    const existingUsernameSet = new Set(existingStudents.map((student) => student.leetcodeUsername));

    const rowsToInsert = [];
    const rowsToUpdate = [];

    uniqueRows.forEach((row) => {
      if (existingUsernameSet.has(row.leetcodeUsername)) {
        rowsToUpdate.push(row);
        return;
      }

      rowsToInsert.push(row);
    });

    let insertedCount = 0;
    if (rowsToInsert.length) {
      try {
        const inserted = await Student.insertMany(
          rowsToInsert.map((row) => ({
            name: row.name,
            leetcodeUsername: row.leetcodeUsername,
            leetcodeProfileUrl: buildLeetCodeProfileUrl(row.leetcodeUsername),
          })),
          { ordered: false }
        );
        insertedCount = inserted.length;
      } catch (bulkError) {
        insertedCount = bulkError.insertedDocs?.length || 0;
      }
    }

    let updatedCount = 0;
    if (rowsToUpdate.length) {
      const bulkUpdates = rowsToUpdate.map((row) => ({
        updateOne: {
          filter: { leetcodeUsername: row.leetcodeUsername },
          update: {
            $set: {
              name: row.name,
              leetcodeProfileUrl: buildLeetCodeProfileUrl(row.leetcodeUsername),
            },
          },
        },
      }));

      const updateResult = await Student.bulkWrite(bulkUpdates, { ordered: false });
      updatedCount = updateResult.modifiedCount || 0;
    }

    res.status(200).json({
      message: "Excel processed successfully",
      summary: {
        totalRecordsProcessed: processedRows,
        successfulInserts: insertedCount,
        updatedRecords: updatedCount,
        duplicatesSkipped: duplicateEntries.length,
        invalidRows: invalidRows.length,
      },
      duplicates: duplicateEntries,
      failedEntries: invalidRows,
    });
  } catch (error) {
    if (error.message?.includes("Invalid file format") || error.message?.includes("Unable to parse")) {
      res.status(400);
    }
    next(error);
  }
};

export const getStudents = async (req, res, next) => {
  try {
    const students = await Student.find().sort({ totalSolved: -1, name: 1 });
    const leaderboard = students.map((student, index) => ({
      rank: index + 1,
      ...student.toObject(),
    }));

    res.json({
      count: leaderboard.length,
      students: leaderboard,
    });
  } catch (error) {
    next(error);
  }
};

export const getStudentDetail = async (req, res, next) => {
  try {
    validateRequest(req);
    const username = req.params.username.toLowerCase();

    const student = await Student.findOne({ leetcodeUsername: username });
    if (!student) {
      res.status(404);
      throw new Error("Student not found");
    }

    const history = await SubmissionHistory.find({ username, difficulty: "All" }).sort({ date: 1 });
    const consistencyScore = calculateConsistencyScore(history);

    const dailyActivity = history.map((entry) => ({
      date: entry.date,
      problemsSolved: entry.problemsSolved,
    }));

    const progressSeries = buildProgressSeries(history);

    res.json({
      student,
      analytics: {
        consistencyScore,
        dailyActivity,
        progressSeries,
        difficultyDistribution: [
          { difficulty: "Easy", value: student.easySolved },
          { difficulty: "Medium", value: student.mediumSolved },
          { difficulty: "Hard", value: student.hardSolved },
        ],
      },
    });
  } catch (error) {
    if (error.statusCode) {
      res.status(error.statusCode);
    }
    next(error);
  }
};

export const updateStudent = async (req, res, next) => {
  try {
    validateRequest(req);
    const username = req.params.username.toLowerCase();
    const { name, leetcodeProfileUrl } = req.body;

    const student = await Student.findOne({ leetcodeUsername: username });
    if (!student) {
      res.status(404);
      throw new Error("Student not found");
    }

    const extractedUsername = extractLeetCodeUsername(leetcodeProfileUrl);
    if (!extractedUsername) {
      res.status(400);
      throw new Error("Invalid LeetCode profile link");
    }

    if (extractedUsername !== username) {
      const exists = await Student.findOne({ leetcodeUsername: extractedUsername });
      if (exists) {
        res.status(409);
        throw new Error("Another student already uses this LeetCode profile");
      }

      await SubmissionHistory.updateMany(
        { username, difficulty: "All" },
        { $set: { username: extractedUsername } }
      );
    }

    student.name = name;
    student.leetcodeUsername = extractedUsername;
    student.leetcodeProfileUrl = buildLeetCodeProfileUrl(extractedUsername);

    await student.save();

    res.json({
      message: "Student updated successfully",
      student,
    });
  } catch (error) {
    if (error.statusCode) {
      res.status(error.statusCode);
    }
    next(error);
  }
};

export const deleteStudent = async (req, res, next) => {
  try {
    validateRequest(req);
    const username = req.params.username.toLowerCase();

    const student = await Student.findOne({ leetcodeUsername: username });
    if (!student) {
      res.status(404);
      throw new Error("Student not found");
    }

    await SubmissionHistory.deleteMany({ username });
    await Student.deleteOne({ _id: student._id });

    res.json({ message: "Student deleted successfully" });
  } catch (error) {
    if (error.statusCode) {
      res.status(error.statusCode);
    }
    next(error);
  }
};

export const fetchLeetCodeAndSync = async (req, res, next) => {
  try {
    validateRequest(req);
    const username = req.params.username.toLowerCase();

    const result = await syncStudentByUsername(username);

    res.json({
      message: "LeetCode data synced successfully",
      student: result.student,
      calendarEntries: result.calendarEntries,
    });
  } catch (error) {
    if (error.statusCode) {
      res.status(error.statusCode);
    } else if (error.message?.includes("not found") || error.message?.includes("private")) {
      res.status(404);
    } else {
      res.status(502);
    }
    next(error);
  }
};

export const fetchLeetCodeByProfileLink = async (req, res, next) => {
  try {
    validateRequest(req);
    const { leetcodeProfileUrl } = req.body;

    const username = extractLeetCodeUsername(leetcodeProfileUrl);
    if (!username) {
      res.status(400);
      throw new Error("Invalid LeetCode profile link");
    }

    const result = await syncStudentByUsername(username);

    res.json({
      message: "LeetCode data synced successfully",
      student: result.student,
      calendarEntries: result.calendarEntries,
    });
  } catch (error) {
    if (error.statusCode) {
      res.status(error.statusCode);
    } else if (error.message?.includes("not found") || error.message?.includes("private")) {
      res.status(404);
    } else {
      res.status(502);
    }
    next(error);
  }
};

export const fetchLeetCodeForAllStudents = async (req, res, next) => {
  try {
    const students = await Student.find().select("name leetcodeUsername").sort({ name: 1 });

    if (!students.length) {
      return res.json({
        message: "No students available to sync",
        summary: {
          totalStudents: 0,
          successfulSyncs: 0,
          failedSyncs: 0,
        },
        successes: [],
        failures: [],
      });
    }

    const { successes, failures } = await syncStudentsInBatches(students, BULK_SYNC_BATCH_SIZE);

    res.json({
      message: "Bulk sync completed",
      summary: {
        totalStudents: students.length,
        successfulSyncs: successes.length,
        failedSyncs: failures.length,
      },
      successes,
      failures,
    });
  } catch (error) {
    next(error);
  }
};

export const getStreakCalendar = async (req, res, next) => {
  try {
    validateRequest(req);
    const username = req.params.username.toLowerCase();

    const endDate = new Date();
    endDate.setHours(0, 0, 0, 0);

    const startDate = new Date(endDate);
    startDate.setDate(startDate.getDate() - 364);

    const history = await SubmissionHistory.find({
      username,
      difficulty: "All",
      date: {
        $gte: startDate,
        $lte: endDate,
      },
    })
      .select("date problemsSolved")
      .sort({ date: 1 });

    const countByDate = new Map();

    history.forEach((entry) => {
      const key = new Date(entry.date).toISOString().slice(0, 10);
      countByDate.set(key, Number(entry.problemsSolved) || 0);
    });

    const response = [];
    const cursor = new Date(startDate);

    while (cursor <= endDate) {
      const key = cursor.toISOString().slice(0, 10);
      response.push({
        date: key,
        count: countByDate.get(key) || 0,
      });
      cursor.setDate(cursor.getDate() + 1);
    }

    res.json(response);
  } catch (error) {
    if (error.statusCode) {
      res.status(error.statusCode);
    }
    next(error);
  }
};
export const getComparisonData = async (req, res, next) => {
  try {
    const students = await Student.find().sort({ totalSolved: -1 });

    const comparison = students.map((student) => ({
      name: student.name,
      username: student.leetcodeUsername,
      totalSolved: student.totalSolved,
      easySolved: student.easySolved,
      mediumSolved: student.mediumSolved,
      hardSolved: student.hardSolved,
      streak: student.streak,
    }));

    res.json({ comparison });
  } catch (error) {
    next(error);
  }
};





