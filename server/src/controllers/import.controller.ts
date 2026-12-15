import { Request, Response, NextFunction } from "express";
import multer from "multer";
import {
  previewFile,
  confirmImport,
  listImports,
  type ImportRecordPreview,
} from "../services/credentialImport.service";
import { ApiError } from "../middleware/error";
import { authenticate, requireAuth, authorize } from "../middleware/auth";

const storage = multer.memoryStorage();
export const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = file.originalname.toLowerCase();
    if (ext.endsWith(".xlsx") || ext.endsWith(".xls") || ext.endsWith(".csv")) {
      cb(null, true);
    } else {
      cb(new ApiError("Only .xlsx, .xls and .csv files are allowed", 400));
    }
  },
});

export async function previewImport(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.file) {
      return next(new ApiError("No file uploaded", 400));
    }
    const preview = await previewFile(req.file.buffer, req.file.originalname, req.file.mimetype);
    res.json({ success: true, data: preview });
  } catch (err) {
    next(err);
  }
}

export async function confirmImportController(req: Request, res: Response, next: NextFunction) {
  try {
    const { records } = req.body as { records: ImportRecordPreview[] };
    if (!Array.isArray(records) || records.length === 0) {
      return next(new ApiError("No records to import", 400));
    }
    const authReq = req as any;
    const importedBy = authReq.user?.id;
    const result = await confirmImport(req.body.fileName || "upload.xlsx", importedBy, records);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function listImportHistory(req: Request, res: Response, next: NextFunction) {
  try {
    const history = await listImports();
    res.json({ success: true, data: history });
  } catch (err) {
    next(err);
  }
}

export const importRoutes = [
  { method: "post", path: "/preview", handler: [upload.single("file"), previewImport] },
  { method: "post", path: "/confirm", handler: [confirmImportController] },
  { method: "get", path: "/history", handler: [authenticate, requireAuth, authorize("ADMIN", "SUPER_ADMIN"), listImportHistory] },
];
