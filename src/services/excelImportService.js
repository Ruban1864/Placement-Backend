import xlsx from "xlsx";
import { extractLeetCodeUsername } from "../utils/profile.js";

const normalize = (value) => (typeof value === "string" ? value.trim() : "");

const normalizeHeader = (value) =>
  normalize(String(value || ""))
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

const NAME_ALIASES = ["name", "studentname", "fullname"];
const PROFILE_LINK_ALIASES = [
  "leetcodeprofilelink",
  "leetcodeprofileurl",
  "profilelink",
  "profileurl",
  "leetcodeurl",
  "leetcodeprofile",
  "leetcodeidlink",
  "leetcodeidurl",
  "leetcodelink",
];
const USERNAME_ALIASES = ["leetcodeusername", "username", "leetcodeid", "lcusername"];

const findColumnIndex = (headers, aliases) => {
  for (let i = 0; i < headers.length; i += 1) {
    const normalized = normalizeHeader(headers[i]);
    if (!normalized) continue;

    if (aliases.includes(normalized)) {
      return i;
    }

    if (aliases.some((alias) => normalized.includes(alias))) {
      return i;
    }
  }

  return -1;
};

const detectHeaderRowIndex = (rows) => {
  const maxScan = Math.min(rows.length, 12);

  for (let r = 0; r < maxScan; r += 1) {
    const headers = rows[r] || [];
    const nameIdx = findColumnIndex(headers, NAME_ALIASES);
    const profileIdx = findColumnIndex(headers, PROFILE_LINK_ALIASES);
    const usernameIdx = findColumnIndex(headers, USERNAME_ALIASES);

    if (nameIdx !== -1 && (profileIdx !== -1 || usernameIdx !== -1)) {
      return r;
    }
  }

  return -1;
};

const getCellData = (sheet, rowIndex, colIndex) => {
  if (colIndex < 0) {
    return { value: "", link: "" };
  }

  const address = xlsx.utils.encode_cell({ r: rowIndex, c: colIndex });
  const cell = sheet[address];

  const link = normalize(cell?.l?.Target || cell?.l?.target || "");
  const value = normalize(
    cell?.w ?? (cell?.v !== undefined && cell?.v !== null ? String(cell.v) : "")
  );

  return { value, link };
};

const getUsernameFromRowLinks = (sheet, rowIndex, maxCols) => {
  for (let c = 0; c < maxCols; c += 1) {
    const { link } = getCellData(sheet, rowIndex, c);
    if (!link) continue;

    if (!link.toLowerCase().includes("leetcode.com")) {
      continue;
    }

    const username = extractLeetCodeUsername(link);
    if (username) return username;
  }

  return null;
};

export const parseStudentsFromExcelBuffer = (buffer) => {
  let workbook;
  try {
    workbook = xlsx.read(buffer, { type: "buffer" });
  } catch {
    const error = new Error("Unable to parse Excel file");
    error.statusCode = 400;
    throw error;
  }

  const firstSheetName = workbook.SheetNames?.[0];
  if (!firstSheetName) {
    const error = new Error("Excel file does not contain any sheet");
    error.statusCode = 400;
    throw error;
  }

  const sheet = workbook.Sheets[firstSheetName];
  const rows = xlsx.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: false });

  const headerRowIndex = detectHeaderRowIndex(rows);
  if (headerRowIndex === -1) {
    const error = new Error(
      "Header row not found. Include columns like Student Name and LeetCode Link/Profile Link"
    );
    error.statusCode = 400;
    throw error;
  }

  const headerRow = rows[headerRowIndex] || [];
  const nameCol = findColumnIndex(headerRow, NAME_ALIASES);
  const profileCol = findColumnIndex(headerRow, PROFILE_LINK_ALIASES);
  const usernameCol = findColumnIndex(headerRow, USERNAME_ALIASES);

  const parsedRows = [];
  const invalidRows = [];

  for (let r = headerRowIndex + 1; r < rows.length; r += 1) {
    const row = rows[r] || [];
    const rowNumber = r + 1;

    const name = normalize(String(row[nameCol] ?? ""));

    const profileCell = getCellData(sheet, r, profileCol);
    const usernameCell = getCellData(sheet, r, usernameCol);

    const profileSource = profileCell.link || profileCell.value;
    const usernameSource = usernameCell.value;

    if (!name && !profileSource && !usernameSource) {
      continue;
    }

    if (!name) {
      invalidRows.push({ rowNumber, reason: "Name is required" });
      continue;
    }

    if (name.length < 2 || name.length > 80) {
      invalidRows.push({ rowNumber, reason: "Name must be between 2 and 80 characters" });
      continue;
    }

    let username = null;

    if (profileSource) {
      username = extractLeetCodeUsername(profileSource);
    }

    if (!username && usernameSource) {
      username = extractLeetCodeUsername(usernameSource);
    }

    if (!username) {
      username = getUsernameFromRowLinks(sheet, r, Math.max(headerRow.length, 8));
    }

    if (!username) {
      invalidRows.push({ rowNumber, reason: "LeetCode Profile Link/Username is invalid or missing" });
      continue;
    }

    parsedRows.push({
      rowNumber,
      name,
      leetcodeUsername: username,
    });
  }

  return {
    processedRows: parsedRows.length + invalidRows.length,
    parsedRows,
    invalidRows,
  };
};
