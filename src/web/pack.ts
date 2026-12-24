/** The other way round. */
export async function unpack(packed: string): Promise<string> {
  const zipped = await fetch(`data:;base64,${packed}`);
  const stream = zipped.body?.pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
}

/** Compresses text and writes it as base64, the way the database keeps it. */
export async function pack(text: string): Promise<string> {
  const zipped = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  const blob = await new Response(zipped).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    // "data:...;base64,H4sI..."
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
