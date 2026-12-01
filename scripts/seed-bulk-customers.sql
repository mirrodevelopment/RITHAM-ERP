-- ============================================================================
-- Ritham ERP — Bulk Realistic Customer & Order Seed Script
-- Creates 250 customers (9830000001..9830000250), each with:
--   - 2 to 4 garment measurement profiles (customer_measurements)
--   - 5 to 8 active orders across PENDING & production stages
--   - 2 to 3 completed orders (DELIVERED, fully paid & delivered)
--   - Matching order_garment_items, order_measurements, order_payments & order_deliveries
-- Idempotent & append-safe: skips any customer mobile already present.
-- ============================================================================

BEGIN;

DO $$
DECLARE
    v_customer_count INT := 250;
    v_branch_id      BIGINT;

    v_first_names TEXT[] := ARRAY[
        'Aarthi','Abirami','Aishwarya','Akila','Amudha','Ananya','Anitha','Archana','Aruna','Bhavani',
        'Brinda','Chitra','Deepa','Deepika','Devaki','Devi','Dharani','Divya','Durga','Eswari',
        'Gayathri','Geetha','Gowri','Hema','Hemalatha','Indira','Janani','Jayashree','Kalaivani','Kalpana',
        'Kamatchi','Kanchana','Karpagam','Karthika','Kaveri','Kavitha','Keerthana','Kiruba','Kokila','Lakshmi',
        'Lavanya','Madhumitha','Mahalakshmi','Malathi','Mallika','Manimegalai','Meena','Meenakshi','Mythili','Nandhini',
        'Nirmala','Nithya','Padma','Pavithra','Poornima','Prabha','Priya','Radha','Radhika','Rajalakshmi',
        'Rajeswari','Ramya','Ranjani','Rashmi','Revathi','Rohini','Sandhya','Sangeetha','Saranya','Sathya',
        'Selvi','Shanthi','Sharmila','Sindhu','Sivagami','Sneha','Sornam','Soundarya','Subha','Subhashini',
        'Suganya','Sujatha','Sumathi','Sundari','Swathi','Tamilarasi','Thamarai','Thenmozhi','Uma','Usha',
        'Vaishnavi','Valli','Vanathi','Vani','Vasantha','Vidya','Vijaya','Vimala','Yamuna','Yogeshwari'
    ];

    v_last_names TEXT[] := ARRAY[
        'Arumugam','Balasubramanian','Chandrasekar','Dhanasekaran','Elangovan','Ganapathi','Gopalakrishnan','Govindarajan',
        'Harishankar','Jagadeesan','Kailasam','Kannan','Karthikeyan','Krishnan','Kumaravel','Lakshmanan',
        'Madhavan','Manickam','Murugesan','Muthukumar','Nagarajan','Natarajan','Natesan','Palaniappan',
        'Palanisamy','Pandi','Paramasivam','Parthasarathy','Ponnusamy','Prabhakaran','Raghavan','Rajagopal',
        'Rajendran','Ramachandran','Ramakrishnan','Ramasamy','Ranganathan','Sankar','Santhanam','Saravanan',
        'Selvakumar','Selvam','Senthilkumar','Shanmugam','Sivakumar','Srinivasan','Subramanian','Sundaram',
        'Suresh','Thangavel','Thirumalai','Thiagarajan','Vaidyanathan','Velmurugan','Venkatesh','Vigneshwaran'
    ];

    v_active_statuses TEXT[] := ARRAY[
        'PENDING',
        'DESIGNING',
        'LINING',
        'HAND_MACHINE_WORK',
        'INITIAL_IRONING',
        'CUTTING',
        'STRETCHING',
        'STITCHING',
        'HEMMING',
        'FINAL_IRONING',
        'QUALITY_CHECK',
        'READY_TO_DELIVERY'
    ];

    v_pay_modes  TEXT[] := ARRAY['UPI', 'CASH', 'CARD', 'BANK_TRANSFER'];
    v_linings    TEXT[] := ARRAY['Pure Cotton', 'Soft Cotton', 'Silk Cotton', 'Satin', 'Full Crepe', 'None'];
    v_work_types TEXT[] := ARRAY['Hand Work', 'Machine Work', 'Hand & Machine Work', NULL];
    v_garments   TEXT[] := ARRAY['BLOUSE', 'CHUDI', 'FROCK', 'HALF_SAREE'];

    i              INT;
    v_mobile       VARCHAR(15);
    v_name         VARCHAR(100);
    v_cust_created TIMESTAMP;
    v_active_cnt   INT;
    v_done_cnt     INT;
    v_total_cnt    INT;
    v_exists       BOOLEAN;

    j              INT;
    v_seq          BIGINT;
    v_order_num    VARCHAR(30);
    v_order_id     BIGINT;
    v_order_date   TIMESTAMP;
    v_deliv_date   TIMESTAMP;
    v_status       VARCHAR(50);
    v_pay_status   VARCHAR(30);
    v_pay_mode     VARCHAR(30);
    v_lining       VARCHAR(50);
    v_work_type    VARCHAR(50);

    v_g1           VARCHAR(30);
    v_g2           VARCHAR(30);
    v_multi_garment BOOLEAN;
    v_garment_str  VARCHAR(50);

    v_q1           INT;
    v_q2           INT;
    v_p1a          NUMERIC(12,2);
    v_p1b          NUMERIC(12,2);
    v_p2a          NUMERIC(12,2);
    v_sub1         NUMERIC(12,2);
    v_sub2         NUMERIC(12,2);
    v_json1        TEXT;
    v_json2        TEXT;

    v_total_amt    NUMERIC(12,2);
    v_discount_amt NUMERIC(12,2);
    v_net_amt      NUMERIC(12,2);
    v_adv_amt      NUMERIC(12,2);
    v_paid_amt     NUMERIC(12,2);
    v_rem_amt      NUMERIC(12,2);

    v_emp_id       BIGINT;
    v_emp_name     VARCHAR(100);
    v_deliv_emp_id BIGINT;

    v_bust         INT;
    v_waist        INT;
    v_len          INT;
    v_msr_json     TEXT;
    v_garment_idx  INT;
    v_g_cur        VARCHAR(30);
    v_fn_idx       INT;
    v_ln_idx       INT;
