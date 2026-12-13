import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1", "*.vercel.run", "*.p4.mlaiworld.com"],
  poweredByHeader: false,
};

export default nextConfig;
