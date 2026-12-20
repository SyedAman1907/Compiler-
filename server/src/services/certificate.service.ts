import { prisma } from "../lib/prisma";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { ApiError } from "../middleware/error";
import { CertificateType } from "@prisma/client";

export async function generateCertificate(userId: string, contestId: string | null, type: CertificateType, actorId: string) {
  // Prevent duplicate certificates
  const existing = await prisma.certificate.findFirst({
    where: { userId, contestId: contestId || undefined, type },
  });
  if (existing) {
    throw new ApiError("Certificate already exists for this user and achievement", 409);
  }

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new ApiError("User not found", 404);

  let contestName = "";
  if (contestId) {
    const contest = await prisma.contest.findUnique({ where: { id: contestId } });
    contestName = contest?.title || "Unknown Contest";
  }

  const certificateId = `RGMCSE-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).toUpperCase().slice(0, 5)}`;
  const qrPayload = `https://rgmcse.edu/verify/${certificateId}`;

  // Generate PDF
  const doc = new PDFDocument();
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));

  doc.fontSize(26).fillColor("#1f2937").text("RGMCSE Compiler", { align: "center" });
  doc.fontSize(14).fillColor("#6b7280").text("Rajeev Gandhi Memorial College of Engineering & Technology", { align: "center" });
  doc.moveDown();
  doc.fontSize(20).text("Certificate of " + type.charAt(0).toUpperCase() + type.slice(1).toLowerCase(), { align: "center" });
  doc.moveDown();
  doc.fontSize(16).text(`This is awarded to`, { align: "center" });
  doc.fontSize(24).fillColor("#2563eb").text(user.fullName, { align: "center" });
  doc.moveDown();
  doc.fontSize(14).fillColor("#1f2937").text(`For: ${contestName || "Achievement"}`, { align: "center" });
  doc.text(`Certificate ID: ${certificateId}`, { align: "center" });
  doc.text(`Date: ${new Date().toLocaleDateString()}`, { align: "center" });
  doc.moveDown();
  doc.fontSize(10).fillColor("#6b7280").text("Verify this certificate at: " + qrPayload, { align: "center" });

  doc.end();

  const buffer = await new Promise<Buffer>((resolve) => {
    const bufs: Buffer[] = [];
    doc.on("data", (b: Buffer) => bufs.push(b));
    doc.on("end", () => resolve(Buffer.concat(bufs)));
  });

  const qrCodeData = await QRCode.toDataURL(qrPayload);

  const certificate = await prisma.certificate.create({
    data: {
      userId,
      contestId: contestId || null,
      type,
      certificateId,
      qrCodeData,
      pdfUrl: "", // In production, upload to storage and store URL
      issuedAt: new Date(),
    },
  });

  await prisma.auditLog.create({
    data: {
      actorId,
      action: "GENERATE_CERTIFICATE",
      resource: "Certificate",
      resourceId: certificate.id,
      details: { userId, type, certificateId },
    },
  });

  return { certificate, pdfBuffer: buffer, qrCodeData };
}

export async function getCertificate(certificateId: string) {
  return prisma.certificate.findUnique({
    where: { certificateId },
    include: {
      user: { select: { id: true, fullName: true, registrationNumber: true } },
      contest: { select: { id: true, title: true } },
    },
  });
}

export async function listMyCertificates(userId: string) {
  return prisma.certificate.findMany({
    where: { userId },
    orderBy: { issuedAt: "desc" },
    include: { contest: { select: { id: true, title: true } } },
  });
}

export async function listCertificates(filter: { userId?: string; type?: string; page?: number; limit?: number }) {
  const page = filter.page || 1;
  const limit = Math.min(filter.limit || 20, 100);
  const skip = (page - 1) * limit;

  const where: any = {};
  if (filter.userId) where.userId = filter.userId;
  if (filter.type) where.type = filter.type;

  const [certs, total] = await Promise.all([
    prisma.certificate.findMany({
      where,
      skip,
      take: limit,
      orderBy: { issuedAt: "desc" },
      include: { user: { select: { id: true, fullName: true, registrationNumber: true } }, contest: { select: { id: true, title: true } } },
    }),
    prisma.certificate.count({ where }),
  ]);

  return { certificates: certs, total, page, limit, totalPages: Math.ceil(total / limit) };
}
