
-- =====================================================
-- REPAIR SHOP ORDER TRACKER
-- SEED DATA - STAFF ACCOUNTS
-- =====================================================

-- 1. ADMINISTRATOR + 4 TECHNICIANS
BEGIN;
INSERT INTO users (name, email, password_hash, role)
VALUES
(
    'System Administrator',
    'admin@repairshop.test',
    '$2b$10$dBZ0Sz/p5LxZu0.Cc3KAMOmcXjyrhY9HCLs7GzQRw0Y5ru5wWdhUC',
    'admin'
),
(
    'Ahmed Hassan',
    'ahmed.phone@repairshop.test',
    '$2b$10$dBZ0Sz/p5LxZu0.Cc3KAMOmcXjyrhY9HCLs7GzQRw0Y5ru5wWdhUC',
    'technician'
),
(
    'Omar Ali',
    'omar.laptop@repairshop.test',
    '$2b$10$dBZ0Sz/p5LxZu0.Cc3KAMOmcXjyrhY9HCLs7GzQRw0Y5ru5wWdhUC',
    'technician'
),
(
    'Youssef Mahmoud',
    'youssef.tablet@repairshop.test',
    '$2b$10$dBZ0Sz/p5LxZu0.Cc3KAMOmcXjyrhY9HCLs7GzQRw0Y5ru5wWdhUC',
    'technician'
),
(
    'Karim Mostafa',
    'karim.console@repairshop.test',
    '$2b$10$dBZ0Sz/p5LxZu0.Cc3KAMOmcXjyrhY9HCLs7GzQRw0Y5ru5wWdhUC',
    'technician'
)
ON CONFLICT (email) DO NOTHING;


-- 2. TECHNICIAN PROFILES

INSERT INTO technicians (
    user_id,
    specialization,
    max_active_jobs,
    is_available
)
SELECT
    u.id,
    v.specialization,
    v.max_active_jobs,
    v.is_available
FROM (
    VALUES
        ('ahmed.phone@repairshop.test', 'phone', 2, TRUE),
        ('omar.laptop@repairshop.test', 'laptop', 4, TRUE),
        ('youssef.tablet@repairshop.test', 'tablet', 4, FALSE),
        ('karim.console@repairshop.test', 'console', 3, TRUE)
) AS v(email, specialization, max_active_jobs, is_available)
JOIN users u ON u.email = v.email
ON CONFLICT (user_id) DO NOTHING;


-- =====================================================
-- 3. CUSTOMERS
-- =====================================================

INSERT INTO customers (name, phone, email)
SELECT v.name, v.phone, v.email
FROM (
    VALUES
        ('Mariam Adel', '01010000001', 'mariam@example.test'),
        ('Hassan Ibrahim', '01010000002', 'hassan@example.test'),
        ('Nour Samir', '01010000003', 'nour@example.test'),
        ('Salma Khaled', '01010000004', 'salma@example.test'),
        ('Yassin Tarek', '01010000005', 'yassin@example.test'),
        ('Farida Ahmed', '01010000006', 'farida@example.test')
) AS v(name, phone, email)
WHERE NOT EXISTS (
    SELECT 1
    FROM customers c
    WHERE c.phone = v.phone
);


-- =====================================================
-- 4. REPAIR ORDERS
-- =====================================================

INSERT INTO repair_orders (
    tracking_code,
    customer_id,
    technician_id,
    device_type,
    device_model,
    serial_number,
    issue_description,
    priority,
    status,
    initial_estimate,
    is_warranty,
    due_at,
    created_at,
    collected_at
)
SELECT
    v.tracking_code,
    c.id,
    t.id,
    v.device_type,
    v.device_model,
    v.serial_number,
    v.issue_description,
    v.priority,
    v.status,
    v.initial_estimate,
    v.is_warranty,
    v.due_at,
    v.created_at,
    v.collected_at
