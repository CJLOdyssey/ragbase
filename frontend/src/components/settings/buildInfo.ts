/**
 * 构建期注入的版本元信息。
 *
 * 值来自 vite.config.ts 的 define（__APP_VERSION__ 取自 package.json，
 * __GIT_SHA__ 取自当前 commit，__BUILD_TIME__ 为构建期 ISO 串）。
 * 在未注入的环境（部分测试、独立脚本）下用 typeof 兜底，避免 ReferenceError。
 */
const injectedVersion =
  typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '';
const injectedSha = typeof __GIT_SHA__ !== 'undefined' ? __GIT_SHA__ : '';
const injectedBuildTime =
  typeof __BUILD_TIME__ !== 'undefined' ? __BUILD_TIME__ : '';

export const APP_VERSION = injectedVersion || 'dev';
export const BUILD_SHA = injectedSha;
export const BUILD_TIME = injectedBuildTime;

/** 把构建期 ISO 串转成用户本地时区的 `YYYY-MM-DD HH:mm`；无效值原样返回。 */
export function formatBuildTime(): string {
  if (!BUILD_TIME) return '';
  const parsed = new Date(BUILD_TIME);
  if (Number.isNaN(parsed.getTime())) return BUILD_TIME;
  const pad = (value: number) => String(value).padStart(2, '0');
  return [
    `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}`,
    `${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`,
  ].join(' ');
}