BEGIN
    SELECT id INTO v_branch_id
    FROM branches
    WHERE is_active = TRUE
    ORDER BY id
    LIMIT 1;

    -- Pick a delivery/dispatch employee for completed order_deliveries rows
    SELECT id INTO v_deliv_emp_id
    FROM employees
    WHERE is_active = TRUE AND stage IN ('DELIVERY', 'READY_TO_DELIVERY')
    ORDER BY id
    LIMIT 1;

    IF v_deliv_emp_id IS NULL THEN
        SELECT id INTO v_deliv_emp_id FROM employees ORDER BY id LIMIT 1;
    END IF;

    FOR i IN 1..v_customer_count LOOP
        v_mobile := '983' || lpad(i::text, 7, '0');

        SELECT EXISTS(SELECT 1 FROM customers WHERE customer_mobile = v_mobile) INTO v_exists;
        IF v_exists THEN
            CONTINUE;
        END IF;

        v_fn_idx := 1 + ((i * 7 + 3) % array_length(v_first_names, 1));
        v_ln_idx := 1 + ((i * 11 + 5) % array_length(v_last_names, 1));
        v_name := v_first_names[v_fn_idx] || ' ' || v_last_names[v_ln_idx];
        v_cust_created := NOW() - ((15 + (i % 30)) || ' days')::interval - ((i % 9) || ' hours')::interval;

        v_active_cnt := 5 + floor(random() * 4)::INT; -- 5 to 8 active orders
        v_done_cnt   := 2 + floor(random() * 2)::INT; -- 2 to 3 completed orders
        v_total_cnt  := v_active_cnt + v_done_cnt;

        INSERT INTO customers (customer_mobile, customer_name, total_orders, created_at)
        VALUES (v_mobile, v_name, v_total_cnt, v_cust_created);

        -- Seed realistic body sizing profiles for 2 to 4 garment types per customer
        v_bust  := 34 + (i % 9);      -- 34..42
        v_waist := v_bust - 4;
        v_len   := 38 + (i % 6);

        FOR v_garment_idx IN 1..(2 + (i % 3)) LOOP
            v_g_cur := v_garments[v_garment_idx];
            IF v_g_cur = 'BLOUSE' THEN
                v_msr_json := json_build_object(
                    'LTH', (13.5 + (i % 3) * 0.5)::text,
                    'SHO', '14',
                    'H.S.', '6.5',
                    'H.L.', '10',
                    'H.LO', '11',
                    'AK', '15',
                    'AM', '12',
                    'BN', '8.5',
                    'FN', '6',
                    'DP-1', '9.5',
                    'DP-2', '11',
                    'B-1', v_bust::text,
                    'B-2', (v_bust + 2)::text,
                    'B-3', v_waist::text,
                    'F.HOOK', 'No',
                    'B.HOOK', 'Hook & Knot',
                    'LINING', 'Pure Cotton',
                    'AV.', 'Piping & Tassels',
                    'SARI', 'Falls & Pico'
                )::text;
            ELSE
                v_msr_json := json_build_object(
                    'F.N.', '6',
                    'B.N.', '7',
                    'H.B.', (v_bust - 1.5)::text,
                    'L', v_len::text,
                    'S.S.', '18',
                    'S.L.', '16',
                    'S.LO', '10.5',
                    'AM', '13',
                    'B', v_bust::text,
                    'H', (v_bust + 3)::text,
                    'T.S.', '21',
                    'P.L.', '38',
                    'S.', '24',
                    'L.', '12',
                    'S.CUT', 'Straight',
                    'LNG', 'Full',
                    'SHALL', 'Matching',
                    'B.D.', CASE WHEN v_g_cur = 'CHUDI' THEN 'Palazzo' ELSE 'Chudi Pant' END
                )::text;
            END IF;

            INSERT INTO customer_measurements (
                customer_mobile, customer_name, garment_type, lining, measurements_json, notes, created_at, updated_at
            ) VALUES (
                v_mobile,
                v_name,
                v_g_cur,
                CASE WHEN (i + v_garment_idx) % 3 = 0 THEN 'WITHOUT_LINING' ELSE 'WITH_LINING' END,
                v_msr_json,
                'Standard bespoke studio measurements',
                v_cust_created,
                v_cust_created
            )
            ON CONFLICT (customer_mobile, garment_type) DO NOTHING;
        END LOOP;

        -- Seed Active Orders (5 to 8) + Completed Orders (2 to 3)
        FOR j IN 1..v_total_cnt LOOP
            IF j <= v_active_cnt THEN
                -- Active order across PENDING & active floor stages
                v_status := v_active_statuses[1 + (((i * 3) + j - 1) % array_length(v_active_statuses, 1))];
                v_order_date := NOW() - ((floor(random() * 14))::INT || ' days')::interval
                                      - ((floor(random() * 10))::INT || ' hours')::interval
                                      - ((floor(random() * 59))::INT || ' minutes')::interval;
                v_deliv_date := NOW() + (((1 + floor(random() * 12))::INT) || ' days')::interval;
            ELSE
                -- Completed / Delivered order
                v_status := 'DELIVERED';
                v_order_date := NOW() - (((8 + floor(random() * 22))::INT) || ' days')::interval
                                      - ((floor(random() * 10))::INT || ' hours')::interval;
                v_deliv_date := LEAST(NOW() - '2 hours'::interval, v_order_date + (((3 + floor(random() * 6))::INT) || ' days')::interval);
            END IF;

            -- Order number via sequence
            v_seq := nextval('order_number_seq');
            v_order_num := 'ORD-' || to_char(v_order_date, 'YYYYMMDD') || '-' || lpad(v_seq::text, 4, '0');

            -- Garments & per-unit itemization
            v_g1 := v_garments[1 + ((i + j) % 4)];
            v_multi_garment := ((i + j) % 4 = 0);
            v_q1 := CASE WHEN ((i + j) % 5 = 0) THEN 2 ELSE 1 END;
            v_p1a := CASE v_g1
                WHEN 'BLOUSE'     THEN 850 + ((i + j) % 5) * 150
                WHEN 'CHUDI'      THEN 1450 + ((i + j) % 4) * 200
                WHEN 'FROCK'      THEN 1800 + ((i + j) % 4) * 250
                ELSE                   2600 + ((i + j) % 4) * 350
            END;
            IF v_q1 = 2 THEN
                v_p1b := v_p1a + 150;
                v_sub1 := v_p1a + v_p1b;
                v_json1 := json_build_array(v_p1a, v_p1b)::text;
            ELSE
                v_sub1 := v_p1a;
                v_json1 := json_build_array(v_p1a)::text;
            END IF;

            IF v_multi_garment THEN
                v_g2 := v_garments[1 + ((i + j + 1) % 4)];
                IF v_g2 = v_g1 THEN
                    v_g2 := v_garments[1 + ((i + j + 2) % 4)];
                END IF;
                v_q2 := 1;
                v_p2a := CASE v_g2
                    WHEN 'BLOUSE'     THEN 900 + ((i + j) % 4) * 150
                    WHEN 'CHUDI'      THEN 1500 + ((i + j) % 3) * 200
                    WHEN 'FROCK'      THEN 1900 + ((i + j) % 3) * 200
                    ELSE                   2700 + ((i + j) % 3) * 300
                END;
                v_sub2 := v_p2a;
                v_json2 := json_build_array(v_p2a)::text;
                v_garment_str := v_g1 || ', ' || v_g2;
                v_total_amt := v_sub1 + v_sub2;
            ELSE
                v_g2 := NULL;
                v_sub2 := 0;
                v_garment_str := v_g1;
                v_total_amt := v_sub1;
            END IF;

            v_lining    := v_linings[1 + ((i + j) % array_length(v_linings, 1))];
            v_work_type := v_work_types[1 + ((i + j) % array_length(v_work_types, 1))];
            v_pay_mode  := v_pay_modes[1 + ((i + j) % array_length(v_pay_modes, 1))];

            v_discount_amt := CASE WHEN ((i + j) % 6 = 0) THEN 100.00 ELSE 0.00 END;
            v_net_amt      := GREATEST(0, v_total_amt - v_discount_amt);

            -- Payment breakdown aligned with active vs completed status
            IF v_status = 'DELIVERED' THEN
                v_pay_status := 'PAID';
                v_adv_amt    := round(v_net_amt * 0.50, 0);
                v_paid_amt   := v_net_amt;
            ELSE
                IF (i + j) % 5 = 0 THEN
                    v_pay_status := 'PAID';
                    v_adv_amt    := v_net_amt;
                    v_paid_amt   := v_net_amt;
                ELSIF (i + j) % 4 = 1 THEN
                    v_pay_status := 'PENDING';
                    v_adv_amt    := 0;
                    v_paid_amt   := 0;
                ELSE
                    v_pay_status := 'PARTIAL';
                    v_adv_amt    := round(v_net_amt * 0.45, 0);
                    v_paid_amt   := v_adv_amt;
                END IF;
            END IF;

            -- Assigned floor employee for stage
            v_emp_id := NULL;
            v_emp_name := NULL;
            SELECT id, full_name INTO v_emp_id, v_emp_name
            FROM employees
            WHERE is_active = TRUE
              AND stage = CASE
                  WHEN v_status = 'DELIVERED' THEN 'DELIVERY'
                  WHEN v_status = 'PENDING'   THEN 'DESIGNING'
                  ELSE v_status
              END
            ORDER BY ((id + i + j) % 7), id
            LIMIT 1;

            IF v_emp_id IS NULL THEN
                SELECT id, full_name INTO v_emp_id, v_emp_name
                FROM employees
                WHERE is_active = TRUE AND employee_code NOT IN ('EMP-001','EMP-002','EMP-003','EMP-004')
                ORDER BY id
                LIMIT 1;
            END IF;

            INSERT INTO customer_orders (
                order_number, customer_mobile, order_date, delivery_date,
                status, payment_status, payment_mode,
                total_amount, advance_amount, paid_amount, discount_amount,
                assigned_employee_id, assigned_employee_name,
                garment_type, lining, work_type, source, receiver_name,
                branch_id, version, created_at, updated_at
            ) VALUES (
                v_order_num, v_mobile, v_order_date, v_deliv_date,
                v_status, v_pay_status, CASE WHEN v_paid_amt > 0 THEN v_pay_mode ELSE 'CASH' END,
                v_total_amt, v_adv_amt, v_paid_amt, v_discount_amt,
                v_emp_id, v_emp_name,
                v_garment_str, v_lining, v_work_type, 'ERP',
                CASE WHEN v_status = 'DELIVERED' THEN v_name ELSE NULL END,
                v_branch_id, 0, v_order_date, CASE WHEN v_status = 'DELIVERED' THEN v_deliv_date ELSE v_order_date END
            )
            RETURNING id INTO v_order_id;

            -- Order garment items (V6)
            INSERT INTO order_garment_items (order_id, garment_type, quantity, unit_prices_json, subtotal_amount, created_at)
            VALUES (v_order_id, v_g1, v_q1, v_json1, v_sub1, v_order_date);

            IF v_multi_garment THEN
                INSERT INTO order_garment_items (order_id, garment_type, quantity, unit_prices_json, subtotal_amount, created_at)
                VALUES (v_order_id, v_g2, v_q2, v_json2, v_sub2, v_order_date);
            END IF;

            -- Order measurements snapshot
            INSERT INTO order_measurements (order_id, garment_type, measurements_json, created_at)
            VALUES (
                v_order_id,
                v_g1,
                COALESCE(
                    (SELECT measurements_json FROM customer_measurements WHERE customer_mobile = v_mobile AND garment_type = v_g1 LIMIT 1),
                    json_build_object('B', v_bust::text, 'L', v_len::text)::text
                ),
                v_order_date
            );

            IF v_multi_garment THEN
                INSERT INTO order_measurements (order_id, garment_type, measurements_json, created_at)
                VALUES (
                    v_order_id,
                    v_g2,
                    COALESCE(
                        (SELECT measurements_json FROM customer_measurements WHERE customer_mobile = v_mobile AND garment_type = v_g2 LIMIT 1),
                        json_build_object('B', v_bust::text, 'L', v_len::text)::text
                    ),
                    v_order_date
                );
            END IF;

            -- Payments ledger entries
            IF v_adv_amt > 0 THEN
                INSERT INTO order_payments (order_id, payment_type, payment_method, amount, payment_date)
                VALUES (
                    v_order_id,
                    CASE WHEN v_adv_amt >= v_net_amt THEN 'FINAL' ELSE 'ADVANCE' END,
                    v_pay_mode,
                    v_adv_amt,
                    v_order_date
                );
            END IF;

            v_rem_amt := GREATEST(0, v_paid_amt - v_adv_amt);
            IF v_rem_amt > 0 THEN
                INSERT INTO order_payments (order_id, payment_type, payment_method, amount, payment_date)
                VALUES (
                    v_order_id,
                    'FINAL',
                    v_pay_mode,
                    v_rem_amt,
                    CASE WHEN v_status = 'DELIVERED' THEN v_deliv_date ELSE v_order_date END
                );
            END IF;

            -- Delivery ledger entry for completed/delivered orders
            IF v_status = 'DELIVERED' THEN
                INSERT INTO order_deliveries (order_id, delivery_date, delivered_by, is_delivered, receipt_printed)
                VALUES (v_order_id, v_deliv_date, COALESCE(v_emp_id, v_deliv_emp_id), TRUE, TRUE);
            END IF;
        END LOOP;
    END LOOP;
END $$;

COMMIT;
