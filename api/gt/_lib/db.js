import mysql from "mysql2/promise";

/**
 * استخر اتصال کش‌شده MySQL/TiDB برای محیط Serverless ورسل.
 * - پورت پیش‌فرض ۴۰۰۰ (پورت استاندارد TiDB Cloud) با امکان بازنویسی با MYSQL_PORT
 * - maxIdle کمتر از connectionLimit باعث می‌شود تایمر بستن اتصال‌های بیکار mysql2 واقعاً فعال شود
 *   تا اتصال‌های نیمه‌باز (stale) پس از ریست دیتابیس یا تایم‌اوت NAT باعث خطای درخواست نشوند.
 * - اعتبارسنجی گواهی TLS به صورت پیش‌فرض روشن است (rejectUnauthorized: true)؛
 *   در صورت نیاز خاص می‌توان با متغیر محیطی MYSQL_TLS_REJECT_UNAUTHORIZED=false غیرفعالش کرد.
 */
export function getPool() {
  if (globalThis._gtMysqlPool) {
    return globalThis._gtMysqlPool;
  }

  const {
    MYSQL_HOST,
    MYSQL_PORT = "4000",
    MYSQL_USER,
    MYSQL_PASSWORD,
    MYSQL_DATABASE,
    MYSQL_SSL = "true",
    MYSQL_TLS_REJECT_UNAUTHORIZED = "true",
  } = process.env;

  if (!MYSQL_HOST || !MYSQL_USER || !MYSQL_DATABASE) {
    throw new Error("MYSQL_CONFIG_MISSING");
  }

  const useSsl = MYSQL_SSL !== "false" && MYSQL_SSL !== "0";
  const rejectUnauthorized =
    MYSQL_TLS_REJECT_UNAUTHORIZED !== "false" &&
    MYSQL_TLS_REJECT_UNAUTHORIZED !== "0";

  globalThis._gtMysqlPool = mysql.createPool({
    host: MYSQL_HOST,
    port: Number(MYSQL_PORT) || 4000,
    user: MYSQL_USER,
    password: MYSQL_PASSWORD || "",
    database: MYSQL_DATABASE,
    waitForConnections: true,
    connectionLimit: 5,
    maxIdle: 1,
    idleTimeout: 20_000,
    connectTimeout: 10_000,
    queueLimit: 50,
    enableKeepAlive: true,
    keepAliveInitialDelay: 30_000,
    charset: "utf8mb4",
    // اجبار session time_zone به UTC تا ستون‌های TIMESTAMP، NOW()/UTC_TIMESTAMP() و UNIX_TIMESTAMP()
    // صرف‌نظر از تنظیمات سرور یا منطقه زمانی محلی یکدیگر را دقیقاً تطبیق دهند.
    timezone: "Z",
    ssl: useSsl ? { rejectUnauthorized } : undefined,
  });

  return globalThis._gtMysqlPool;
}

export function isDbConfigured() {
  return Boolean(
    process.env.MYSQL_HOST &&
      process.env.MYSQL_USER &&
      process.env.MYSQL_DATABASE
  );
}
