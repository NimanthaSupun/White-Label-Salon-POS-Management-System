import { downloadReport } from "@/features/auth/download-report";
export function POST(request: Request) {
  return downloadReport(request, "commissions");
}
