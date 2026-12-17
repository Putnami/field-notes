// Fix A: React Router's default Node entry (entry.server.node.tsx), with the PassThrough replaced by a
// Transform that coalesces React's chunks into ~16 KB buffers. React calls destination.flush() at the end
// of every flush of its queues (shell, each Suspense boundary), so pending bytes go out then: streaming is kept.
import { Transform } from "node:stream";

import type { EntryContext, RouterContextProvider } from "react-router";
import { createReadableStreamFromReadable } from "@react-router/node";
import { ServerRouter } from "react-router";
import { isbot } from "isbot";
import type { RenderToPipeableStreamOptions } from "react-dom/server";
import { renderToPipeableStream } from "react-dom/server";

export const streamTimeout = 5_000;

const LIMIT = 16 * 1024;

class BufferedBridge extends Transform {
  private pending = "";
  private parts: Buffer[] = [];
  private size = 0;
  constructor(private onFinal: () => void) {
    super({ decodeStrings: false });
  }
  private take(): Buffer | null {
    if (this.pending) {
      this.parts.push(Buffer.from(this.pending));
      this.pending = "";
    }
    if (this.parts.length === 0) return null;
    const out = this.parts.length === 1 ? this.parts[0] : Buffer.concat(this.parts);
    this.parts = [];
    this.size = 0;
    return out;
  }
  override _transform(chunk: string | Uint8Array, _enc: BufferEncoding, cb: () => void) {
    if (typeof chunk === "string") {
      this.pending += chunk;
      this.size += chunk.length;
    } else {
      if (this.pending) {
        this.parts.push(Buffer.from(this.pending));
        this.pending = "";
      }
      this.parts.push(Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength));
      this.size += chunk.byteLength;
    }
    if (this.size >= LIMIT) this.push(this.take());
    cb();
  }
  // Called by React after each flush of its queues.
  flush() {
    const out = this.take();
    if (out) this.push(out);
  }
  override _flush(cb: () => void) {
    this.flush();
    this.onFinal();
    cb();
  }
}

export default function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  routerContext: EntryContext,
  _loadContext: RouterContextProvider,
) {
  if (request.method.toUpperCase() === "HEAD") {
    return new Response(null, { status: responseStatusCode, headers: responseHeaders });
  }

  return new Promise((resolve, reject) => {
    let shellRendered = false;
    const userAgent = request.headers.get("user-agent");
    const readyOption: keyof RenderToPipeableStreamOptions =
      (userAgent && isbot(userAgent)) || routerContext.isSpaMode ? "onAllReady" : "onShellReady";

    let timeoutId: ReturnType<typeof setTimeout> | undefined = setTimeout(() => abort(), streamTimeout + 1000);

    const { pipe, abort } = renderToPipeableStream(<ServerRouter context={routerContext} url={request.url} />, {
      [readyOption]() {
        shellRendered = true;
        const body = new BufferedBridge(() => {
          clearTimeout(timeoutId);
          timeoutId = undefined;
        });
        const stream = createReadableStreamFromReadable(body);
        responseHeaders.set("Content-Type", "text/html");
        pipe(body);
        resolve(new Response(stream, { headers: responseHeaders, status: responseStatusCode }));
      },
      onShellError(error: unknown) {
        reject(error);
      },
      onError(error: unknown) {
        responseStatusCode = 500;
        if (shellRendered) console.error(error);
      },
    });
  });
}
