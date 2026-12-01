-- V3: Order Cancellation & Refund Audit Fields
ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS refund_amount NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS refund_mode   VARCHAR(30);
ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS cancel_reason VARCHAR(255);
ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS cancelled_at  TIMESTAMP;
