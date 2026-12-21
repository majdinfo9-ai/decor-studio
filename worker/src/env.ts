import type { Role } from '../../shared/types';

export interface Env {
  DB: D1Database;
  /** Optional: without it, files are stored in D1 (lib/storage.ts). */
  BUCKET?: R2Bucket;
  ASSETS: Fetcher;
  ANTHROPIC_API_KEY?: string;
  /** Cloudflare Workers AI binding: free fallback when ANTHROPIC_API_KEY is not set. */
  AI?: Ai;
  WORKERS_AI_MODEL?: string;
  /** Realistic view: Google Gemini image model when set, else FLUX.2 on Workers AI. */
  GEMINI_API_KEY?: string;
  GEMINI_IMAGE_MODEL?: string;
  FLUX_MODEL?: string;
  AI_RENDER_HOURLY_LIMIT?: string;
  AI_MODEL?: string;
  AI_HOURLY_LIMIT_DESIGNER?: string;
  AI_HOURLY_LIMIT_CUSTOMER?: string;
}

export interface SessionUser {
  id: string;
  email: string;
  role: Role;
  name: string;
}

export type AppEnv = { Bindings: Env; Variables: { user: SessionUser } };
