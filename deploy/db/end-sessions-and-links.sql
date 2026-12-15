-- Ends every session and every open invitation, password-reset and second-step setup link of a
-- restored database, so that none from before the backup can be used again. An end already set
-- is kept.
update public.sessions set ended_at = now() where ended_at is null;
update public.invitations set ended_at = now() where ended_at is null;
update public.password_resets set ended_at = now() where ended_at is null;
update public.second_step_links set ended_at = now() where ended_at is null;
