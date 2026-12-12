/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import express from "express";
import path from "path";
import fs from "fs";
import os from "os";
import { randomUUID } from "crypto";
import multer from "multer";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type, ThinkingLevel, createPartFromUri } from "@google/genai";
import { VOICE_DATA } from "./constants";
import {
  normalizeCues,
  DEFAULT_VOICEOVER_PROMPT,
  MAX_VIDEO_UPLOAD_BYTES,
  UPLOAD_CHUNK_BYTES,
} from "./lib/voiceoverScript";

class BoundedMap<K, V> extends Map<K, V> {
  maxEntries: number;
  constructor(maxEntries: number) {
    super();
    this.maxEntries = maxEntries;
  }
  set(key: K, value: V): this {
    if (this.has(key)) {
      this.delete(key);
    } else if (this.size >= this.maxEntries) {
      const oldest = this.keys().next().value;
      if (oldest !== undefined) this.delete(oldest);
    }
    return super.set(key, value);
  }
}

let cachedAi: GoogleGenAI | null = null;
let cachedTtsAi: GoogleGenAI | null = null;
let cachedApiKey: string | undefined;

function getApiKey(): string | undefined {
  return process.env.GEMINI_API_KEY || process.env.API_KEY;
}

function getAiClient(): GoogleGenAI {
  const apiKey = getApiKey();
  if (!apiKey) {
    throw Object.assign(
      new Error("API key is not configured. Please add your GEMINI_API_KEY in Settings > Secrets."),
      { statusCode: 503 }
    );
  }
  if (!cachedAi || cachedApiKey !== apiKey) {
    cachedApiKey = apiKey;
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
    cachedTtsAi = new GoogleGenAI({
      apiKey,
      apiVersion: "v1beta",
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return cachedAi;
}

function getTtsAiClient(): GoogleGenAI {
  getAiClient();
  return cachedTtsAi!;
}

function extractReadableApiError(error: any, fallback: string): string {
  const raw = typeof error?.message === "string" ? error.message.trim() : "";
  if (raw.startsWith("{")) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed?.error?.message) return String(parsed.error.message);
      if (parsed?.message) return String(parsed.message);
    } catch {
      // fall through
    }
  }
  return raw || fallback;
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: any;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastErr = err;
      const status = err?.status || err?.statusCode;
      const msg = String(err?.message || "");
      const isTransient = status === 503 || status === 429 || msg.includes("503") || msg.includes("UNAVAILABLE");
      if (!isTransient || attempt === maxRetries) break;
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }
  throw lastErr;
}

function stripHttpOptions(val: any): any {
  if (!val || typeof val !== "object") return val;
  if (Array.isArray(val)) return val.map(stripHttpOptions);
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(val)) {
    if (
      k === "httpOptions" ||
      k === "http_options" ||
      k === "__proto__" ||
      k === "constructor" ||
      k === "prototype" ||
      k === "cachedContent" ||
      k === "cached_content" ||
      k === "fileSearch" ||
      k === "file_search" ||
      k === "corpora" ||
      k === "semanticRetriever" ||
      k === "semantic_retriever"
    ) {
      continue;
    }
    if ((k === "fileData" || k === "file_data") && v && typeof v === "object") {
      const rawU = (v as any).fileUri ?? (v as any).file_uri;
      const u = typeof rawU === "string" ? rawU.trim() : "";
      if (!/^https:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i.test(u)) continue;
    }
    out[k] = stripHttpOptions(v);
  }
  return out;
}

const ALLOWED_MODEL_RE =
  /^(?!.*\.\.)(?:models\/)?(?:gemini-|imagen-|veo-|lyria-|learnlm-|text-embedding-|gemini-embedding-)[a-zA-Z0-9._-]+$/;

function resolveModel(model?: string): string {
  const candidate = !model ? "gemini-4-hydrogen" : model;
  if (!ALLOWED_MODEL_RE.test(candidate)) {
    throw new Error(`Disallowed model: ${candidate}`);
  }
  return candidate;
}

