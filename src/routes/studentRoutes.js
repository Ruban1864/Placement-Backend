import { Router } from "express";
import { body, param } from "express-validator";
import {
  addStudent,
  deleteStudent,
  fetchLeetCodeAndSync,
  fetchLeetCodeByProfileLink,
  fetchLeetCodeForAllStudents,
  getComparisonData,
  getStudentDetail,
  getStreakCalendar,
  getStudents,
  updateStudent,
  uploadStudentsFromExcel,
} from "../controllers/studentController.js";
import { uploadExcelMiddleware } from "../middleware/upload.js";

const router = Router();

const usernameParamValidation = [
  param("username")
    .trim()
    .notEmpty()
    .withMessage("username is required")
    .isLength({ min: 1, max: 80 })
    .withMessage("username must be between 1 and 80 characters")
    .matches(/^[a-zA-Z0-9_-]+$/)
    .withMessage("username contains invalid characters"),
];

const profileLinkValidation = [
  body("leetcodeProfileUrl")
    .trim()
    .notEmpty()
    .withMessage("leetcodeProfileUrl is required")
    .isLength({ min: 5, max: 200 })
    .withMessage("leetcodeProfileUrl must be between 5 and 200 characters"),
];

router.post(
  "/students",
  [
    body("name")
      .trim()
      .notEmpty()
      .withMessage("name is required")
      .isLength({ min: 2, max: 80 })
      .withMessage("name must be between 2 and 80 characters"),
    ...profileLinkValidation,
  ],
  addStudent
);

router.post("/upload-excel", uploadExcelMiddleware.single("file"), uploadStudentsFromExcel);

router.get("/students", getStudents);
router.get("/students/:username", usernameParamValidation, getStudentDetail);
router.get("/streak/:username", usernameParamValidation, getStreakCalendar);
router.put(
  "/students/:username",
  [
    ...usernameParamValidation,
    body("name")
      .trim()
      .notEmpty()
      .withMessage("name is required")
      .isLength({ min: 2, max: 80 })
      .withMessage("name must be between 2 and 80 characters"),
    ...profileLinkValidation,
  ],
  updateStudent
);
router.delete("/students/:username", usernameParamValidation, deleteStudent);
router.post("/fetch-leetcode/:username", usernameParamValidation, fetchLeetCodeAndSync);
router.post("/fetch-leetcode", profileLinkValidation, fetchLeetCodeByProfileLink);
router.post("/fetch-leetcode-all", fetchLeetCodeForAllStudents);
router.get("/analytics/comparison", getComparisonData);

export default router;

