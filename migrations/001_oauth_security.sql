create table if not exists oauth_meta (
  key text primary key,
  value text not null
);

insert into oauth_meta (key, value)
values ('revocation_epoch_ms', '0')
on conflict (key) do nothing;

create table if not exists oauth_token_families (
  family_id text primary key,
  client_id text not null,
  revoked boolean not null default false,
  created_at_ms bigint not null
);

create table if not exists oauth_refresh_tokens (
  jti text primary key,
  family_id text not null,
  client_id text not null,
  status text not null,
  expires_at bigint not null
);

create table if not exists oauth_revoked_jti (
  jti text primary key,
  family_id text,
  expires_at bigint not null
);

create table if not exists oauth_used_codes (
  jti text primary key,
  expires_at bigint not null
);

create table if not exists oauth_authorize_attempts (
  ip text primary key,
  failures integer not null default 0,
  locked_until bigint not null default 0,
  window_started bigint not null
);

create index if not exists oauth_refresh_tokens_family_id_idx
  on oauth_refresh_tokens (family_id);
