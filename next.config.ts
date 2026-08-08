import type { NextConfig } from "next";

// No server, no API routes — the whole thing runs in the browser.
// `npm run build` emits a plain static site into out/.
const nextConfig: NextConfig = { output: "export" };

export default nextConfig;
