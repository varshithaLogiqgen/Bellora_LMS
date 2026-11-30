BEGIN;

-- Allow note and video_link kinds for chapter materials
ALTER TABLE public.institute_chapter_materials
  DROP CONSTRAINT IF EXISTS institute_chapter_materials_kind_check;

ALTER TABLE public.institute_chapter_materials
  ADD CONSTRAINT institute_chapter_materials_kind_check
  CHECK (kind IN ('document', 'video', 'note', 'video_link'));

-- File columns become optional (only required for file-based kinds)
ALTER TABLE public.institute_chapter_materials
  ALTER COLUMN stored_filename DROP NOT NULL,
  ALTER COLUMN mime_type DROP NOT NULL;

ALTER TABLE public.institute_chapter_materials
  DROP CONSTRAINT IF EXISTS institute_chapter_materials_file_size_check;

ALTER TABLE public.institute_chapter_materials
  ALTER COLUMN file_size DROP NOT NULL;

-- New content columns
ALTER TABLE public.institute_chapter_materials
  ADD COLUMN IF NOT EXISTS note_body  text,
  ADD COLUMN IF NOT EXISTS video_url  text,
  ADD COLUMN IF NOT EXISTS position   integer NOT NULL DEFAULT 0 CHECK (position >= 0);

-- Integrity: each kind must have its required columns populated
ALTER TABLE public.institute_chapter_materials
  ADD CONSTRAINT institute_chapter_materials_content_check CHECK (
    (kind IN ('document', 'video')
      AND stored_filename IS NOT NULL
      AND mime_type       IS NOT NULL
      AND file_size       IS NOT NULL
      AND file_size > 0)
    OR
    (kind = 'note'
      AND note_body IS NOT NULL
      AND char_length(trim(note_body)) > 0)
    OR
    (kind = 'video_link'
      AND video_url IS NOT NULL
      AND char_length(trim(video_url)) > 0)
  );

COMMIT;
