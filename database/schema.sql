
-- =====================================================
-- REPAIR SHOP ORDER TRACKER
-- Team 02 - Shared Database Schema
-- PostgreSQL / Neon
-- =====================================================

-- =====================================================
-- 1. USERS
-- Stores administrator and technician login accounts
-- =====================================================

CREATE TABLE IF NOT EXISTS users (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role VARCHAR(20) NOT NULL
        CHECK (role IN ('admin', 'technician')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);


-- =====================================================
-- 2. CUSTOMERS
-- Stores customer contact information
-- =====================================================

CREATE TABLE IF NOT EXISTS customers (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    phone VARCHAR(20) NOT NULL,
    email VARCHAR(255),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);


-- =====================================================
-- 3. TECHNICIANS
-- Each technician is linked to one user account
-- =====================================================

CREATE TABLE IF NOT EXISTS technicians (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL UNIQUE,
    specialization VARCHAR(30) NOT NULL,
    max_active_jobs INTEGER NOT NULL DEFAULT 5
        CHECK (max_active_jobs BETWEEN 1 AND 10),
    is_available BOOLEAN NOT NULL DEFAULT TRUE,

    CONSTRAINT fk_technicians_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE RESTRICT
);


-- =====================================================
-- 4. REPAIR ORDERS
-- Stores customer repair requests and assignments
-- =====================================================

CREATE TABLE IF NOT EXISTS repair_orders (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tracking_code VARCHAR(50) NOT NULL UNIQUE,
    customer_id BIGINT NOT NULL,
    technician_id BIGINT,
    device_type VARCHAR(30) NOT NULL,
    device_model VARCHAR(100) NOT NULL,
    serial_number VARCHAR(100) NOT NULL,
    issue_description TEXT NOT NULL,
    priority VARCHAR(10) NOT NULL
        CHECK (priority IN ('Low', 'Medium', 'High')),
    status VARCHAR(30) NOT NULL DEFAULT 'received'
        CHECK (status IN (
            'received',
            'diagnosing',
            'awaiting_approval',
            'in_repair',
            'ready_for_pickup',
            'collected',
            'returned_unrepaired',
            'cancelled'
        )),
    initial_estimate NUMERIC(12, 2) NOT NULL DEFAULT 0
        CHECK (initial_estimate >= 0),
    is_warranty BOOLEAN NOT NULL DEFAULT FALSE,
    due_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    collected_at TIMESTAMPTZ,

    CONSTRAINT fk_orders_customer
        FOREIGN KEY (customer_id)
        REFERENCES customers(id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_orders_technician
        FOREIGN KEY (technician_id)
        REFERENCES technicians(id)
        ON DELETE SET NULL
);


-- =====================================================
-- 5. STATUS HISTORY
-- Records every repair order status change
-- =====================================================

CREATE TABLE IF NOT EXISTS status_history (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id BIGINT NOT NULL,
    changed_by BIGINT,
    from_status VARCHAR(30)
        CHECK (from_status IS NULL OR from_status IN (
            'received',
            'diagnosing',
            'awaiting_approval',
            'in_repair',
            'ready_for_pickup',
            'collected',
            'returned_unrepaired',
            'cancelled'
        )),
    to_status VARCHAR(30) NOT NULL
        CHECK (to_status IN (
            'received',
            'diagnosing',
            'awaiting_approval',
            'in_repair',
            'ready_for_pickup',
            'collected',
            'returned_unrepaired',
            'cancelled'
        )),
    changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT fk_history_order
        FOREIGN KEY (order_id)
        REFERENCES repair_orders(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_history_user
        FOREIGN KEY (changed_by)
        REFERENCES users(id)
        ON DELETE SET NULL
);


-- =====================================================
-- 6. QUOTES
-- Stores diagnosis and repair cost quotations
-- =====================================================

CREATE TABLE IF NOT EXISTS quotes (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id BIGINT NOT NULL UNIQUE,
    diagnosis TEXT NOT NULL,
    parts_cost NUMERIC(12, 2) NOT NULL DEFAULT 0
        CHECK (parts_cost >= 0),
    labour_hours NUMERIC(8, 2) NOT NULL DEFAULT 0
        CHECK (labour_hours >= 0),
    labour_rate NUMERIC(12, 2) NOT NULL DEFAULT 0
        CHECK (labour_rate >= 0),
    tax NUMERIC(12, 2) NOT NULL DEFAULT 0
        CHECK (tax >= 0),
    total NUMERIC(12, 2) NOT NULL DEFAULT 0
        CHECK (total >= 0),
    exceeds_estimate BOOLEAN NOT NULL DEFAULT FALSE,
    decision VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (decision IN ('pending', 'approved', 'rejected')),
    decided_at TIMESTAMPTZ,

    CONSTRAINT fk_quotes_order
        FOREIGN KEY (order_id)
        REFERENCES repair_orders(id)
        ON DELETE CASCADE
);


-- =====================================================
-- 7. DEVICE PHOTOS
-- Stores references to photos held in AWS S3
-- =====================================================

CREATE TABLE IF NOT EXISTS device_photos (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id BIGINT NOT NULL,
    s3_key TEXT NOT NULL,
    content_type VARCHAR(100) NOT NULL,
    uploaded_by BIGINT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT fk_photos_order
        FOREIGN KEY (order_id)
        REFERENCES repair_orders(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_photos_user
        FOREIGN KEY (uploaded_by)
        REFERENCES users(id)
        ON DELETE SET NULL
);


-- =====================================================
-- 8. NOTIFICATIONS
-- Tracks notification delivery attempts and results
-- =====================================================

CREATE TABLE IF NOT EXISTS notifications (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id BIGINT NOT NULL,
    type VARCHAR(50) NOT NULL,
    recipient_email VARCHAR(255) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued', 'sent', 'failed')),
    attempts INTEGER NOT NULL DEFAULT 0
        CHECK (attempts >= 0),
    last_error TEXT,
    sent_at TIMESTAMPTZ,

    CONSTRAINT fk_notifications_order
        FOREIGN KEY (order_id)
        REFERENCES repair_orders(id)
        ON DELETE CASCADE
);


-- =====================================================
-- 9. RATINGS
-- Stores customer ratings for technicians
-- =====================================================

CREATE TABLE IF NOT EXISTS ratings (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id BIGINT NOT NULL UNIQUE,
    technician_id BIGINT NOT NULL,
    score INTEGER NOT NULL
        CHECK (score BETWEEN 1 AND 5),
    comment TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT fk_ratings_order
        FOREIGN KEY (order_id)
        REFERENCES repair_orders(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_ratings_technician
        FOREIGN KEY (technician_id)
        REFERENCES technicians(id)
        ON DELETE RESTRICT
);


-- =====================================================
-- INDEXES
-- Improve frequently used database searches
-- =====================================================



CREATE INDEX IF NOT EXISTS idx_orders_serial_number
    ON repair_orders(serial_number);

CREATE INDEX IF NOT EXISTS idx_orders_status
    ON repair_orders(status);

CREATE INDEX IF NOT EXISTS idx_orders_technician_id
    ON repair_orders(technician_id);

CREATE INDEX IF NOT EXISTS idx_orders_due_at
    ON repair_orders(due_at);

CREATE INDEX IF NOT EXISTS idx_history_order_id
    ON status_history(order_id);


CREATE INDEX IF NOT EXISTS idx_notifications_order_id
    ON notifications(order_id);

CREATE INDEX IF NOT EXISTS idx_ratings_technician_id
    ON ratings(technician_id);

-- =====================================================
-- END OF SCHEMA
-- =====================================================
