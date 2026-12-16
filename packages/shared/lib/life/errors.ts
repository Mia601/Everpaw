import "server-only";

export function friendlyDbError(message: string) {
  if (/relation .* does not exist|schema cache/i.test(message)) {
    return "数据库尚未初始化：请先执行 supabase/migrations 中的迁移脚本。";
  }
  if (/permission denied|row-level security/i.test(message)) {
    return "没有权限执行该操作。";
  }
  return message;
}