function serializeGenerateContentResponse(r: any) {
  return {
    candidates: r?.candidates,
    promptFeedback: r?.promptFeedback,
    usageMetadata: r?.usageMetadata,
    modelVersion: r?.modelVersion,
    responseId: r?.responseId,
    text: r?.text,
    functionCalls: r?.functionCalls,
    data: r?.data,
    executableCode: r?.executableCode,
    codeExecutionResult: r?.codeExecutionResult,
  };
}

const chats = new BoundedMap<string, any>(200);
const videoOps = new BoundedMap<string, { op: any; ownerKey: string }>(100);

function getClientKey(req: any): string {
  const raw = req?.headers?.["x-client-id"];
  if (typeof raw === "string" && /^[a-zA-Z0-9_-]{8,128}$/.test(raw.trim())) {
    return `cid:${raw.trim()}`;
  }
  const xffParts = String(req?.headers?.["x-forwarded-for"] || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const xff = xffParts.length >= 2 ? xffParts[xffParts.length - 2] : xffParts[0] || "";
  return `ip:${xff || req?.ip || req?.socket?.remoteAddress || "unknown"}`;
}

const SAMPLE_VIDEOS: Record<string, string> = {
  "studio_reel.mp4": path.join(process.cwd(), "public", "samples", "studio_reel.mp4"),
  "trail_cut.mp4": path.join(process.cwd(), "public", "samples", "trail_cut.mp4"),
};

const TONE_GUIDANCE: Record<string, string> = {
  conversational: "Warm, natural, spoken like a thoughtful friend talking directly to the viewer.",
  product: "Crisp, modern product storytelling—confident, clear, grounded, zero hype buzzwords.",
  documentary: "Observational, evocative, unhurried—lets the visual cuts breathe between sharp sentences.",
  social: "Immediate hook in the first 1.5 seconds, high clarity, snappy rhythm synced to every cut.",
};

const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|mkv|avi)$/i;

function isSupportedVideoMeta(mimeType?: string, fileName?: string): boolean {
  const mime = (mimeType || "").toLowerCase();
  const name = (fileName || "").toLowerCase();
  return mime.startsWith("video/") || VIDEO_EXT_RE.test(name);
}

function inferMimeTypeFromName(fileName?: string): string {
  const ext = path.extname(fileName || "").toLowerCase();
  if (ext === ".webm") return "video/webm";
  if (ext === ".mov") return "video/quicktime";
  if (ext === ".mkv") return "video/x-matroska";
  if (ext === ".avi") return "video/x-msvideo";
  return "video/mp4";
}

interface ChunkUploadSession {
  path: string;
  mimeType: string;
  originalName: string;
  totalSize: number;
  receivedBytes: number;
  createdAt: number;
}

const chunkUploads = new Map<string, ChunkUploadSession>();
const CHUNK_SESSION_TTL_MS = 60 * 60 * 1000;

