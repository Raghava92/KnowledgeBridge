-- Code mistakes (authenticator, SMS, e-mail, backup codes) have their own, more generous limit than password mistakes.
ALTER TABLE login_attempts ADD COLUMN code_failures INT NOT NULL DEFAULT 0;

-- Whether the second factor follows each way of signing in. On by default; a person may switch a method off in
-- Settings > Security unless the workspace locks the rule on. Reminders about unfinished security setup are on by default.
ALTER TABLE user_security ADD COLUMN second_factor_password BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE user_security ADD COLUMN second_factor_passkey BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE user_security ADD COLUMN second_factor_email BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE user_security ADD COLUMN reminders_enabled BOOLEAN NOT NULL DEFAULT TRUE;
