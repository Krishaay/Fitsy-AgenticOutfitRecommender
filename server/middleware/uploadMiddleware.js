import multer from "multer";

const storage = multer.memoryStorage();

const MAX_IMAGE_MB = 10;

const upload = multer({
  storage,
  limits: { fileSize: MAX_IMAGE_MB * 1024 * 1024 },
});

/** Accepts one image in `field`, answering upload errors as JSON. */
export const uploadImage = (field) => {
  const parse = upload.single(field);
  return (req, res, next) =>
    parse(req, res, (err) => {
      if (!err) return next();
      if (err.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({ message: `Image must be ${MAX_IMAGE_MB} MB or smaller.` });
      }
      return res.status(400).json({ message: "Upload failed. Please try another image." });
    });
};