function cleanupStaleChunkUploads() {
  const cutoff = Date.now() - CHUNK_SESSION_TTL_MS;
  for (const [id, session] of chunkUploads.entries()) {
    if (session.createdAt < cutoff) {
      chunkUploads.delete(id);
      fs.promises.unlink(session.path).catch(() => {});
    }
  }
}

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, os.tmpdir()),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || "").slice(0, 10) || ".mp4";
      cb(null, `vo-${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
    },
  }),
  limits: { fileSize: MAX_VIDEO_UPLOAD_BYTES },
  fileFilter: (_req, file, cb) => {
    if (isSupportedVideoMeta(file.mimetype, file.originalname)) {
      cb(null, true);
    } else {
      cb(new Error("Please upload a valid video file (MP4, WebM, MOV)."));
    }
  },
});

function handleOptionalVideoUpload(req: express.Request, res: express.Response, next: express.NextFunction) {
  const contentType = String(req.headers["content-type"] || "");
  if (!contentType.includes("multipart/form-data")) {
    return next();
  }
  upload.single("video")(req, res, (err: any) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({ error: "Video file exceeds the 2 GB upload limit." });
      }
      return res.status(400).json({ error: err.message || "Invalid video upload." });
    }
    return res.status(400).json({ error: err.message || "Please upload a valid video file (MP4, WebM, MOV)." });
  });
}

async function startServer() {
  const app = express();
  app.set("trust proxy", 2);
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));
  app.use((req, _res, next) => {
    if (req.body && typeof req.body === "object") {
      req.body = stripHttpOptions(req.body);
    }
    next();
  });

  const samplesDir = path.join(process.cwd(), "public", "samples");
  if (fs.existsSync(samplesDir)) {
    app.use("/samples", express.static(samplesDir));
  }

  for (const dir of ["examples", "assets", "public"]) {
    const dirPath = path.join(process.cwd(), dir);
    if (fs.existsSync(dirPath)) {
      app.use(`/${dir}`, express.static(dirPath));
    }
  }

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  // Chunked Video Upload Endpoints (supports up to 2 GB across proxy limits)
  app.post("/api/video-upload/init", async (req, res): Promise<any> => {
    try {
      cleanupStaleChunkUploads();
      const fileName = String(req.body?.fileName || "video.mp4").trim();
      const rawMime = String(req.body?.mimeType || "").trim();
      const totalSize = Number(req.body?.totalSize);

      if (!isSupportedVideoMeta(rawMime, fileName)) {
        return res.status(400).json({ error: "Please choose a valid video file (MP4, WebM, or MOV)." });
      }
      if (!Number.isFinite(totalSize) || totalSize <= 0) {
        return res.status(400).json({ error: "The selected video file is empty." });
      }
      if (totalSize > MAX_VIDEO_UPLOAD_BYTES) {
        return res.status(413).json({ error: "Video file exceeds the 2 GB upload limit." });
      }

      const uploadId = randomUUID();
      const rawExt = path.extname(fileName);
      const safeExt = /^\.[a-z0-9]{1,8}$/i.test(rawExt) ? rawExt : ".mp4";
      const tempPath = path.join(os.tmpdir(), `vo-chunk-${uploadId}${safeExt}`);
      await fs.promises.writeFile(tempPath, Buffer.alloc(0));

      chunkUploads.set(uploadId, {
        path: tempPath,
        mimeType: rawMime.startsWith("video/") ? rawMime : inferMimeTypeFromName(fileName),
        originalName: fileName || "uploaded-video.mp4",
        totalSize,
        receivedBytes: 0,
        createdAt: Date.now(),
      });

      return res.json({ uploadId, chunkSize: UPLOAD_CHUNK_BYTES });
    } catch (error: any) {
      console.error("[Backend] /api/video-upload/init error:", error);
      return res.status(500).json({ error: "Could not initialize video upload." });
    }
  });

  app.post(
    "/api/video-upload/chunk",
    express.raw({ type: "application/octet-stream", limit: "16mb" }),
    async (req, res): Promise<any> => {
      try {
        const uploadId = String(req.headers["x-upload-id"] || "").trim();
        const offset = Number(req.headers["x-chunk-offset"]);
        const session = chunkUploads.get(uploadId);

        if (!session) {
          return res.status(404).json({ error: "Upload session not found or expired." });
        }
        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
          return res.status(400).json({ error: "Received empty upload chunk." });
        }
        if (!Number.isInteger(offset) || offset !== session.receivedBytes) {
          return res.status(409).json({
            error: `Chunk offset mismatch (expected ${session.receivedBytes}, received ${offset}).`,
          });
        }
        if (session.receivedBytes + req.body.length > session.totalSize || session.receivedBytes + req.body.length > MAX_VIDEO_UPLOAD_BYTES) {
          chunkUploads.delete(uploadId);
          fs.promises.unlink(session.path).catch(() => {});
          return res.status(413).json({ error: "Video file exceeds the 2 GB upload limit." });
        }

        await fs.promises.appendFile(session.path, req.body);
        session.receivedBytes += req.body.length;

        return res.json({
          receivedBytes: session.receivedBytes,
          totalSize: session.totalSize,
        });
      } catch (error: any) {
        console.error("[Backend] /api/video-upload/chunk error:", error);
        return res.status(500).json({ error: "Failed to save video chunk." });
      }
    }
  );

  app.delete("/api/video-upload/:uploadId", (req, res) => {
    const uploadId = String(req.params.uploadId || "").trim();
    const session = chunkUploads.get(uploadId);
    if (session) {
      chunkUploads.delete(uploadId);
      fs.promises.unlink(session.path).catch(() => {});
    }
    res.json({ cancelled: true });
  });

  // Video Voiceover Script Generation Endpoint
  app.post("/api/video-voiceover", handleOptionalVideoUpload, async (req, res): Promise<any> => {
    let tempFilePath = req.file?.path;
    let fileMimeType = req.file?.mimetype || inferMimeTypeFromName(req.file?.originalname);
    let fileSize = req.file?.size || 0;
    let fileDisplayName = req.file?.originalname || "uploaded-video";
    let uploadedGeminiFileName: string | null = null;

    try {
      const uploadId = typeof req.body?.uploadId === "string" ? req.body.uploadId.trim() : "";
      if (!tempFilePath && uploadId) {
        if (!/^[a-f0-9-]{36}$/i.test(uploadId)) {
          return res.status(400).json({ error: "Invalid video upload identifier." });
        }
        const session = chunkUploads.get(uploadId);
        if (!session) {
          return res.status(404).json({ error: "Uploaded video session was not found. Please upload again." });
        }
        chunkUploads.delete(uploadId);
        tempFilePath = session.path;
        fileMimeType = session.mimeType;
        fileDisplayName = session.originalName;

        const stat = await fs.promises.stat(tempFilePath).catch(() => null);
        if (!stat || stat.size <= 0 || session.receivedBytes !== session.totalSize) {
          return res.status(400).json({ error: "Video upload was incomplete. Please try uploading again." });
        }
        if (stat.size > MAX_VIDEO_UPLOAD_BYTES) {
          return res.status(413).json({ error: "Video file exceeds the 2 GB upload limit." });
        }
        fileSize = stat.size;
      }

      const ai = getAiClient();
      const userPrompt = String(req.body?.prompt || DEFAULT_VOICEOVER_PROMPT).trim();
      const toneKey = String(req.body?.tone || "conversational");
      const preferredVoice = String(req.body?.voiceName || "Auto").trim();
      const sampleName = typeof req.body?.sampleName === "string" ? req.body.sampleName.trim() : "";
      const youtubeUrl = typeof req.body?.youtubeUrl === "string" ? req.body.youtubeUrl.trim() : "";

      if (!userPrompt) {
        return res.status(400).json({ error: "Please enter voiceover instructions before generating." });
      }

      let videoPart: any = null;

      if (tempFilePath) {
        if (fileSize <= 15 * 1024 * 1024) {
          const buffer = await fs.promises.readFile(tempFilePath);
          videoPart = {
            inlineData: {
              mimeType: fileMimeType,
              data: buffer.toString("base64"),
            },
          };
          await fs.promises.unlink(tempFilePath).catch(() => {});
          tempFilePath = undefined;
        } else {
          const uploaded = await ai.files.upload({
            file: tempFilePath,
            config: { mimeType: fileMimeType, displayName: fileDisplayName },
          });
          uploadedGeminiFileName = uploaded.name || null;
          // Free local temporary storage immediately after transferring to Gemini Files API
          await fs.promises.unlink(tempFilePath).catch(() => {});
          tempFilePath = undefined;

          let fileState = uploaded;
          for (let attempt = 0; attempt < 120; attempt++) {
            if (fileState.state === "ACTIVE") break;
            if (fileState.state === "FAILED") {
              throw new Error("Gemini could not process the uploaded video file.");
            }
            const delayMs = attempt < 20 ? 1500 : 3000;
            await new Promise((r) => setTimeout(r, delayMs));
            if (uploaded.name) {
              fileState = await ai.files.get({ name: uploaded.name });
            }
          }
          if (fileState.state !== "ACTIVE" || !fileState.uri) {
            throw new Error("Video processing timed out. Try a shorter or smaller video.");
          }
          videoPart = createPartFromUri(fileState.uri, fileState.mimeType || fileMimeType);
        }
      } else if (sampleName && SAMPLE_VIDEOS[sampleName]) {
        const samplePath = SAMPLE_VIDEOS[sampleName];
        if (!fs.existsSync(samplePath)) {
          return res.status(404).json({ error: "Sample video file was not found on the server." });
        }
        const buffer = await fs.promises.readFile(samplePath);
        videoPart = {
          inlineData: {
            mimeType: "video/mp4",
            data: buffer.toString("base64"),
          },
        };
      } else if (youtubeUrl) {
        if (!/^https:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i.test(youtubeUrl)) {
          return res.status(400).json({ error: "Please provide a valid YouTube URL (youtube.com or youtu.be)." });
        }
        videoPart = {
          fileData: {
            fileUri: youtubeUrl,
          },
        };
      } else {
        return res.status(400).json({ error: "Please upload a video, pick a sample clip, or paste a YouTube URL." });
      }

      const voiceRoster = VOICE_DATA.map((v) => ({
        name: v.name,
        gender: v.analysis.gender,
        pitch: v.analysis.pitch,
        characteristics: v.analysis.characteristics.slice(0, 4),
      }));

      const toneGuidance = TONE_GUIDANCE[toneKey] || TONE_GUIDANCE.conversational;

      const systemInstruction = [
        "You are an acclaimed commercial & documentary voiceover director and scriptwriter.",
        "Analyze the provided video frame-by-frame with accurate timestamps.",
        "Your primary job is to align every voiceover beat directly to exact visual cuts, camera shifts, or on-screen actions.",
        "Keep every spoken sentence punchy, conversational, and natural to say out loud—never stiff, robotic, or bloated.",
        "Use natural pause phrasing (em-dashes '—', ellipses '...', or short breathing pauses) so the pacing breathes cleanly between cuts.",
        "Make sure each spokenLine fits comfortably inside its cue window (roughly 2 to 2.5 words per second max).",
        `Tone direction: ${toneGuidance}`,
        preferredVoice && preferredVoice !== "Auto"
          ? `The user selected voice '${preferredVoice}'. Tailor the voiceDirection specifically to '${preferredVoice}' and set recommendedVoice to '${preferredVoice}'.`
          : `Select the single best matching voice name from this exact roster for recommendedVoice: ${voiceRoster.map((v) => v.name).join(", ")}.`,
      ].join("\n");

      const fullPrompt = [
        `User Request: ${userPrompt}`,
        "",
        "Available Voice Roster:",
        JSON.stringify(voiceRoster),
        "",
        "Return a structured JSON voiceover cue sheet timed to the exact visual cuts and action in the video.",
      ].join("\n");

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: { parts: [videoPart, { text: fullPrompt }] },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction,
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING, description: "Short descriptive title for the video voiceover." },
              summary: { type: Type.STRING, description: "One crisp sentence summarizing the visual story." },
              recommendedVoice: { type: Type.STRING, description: "Exact voice name from the available voice roster." },
              voiceDirection: {
                type: Type.STRING,
                description: "Concise delivery notes covering pacing, warmth, pauses, and articulation.",
              },
              cues: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    startTime: { type: Type.STRING, description: "Start timestamp as MM:SS.d (e.g. 00:00.0)." },
                    endTime: { type: Type.STRING, description: "End timestamp as MM:SS.d (e.g. 00:02.5)." },
                    startSeconds: { type: Type.NUMBER, description: "Start time in seconds." },
                    endSeconds: { type: Type.NUMBER, description: "End time in seconds." },
                    visualCut: { type: Type.STRING, description: "What visual cut or on-screen action happens here." },
                    spokenLine: {
                      type: Type.STRING,
                      description: "Punchy, conversational voiceover line with natural pause cues.",
                    },
                    pauseAfter: {
                      type: Type.STRING,
                      description: "Brief pause/beat note after this line (e.g. '0.4s beat', 'Hold on cut').",
                    },
                  },
                  required: ["startTime", "endTime", "startSeconds", "endSeconds", "visualCut", "spokenLine", "pauseAfter"],
                },
              },
            },
            required: ["title", "summary", "recommendedVoice", "voiceDirection", "cues"],
          },
        },
      })
      );

      const rawText = (response.text || "{}").trim();
      const parsed = JSON.parse(rawText);
      const cues = normalizeCues(Array.isArray(parsed.cues) ? parsed.cues : []);

      if (cues.length === 0) {
        return res.status(502).json({ error: "Gemini returned an empty script. Please try again with a clearer video." });
      }

      const validVoice = VOICE_DATA.find((v) => v.name.toLowerCase() === String(parsed.recommendedVoice || "").toLowerCase());

      return res.json({
        title: parsed.title || "Timed Voiceover Script",
        summary: parsed.summary || "Conversational voiceover timed to visual cuts.",
        recommendedVoice:
          preferredVoice && preferredVoice !== "Auto"
            ? preferredVoice
            : validVoice?.name || VOICE_DATA[0].name,
        voiceDirection: parsed.voiceDirection || "Conversational, unhurried delivery with crisp pauses on each visual cut.",
        cues,
      });
    } catch (error: any) {
      console.error("[Backend] /api/video-voiceover error:", error);
      const status = error?.statusCode || error?.status || 500;
      return res.status(status >= 400 && status < 600 ? status : 500).json({
        error: extractReadableApiError(error, "Failed to analyze video and generate voiceover script."),
      });
    } finally {
      if (tempFilePath) {
        fs.promises.unlink(tempFilePath).catch(() => {});
      }
      if (uploadedGeminiFileName) {
        try {
          const ai = getAiClient();
          await ai.files.delete({ name: uploadedGeminiFileName });
        } catch {
          // Best-effort cleanup
        }
      }
    }
  });

  // Server-Side Voice Casting Endpoint
  app.post("/api/cast-voices", async (req, res): Promise<any> => {
    try {
      const ai = getAiClient();
      const query = String(req.body?.query || "").trim();
      if (!query) {
        return res.status(400).json({ error: "Please describe the voice or character you are looking for." });
      }

      const simplifiedVoices = VOICE_DATA.map((v) => ({
        name: v.name,
        gender: v.analysis.gender,
        pitch: v.analysis.pitch,
        characteristics: v.analysis.characteristics,
      }));

      const prompt = `
        You are an expert voice casting director.

        Available Voices Data:
        ${JSON.stringify(simplifiedVoices)}

        User Request: "${query}"

        IMPORTANT: any voice can do any accent by simply prompting for it in the director's note.

        Task:
        1. Select the top 3 voices from the available list that best match the user's request.
        2. Create a detailed System Instruction that defines the persona/character.
        3. Write a brief sample text paragraph (2-3 sentences).

        PROMPT STRUCTURE (Markdown):
        Ensure you use double newlines (\\n\\n) between sections so it renders correctly as markdown headers.

        ## Audio Profile
        Establishes a persona for the voice, defining a character identity, archetype and any other characteristics like age, background etc.

        ## Scene
        Sets the stage. Describes both the physical environment and the "vibe".

        ## Director's Notes
        Performance guidance where you can break down which instructions are important for your virtual talent to take note of. Examples are style, breathing, pacing, articulation and accent.

        ## Sample context
        Gives the model a contextual starting point, so your virtual actor enters the scene you set up naturally.

        ## Transcript
        The text that the model will speak out.
      `;

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              recommendedVoices: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: "Array of exactly 3 voice names",
              },
              systemInstruction: {
                type: Type.STRING,
                description: "System prompt. Formatted as Markdown with newlines.",
              },
              sampleText: {
                type: Type.STRING,
                description: "Sample text",
              },
            },
            required: ["recommendedVoices", "systemInstruction", "sampleText"],
          },
        },
      })
      );

      const result = JSON.parse((response.text || "{}").trim());
      if (!result.recommendedVoices || result.recommendedVoices.length === 0) {
        return res.status(404).json({ error: "No matching voices found." });
      }

      return res.json({
        voiceNames: result.recommendedVoices,
        systemInstruction: result.systemInstruction,
        sampleText: result.sampleText,
      });
    } catch (error: any) {
      console.error("[Backend] /api/cast-voices error:", error);
      const status = error?.statusCode || error?.status || 500;
      return res.status(status >= 400 && status < 600 ? status : 500).json({
        error: extractReadableApiError(error, "Voice casting failed. Please try again."),
      });
    }
  });

  // Server-Side Text-to-Speech Endpoint (gemini-3.8-flash-lite-tts via v1beta)
  app.post("/api/tts", async (req, res): Promise<any> => {
    try {
      const ttsAi = getTtsAiClient();
      const text = String(req.body?.text || "").trim();
      const voiceName = String(req.body?.voiceName || "Kore").trim();
      const style = typeof req.body?.style === "string" ? req.body.style.trim() : "";

      if (!text) {
        return res.status(400).json({ error: "Text is required for speech generation." });
      }

      const part: any = { text };
      if (style) {
        part.speechMetadata = { style };
      }

      const response = await withRetry(() =>
        ttsAi.models.generateContent({
          model: "gemini-3.8-flash-lite-tts",
          contents: [{ role: "user", parts: [part] }],
          config: {
            responseModalities: ["AUDIO"],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
          },
        })
      );

      const inlineData = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
      const audioBase64 = inlineData?.data;
      if (!audioBase64) {
        return res.status(502).json({ error: "No audio data received from speech model." });
      }

      return res.json({
        audioBase64,
        mimeType: inlineData?.mimeType || "audio/wav",
      });
    } catch (error: any) {
      console.error("[Backend] /api/tts error:", error);
      const status = error?.statusCode || error?.status || 500;
      return res.status(status >= 400 && status < 600 ? status : 500).json({
        error: extractReadableApiError(error, "Failed to generate speech. Please try again."),
      });
    }
  });

  app.post("/api/generate-content", async (req, res): Promise<any> => {
    try {
      const ai = getAiClient();
      const params = { ...req.body, model: resolveModel(req.body?.model) };
      const response = await ai.models.generateContent(params);
      return res.json(serializeGenerateContentResponse(response));
    } catch (error: any) {
      console.error("[Backend] /api/generate-content error:", error);
      const status = error?.statusCode || 500;
      return res.status(status).json({ error: error.message || "Failed to generate content." });
    }
  });

  app.post("/api/generate-content-stream", async (req, res): Promise<any> => {
    try {
      const ai = getAiClient();
      const params = { ...req.body, model: resolveModel(req.body?.model) };
      const stream = await ai.models.generateContentStream(params);
      res.setHeader("Content-Type", "application/x-ndjson");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      for await (const chunk of stream) {
        res.write(JSON.stringify(serializeGenerateContentResponse(chunk)) + "\n");
      }
      res.end();
    } catch (error: any) {
      console.error("[Backend] /api/generate-content-stream error:", error);
      if (!res.headersSent) {
        const status = error?.statusCode || 500;
        return res.status(status).json({ error: error.message || "Failed to stream content." });
      }
      res.end();
    }
  });

  app.post("/api/chat-message", async (req, res): Promise<any> => {
    try {
      const ai = getAiClient();
      const { sessionId, model, config, history, message, msgConfig } = req.body || {};
      const chatKey = sessionId ? `${getClientKey(req)}:${String(sessionId).slice(0, 128)}` : "";
      let chat = chatKey ? chats.get(chatKey) : undefined;
      if (!chat) {
        chat = ai.chats.create({
          model: resolveModel(model),
          config,
          history,
        });
        if (chatKey) chats.set(chatKey, chat);
      }
      const response = await chat.sendMessage({ message, config: msgConfig });
      return res.json(serializeGenerateContentResponse(response));
    } catch (error: any) {
      console.error("[Backend] /api/chat-message error:", error);
      const status = error?.statusCode || 500;
      return res.status(status).json({ error: error.message || "Failed to send chat message." });
    }
  });

  app.post("/api/chat-stream", async (req, res): Promise<any> => {
    try {
      const ai = getAiClient();
      const { sessionId, model, config, history, message, msgConfig } = req.body || {};
      const chatKey = sessionId ? `${getClientKey(req)}:${String(sessionId).slice(0, 128)}` : "";
      let chat = chatKey ? chats.get(chatKey) : undefined;
      if (!chat) {
        chat = ai.chats.create({
          model: resolveModel(model),
          config,
          history,
        });
        if (chatKey) chats.set(chatKey, chat);
      }
      const stream = await chat.sendMessageStream({ message, config: msgConfig });
      res.setHeader("Content-Type", "application/x-ndjson");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      for await (const chunk of stream) {
        res.write(JSON.stringify(serializeGenerateContentResponse(chunk)) + "\n");
      }
      res.end();
    } catch (error: any) {
      console.error("[Backend] /api/chat-stream error:", error);
      if (!res.headersSent) {
        const status = error?.statusCode || 500;
        return res.status(status).json({ error: error.message || "Failed to stream chat message." });
      }
      res.end();
    }
  });

  app.post("/api/generate-images", async (req, res): Promise<any> => {
    try {
      const ai = getAiClient();
      const response = await ai.models.generateImages({
        ...req.body,
        model: resolveModel(req.body?.model || "imagen-3.0-generate-002"),
      });
      return res.json(response);
    } catch (error: any) {
      console.error("[Backend] /api/generate-images error:", error);
      const status = error?.statusCode || 500;
      return res.status(status).json({ error: error.message || "Failed to generate images." });
    }
  });

  app.post("/api/generate-videos", async (req, res): Promise<any> => {
    try {
      const ai = getAiClient();
      const body = { ...req.body };
      delete body.video;
      if (body.video && typeof body.video === "object") {
        const c = { ...body.video };
        delete c.uri;
        delete c.videoUri;
        body.video = Object.keys(c).length ? c : undefined;
      }
      delete body.source;
      body.model = resolveModel(body.model || "veo-3.1-fast-generate-preview");
      const op = await ai.models.generateVideos(body);
      if (op.name) {
        videoOps.set(op.name, { op, ownerKey: getClientKey(req) });
      }
      return res.json({
        name: op.name,
        done: op.done,
        metadata: op.metadata,
        error: op.error,
        response: op.response,
      });
    } catch (error: any) {
      console.error("[Backend] /api/generate-videos error:", error);
      const status = error?.statusCode || 500;
      return res.status(status).json({ error: error.message || "Failed to start video generation." });
    }
  });

  app.post("/api/videos-operation", async (req, res): Promise<any> => {
    try {
      const ai = getAiClient();
      const opName = req.body?.operation?.name;
      const storedOp = opName ? videoOps.get(opName) : undefined;
      if (!storedOp) {
        return res.status(404).json({ error: "Video operation not found on server." });
      }
      const op = await ai.operations.getVideosOperation({ operation: storedOp });
      if (op.name) {
        videoOps.set(op.name, { op, ownerKey: getClientKey(req) });
      }
      const responseCopy = op.response ? JSON.parse(JSON.stringify(op.response)) : undefined;
      if (op.done && responseCopy?.generatedVideos) {
        for (const gv of responseCopy.generatedVideos) {
          if (gv.video?.uri) {
            const b64 = Buffer.from(gv.video.uri, "utf-8").toString("base64url");
            gv.video.uri = `/api/video-download?b64=${b64}`;
          }
        }
      }
      return res.json({
        name: op.name,
        done: op.done,
        metadata: op.metadata,
        error: op.error,
        response: responseCopy,
      });
    } catch (error: any) {
      console.error("[Backend] /api/videos-operation error:", error);
      const status = error?.statusCode || 500;
      return res.status(status).json({ error: error.message || "Failed to poll video operation." });
    }
  });

  app.get("/api/video-download", (_req, res) => {
    res.status(404).json({ error: "Video download is not enabled for this applet." });
  });

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(["/server.cjs", "/server.cjs.map"], (_req: any, res: any) => res.status(404).end());
    app.use(express.static(distPath));
    app.use((_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const httpServer = app.listen(PORT, "0.0.0.0", () => {
    console.log(`[Backend] Server running on http://localhost:${PORT}`);
  });
  httpServer.requestTimeout = 0;
  httpServer.timeout = 0;
}

startServer();
