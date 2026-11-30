BEGIN;

CREATE TABLE IF NOT EXISTS public.institute_chapters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  title text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  position integer NOT NULL DEFAULT 0 CHECK (position >= 0),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'published')),
  created_by_user_id uuid NOT NULL REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT institute_chapters_batch_fk
    FOREIGN KEY (batch_id, organization_id)
    REFERENCES public.institute_batches(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT institute_chapters_id_batch_organization_unique
    UNIQUE (id, batch_id, organization_id),
  CONSTRAINT institute_chapters_published_title_check
    CHECK (status = 'draft' OR char_length(trim(title)) > 0)
);

CREATE INDEX IF NOT EXISTS institute_chapters_batch_position_idx
  ON public.institute_chapters (batch_id, position, id);

CREATE TABLE IF NOT EXISTS public.institute_chapter_materials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  chapter_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('document', 'video')),
  original_filename text NOT NULL,
  stored_filename text NOT NULL UNIQUE,
  mime_type text NOT NULL,
  file_size bigint NOT NULL CHECK (file_size > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT institute_chapter_materials_chapter_fk
    FOREIGN KEY (chapter_id, batch_id, organization_id)
    REFERENCES public.institute_chapters(id, batch_id, organization_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS institute_chapter_materials_chapter_idx
  ON public.institute_chapter_materials (chapter_id, created_at, id);

COMMIT;
