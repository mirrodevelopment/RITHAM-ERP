-- ============================================================================
-- Ritham ERP — Add Cancelled Orders & Single-Garment Multi-Quantity Orders
-- 1. Inserts 40 realistic CANCELLED orders (REFUNDED, PARTIALLY_REFUNDED & PENDING)
--    with cancel_reason, refund_amount, refund_mode, cancelled_at & REFUND payments.
-- 2. Upgrades ~90 single-garment orders (including top recent orders) to quantity 3..5
--    with itemized per-piece unit_prices_json & synchronized payments.
-- Idempotent: checks existing cancelled marker & multi-quantity target orders.
-- ============================================================================

BEGIN;

DO $$
DECLARE
    v_existing_cancelled INT;
    v_branch_id          BIGINT;
    v_seq                BIGINT;
    v_order_num          VARCHAR(30);
    v_order_id           BIGINT;

    v_reasons TEXT[] := ARRAY[
        'Customer postponed event date',
        'Fabric color mismatch — rescheduled',
        'Design style change requested by customer',
        'Duplicate order booking cancelled',
        'Customer requested urgent timeline not feasible'
    ];
    v_garments TEXT[] := ARRAY['BLOUSE', 'CHUDI', 'FROCK', 'HALF_SAREE'];
    v_modes    TEXT[] := ARRAY['UPI', 'CASH', 'CARD', 'BANK_TRANSFER'];
    v_linings  TEXT[] := ARRAY['Pure Cotton', 'Soft Cotton', 'Silk Cotton', 'Satin'];

    c_rec       RECORD;
    v_idx       INT := 0;
    v_garment   VARCHAR(30);
    v_qty       INT;
    v_p_base    NUMERIC(12,2);
    v_prices    NUMERIC(12,2)[];
    v_prices_json TEXT;
    v_total     NUMERIC(12,2);
    v_adv       NUMERIC(12,2);
    v_refund    NUMERIC(12,2);
    v_paid_rem  NUMERIC(12,2);
    v_pay_stat  VARCHAR(30);
    v_mode      VARCHAR(30);
    v_reason    VARCHAR(255);
    v_ord_dt    TIMESTAMP;
    v_del_dt    TIMESTAMP;
    v_can_dt    TIMESTAMP;
    v_emp_id    BIGINT;
    v_emp_name  VARCHAR(100);

    o_rec       RECORD;
    k           INT;
