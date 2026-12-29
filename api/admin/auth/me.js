import { getAdminSession, isAdminAuthConfigured } from "../_lib/auth.js";
import { setNoStoreHeaders } from "../_lib/http.js";
import { isDbConfigured } from "../../gt/_lib/db.js";

/**
 * GET /api/admin/auth/me
 * وضعیت نشست فعلی مدیر + وضعیت آمادگی پیکربندی سرور (بدون افشای هیچ مقدار حساسی).
 * features لازم است تا صفحه لاگین بتواند قبل از تلاش کاربر راهنمای نصب را نمایش دهد.
 */
export default function handler(req, res) {
  setNoStoreHeaders(res);
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const session = getAdminSession(req);
  return res.status(200).json({
    user: session || null,
    features: {
      adminConfigured: isAdminAuthConfigured(),
      dbConfigured: isDbConfigured(),
      blobConfigured: Boolean(process.env.BLOB_READ_WRITE_TOKEN),
    },
  });
}
