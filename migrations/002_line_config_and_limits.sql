create table if not exists line_config (
  id integer primary key default 1,
  channel_access_token_enc text,
  destination_user_id_enc text,
  updated_at_ms bigint not null,
  constraint line_config_singleton check (id = 1)
);

create table if not exists oauth_register_attempts (
  bucket text primary key,
  hits integer not null default 0,
  window_started bigint not null,
  locked_until bigint not null default 0
);
