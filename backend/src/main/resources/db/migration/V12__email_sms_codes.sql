-- Phase 8, second half: e-mail sign-in codes, SMS second factor, verified phone and recovery e-mail, and the workspace
-- rule that disables passwords and requires e-mail codes plus a second factor.

ALTER TABLE user_security ADD COLUMN email_code_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE user_security ADD COLUMN phone TEXT;
ALTER TABLE user_security ADD COLUMN recovery_email TEXT;
ALTER TABLE user_security DROP CONSTRAINT user_security_mfa_check;
ALTER TABLE user_security ADD CONSTRAINT user_security_mfa_check CHECK (mfa IN ('off', 'totp', 'passkey', 'sms'));

ALTER TABLE security_policy ADD COLUMN force_email_mfa BOOLEAN NOT NULL DEFAULT FALSE;

-- Every code send is recorded (a hash of the destination, never the address or number) so sending can be limited per
-- destination and overall: it stops e-mail and SMS bombing and caps what SMS can cost.
CREATE TABLE security_code_sends (
  id BIGSERIAL PRIMARY KEY,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'sms')),
  destination_key TEXT NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX security_code_sends_idx ON security_code_sends(destination_key, sent_at);
CREATE INDEX security_code_sends_time_idx ON security_code_sends(sent_at);
