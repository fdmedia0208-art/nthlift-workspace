-- New attachment section: "Project files" — links to the raw material for a task
-- (e.g. Google Drive folders with the photos / videos to edit). Kept apart from
-- "Reference" (inspiration / examples).
alter type public.attachment_section add value if not exists 'project' before 'reference';
