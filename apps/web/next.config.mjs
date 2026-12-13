/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The workspace packages ship TypeScript-compiled ESM from dist/, so no
  // extra transpilation is needed here.
};

export default nextConfig;
