-- =====================================================
-- REPAIR SHOP ORDER TRACKER — SEED DATA (Team 02)
-- Original seed: Jomana Hany (PR #2). Review fixes: Shahd (RS- codes, due dates
-- from priority, full status paths, quote maths, warranty pair, notifications).
-- Safe to re-run: every insert skips rows that already exist.
-- Dates are relative to NOW(), so overdue/reminder states drift over the days —
-- re-run reset.sql → schema.sql → seed.sql before a demo.
--
-- LOGINS: 5 staff accounts, all with the same test password (ask the team
-- privately — it is NOT written in any file).
--   admin@repairshop.test           admin
--   ahmed.phone@repairshop.test     phone    max 2  available   (AT CAPACITY: 2/2)
--   omar.laptop@repairshop.test     laptop   max 4  available   (3/4)
--   youssef.tablet@repairshop.test  tablet   max 4  UNAVAILABLE (0 active)
--   karim.console@repairshop.test   console  max 3  available   (1/3)
-- Customers' phones are 0101000000N → tracking needs the last 4 digits, e.g. "0001".
--
-- TEST SCENARIOS (old code → new code)
--   REP-1001 → RS-7K4Q9P  collected 2 days ago, SN-PHONE-001, no rating yet  (warranty source; rate it)
--   REP-1002 → RS-P2VW6D  in_repair, phone (Ahmed)
--   REP-1003 → RS-3MX8TQ  awaiting_approval, quote 1,710.00 > estimate 1,500.00 (exceeds) — approve/reject test
--   REP-1004 → RS-9HJ3LC  OVERDUE: in_repair, Medium, created 6 days ago → due 2 days ago
--   REP-1005 → RS-QW4N7E  returned_unrepaired (from diagnosing)
--   REP-1006 → RS-T6B2KD  cancelled (from received)
--   REP-1007 → RS-H8N3RW  ready_for_pickup for 4 days → FIRST pickup reminder (> 3 days)
--   REP-1008 → RS-4ZC7MV  collected on time, rated 5 (Omar) — "already rated" 409 test
--   REP-1009 → RS-K2X9PB  received, tablet, unassigned → NO_TECHNICIAN_AVAILABLE (Youssef unavailable)
--   REP-1010 → RS-W5G8DT  diagnosing, console (Karim) — create-a-quote test
--   REP-1011 → RS-M3R6YH  WARRANTY: same customer + serial as RS-7K4Q9P, created after it was
--                          collected, is_warranty = true; unassigned phone → Ahmed AT_CAPACITY
--   REP-1012 → RS-B7F4NQ  ready_for_pickup for 8 days → SECOND reminder + possibly_abandoned.
--                          Also overdue (any device waiting 8 days is past its due date).
--   New order via API with serial SN-PHONE-001 → warranty detected (collected 2 days ago).
--   Notifications: one sent (RS-3MX8TQ quote_ready), one failed after 3 attempts
--   (RS-H8N3RW ready_for_pickup), one queued (RS-QW4N7E returned_unrepaired).
-- =====================================================

BEGIN;

-- =====================================================
-- 1. ADMINISTRATOR + 4 TECHNICIANS (same bcrypt hash = same test password)
-- =====================================================
INSERT INTO users (name, email, password_hash, role)
VALUES
    ('System Administrator', 'admin@repairshop.test',
     '$2b$10$dBZ0Sz/p5LxZu0.Cc3KAMOmcXjyrhY9HCLs7GzQRw0Y5ru5wWdhUC', 'admin'),
    ('Ahmed Hassan', 'ahmed.phone@repairshop.test',
     '$2b$10$dBZ0Sz/p5LxZu0.Cc3KAMOmcXjyrhY9HCLs7GzQRw0Y5ru5wWdhUC', 'technician'),
    ('Omar Ali', 'omar.laptop@repairshop.test',
     '$2b$10$dBZ0Sz/p5LxZu0.Cc3KAMOmcXjyrhY9HCLs7GzQRw0Y5ru5wWdhUC', 'technician'),
    ('Youssef Mahmoud', 'youssef.tablet@repairshop.test',
     '$2b$10$dBZ0Sz/p5LxZu0.Cc3KAMOmcXjyrhY9HCLs7GzQRw0Y5ru5wWdhUC', 'technician'),
    ('Karim Mostafa', 'karim.console@repairshop.test',
     '$2b$10$dBZ0Sz/p5LxZu0.Cc3KAMOmcXjyrhY9HCLs7GzQRw0Y5ru5wWdhUC', 'technician')