BEGIN
    SELECT id INTO v_branch_id FROM branches WHERE is_active = TRUE ORDER BY id LIMIT 1;

    -- ── Part 1: Add 40 Cancelled Orders across seeded customers ──────────────
    SELECT COUNT(*) INTO v_existing_cancelled
    FROM customer_orders
    WHERE status = 'CANCELLED' AND customer_mobile BETWEEN '9830000001' AND '9830000250';

    IF v_existing_cancelled = 0 THEN
        SELECT id, full_name INTO v_emp_id, v_emp_name
        FROM employees
        WHERE is_active = TRUE AND employee_code NOT IN ('EMP-001','EMP-002','EMP-003','EMP-004')
        ORDER BY id
        LIMIT 1;

        FOR c_rec IN
            SELECT customer_mobile, customer_name
            FROM customers
            WHERE customer_mobile BETWEEN '9830000001' AND '9830000040'
            ORDER BY customer_mobile
        LOOP
            v_idx := v_idx + 1;
            v_seq := nextval('order_number_seq');
            v_ord_dt := NOW() - ((v_idx % 12) || ' days')::interval - ((v_idx % 8) || ' hours')::interval;
            v_del_dt := v_ord_dt + '6 days'::interval;
            v_can_dt := NOW() - ((v_idx * 3) || ' minutes')::interval;
            v_order_num := 'ORD-' || to_char(v_ord_dt, 'YYYYMMDD') || '-' || lpad(v_seq::text, 4, '0');

            v_garment := v_garments[1 + (v_idx % 4)];
            v_qty := CASE WHEN v_idx % 3 = 0 THEN 2 ELSE 1 END;
            v_p_base := CASE v_garment
                WHEN 'BLOUSE'     THEN 1100
                WHEN 'CHUDI'      THEN 1650
                WHEN 'FROCK'      THEN 2100
                ELSE                   2850
            END;
            v_total := v_p_base * v_qty;
            v_mode  := v_modes[1 + (v_idx % 4)];
            v_reason := v_reasons[1 + (v_idx % array_length(v_reasons, 1))];

            IF v_idx % 3 = 1 THEN
                -- Full advance paid & fully refunded
                v_adv := round(v_total * 0.50, 0);
                v_refund := v_adv;
                v_paid_rem := 0;
                v_pay_stat := 'REFUNDED';
            ELSIF v_idx % 3 = 2 THEN
                -- Partial advance paid & partially refunded
                v_adv := round(v_total * 0.50, 0);
                v_refund := round(v_adv * 0.60, 0);
                v_paid_rem := v_adv - v_refund;
                v_pay_stat := 'PARTIALLY_REFUNDED';
            ELSE
                -- Cancelled before any payment
                v_adv := 0;
                v_refund := 0;
                v_paid_rem := 0;
                v_pay_stat := 'PENDING';
            END IF;

            IF v_qty = 2 THEN
                v_prices_json := json_build_array(v_p_base, v_p_base)::text;
            ELSE
                v_prices_json := json_build_array(v_p_base)::text;
            END IF;

            INSERT INTO customer_orders (
                order_number, customer_mobile, order_date, delivery_date,
                status, payment_status, payment_mode,
                total_amount, advance_amount, paid_amount, discount_amount,
                refund_amount, refund_mode, cancel_reason, cancelled_at,
                assigned_employee_id, assigned_employee_name,
                garment_type, lining, source, branch_id, version, created_at, updated_at
            ) VALUES (
                v_order_num, c_rec.customer_mobile, v_ord_dt, v_del_dt,
                'CANCELLED', v_pay_stat, v_mode,
                v_total, v_adv, v_paid_rem, 0.00,
                v_refund, CASE WHEN v_refund > 0 THEN v_mode ELSE NULL END, v_reason, v_can_dt,
                v_emp_id, v_emp_name,
                v_garment, v_linings[1 + (v_idx % 4)], 'ERP', v_branch_id, 0, v_ord_dt, v_can_dt
            )
            RETURNING id INTO v_order_id;

            INSERT INTO order_garment_items (order_id, garment_type, quantity, unit_prices_json, subtotal_amount, created_at)
            VALUES (v_order_id, v_garment, v_qty, v_prices_json, v_total, v_ord_dt);

            INSERT INTO order_measurements (order_id, garment_type, measurements_json, created_at)
            VALUES (
                v_order_id,
                v_garment,
                COALESCE(
                    (SELECT measurements_json FROM customer_measurements WHERE customer_mobile = c_rec.customer_mobile AND garment_type = v_garment LIMIT 1),
                    '{"B":"38","L":"40"}'
                ),
                v_ord_dt
            );

            IF v_adv > 0 THEN
                INSERT INTO order_payments (order_id, payment_type, payment_method, amount, payment_date)
                VALUES (v_order_id, 'ADVANCE', v_mode, v_adv, v_ord_dt);
            END IF;

            IF v_refund > 0 THEN
                INSERT INTO order_payments (order_id, payment_type, payment_method, amount, payment_date)
                VALUES (v_order_id, 'REFUND', v_mode, -v_refund, v_can_dt);
            END IF;

            UPDATE customers
            SET total_orders = total_orders + 1
            WHERE customer_mobile = c_rec.customer_mobile;
        END LOOP;
    END IF;

    -- ── Part 2: Upgrade ~90 single-garment orders to Multi-Quantity (3 to 5 pieces) ──
    v_idx := 0;
    FOR o_rec IN
        SELECT co.id, co.garment_type, co.status, co.payment_status, co.payment_mode, co.discount_amount, co.order_date, co.updated_at
        FROM customer_orders co
        JOIN order_garment_items ogi ON ogi.order_id = co.id
        WHERE co.customer_mobile BETWEEN '9830000001' AND '9830000250'
          AND co.garment_type NOT LIKE '%,%'
          AND co.status <> 'CANCELLED'
          AND (SELECT COUNT(*) FROM order_garment_items x WHERE x.order_id = co.id) = 1
        GROUP BY co.id, co.garment_type, co.status, co.payment_status, co.payment_mode, co.discount_amount, co.order_date, co.updated_at
        HAVING MAX(ogi.quantity) < 3
        ORDER BY co.id DESC
        LIMIT 90
    LOOP
        v_idx := v_idx + 1;
        v_garment := TRIM(o_rec.garment_type);
        v_qty := 3 + (v_idx % 3); -- 3, 4, or 5 pieces of the single garment
        v_p_base := CASE v_garment
            WHEN 'BLOUSE'     THEN 900
            WHEN 'CHUDI'      THEN 1400
            WHEN 'FROCK'      THEN 1750
            ELSE                   2400
        END;

        v_prices := ARRAY[]::NUMERIC(12,2)[];
        v_total := 0;
        FOR k IN 1..v_qty LOOP
            v_prices := array_append(v_prices, v_p_base + ((k - 1) * 100));
            v_total  := v_total + (v_p_base + ((k - 1) * 100));
        END LOOP;
        v_prices_json := to_json(v_prices)::text;

        UPDATE order_garment_items
        SET quantity = v_qty,
            unit_prices_json = v_prices_json,
            subtotal_amount = v_total
        WHERE order_id = o_rec.id;

        v_paid_rem := GREATEST(0, v_total - COALESCE(o_rec.discount_amount, 0));
        IF o_rec.status = 'DELIVERED' OR o_rec.payment_status = 'PAID' THEN
            v_adv := round(v_paid_rem * 0.50, 0);
            UPDATE customer_orders
            SET total_amount = v_total,
                advance_amount = v_adv,
                paid_amount = v_paid_rem,
                payment_status = 'PAID'
            WHERE id = o_rec.id;

            DELETE FROM order_payments WHERE order_id = o_rec.id;
            INSERT INTO order_payments (order_id, payment_type, payment_method, amount, payment_date)
            VALUES
                (o_rec.id, 'ADVANCE', COALESCE(o_rec.payment_mode, 'UPI'), v_adv, o_rec.order_date),
                (o_rec.id, 'FINAL',   COALESCE(o_rec.payment_mode, 'UPI'), v_paid_rem - v_adv, COALESCE(o_rec.updated_at, o_rec.order_date));
        ELSIF o_rec.payment_status = 'PARTIAL' THEN
            v_adv := round(v_paid_rem * 0.45, 0);
            UPDATE customer_orders
            SET total_amount = v_total,
                advance_amount = v_adv,
                paid_amount = v_adv
            WHERE id = o_rec.id;

            DELETE FROM order_payments WHERE order_id = o_rec.id;
            INSERT INTO order_payments (order_id, payment_type, payment_method, amount, payment_date)
            VALUES (o_rec.id, 'ADVANCE', COALESCE(o_rec.payment_mode, 'CASH'), v_adv, o_rec.order_date);
        ELSE
            UPDATE customer_orders
            SET total_amount = v_total,
                advance_amount = 0,
                paid_amount = 0
            WHERE id = o_rec.id;
        END IF;
    END LOOP;
END $$;

COMMIT;
