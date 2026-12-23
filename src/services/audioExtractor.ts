const FFMPEG_CORE_VERSION = "0.13.0";
const FFMPEG_CORE_BASE_URL = `https://cdn.jsdelivr.net/npm/@ffmpeg/core@${FFMPEG_CORE_VERSION}/dist/esm`;

interface NavigatorUAData {
  mobile?: boolean;
}

/**
 * Checks strictly whether the current device can be confirmed as a desktop
 * suitable for client-side FFmpeg.wasm audio extraction.
 * Returns false for mobile devices or whenever desktop capability cannot be
 * confirmed, so FFmpeg is never downloaded or invoked there.
 */
export function isDesktopCapable(override?: boolean): boolean {
  if (typeof override === "boolean") return override;
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }

  // 1. User-Agent Client Hints (modern Chromium browsers)
  const uaData = (navigator as Navigator & { userAgentData?: NavigatorUAData })
    .userAgentData;
  if (uaData && typeof uaData.mobile === "boolean" && uaData.mobile) {
    return false;
  }

  // 2. Legacy User-Agent fallback
  const ua = navigator.userAgent || "";
  if (/android|webos|iphone|ipad|ipod|blackberry|iemobile|opera mini|mobile/i.test(ua)) {
    return false;
  }

  // 3. iPadOS reporting MacIntel with multi-touch
  if (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) {
    return false;
  }

  // 4. Viewport and pointer capability (must positively confirm desktop)
  if (typeof window.matchMedia !== "function") {
    return false;
  }
  const isNarrowViewport = window.matchMedia("(max-width: 767px)").matches;
  const isCoarseOnlyTouch = window.matchMedia(
    "(hover: none) and (pointer: coarse)"
  ).matches;
  const hasFinePointer = window.matchMedia("(pointer: fine)").matches;

  return !isNarrowViewport && !isCoarseOnlyTouch && hasFinePointer;
}

export interface ExtractAudioOptions {
  onStatus?: (msg: string) => void;
  signal?: AbortSignal;
}

type FFmpegInstance = import("@ffmpeg/ffmpeg").FFmpeg;

let ffmpegPromise: Promise<FFmpegInstance> | null = null;

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("Ekstraksi audio dibatalkan.", "AbortError");
  }
}

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf(".");
  if (idx === -1) return ".mp4";
  const ext = name.slice(idx).toLowerCase().replace(/[^a-z0-9.]/g, "");
  return ext.length >= 2 && ext.length <= 6 ? ext : ".mp4";
}

function toAudioFileName(videoName: string): string {
  const base = videoName.replace(/\.[^.]+$/, "").trim() || "roleplay";
  return `${base}-audio.mp3`;
}

/**
 * Fetches a CDN asset with AbortSignal support and converts it into a Blob URL.
 * Unlike @ffmpeg/util's toBlobURL, this aborts immediately when Stop is pressed.
 */
async function fetchBlobURL(
  url: string,
  mimeType: string,
  signal?: AbortSignal
): Promise<string> {
  throwIfAborted(signal);
  const res = await fetch(url, { signal });
  if (!res.ok) {
    throw new Error(`Gagal mengunduh komponen audio (${res.status}).`);
  }
  const buffer = await res.arrayBuffer();
  throwIfAborted(signal);
  const blob = new Blob([buffer], { type: mimeType });
  return URL.createObjectURL(blob);
}

