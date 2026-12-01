-- V5: Dedicated User Credentials & Quick Login Table
-- Centralizes synced usernames, encrypted current & previous passwords (System Admin only),
-- and DB-backed Quick Login metadata without keeping raw credentials in frontend code.

CREATE TABLE IF NOT EXISTS user_credentials (
    id                      BIGSERIAL     PRIMARY KEY,
    employee_id             BIGINT        NOT NULL UNIQUE REFERENCES employees(id) ON DELETE CASCADE,
    username                VARCHAR(50)   NOT NULL,
    display_label           VARCHAR(100),
    role_tone               VARCHAR(30),
    is_quick_login          BOOLEAN       NOT NULL DEFAULT FALSE,
    quick_login_order       INT           NOT NULL DEFAULT 100,
    encrypted_password      VARCHAR(512),
    encrypted_old_password  VARCHAR(512),
    password_updated_at     TIMESTAMP,
    created_at              TIMESTAMP     NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMP     NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_credentials_username ON user_credentials(username);
CREATE INDEX IF NOT EXISTS idx_user_credentials_quick    ON user_credentials(is_quick_login, quick_login_order);

-- Populate rows for all existing employees from the database
INSERT INTO user_credentials (
    employee_id, username, display_label, role_tone, is_quick_login, quick_login_order
)
SELECT
    e.id,
    COALESCE(e.username, e.mobile_number),
    CASE e.employee_code
        WHEN 'EMP-001' THEN 'System Administrator'
        WHEN 'EMP-002' THEN 'Operations Manager'
        WHEN 'EMP-003' THEN 'Order Desk'
        WHEN 'EMP-004' THEN 'Production Floor'
        ELSE e.full_name
    END,
    CASE r.name
        WHEN 'ROLE_ADMIN'               THEN 'admin'
        WHEN 'ROLE_RECEPTION'           THEN 'reception'
        WHEN 'ROLE_PRODUCTION_EMPLOYEE' THEN 'production'
        WHEN 'ROLE_OPERATIONS_MANAGER'  THEN 'manager'
        ELSE 'staff'
    END,
    CASE WHEN e.employee_code IN ('EMP-001', 'EMP-002', 'EMP-003', 'EMP-004') THEN TRUE ELSE FALSE END,
    CASE e.employee_code
        WHEN 'EMP-001' THEN 1
        WHEN 'EMP-003' THEN 2
        WHEN 'EMP-004' THEN 3
        WHEN 'EMP-002' THEN 4
        ELSE 100
    END
FROM employees e
JOIN roles r ON r.id = e.role_id
WHERE NOT EXISTS (
    SELECT 1 FROM user_credentials uc WHERE uc.employee_id = e.id
);

-- Copy any already-captured encrypted_password from employees into user_credentials (PostgreSQL & H2 compatible)
UPDATE user_credentials uc
SET encrypted_password = (
    SELECT e.encrypted_password FROM employees e WHERE e.id = uc.employee_id
)
WHERE uc.encrypted_password IS NULL
  AND EXISTS (
    SELECT 1 FROM employees e WHERE e.id = uc.employee_id AND e.encrypted_password IS NOT NULL
);
