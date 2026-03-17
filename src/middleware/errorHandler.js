export const notFound = (req, res, next) => {
  const error = new Error(`Not found: ${req.originalUrl}`);
  res.status(404);
  next(error);
};

export const errorHandler = (err, req, res, next) => {
  if (err.name === "MulterError") {
    const statusCode = err.code === "LIMIT_FILE_SIZE" ? 400 : 500;
    return res.status(statusCode).json({
      message:
        err.code === "LIMIT_FILE_SIZE"
          ? "File is too large. Max allowed size is 5MB"
          : err.message,
    });
  }

  if (err.statusCode) {
    return res.status(err.statusCode).json({
      message: err.message || "Request failed",
      stack: process.env.NODE_ENV === "production" ? undefined : err.stack,
    });
  }

  const statusCode = res.statusCode && res.statusCode !== 200 ? res.statusCode : 500;

  res.status(statusCode).json({
    message: err.message || "Internal server error",
    stack: process.env.NODE_ENV === "production" ? undefined : err.stack,
  });
};
