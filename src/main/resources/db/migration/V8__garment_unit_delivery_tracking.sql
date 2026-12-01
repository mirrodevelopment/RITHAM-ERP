-- V8: Per-unit garment delivery tracking on order_garment_items
-- Tracks delivered piece indices, receiver name, and timestamp so multi-count
-- and multi-garment orders can hand over separate units across multiple deliveries.

ALTER TABLE order_garment_items
    ADD COLUMN IF NOT EXISTS delivered_units_json TEXT NOT NULL DEFAULT '[]';
