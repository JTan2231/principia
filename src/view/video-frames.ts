interface VideoFrames {
  readonly duration: number;
  readonly poster: string;
  readonly sheet: string;
}

interface FrameLayout {
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly cellWidth: number;
  readonly cellHeight: number;
  readonly columns: number;
}

const nextFrame = 1;
const minimumPixels = 1;
const maxFrames = 9;
const framesPerSecond = 4;
const tileSize = 640;
const labelWidth = 170;
const labelHeight = 36;
const labelInset = 9;
const jpegQuality = 0.85;
const half = 0.5;
const frameTimeout = 15_000;
const secondsPerMinute = 60;
const secondDigits = 2;
const millisecondDigits = 3;
const millisecondsPerSecond = 1000;
const wholeSecond = 1;

const videoTime = (seconds: number, precise = false): string => {
  const minutes = Math.floor(seconds / secondsPerMinute);
  const part = String(Math.floor(seconds % secondsPerMinute)).padStart(secondDigits, "0");
  const time = `${String(minutes)}:${part}`;
  if (!precise && seconds >= wholeSecond) { return time; }
  const milliseconds = Math.floor(seconds * millisecondsPerSecond) % millisecondsPerSecond;
  return `${time}.${String(milliseconds).padStart(millisecondDigits, "0")}`;
};

const canvasFor = (width: number, height: number): CanvasRenderingContext2D => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) { throw new Error("Could not prepare video frames."); }
  return context;
};

const frameLayout = (width: number, height: number, count: number): FrameLayout => {
  const scale = Math.min(tileSize / width, tileSize / height);
  const frameWidth = Math.max(minimumPixels, Math.round(width * scale));
  const frameHeight = Math.max(minimumPixels, Math.round(height * scale));
  const columns = Math.ceil(Math.sqrt(count));
  const cellWidth = Math.max(labelWidth, frameWidth);
  const cellHeight = frameHeight + labelHeight;
  return { cellHeight, cellWidth, columns, frameHeight, frameWidth };
};

type Frames = Pick<VideoFrames, "poster" | "sheet">;
interface FrameGrid {
  readonly draw: (index: number) => void;
  readonly result: () => Frames;
}

// oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Canvas requires the decoder element as a frame source.
const frameGrid = (frame: HTMLVideoElement, count: number): FrameGrid => {
  const { cellHeight, cellWidth, columns, frameHeight, frameWidth } = frameLayout(frame.videoWidth, frame.videoHeight, count);
  const sheet = canvasFor(columns * cellWidth, Math.ceil(count / columns) * cellHeight);
  const poster = canvasFor(frameWidth, frameHeight);
  sheet.font = "bold 22px monospace";
  sheet.fillStyle = "white";
  const draw = (index: number): void => {
    const left = index % columns * cellWidth;
    const top = Math.floor(index / columns) * cellHeight;
    if (index === 0) { poster.drawImage(frame, 0, 0, frameWidth, frameHeight); }
    sheet.drawImage(frame, left + (cellWidth - frameWidth) * half, top, frameWidth, frameHeight);
    sheet.fillText(videoTime(frame.currentTime, true), left + labelInset, top + cellHeight - labelInset);
  };
  const result = (): Frames => ({
    poster: poster.canvas.toDataURL("image/jpeg", jpegQuality),
    sheet: sheet.canvas.toDataURL("image/jpeg", jpegQuality),
  });
  return { draw, result };
};

type MediaEvents = Readonly<Pick<HTMLVideoElement, "addEventListener">>;

const waitForFrame = async (video: MediaEvents, event: "loadeddata" | "seeked", name: string): Promise<void> =>
  // oxlint-disable-next-line promise/avoid-new -- WebKit signals completion and decode failures with media events.
  new Promise((resolve, reject) => {
    const listeners = new AbortController();
    const failed = (): void => { listeners.abort(); reject(new Error(`Could not decode ${name}. Choose a playable video file.`)); };
    const timeout = globalThis.setTimeout(failed, frameTimeout);
    const clear = (): void => { globalThis.clearTimeout(timeout); listeners.abort(); };
    video.addEventListener(event, () => { clear(); resolve(); }, { signal: listeners.signal });
    video.addEventListener("error", () => { clear(); failed(); }, { signal: listeners.signal });
  });

// oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Each seek changes currentTime on the same decoder.
const sample = async (video: HTMLVideoElement, name: string): Promise<VideoFrames> => {
  const { duration, videoWidth, videoHeight } = video;
  if (!Number.isFinite(duration) || duration <= 0 || videoWidth <= 0 || videoHeight <= 0) {
    throw new Error(`Choose a video with a readable picture and duration. Could not attach ${name}.`);
  }
  const count = Math.min(maxFrames, Math.ceil(duration * framesPerSecond));
  const grid = frameGrid(video, count);
  for (let index = 0; index < count; index += nextFrame) {
    video.currentTime = duration * (index + half) / count;
    // oxlint-disable-next-line eslint/no-await-in-loop -- Each seek must finish before drawing the next frame.
    await waitForFrame(video, "seeked", name);
    grid.draw(index);
  }
  return { duration, ...grid.result() };
};

const videoFrames = async (url: string, name: string): Promise<VideoFrames> => {
  const video = document.createElement("video");
  video.muted = true;
  video.preload = "auto";
  try {
    video.src = url;
    await waitForFrame(video, "loadeddata", name);
    return await sample(video, name);
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
};

export { videoFrames, videoTime };