async function loadFFmpeg(
  onStatus?: (msg: string) => void,
  signal?: AbortSignal
): Promise<FFmpegInstance> {
  throwIfAborted(signal);
  if (!ffmpegPromise) {
    ffmpegPromise = (async () => {
      onStatus?.("Menyiapkan ekstraktor audio ringan...");
      const { FFmpeg } = await import("@ffmpeg/ffmpeg");
      throwIfAborted(signal);

      const ffmpeg = new FFmpeg();
      let coreURL: string | null = null;
      let wasmURL: string | null = null;

      const onAbortLoad = () => {
        try {
          ffmpeg.terminate();
        } catch {
          // Ignore terminate errors during cancellation
        }
        ffmpegPromise = null;
      };
      signal?.addEventListener("abort", onAbortLoad, { once: true });

      try {
        [coreURL, wasmURL] = await Promise.all([
          fetchBlobURL(
            `${FFMPEG_CORE_BASE_URL}/ffmpeg-core.js`,
            "text/javascript",
            signal
          ),
          fetchBlobURL(
            `${FFMPEG_CORE_BASE_URL}/ffmpeg-core.wasm`,
            "application/wasm",
            signal
          ),
        ]);
        throwIfAborted(signal);

        await ffmpeg.load({ coreURL, wasmURL }, { signal });
        throwIfAborted(signal);
        return ffmpeg;
      } catch (err) {
        try {
          ffmpeg.terminate();
        } catch {
          // Ignore terminate errors
        }
        throw err;
      } finally {
        signal?.removeEventListener("abort", onAbortLoad);
        if (coreURL) URL.revokeObjectURL(coreURL);
        if (wasmURL) URL.revokeObjectURL(wasmURL);
      }
    })().catch((err) => {
      ffmpegPromise = null;
      throw err;
    });
  }
  return ffmpegPromise;
}

/**
 * Lazily loads single-thread FFmpeg.wasm 0.13.0 ESM (no COOP/COEP headers
 * required) and extracts lightweight mono speech-clear MP3 audio from a video.
 */
export async function extractAudioOnDesktop(
  file: File,
  options?: ExtractAudioOptions
): Promise<File> {
  const { onStatus, signal } = options ?? {};
  throwIfAborted(signal);

  if (!isDesktopCapable()) {
    throw new Error("Ekstraksi audio lokal hanya tersedia di perangkat desktop.");
  }

  const ffmpeg = await loadFFmpeg(onStatus, signal);
  throwIfAborted(signal);

  const { fetchFile } = await import("@ffmpeg/util");
  throwIfAborted(signal);

  const runToken = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const inputName = `input-${runToken}${getFileExtension(file.name)}`;
  const outputName = `output-${runToken}.mp3`;

  const onAbort = () => {
    try {
      ffmpeg.terminate();
    } catch {
      // Ignore terminate errors during cancellation
    }
    ffmpegPromise = null;
  };
  signal?.addEventListener("abort", onAbort, { once: true });

  try {
    onStatus?.("Mengekstrak audio dari video (Mode Cepat desktop)...");
    const inputData = await fetchFile(file);
    throwIfAborted(signal);

    await ffmpeg.writeFile(inputName, inputData, { signal });
    throwIfAborted(signal);

    // Mono, 16 kHz, 64 kbps MP3 — clear for speech without aggressive filtering
    const exitCode = await ffmpeg.exec(
      [
        "-i",
        inputName,
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-b:a",
        "64k",
        "-f",
        "mp3",
        outputName,
      ],
      -1,
      { signal }
    );
    throwIfAborted(signal);

    if (exitCode !== 0) {
      throw new Error("Format video ini tidak dapat diekstrak audionya.");
    }

    const outputData = await ffmpeg.readFile(outputName, "binary", { signal });
    throwIfAborted(signal);

    if (!(outputData instanceof Uint8Array) || outputData.byteLength === 0) {
      throw new Error("Hasil ekstraksi audio kosong.");
    }

    const safeCopy = new Uint8Array(outputData);
    return new File([safeCopy], toAudioFileName(file.name), {
      type: "audio/mpeg",
    });
  } finally {
    signal?.removeEventListener("abort", onAbort);
    // Clean up virtual FS temp files (best effort)
    try {
      await ffmpeg.deleteFile(inputName);
    } catch {
      // Ignore cleanup errors
    }
    try {
      await ffmpeg.deleteFile(outputName);
    } catch {
      // Ignore cleanup errors
    }
  }
}
