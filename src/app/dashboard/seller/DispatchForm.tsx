"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { markDispatchedAction, type DispatchState } from "@/app/actions/escrow";
import { SubmitButton } from "@/components/SubmitButton";

const initialState: DispatchState = {};
const MAX_PHOTOS = 5;

export function DispatchForm({ reference }: { reference: string }) {
  const [state, formAction] = useActionState(
    markDispatchedAction,
    initialState
  );
  const [photos, setPhotos] = useState<File[]>([]);
  const [photoPreviews, setPhotoPreviews] = useState<string[]>([]);
  const [video, setVideo] = useState<File | null>(null);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  // The input actually submitted with the form — its FileList is rebuilt
  // from `photos` below, since there is no browser API to construct a
  // FileList directly, only via DataTransfer. This is what lets a camera
  // shot and a gallery pick land in the same "photos" field.
  const photosCarrierRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const dt = new DataTransfer();
    photos.forEach((file) => dt.items.add(file));
    if (photosCarrierRef.current) {
      photosCarrierRef.current.files = dt.files;
    }
  }, [photos]);

  useEffect(() => {
    const urls = photos.map((file) => URL.createObjectURL(file));
    setPhotoPreviews(urls);
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, [photos]);

  const atPhotoLimit = photos.length >= MAX_PHOTOS;
  const canSubmit = photos.length > 0 || video !== null;

  function addPhotos(files: FileList | null) {
    if (!files || files.length === 0) return;
    setPhotos((prev) => [...prev, ...Array.from(files)].slice(0, MAX_PHOTOS));
  }

  function removePhoto(index: number) {
    setPhotos((prev) => prev.filter((_, i) => i !== index));
  }

  return (
    <form action={formAction} className="mt-3 flex flex-col gap-3">
      <input type="hidden" name="reference" value={reference} />

      <div>
        <p className="text-[11px] text-slate-500">
          Add up to {MAX_PHOTOS} clear photos of the actual packaged item
          (showing the order reference if you can) — these are your main
          evidence if the buyer later opens a dispute. Blurry, dark, reused
          or screenshotted photos are rejected automatically. A handover
          video works too — you don&apos;t need both.
        </p>

        {/* Hidden native pickers, triggered by the buttons below */}
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            addPhotos(e.target.files);
            e.target.value = "";
          }}
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            addPhotos(e.target.files);
            e.target.value = "";
          }}
        />
        {/* The real, submitted "photos" field — kept in sync via DataTransfer above */}
        <input ref={photosCarrierRef} type="file" name="photos" multiple className="hidden" />

        <div className="mt-2 flex gap-2">
          <button
            type="button"
            onClick={() => cameraInputRef.current?.click()}
            disabled={atPhotoLimit}
            className="flex-1 rounded-lg bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-50"
          >
            📷 Take Live Photo
          </button>
          <button
            type="button"
            onClick={() => galleryInputRef.current?.click()}
            disabled={atPhotoLimit}
            className="flex-1 rounded-lg bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-50"
          >
            🖼️ Choose from Gallery
          </button>
        </div>

        {photoPreviews.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-2">
            {photoPreviews.map((url, i) => (
              <div key={url} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element -- transient client-side preview of a just-selected file */}
                <img
                  src={url}
                  alt={`Dispatch photo ${i + 1}`}
                  className="h-16 w-16 rounded-lg object-cover ring-1 ring-slate-200"
                />
                <button
                  type="button"
                  onClick={() => removePhoto(i)}
                  aria-label={`Remove photo ${i + 1}`}
                  className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 text-xs leading-none text-white shadow"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}

        {photos.length > 0 && (
          <p className="mt-1 text-[11px] text-slate-500">
            {photos.length} photo{photos.length === 1 ? "" : "s"} selected
            {atPhotoLimit ? ` — limit of ${MAX_PHOTOS} reached` : ""}
          </p>
        )}
      </div>

      <div>
        <p className="text-[11px] text-slate-500">
          Record or upload a short handover video for extra proof (e.g. an
          unboxing or rider handover clip).
        </p>

        <input
          ref={videoInputRef}
          type="file"
          name="video"
          accept="video/*"
          className="hidden"
          onChange={(e) => setVideo(e.target.files?.[0] ?? null)}
        />

        <button
          type="button"
          onClick={() => videoInputRef.current?.click()}
          className="mt-2 w-full rounded-lg bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200"
        >
          🎥 Record / Upload Handover Video
        </button>

        {video && (
          <div className="mt-2 flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
            <span className="truncate text-[11px] text-slate-600">{video.name}</span>
            <button
              type="button"
              onClick={() => {
                setVideo(null);
                if (videoInputRef.current) videoInputRef.current.value = "";
              }}
              aria-label="Remove video"
              className="ml-2 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs leading-none text-white"
            >
              ×
            </button>
          </div>
        )}
      </div>

      <SubmitButton
        pendingText="Uploading…"
        variant="secondary"
        className="w-full px-3 py-1.5 text-xs"
        disabled={!canSubmit}
      >
        Mark Dispatched
      </SubmitButton>

      {state.error && (
        <p className="text-xs text-rose-600">{state.error}</p>
      )}
    </form>
  );
}
