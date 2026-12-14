"use client";

import { useActionState, useState } from "react";
import { markDispatchedAction, type DispatchState } from "@/app/actions/escrow";
import { SubmitButton } from "@/components/SubmitButton";

const initialState: DispatchState = {};
const MAX_PHOTOS = 5;

export function DispatchForm({ reference }: { reference: string }) {
  const [state, formAction] = useActionState(
    markDispatchedAction,
    initialState
  );
  const [photoCount, setPhotoCount] = useState(0);
  const [videoName, setVideoName] = useState<string | null>(null);

  const tooManyPhotos = photoCount > MAX_PHOTOS;
  const canSubmit = photoCount > 0 && !tooManyPhotos;

  return (
    <form action={formAction} className="mt-3 flex flex-col gap-3">
      <input type="hidden" name="reference" value={reference} />

      <div>
        <p className="text-[11px] text-slate-500">
          Add up to {MAX_PHOTOS} clear photos of the actual packaged item
          (showing the order reference if you can) — these are your main
          evidence if the buyer later opens a dispute. Blurry, dark, reused
          or screenshotted photos are rejected automatically. Take a new
          photo or choose existing ones from your gallery.
        </p>
        <input
          type="file"
          name="photos"
          accept="image/*"
          multiple
          required
          onChange={(e) => setPhotoCount(e.target.files?.length ?? 0)}
          className="mt-1.5 w-full text-xs text-slate-600"
        />
        {photoCount > 0 && (
          <p className={`mt-1 text-[11px] ${tooManyPhotos ? "text-rose-600" : "text-slate-500"}`}>
            {photoCount} photo{photoCount === 1 ? "" : "s"} selected
            {tooManyPhotos ? ` — please select at most ${MAX_PHOTOS}` : ""}
          </p>
        )}
      </div>

      <div>
        <p className="text-[11px] text-slate-500">
          Optional: add a short video for extra proof (e.g. an unboxing or
          handover clip).
        </p>
        <input
          type="file"
          name="video"
          accept="video/mp4,video/quicktime"
          onChange={(e) => setVideoName(e.target.files?.[0]?.name ?? null)}
          className="mt-1.5 w-full text-xs text-slate-600"
        />
        {videoName && <p className="mt-1 truncate text-[11px] text-slate-500">{videoName}</p>}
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
