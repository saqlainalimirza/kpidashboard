-- Additive. NOT applied to production; run only after the column type is
-- confirmed to be the public.lead_status enum (see report). If leads.status is
-- plain text or has a CHECK constraint, adjust instead.
ALTER TYPE public.lead_status ADD VALUE IF NOT EXISTS 'cancelled';
