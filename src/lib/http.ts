const formLimit = 24 * 1024;

export function redirectTo(path: string) {
  return new Response(null, { status: 303, headers: { Location: path, "Cache-Control": "no-store" } });
}

export function privateJson(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

async function readFormBody(request: Request, limit: number, allowMultipart: boolean) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || !host || request.headers.get("sec-fetch-site") === "cross-site") return { status: 403 } as const;

  const source = URL.parse(origin);
  if (!source || !["http:", "https:"].includes(source.protocol) || source.host !== host) {
    return { status: 403 } as const;
  }

  const contentType = request.headers.get("content-type") ?? "";
  const multipart = contentType.startsWith("multipart/form-data;");
  if (!contentType.startsWith("application/x-www-form-urlencoded") && (!allowMultipart || !multipart)) {
    return { status: 415 } as const;
  }
  if (!request.body) return { status: 400 } as const;
  if (Number(request.headers.get("content-length")) > limit) return { status: 413 } as const;

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        return { status: 413 } as const;
      }
      chunks.push(value);
    }
  } catch {
    return { status: 400 } as const;
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return { status: 200, bytes, secure: source.protocol === "https:", multipart, contentType } as const;
}

export async function sameOriginForm(request: Request) {
  const result = await readFormBody(request, formLimit, false);
  if (result.status !== 200) return result;
  const form = new URLSearchParams(new TextDecoder().decode(result.bytes));
  return { ...result, form };
}

export async function sameOriginIntake(request: Request, audioBytes = 0) {
  const result = await readFormBody(request, formLimit + audioBytes, audioBytes > 0);
  if (result.status !== 200) return result;
  try {
    const form = result.multipart
      ? await new Response(result.bytes, { headers: { "Content-Type": result.contentType } }).formData()
      : new URLSearchParams(new TextDecoder().decode(result.bytes));
    return { ...result, form };
  } catch {
    return { status: 400 } as const;
  }
}

export function audioResponse(bytes: Uint8Array<ArrayBuffer>, format: "audio/wav" | "audio/mpeg", range: string | null = null) {
  const headers = new Headers({
    "Content-Type": format, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
    "Cross-Origin-Resource-Policy": "same-origin", "Accept-Ranges": "bytes",
  });
  const size = bytes.byteLength;
  if (!range) {
    headers.set("Content-Length", String(size));
    return new Response(bytes, { headers });
  }

  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  const start = match?.[1] ? Number(match[1]) : Math.max(0, size - Number(match?.[2]));
  const end = match?.[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  if (!match || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || end < start) {
    headers.set("Content-Range", `bytes */${size}`);
    return new Response(null, { headers, status: 416 });
  }
  headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  headers.set("Content-Length", String(end + 1 - start));
  return new Response(bytes.subarray(start, end + 1), { headers, status: 206 });
}