ON CONFLICT (email) DO NOTHING;


-- =====================================================
-- 2. TECHNICIAN PROFILES
-- =====================================================
INSERT INTO technicians (user_id, specialization, max_active_jobs, is_available)
SELECT u.id, v.specialization, v.max_active_jobs, v.is_available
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
WHERE NOT EXISTS (SELECT 1 FROM customers c WHERE c.phone = v.phone);


-- =====================================================
-- 4. THE ORDER LIST (one place) — everything below is calculated from it
--    created_ago      = how long ago the order was created
--    last_change_ago  = how long ago it reached its CURRENT status
--                       (= collected_at for collected orders)
--    parts / hours    = quote input (NULL = no quote); labour rate 150 EGP/h,
--                       0 for warranty orders; VAT 14%
-- =====================================================
CREATE TEMP TABLE seed_orders (
    seq INTEGER,
    tracking_code TEXT,
    customer_phone TEXT,
    technician_email TEXT,
    device_type TEXT,
    device_model TEXT,
    serial_number TEXT,
    issue_description TEXT,
    priority TEXT,
    status TEXT,
    initial_estimate NUMERIC(12, 2),
    is_warranty BOOLEAN,
    created_ago INTERVAL,
    last_change_ago INTERVAL,
    parts NUMERIC(12, 2),
    hours NUMERIC(8, 2)
) ON COMMIT DROP;

INSERT INTO seed_orders VALUES
( 1, 'RS-7K4Q9P', '01010000001', 'ahmed.phone@repairshop.test', 'phone', 'iPhone 13',
     'SN-PHONE-001', 'Screen not responding', 'High', 'collected', 1500.00, FALSE,
     INTERVAL '5 days', INTERVAL '2 days', 850.00, 1.50),
( 2, 'RS-P2VW6D', '01010000002', 'ahmed.phone@repairshop.test', 'phone', 'Samsung S22',
     'SN-PHONE-002', 'Battery drains quickly', 'Medium', 'in_repair', 800.00, FALSE,
     INTERVAL '2 days', INTERVAL '1 day', 450.00, 1.00),
( 3, 'RS-3MX8TQ', '01010000003', 'omar.laptop@repairshop.test', 'laptop', 'Dell Inspiron',
     'SN-LAPTOP-001', 'Laptop overheating', 'High', 'awaiting_approval', 1500.00, FALSE,
     INTERVAL '20 hours', INTERVAL '2 hours', 1200.00, 2.00),
( 4, 'RS-9HJ3LC', '01010000004', 'omar.laptop@repairshop.test', 'laptop', 'HP Pavilion',
     'SN-LAPTOP-002', 'Keyboard replacement', 'Medium', 'in_repair', 500.00, FALSE,
     INTERVAL '6 days', INTERVAL '3 days', 350.00, 1.00),
( 5, 'RS-QW4N7E', '01010000005', 'youssef.tablet@repairshop.test', 'tablet', 'iPad Air',
     'SN-TABLET-001', 'Charging port damaged', 'Medium', 'returned_unrepaired', 600.00, FALSE,
     INTERVAL '7 days', INTERVAL '5 days', NULL, NULL),
( 6, 'RS-T6B2KD', '01010000006', NULL, 'console', 'PlayStation 5',
     'SN-CONSOLE-001', 'Console does not start', 'High', 'cancelled', 1200.00, FALSE,
     INTERVAL '1 day', INTERVAL '20 hours', NULL, NULL),
( 7, 'RS-H8N3RW', '01010000001', 'ahmed.phone@repairshop.test', 'phone', 'iPhone 14',
     'SN-PHONE-003', 'Camera not working', 'Low', 'ready_for_pickup', 900.00, FALSE,
     INTERVAL '5 days', INTERVAL '4 days', 700.00, 1.50),
( 8, 'RS-4ZC7MV', '01010000002', 'omar.laptop@repairshop.test', 'laptop', 'Lenovo ThinkPad',
     'SN-LAPTOP-003', 'Hard drive issue', 'High', 'collected', 1800.00, FALSE,
     INTERVAL '8 days', INTERVAL '6 days 12 hours', 1200.00, 2.00),
