// Read an ordered, bounded range without serializing every full page.
// A short first page avoids unnecessary requests for small datasets.
export async function readPages(readPage, { pageSize = 1000, concurrency = 4 } = {}) {
  const first = await readPage(pageSize, 0);
  const rows = [...first];
  if (first.length < pageSize) return rows;
  for (let offset = pageSize; ; offset += pageSize * concurrency) {
    const pages = await Promise.all(Array.from({ length: concurrency }, (_, index) => readPage(pageSize, offset + index * pageSize)));
    for (const page of pages) {
      rows.push(...page);
      if (page.length < pageSize) return rows;
    }
  }
}
