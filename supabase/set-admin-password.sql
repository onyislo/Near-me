do $reset$
declare
  matched_accounts integer;
begin
  update auth.users
  set encrypted_password = '$2b$12$yuuNo22m/9KwhCS6fCemw.1E4EBxZ2qoMz3pj2hBQO/CgJWsJ3ZqG',
      updated_at = now()
  where lower(email) = 'admin@nearme.co.ke' and not is_sso_user;

  get diagnostics matched_accounts = row_count;
  if matched_accounts <> 1 then
    raise exception 'Expected exactly one password account for admin@nearme.co.ke';
  end if;
end;
$reset$;
