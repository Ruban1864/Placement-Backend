import multer from "multer";
import path from "path";

const ALLOWED_EXTENSIONS = new Set([".xlsx", ".xls"]);

const storage = multer.memoryStorage();

const fileFilter = (req, file, cb) => {
  const extension = path.extname(file.originalname || "").toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(extension)) {
    const error = new Error("Invalid file format. Please upload .xlsx or .xls file");
    error.statusCode = 400;
    return cb(error);
  }

  cb(null, true);
};

export const uploadExcelMiddleware = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024,
  },
});
