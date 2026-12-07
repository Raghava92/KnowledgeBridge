-- A removed model goes to Trash first (hidden, disabled, restorable); only "delete permanently" drops the row.
ALTER TABLE models ADD COLUMN deleted_at TIMESTAMPTZ;
