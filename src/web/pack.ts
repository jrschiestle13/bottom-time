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

/** Reads what `pack` wrote, up to a limit: a small text can unpack to a huge one. */
export async function unpack(packed: string, mostCharacters: number): Promise<string> {
  const zipped = await fetch(`data:;base64,${packed}`);
  const stream = zipped.body
    ?.pipeThrough(new DecompressionStream("gzip"))
    .pipeThrough(new TextDecoderStream());
  const reader = stream?.getReader();
  let text = "";
  for (;;) {
    const part = await reader?.read();
    if (!part || part.done) return text;
    text += part.value;
    if (text.length <= mostCharacters) continue;
    await reader?.cancel();
    throw new Error("There is too much in it.");
  }
}