( 9, 'RS-K2X9PB', '01010000003', NULL, 'tablet', 'Samsung Tab S8',
     'SN-TABLET-002', 'Touchscreen issue', 'Low', 'received', 400.00, FALSE,
     INTERVAL '3 hours', INTERVAL '3 hours', NULL, NULL),
(10, 'RS-W5G8DT', '01010000004', 'karim.console@repairshop.test', 'console', 'Xbox Series X',
     'SN-CONSOLE-002', 'Controller connection issue', 'Medium', 'diagnosing', 350.00, FALSE,
     INTERVAL '1 day', INTERVAL '12 hours', NULL, NULL),
(11, 'RS-M3R6YH', '01010000001', NULL, 'phone', 'iPhone 13',
     'SN-PHONE-001', 'Screen flickering again after repair', 'Low', 'received', 0.00, TRUE,
     INTERVAL '1 day', INTERVAL '1 day', NULL, NULL),
(12, 'RS-B7F4NQ', '01010000006', 'omar.laptop@repairshop.test', 'laptop', 'MacBook Air',
     'SN-LAPTOP-004', 'Trackpad not working', 'Low', 'ready_for_pickup', 1600.00, FALSE,
     INTERVAL '10 days', INTERVAL '8 days', 1100.00, 2.00);


-- =====================================================
-- 5. REPAIR ORDERS
--    due_at = created_at + 2 days (High) / 4 (Medium) / 7 (Low)
-- =====================================================
INSERT INTO repair_orders (
    tracking_code, customer_id, technician_id, device_type, device_model,
    serial_number, issue_description, priority, status, initial_estimate,
    is_warranty, due_at, created_at, collected_at
)
SELECT
    so.tracking_code,
    c.id,
    t.id,
    so.device_type,
    so.device_model,
    so.serial_number,
    so.issue_description,
    so.priority,
    so.status,
    so.initial_estimate,
    so.is_warranty,
    NOW() - so.created_ago + CASE so.priority
        WHEN 'High' THEN INTERVAL '2 days'
        WHEN 'Medium' THEN INTERVAL '4 days'
        ELSE INTERVAL '7 days'
    END,
    NOW() - so.created_ago,
    CASE WHEN so.status = 'collected' THEN NOW() - so.last_change_ago END
FROM seed_orders so
JOIN customers c ON c.phone = so.customer_phone
LEFT JOIN users u ON u.email = so.technician_email
LEFT JOIN technicians t ON t.user_id = u.id
WHERE NOT EXISTS (
    SELECT 1 FROM repair_orders existing WHERE existing.tracking_code = so.tracking_code
)
ORDER BY so.seq;


-- =====================================================
-- 6. STATUS HISTORY — the FULL path to each order's current status
--    (only moves allowed by services/shared/statusRules.js).
--    Steps are evenly spaced from created_at to the time of the current status.
--    First step by the admin (who registered it); later steps by the assigned
--    technician, or the admin when nobody is assigned.
-- =====================================================
WITH paths(status, path) AS (
    VALUES
        ('received',            ARRAY['received']),
        ('diagnosing',          ARRAY['received', 'diagnosing']),
        ('awaiting_approval',   ARRAY['received', 'diagnosing', 'awaiting_approval']),
        ('in_repair',           ARRAY['received', 'diagnosing', 'awaiting_approval', 'in_repair']),
        ('ready_for_pickup',    ARRAY['received', 'diagnosing', 'awaiting_approval', 'in_repair', 'ready_for_pickup']),
        ('collected',           ARRAY['received', 'diagnosing', 'awaiting_approval', 'in_repair', 'ready_for_pickup', 'collected']),
        ('returned_unrepaired', ARRAY['received', 'diagnosing', 'returned_unrepaired']),
        ('cancelled',           ARRAY['received', 'cancelled'])
)
INSERT INTO status_history (order_id, changed_by, from_status, to_status, changed_at)
SELECT
    ro.id,
    CASE WHEN s.i = 1 OR tech_user.id IS NULL THEN admin_user.id ELSE tech_user.id END,
    p.path[s.i - 1],                      -- NULL for the first step
    p.path[s.i],
    CASE
        WHEN cardinality(p.path) = 1 THEN ro.created_at
        ELSE ro.created_at
             + ((NOW() - so.last_change_ago) - ro.created_at) * (s.i - 1) / (cardinality(p.path) - 1)
    END
