import { useRef } from "react";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Download, Printer, ShieldAlert } from "lucide-react";
import { api } from "@/services/api";
import { Button } from "@/components/ui/button";

export function VerifyCertificatePage() {
  const { verificationId } = useParams<{ verificationId: string }>();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["verify-lab-certificate", verificationId],
    queryFn: async () => {
      const res = await api.get(`/certificates/lab-verify/${verificationId}`);
      return res.data?.data;
    },
    enabled: Boolean(verificationId),
    retry: false,
  });

  const pdfInlineUrl = verificationId
    ? `/api/certificates/lab-verify/${verificationId}/pdf?inline=1#toolbar=0`
    : "";
  const pdfDownloadUrl = verificationId
    ? `/api/certificates/lab-verify/${verificationId}/pdf?inline=0`
    : "";

  function handleDownload() {
    if (!pdfDownloadUrl) return;
    const a = document.createElement("a");
    a.href = pdfDownloadUrl;
    a.download = data
      ? `${String(data.registrationNumber || "STUDENT").toUpperCase()}_${String(data.studentName || "STUDENT")
          .trim()
          .toUpperCase()
          .replace(/\s+/g, "_")}_CERTIFICATE.pdf`
      : "CERTIFICATE.pdf";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function handlePrint() {
    if (iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.focus();
      iframeRef.current.contentWindow.print();
    } else if (pdfInlineUrl) {
      window.open(pdfInlineUrl, "_blank", "noopener,noreferrer");
    }
  }

  return (
    <div className="min-h-screen bg-[#F7F8F5] text-[#18221D] p-4 sm:p-8">
      <div className="mx-auto max-w-6xl space-y-5">
        <div className="rounded-xl border border-[#DFE4DE] bg-white p-5 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3">
            {isError ? (
              <ShieldAlert className="h-6 w-6 text-red-600 shrink-0 mt-0.5" />
            ) : data?.status === "ACTIVE" ? (
              <CheckCircle2 className="h-6 w-6 text-emerald-700 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="h-6 w-6 text-amber-600 shrink-0 mt-0.5" />
            )}
            <div>
              <h1 className="text-lg font-bold">
                RGMCET Laboratory Record Certificate Verification
              </h1>
              {isLoading && (
                <p className="text-xs text-[#68736C] mt-1">
                  Verifying certificate identifier...
                </p>
              )}
              {isError && (
                <p className="text-xs text-red-600 mt-1">
                  {(error as any)?.response?.data?.error ||
                    "Invalid or unrecognized certificate verification identifier."}
                </p>
              )}
              {data && (
                <div className="text-xs text-[#68736C] mt-1 space-y-0.5">
                  <div>
                    Status:{" "}
                    <span
                      className={`font-semibold ${
                        data.status === "ACTIVE"
                          ? "text-emerald-700"
                          : data.status === "SUPERSEDED"
                          ? "text-amber-700"
                          : "text-red-700"
                      }`}
                    >
                      {data.status === "ACTIVE"
                        ? "VERIFIED (ACTIVE REVISION)"
                        : data.status === "SUPERSEDED"
                        ? "SUPERSEDED BY NEWER REVISION"
                        : "REVOKED"}
                    </span>{" "}
                    • Issued:{" "}
                    {new Date(data.issuedAt).toLocaleString("en-IN", {
                      timeZone: "Asia/Kolkata",
                    })}{" "}
                    IST
                  </div>
                  <div>
                    Student: <strong>{data.studentName}</strong> ({data.registrationNumber}) •{" "}
                    {data.subjectName} ({data.subjectCode}) • Year {data.year} Sem{" "}
                    {data.semester} • Sec {data.section || "-"} / Group {data.group} • Faculty:{" "}
                    {data.facultyName}
                  </div>
                </div>
              )}
            </div>
          </div>

          {data && data.status !== "REVOKED" && (
            <div className="flex flex-wrap gap-2 shrink-0">
              <Button type="button" size="sm" variant="outline" onClick={handlePrint}>
                <Printer className="h-3.5 w-3.5 mr-1.5" />
                Print Certificate
              </Button>
              <Button type="button" size="sm" variant="orange" onClick={handleDownload}>
                <Download className="h-3.5 w-3.5 mr-1.5" />
                Download Certificate
              </Button>
            </div>
          )}
        </div>

        {data && data.status !== "REVOKED" && (
          <div className="rounded-xl border border-[#DFE4DE] bg-white p-3 shadow-sm">
            <iframe
              ref={iframeRef}
              title="Canonical Template 4 Certificate"
              src={pdfInlineUrl}
              className="w-full h-[640px] rounded-lg border border-[#DFE4DE]"
            />
          </div>
        )}
      </div>
    </div>
  );
}

export default VerifyCertificatePage;
