/**
 * 截断，而不是丢弃。
 *
 * 模型输出偶尔会超过长度上限。以前的做法是 zod 的 `.catch('')`：超长即整条变空，
 * 于是这一次观测被无声跳过——把"信息多一点"变成了"信息全丢"。
 * 这里统一成"保留前 max 个字符"，长度只影响末尾，不影响可用性。
 */
export function clip(text: string, max: number): string {
  if (max <= 0) return '';
  const value = String(text ?? '');
  if (value.length <= max) return value;
  return value.slice(0, max);
}
