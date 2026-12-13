interface ChatVideo {
  readonly id: string;
  readonly mime: string;
  readonly size: number;
  // Older messages sent a contact sheet and kept the video for local playback.
  readonly file?: true;
  readonly duration?: number;
  readonly posterId?: string;
}

// The renderer receives opaque identifiers for images and videos.
interface ChatImage {
  readonly video?: ChatVideo;
  readonly id: string;
  readonly name: string;
  readonly encodedLength?: number;
}

interface Request<Params, Response> { params: Params; response: Response; }

interface AttachmentRequests {
  pickAttachments: Request<undefined, ChatImage[]>;
  readImage: Request<{ id: string; }, string>;
  readMarkdownImage: Request<{ threadId: string; path: string; }, string>;
  stageImage: Request<{ name: string; dataUrl: string; }, ChatImage>;
  beginVideo: Request<{ name: string; size: number; mime: string; }, string>;
  appendVideo: Request<{ id: string; offset: number; base64: string; }, void>;
  finishVideo: Request<{ id: string; }, ChatImage>;
  readVideo: Request<{ id: string; offset: number; }, string>;
  holdVideo: Request<{ id: string; }, void>;
  releaseVideo: Request<{ id: string; }, void>;
}

export type { AttachmentRequests, ChatImage, ChatVideo, Request };
