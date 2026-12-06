export interface UploadRules {
  /** e.g. ['image/jpeg', 'image/png']; must be keys of SAFE_EXTENSIONS. */
  allowedMimes: string[];
  /** Bytes. */
  maxSize: number;
}

export interface ResizeOptions {
  width?: number;
  height?: number;
  fit?: 'cover' | 'contain' | 'fill';
}

export interface ConvertOptions {
  format: 'jpeg' | 'png' | 'webp' | 'avif';
  quality?: number;
}

export interface UploadOptions extends UploadRules {
  resize?: ResizeOptions;
  convert?: ConvertOptions;
}