FROM (
    VALUES
   ('REP-1001', '01010000001', 'phone', 'iPhone 13',
 'SN-PHONE-001', 'Screen not responding', 'High',
 'collected', 1500.00, FALSE,
 NOW() - INTERVAL '15 days', NOW() - INTERVAL '25 days',
 NOW() - INTERVAL '10 days',
 'ahmed.phone@repairshop.test'),

    ('REP-1002', '01010000002', 'phone', 'Samsung S22',
     'SN-PHONE-002', 'Battery drains quickly', 'Medium',
     'in_repair', 800.00, FALSE,
     NOW() + INTERVAL '2 days', NOW() - INTERVAL '2 days', NULL,
     'ahmed.phone@repairshop.test'),

    ('REP-1003', '01010000003', 'laptop', 'Dell Inspiron',
     'SN-LAPTOP-001', 'Laptop overheating', 'High',
     'awaiting_approval', 2000.00, FALSE,
     NOW() + INTERVAL '3 days', NOW() - INTERVAL '1 day', NULL,
     'omar.laptop@repairshop.test'),

    ('REP-1004', '01010000004', 'laptop', 'HP Pavilion',
     'SN-LAPTOP-002', 'Keyboard replacement', 'Low',
     'received', 500.00, FALSE,
     NOW() + INTERVAL '5 days', NOW(), NULL,
     'omar.laptop@repairshop.test'),

    ('REP-1005', '01010000005', 'tablet', 'iPad Air',
     'SN-TABLET-001', 'Charging port damaged', 'Medium',
     'returned_unrepaired', 600.00, FALSE,
     NOW() - INTERVAL '3 days', NOW() - INTERVAL '7 days', NULL,
     NULL),

    ('REP-1006', '01010000006', 'console', 'PlayStation 5',
     'SN-CONSOLE-001', 'Console does not start', 'High',
     'cancelled', 1200.00, FALSE,
     NOW() + INTERVAL '4 days', NOW() - INTERVAL '1 day', NULL,
     NULL),

    ('REP-1007', '01010000001', 'phone', 'iPhone 14',
 'SN-PHONE-003', 'Camera not working', 'Medium',
 'ready_for_pickup', 900.00, FALSE,
 NOW() - INTERVAL '1 day', NOW() - INTERVAL '3 days', NULL,
 'ahmed.phone@repairshop.test'),

    ('REP-1008', '01010000002', 'laptop', 'Lenovo ThinkPad',
     'SN-LAPTOP-003', 'Hard drive issue', 'High',
     'collected', 1800.00, FALSE,
     NOW() - INTERVAL '2 days', NOW() - INTERVAL '8 days',
     NOW() - INTERVAL '1 day',
     'omar.laptop@repairshop.test'),

    ('REP-1009', '01010000003', 'tablet', 'Samsung Tab S8',
     'SN-TABLET-002', 'Touchscreen issue', 'Low',
     'diagnosing', 400.00, FALSE,
     NOW() + INTERVAL '5 days', NOW() - INTERVAL '1 day', NULL,
     NULL),

    ('REP-1010', '01010000004', 'console', 'Xbox Series X',
     'SN-CONSOLE-002', 'Controller connection issue', 'Medium',
     'received', 350.00, FALSE,
     NOW() + INTERVAL '6 days', NOW(), NULL,
     'karim.console@repairshop.test'),

    ('REP-1011', '01010000005', 'phone', 'iPhone 13',
     'SN-PHONE-001', 'Previous phone repair warranty check', 'Low',
     'collected', 0.00, TRUE,
     NOW() - INTERVAL '10 days', NOW() - INTERVAL '35 days',
     NOW() - INTERVAL '20 days',
     'ahmed.phone@repairshop.test'),

    ('REP-1012', '01010000006', 'laptop', 'MacBook Air',
     'SN-LAPTOP-004', 'Trackpad not working', 'High',
     'in_repair', 1600.00, FALSE,
     NOW() + INTERVAL '3 days', NOW() - INTERVAL '2 days', NULL,
     'omar.laptop@repairshop.test')
) AS v(
    tracking_code, customer_phone, device_type, device_model,
    serial_number, issue_description, priority, status,
    initial_estimate, is_warranty, due_at, created_at,
    collected_at, technician_email
)
JOIN customers c ON c.phone = v.customer_phone
LEFT JOIN users u ON u.email = v.technician_email
LEFT JOIN technicians t ON t.user_id = u.id
WHERE NOT EXISTS (
    SELECT 1
    FROM repair_orders existing
    WHERE existing.tracking_code = v.tracking_code
);


-- =====================================================
-- 5. STATUS HISTORY
-- Initial status record for every seeded repair order
-- =====================================================

INSERT INTO status_history (
    order_id,
    changed_by,
    from_status,
    to_status,
    changed_at
)
SELECT
    ro.id,
    u.id,
    NULL,
    ro.status,
    ro.created_at
FROM repair_orders ro
CROSS JOIN users u
WHERE u.email = 'admin@repairshop.test'
AND ro.tracking_code BETWEEN 'REP-1001' AND 'REP-1012'
AND NOT EXISTS (
    SELECT 1
    FROM status_history sh
    WHERE sh.order_id = ro.id
      AND sh.from_status IS NULL
);


-- =====================================================
-- 6. QUOTES
-- =====================================================

INSERT INTO quotes (
    order_id,
    diagnosis,
    parts_cost,
    labour_hours,
    labour_rate,
    tax,
    total,
    exceeds_estimate,
    decision,
    decided_at
)
SELECT
    ro.id,
    'Cooling fan replacement and internal cleaning required',
    1200.00,
    2.00,
    300.00,
    210.00,
    2010.00,
    TRUE,
    'pending',
    NULL
FROM repair_orders ro
WHERE ro.tracking_code = 'REP-1003'
AND NOT EXISTS (
    SELECT 1
    FROM quotes q
    WHERE q.order_id = ro.id
);


-- =====================================================
-- 7. RATINGS
-- =====================================================

INSERT INTO ratings (
    order_id,
    technician_id,
    score,
    comment
)
SELECT
    ro.id,
    ro.technician_id,
    5,
    'Excellent service. The repair was completed successfully.'
FROM repair_orders ro
WHERE ro.tracking_code = 'REP-1008'
AND ro.status = 'collected'
AND ro.technician_id IS NOT NULL
AND NOT EXISTS (
    SELECT 1
    FROM ratings r
    WHERE r.order_id = ro.id
);
COMMIT;