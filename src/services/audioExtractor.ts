const FFMPEG_CORE_BASE_URL =
  "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/esm";

/**
 * Checks whether the current device is suitable for client-side FFmpeg.wasm
 * audio extraction (desktop viewport + fine pointer). Mobile devices return
 * false so FFmpeg is never downloaded or invoked there.
 */
export function isDesktopCapable(override?: boolean): boolean {
  if (typeof override === "boolean") return override;
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  const isNarrowViewport = window.matchMedia("(max-width: 767px)").matches;
  const isCoarseOnlyTouch = window.matchMedia(
    "(hover: none) and (pointer: coarse)"
  ).matches;
  return !isNarrowViewport && !isCoarseOnlyTouch;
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

async function loadFFmpeg(
  onStatus?: (msg: string) => void,
  signal?: AbortSignal
): Promise<FFmpegInstance> {
  throwIfAborted(signal);
  if (!ffmpegPromise) {
    ffmpegPromise = (async () => {
      onStatus?.("Menyiapkan ekstraktor audio ringan...");
      const [{ FFmpeg }, { toBlobURL }] = await Promise.all([
        import("@ffmpeg/ffmpeg"),
        import("@ffmpeg/util"),
      ]);
      throwIfAborted(signal);

      const ffmpeg = new FFmpeg();
      const [coreURL, wasmURL] = await Promise.all([
        toBlobURL(`${FFMPEG_CORE_BASE_URL}/ffmpeg-core.js`, "text/javascript"),
        toBlobURL(`${FFMPEG_CORE_BASE_URL}/ffmpeg-core.wasm`, "application/wasm"),
      ]);
      throwIfAborted(signal);

      await ffmpeg.load({ coreURL, wasmURL });
      return ffmpeg;
    })().catch((err) => {
      ffmpegPromise = null;
      throw err;
    });
  }
  return ffmpegPromise;
}

/**
 * Lazily loads single-thread FFmpeg.wasm (no COOP/COEP headers required)
 * and extracts lightweight mono speech-clear MP3 audio from a video file.
 */
export async function extractAudioOnDesktop(
  file: File,
  options?: ExtractAudioOptions
): Promise<File> {
  const { onStatus, signal } = options ?? {};
  throwIfAborted(signal);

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

    await ffmpeg.writeFile(inputName, inputData);
    throwIfAborted(signal);

    // Mono, 16 kHz, 64 kbps MP3 — clear for speech without aggressive filtering
    const exitCode = await ffmpeg.exec([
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
    ]);
    throwIfAborted(signal);

    if (exitCode !== 0) {
      throw new Error("Ekstraksi audio gagal dijalankan.");
    }

    const outputData = await ffmpeg.readFile(outputName);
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
