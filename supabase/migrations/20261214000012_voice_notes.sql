-- Voice notes in task comments (WhatsApp-style).
-- The audio file itself lives in Google Drive (or Supabase Storage when Drive is off) like any
-- other task file; these two columns let the player show the length and waveform instantly.
alter table public.task_attachments
  add column if not exists duration_ms integer
    check (duration_ms is null or duration_ms between 0 and 3600000),
  add column if not exists waveform smallint[]
    check (waveform is null or cardinality(waveform) <= 64);

comment on column public.task_attachments.duration_ms is 'Length of an audio/video attachment (voice notes), in milliseconds';
comment on column public.task_attachments.waveform is 'Voice-note waveform: up to 64 bar heights, 0–100';
