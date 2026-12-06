-- =====================================================================
-- NthLift Workspace — phone push notifications (Web Push)
-- Each browser/phone that enables notifications stores a subscription.
-- When a notification row is inserted, the database calls the app's
-- /api/push endpoint (pg_net), which delivers it with Web Push.
-- Free: no third-party messaging service is involved.
-- =====================================================================

-- pg_net (Supabase) lets the database call the app; skipped where unavailable.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net with schema extensions;
  end if;
end $$;

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_success_at timestamptz,
  failure_count integer not null default 0
);
create index push_subscriptions_profile_idx on public.push_subscriptions (profile_id);

alter table public.notifications add column if not exists pushed_at timestamptz;

alter table public.push_subscriptions enable row level security;
create policy push_subs_read_own on public.push_subscriptions for select to authenticated
  using (profile_id = (select auth.uid()));
create policy push_subs_delete_own on public.push_subscriptions for delete to authenticated
  using (profile_id = (select auth.uid()));
revoke all on public.push_subscriptions from anon;
revoke insert, update on public.push_subscriptions from authenticated;
grant select, delete on public.push_subscriptions to authenticated;

-- Register this device for the signed-in user. A device that was used by
-- someone else before (shared phone) is moved to the current user.
create or replace function public.register_push_subscription(
  p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if coalesce(p_endpoint, '') !~ '^https://' or coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = '' then
    raise exception 'Invalid push subscription';
  end if;
  insert into public.push_subscriptions (profile_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update
    set profile_id = excluded.profile_id, p256dh = excluded.p256dh, auth = excluded.auth,
        user_agent = excluded.user_agent, failure_count = 0, created_at = now();
end $$;

revoke execute on function public.register_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.register_push_subscription(text, text, text, text) to authenticated;

-- Fire-and-forget webhook to the app. Never blocks or fails the notification insert.
-- Needs (on Supabase): pg_net + Vault secrets 'app_url' and 'push_webhook_secret'.
create or replace function public.dispatch_push_notification()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_url text;
  v_secret text;
begin
  if not exists (select 1 from public.push_subscriptions where profile_id = new.recipient_id) then
    return new;
  end if;
  if coalesce((select (notification_prefs->>'push')::boolean from public.profiles where id = new.recipient_id), true) = false then
    return new;
  end if;
  if to_regnamespace('net') is null or to_regnamespace('vault') is null then
    return new;   -- plain Postgres / local tests: push delivery not available
  end if;
  execute $q$select decrypted_secret from vault.decrypted_secrets where name = 'app_url'$q$ into v_url;
  execute $q$select decrypted_secret from vault.decrypted_secrets where name = 'push_webhook_secret'$q$ into v_secret;
  if v_url is null or v_secret is null then
    return new;
  end if;
  execute $q$select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 8000)$q$
    using rtrim(v_url, '/') || '/api/push',
          jsonb_build_object('notification_id', new.id),
          jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_secret);
  return new;
exception when others then
  return new;
end $$;

revoke execute on function public.dispatch_push_notification() from public, anon, authenticated;

create trigger trg_notifications_push after insert on public.notifications
  for each row execute function public.dispatch_push_notification();

-- The Web Push signing key lives in Vault; only the server (service role) can read it.
create or replace function public.get_push_config()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_key text;
begin
  if to_regnamespace('vault') is null then return '{}'::jsonb; end if;
  execute $q$select decrypted_secret from vault.decrypted_secrets where name = 'vapid_private_key'$q$ into v_key;
  return jsonb_build_object('vapid_private_key', v_key);
end $$;

revoke execute on function public.get_push_config() from public, anon, authenticated;
grant execute on function public.get_push_config() to service_role;

