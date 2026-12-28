/* global process */
import mysql from "mysql2/promise";

/**
 * استخر اتصال کش‌شده MySQL برای محیط Serverless ورسل.
 * از ایجاد اتصال تکراری در درخواست‌های متوالی جلوگیری می‌کند.
 */
export function getPool() {
  if (globalThis._gtMysqlPool) {
    return globalThis._gtMysqlPool;
  }

  const {
    MYSQL_HOST,
    MYSQL_PORT = "3306",
    MYSQL_USER,
    MYSQL_PASSWORD,
    MYSQL_DATABASE,
    MYSQL_SSL = "true",
  } = process.env;

  if (!MYSQL_HOST || !MYSQL_USER || !MYSQL_DATABASE) {
    throw new Error("MYSQL_CONFIG_MISSING");
  }

  const useSsl = MYSQL_SSL !== "false" && MYSQL_SSL !== "0";

  globalThis._gtMysqlPool = mysql.createPool({
    host: MYSQL_HOST,
    port: Number(MYSQL_PORT) || 3306,
    user: MYSQL_USER,
    password: MYSQL_PASSWORD || "",
    database: MYSQL_DATABASE,
    waitForConnections: true,
    connectionLimit: 5,
    queueLimit: 0,
    charset: "utf8mb4",
    ssl: useSsl ? { rejectUnauthorized: false } : undefined,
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
