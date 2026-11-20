export async function selectInjectionDelivery(page, requestId, poolKey) {
  const pool = poolKey || ('request:' + requestId);
  const material = page.getByLabel('مواد تحویل‌گرفته‌شده از انبار', {exact: true});
  await material.waitFor();
  await material.selectOption(pool);
  const program = page.getByLabel('برنامه و سند مرتبط', {exact: true});
  await program.waitFor();
  await program.selectOption(requestId);
}
