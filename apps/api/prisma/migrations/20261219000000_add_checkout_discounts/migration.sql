BEGIN;
SET LOCAL lock_timeout = '5s';

-- Keep the preflight and the generated-column backfill on the same set of sales.
LOCK TABLE sales, sale_lines IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM sales s
        LEFT JOIN (
            SELECT sale_id, sum(round(quantity * unit_price, 2)) AS gross,
                   count(*) = count(unit_price) AS fully_priced
            FROM sale_lines GROUP BY sale_id
        ) l ON l.sale_id = s.id
        LEFT JOIN (
            SELECT sale_id, sum(amount) AS paid FROM payments GROUP BY sale_id
        ) p ON p.sale_id = s.id
        WHERE s.status = 'POSTED' AND (
            l.gross IS DISTINCT FROM s.total OR NOT l.fully_priced
            OR coalesce(p.paid, 0) IS DISTINCT FROM s.total
        )
    ) THEN
        RAISE EXCEPTION 'Existing posted sales must reconcile before adding discounts';
    END IF;
END;
$$;

CREATE TYPE discount_kind AS ENUM ('PERCENTAGE', 'FIXED_AMOUNT');

-- Zero defaults preserve undiscounted sales. Stored expressions use only the
-- original monetary snapshots, without UPDATEs to immutable headers or lines.
ALTER TABLE sales
    ADD COLUMN bill_discount_kind discount_kind,
    ADD COLUMN bill_discount_value numeric(14,2),
    ADD COLUMN bill_discount_reason varchar(250),
    ADD COLUMN bill_discount_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    ADD COLUMN bill_discount_at timestamptz(3),
    ADD COLUMN item_discount_total numeric(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN bill_discount_amount numeric(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN total_discount numeric(14,2) GENERATED ALWAYS AS
        (item_discount_total + bill_discount_amount) STORED NOT NULL,
    ADD COLUMN gross_subtotal numeric(14,2) GENERATED ALWAYS AS
        (total + item_discount_total + bill_discount_amount) STORED,
    ADD CONSTRAINT sales_discount_amounts CHECK (
        item_discount_total BETWEEN 0 AND 999999999999.99
        AND bill_discount_amount BETWEEN 0 AND 999999999999.99
        AND (status = 'DRAFT' OR total_discount = 0 OR total > 0)
    ),
    ADD CONSTRAINT sales_bill_discount_details CHECK (
        num_nonnulls(bill_discount_kind, bill_discount_value, bill_discount_reason,
                     bill_discount_by_user_id, bill_discount_at)
            = CASE WHEN bill_discount_amount = 0 THEN 0 ELSE 5 END
        AND (bill_discount_amount = 0 OR (
            bill_discount_value > 0
            AND bill_discount_reason !~ '(^[[:space:]]|[[:space:]]$|[[:cntrl:]])'
            AND char_length(bill_discount_reason) >= 3
            AND isfinite(bill_discount_at)
            AND CASE bill_discount_kind
                WHEN 'FIXED_AMOUNT' THEN bill_discount_value = bill_discount_amount
                -- Once posted, payable + bill discount is the post-item base.
                WHEN 'PERCENTAGE' THEN bill_discount_value <= 100 AND (
                    status = 'DRAFT' OR bill_discount_amount =
                        round((total + bill_discount_amount) * bill_discount_value * 0.01, 2)
                )
            END
        ))
    );

ALTER TABLE sale_lines
    ADD COLUMN item_discount_kind discount_kind,
    ADD COLUMN item_discount_value numeric(14,2),
    ADD COLUMN item_discount_reason varchar(250),
    ADD COLUMN item_discount_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    ADD COLUMN item_discount_at timestamptz(3),
    ADD COLUMN item_discount_amount numeric(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN allocated_bill_discount numeric(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN gross_amount numeric(14,2) GENERATED ALWAYS AS
        (round(quantity * unit_price, 2)) STORED,
    ADD COLUMN net_amount numeric(14,2) GENERATED ALWAYS AS
        (round(quantity * unit_price, 2) - item_discount_amount - allocated_bill_discount) STORED,
    ADD CONSTRAINT sale_lines_discount_amounts CHECK (
        item_discount_amount BETWEEN 0 AND 999999999999.99
        AND allocated_bill_discount BETWEEN 0 AND 999999999999.99
        AND CASE WHEN unit_price IS NULL
            THEN item_discount_amount = 0 AND allocated_bill_discount = 0
            ELSE net_amount >= 0
        END
    ),
    ADD CONSTRAINT sale_lines_item_discount_details CHECK (
        num_nonnulls(item_discount_kind, item_discount_value, item_discount_reason,
                     item_discount_by_user_id, item_discount_at)
            = CASE WHEN item_discount_amount = 0 THEN 0 ELSE 5 END
        AND (item_discount_amount = 0 OR (
            item_discount_value > 0
            AND item_discount_reason !~ '(^[[:space:]]|[[:space:]]$|[[:cntrl:]])'
            AND char_length(item_discount_reason) >= 3
            AND isfinite(item_discount_at)
            AND CASE item_discount_kind
                WHEN 'FIXED_AMOUNT' THEN item_discount_value = item_discount_amount
                WHEN 'PERCENTAGE' THEN item_discount_value <= 100
                    AND item_discount_amount = round(gross_amount * item_discount_value * 0.01, 2)
            END
        ))
    );

-- Retain the existing deferred constraint trigger: payments and movements are
-- inserted after the sale transitions to POSTED in the same transaction.
CREATE OR REPLACE FUNCTION reconcile_posted_sale() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    items record;
    tendered numeric;
BEGIN
    SELECT count(*) AS line_count, count(l.unit_price) AS priced_count,
           count(l.product_id) AS retail_count, count(m.id) AS movement_count,
           sum(l.gross_amount) AS gross, sum(l.net_amount) AS net,
           sum(l.item_discount_amount) AS item_discount,
           sum(l.allocated_bill_discount) AS bill_discount
    INTO items
    FROM sale_lines l
    LEFT JOIN stock_movements m ON m.sale_line_id = l.id
        AND m.product_id = l.product_id AND m.location_id = l.stock_location_id
    WHERE l.sale_id = NEW.id;

    SELECT coalesce(sum(amount), 0) INTO tendered FROM payments WHERE sale_id = NEW.id;
    IF items.line_count = 0 OR items.priced_count <> items.line_count
        OR items.retail_count <> items.movement_count
        OR items.gross IS DISTINCT FROM NEW.gross_subtotal
        OR items.item_discount IS DISTINCT FROM NEW.item_discount_total
        OR items.bill_discount IS DISTINCT FROM NEW.bill_discount_amount
        OR items.net IS DISTINCT FROM NEW.total OR tendered IS DISTINCT FROM NEW.total THEN
        RAISE EXCEPTION 'Posted sale must reconcile with its lines, discounts, payments, and stock movements'
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

COMMIT;
