/** Disk writes require JSON and the editor's own origin. Headerless CLI
 * requests remain supported; these checks do not provide network authentication. */
export type GuardFailure = { error: string; status: number };

/**
 * Returns a failure to respond with, or null when the request is allowed.
 * Call at the top of every route handler that writes to disk.
 */
export function rejectCrossSiteWrite(req: Request): GuardFailure | null {
  // 1. Content-Type must be application/json. Not CORS-simple, so a
  //    cross-origin caller is forced into a preflight that fails.
  const contentType = req.headers.get("content-type") || "";
  if (contentType.toLowerCase().split(";")[0].trim() !== "application/json") {
    return { error: "Content-Type must be application/json", status: 415 };
  }

  // Next sets PORT to the actual listening port, including a CLI override
  // or a fallback after a busy port. Never infer trust from request headers.
  const port = process.env.PORT || "3000";
  const suffix = port === "80" ? "" : `:${port}`;
  const host = req.headers.get("host")?.toLowerCase();
  const origin = req.headers.get("origin");
  if (!["localhost", "127.0.0.1", "[::1]"].some(name => host === name + suffix) ||
      (origin !== null && origin.toLowerCase() !== `http://${host}`)) {
    return { error: "Cross-origin write rejected", status: 403 };
  }

  // 3. Sec-Fetch-Site, when present, must not be cross-site.
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    return { error: "Cross-site write rejected", status: 403 };
  }

  return null;
}

/** Magic-byte sniff. Returns the real type, or null if it is neither. */
export function sniffImageType(bytes: Buffer): "image/png" | "image/jpeg" | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  return null;
}
