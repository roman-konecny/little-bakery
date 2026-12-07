import { DomainError } from "./domain";

export async function readBody(request: Request, maximumBytes: number) {
  const reader = request.body?.getReader();
  if (!reader) throw new DomainError("validation");
  const decoder = new TextDecoder();
  let size = 0;
  let body = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) return body + decoder.decode();
    size += value.byteLength;
    if (size > maximumBytes) {
      await reader.cancel();
      throw new DomainError("validation");
    }
    body += decoder.decode(value, { stream: true });
  }
}
