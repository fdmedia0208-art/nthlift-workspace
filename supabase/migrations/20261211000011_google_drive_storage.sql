-- =====================================================================
-- Google Drive file storage
-- Task uploads go to the company's Google Drive (one connected account)
-- instead of Supabase Storage. The Drive refresh token lives in Vault and
-- is readable only by the server (service role). Files stay private in
-- Drive and are streamed through the app after a permission check.
-- An attachment stored in Drive has storage_path '<task_id>/gdrive/<drive_file_id>/<file name>'.
-- =====================================================================

alter table public.company_settings add column if not exists drive_enabled boolean not null default false;
alter table public.company_settings add column if not exists drive_account_email text;

-- Folder ids we created in Drive: 'root', 'client:<uuid>', 'client:none', 'task:<uuid>'
create table if not exists public.drive_folders (
  key text primary key,
  folder_id text not null,
  created_at timestamptz not null default now()
);
alter table public.drive_folders enable row level security;   -- no policies: server (service role) only
revoke all on public.drive_folders from anon, authenticated;

create or replace function public.save_google_drive_connection(p_refresh_token text, p_email text, p_root_folder text)
returns void language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if coalesce(p_refresh_token, '') = '' then raise exception 'Missing refresh token'; end if;
  if to_regnamespace('vault') is null then raise exception 'Supabase Vault is not available'; end if;
  execute $q$select id from vault.secrets where name = 'google_drive_refresh_token'$q$ into v_id;
  if v_id is null then
    execute $q$select vault.create_secret($1, 'google_drive_refresh_token', 'Google Drive file storage')$q$ using p_refresh_token;
  else
    execute $q$select vault.update_secret($1, $2)$q$ using v_id, p_refresh_token;
  end if;
  -- a different Google account has different folders
  if (select drive_account_email from public.company_settings where id = 1) is distinct from p_email then
    delete from public.drive_folders where key is not null;   -- WHERE needed: the API blocks unconditioned deletes
  end if;
  insert into public.drive_folders (key, folder_id) values ('root', p_root_folder)
  on conflict (key) do update set folder_id = excluded.folder_id;
  update public.company_settings set drive_enabled = true, drive_account_email = p_email, updated_at = now() where id = 1;
end $$;

create or replace function public.get_google_drive_credentials()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_token text;
begin
  if to_regnamespace('vault') is null then return '{}'::jsonb; end if;
  execute $q$select decrypted_secret from vault.decrypted_secrets where name = 'google_drive_refresh_token'$q$ into v_token;
  return jsonb_build_object(
    'refresh_token', v_token,
    'root_folder', (select folder_id from public.drive_folders where key = 'root'),
    'email', (select drive_account_email from public.company_settings where id = 1));
end $$;

create or replace function public.disconnect_google_drive()
returns void language plpgsql security definer set search_path = public as $$
begin
  if to_regnamespace('vault') is not null then
    execute $q$delete from vault.secrets where name = 'google_drive_refresh_token'$q$;
  end if;
  update public.company_settings set drive_enabled = false, updated_at = now() where id = 1;
end $$;

revoke execute on function public.save_google_drive_connection(text, text, text), public.get_google_drive_credentials(),
  public.disconnect_google_drive() from public, anon, authenticated;
grant execute on function public.save_google_drive_connection(text, text, text), public.get_google_drive_credentials(),
  public.disconnect_google_drive() to service_role;
grant select, insert, update, delete on public.drive_folders to service_role;
