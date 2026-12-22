create table if not exists line_messages (
  id bigserial primary key,
  line_message_id text unique,
  source_type text not null,
  group_id text,
  group_name text,
  user_id text,
  sender_name text,
  message_type text not null default 'text',
  text text not null default '',
  timestamp_ms bigint not null,
  created_at timestamptz not null default now()
);

create index if not exists line_messages_timestamp_ms_idx
  on line_messages (timestamp_ms desc);

create index if not exists line_messages_group_id_timestamp_ms_idx
  on line_messages (group_id, timestamp_ms desc);

create index if not exists line_messages_user_id_timestamp_ms_idx
  on line_messages (user_id, timestamp_ms desc);
