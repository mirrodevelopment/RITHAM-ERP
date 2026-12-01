-- V6: Per-garment quantity & individual per-unit pricing for orders
-- Stores each selected garment's piece count, ordered list of per-unit prices (supporting
-- distinct pricing for every individual piece), and computed subtotal amount.

CREATE TABLE IF NOT EXISTS order_garment_items (
    id               BIGSERIAL     PRIMARY KEY,
    order_id         BIGINT        NOT NULL REFERENCES customer_orders(id) ON DELETE CASCADE,
    garment_type     VARCHAR(100)  NOT NULL,
    quantity         INT           NOT NULL DEFAULT 1,
    unit_prices_json TEXT          NOT NULL DEFAULT '[]',
    subtotal_amount  NUMERIC(12,2) NOT NULL DEFAULT 0,
    created_at       TIMESTAMP     NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_garment_items_order_id ON order_garment_items(order_id);