FROM seed_orders so
JOIN repair_orders ro ON ro.tracking_code = so.tracking_code
JOIN paths p ON p.status = ro.status
CROSS JOIN LATERAL generate_subscripts(p.path, 1) AS s(i)
JOIN users admin_user ON admin_user.email = 'admin@repairshop.test'
LEFT JOIN users tech_user ON tech_user.email = so.technician_email
WHERE NOT EXISTS (SELECT 1 FROM status_history sh WHERE sh.order_id = ro.id)
ORDER BY so.seq, s.i;


-- =====================================================
-- 7. QUOTES — for every order that reached awaiting_approval
--    labour_rate = 150 EGP/h (0 for warranty), tax = 14% of (parts + labour)
--    pending while awaiting_approval; approved (at the in_repair step) otherwise
-- =====================================================
INSERT INTO quotes (
    order_id, diagnosis, parts_cost, labour_hours, labour_rate,
    tax, total, exceeds_estimate, decision, decided_at
)
SELECT
    ro.id,
    'Diagnosis: ' || so.issue_description || ' — parts replaced and tested',
    so.parts,
    so.hours,
    r.rate,
    t.tax,
    s.subtotal + t.tax,
    (s.subtotal + t.tax) > ro.initial_estimate,
    CASE WHEN ro.status = 'awaiting_approval' THEN 'pending' ELSE 'approved' END,
    (SELECT sh.changed_at FROM status_history sh
      WHERE sh.order_id = ro.id AND sh.to_status = 'in_repair')
FROM seed_orders so
JOIN repair_orders ro ON ro.tracking_code = so.tracking_code
CROSS JOIN LATERAL (SELECT CASE WHEN so.is_warranty THEN 0.00 ELSE 150.00 END AS rate) r
CROSS JOIN LATERAL (SELECT so.parts + so.hours * r.rate AS subtotal) s
CROSS JOIN LATERAL (SELECT ROUND(s.subtotal * 0.14, 2) AS tax) t
WHERE so.parts IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM quotes existing WHERE existing.order_id = ro.id);


-- =====================================================
-- 8. RATINGS — RS-4ZC7MV (collected) rated 5 for its technician
-- =====================================================
INSERT INTO ratings (order_id, technician_id, score, comment, created_at)
SELECT ro.id, ro.technician_id, 5,
       'Excellent service. The repair was completed successfully.',
       ro.collected_at + INTERVAL '3 hours'
FROM repair_orders ro
WHERE ro.tracking_code = 'RS-4ZC7MV'
  AND ro.status = 'collected'
  AND ro.technician_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM ratings r WHERE r.order_id = ro.id);


-- =====================================================
-- 9. NOTIFICATIONS — one sent, one failed (3 attempts), one queued
--    Created at the moment the order reached that status.
-- =====================================================
INSERT INTO notifications (order_id, type, recipient_email, status, attempts, last_error, sent_at, created_at)
SELECT ro.id, v.type, c.email, v.status, v.attempts, v.last_error,
       CASE WHEN v.status = 'sent' THEN sh.changed_at + INTERVAL '1 minute' END,
       sh.changed_at
FROM (
    VALUES
        ('RS-3MX8TQ', 'quote_ready', 'awaiting_approval', 'sent', 1, NULL),
        ('RS-H8N3RW', 'ready_for_pickup', 'ready_for_pickup', 'failed', 3,
         'Email address is not verified: mariam@example.test'),
        ('RS-QW4N7E', 'returned_unrepaired', 'returned_unrepaired', 'queued', 0, NULL)
) AS v(tracking_code, type, at_status, status, attempts, last_error)
JOIN repair_orders ro ON ro.tracking_code = v.tracking_code
JOIN customers c ON c.id = ro.customer_id
JOIN status_history sh ON sh.order_id = ro.id AND sh.to_status = v.at_status
WHERE NOT EXISTS (
    SELECT 1 FROM notifications n WHERE n.order_id = ro.id AND n.type = v.type
);

COMMIT;
