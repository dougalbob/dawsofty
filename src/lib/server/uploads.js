export async function readFormDataWithLimit(request, maxBytes) {
  const declaredLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    const error = new Error('The uploaded request is too large.');
    error.status = 413;
    throw error;
  }

  const reader = request.body?.getReader();
  if (!reader) throw new Error('A multipart form is required.');
  const chunks = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel();
      const error = new Error('The uploaded request is too large.');
      error.status = 413;
      throw error;
    }
    chunks.push(Buffer.from(value));
  }

  const body = Buffer.concat(chunks, totalBytes);
  const headers = new Headers(request.headers);
  headers.delete('content-length');
  headers.delete('transfer-encoding');
  return new Request(request.url, {
    method: request.method,
    headers,
    body
  }).formData();
}
