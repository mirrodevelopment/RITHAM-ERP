-- V7: Work Type option for orders (Hand Work / Machine Work / Hand & Machine Work)
ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS work_type VARCHAR(50);
